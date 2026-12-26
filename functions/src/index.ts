import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldPath, FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';

import {
  isRecord,
  validateOnboardingAnswers,
} from '../../shared/contracts';
import { handleCandidates } from '../../shared/autoHandle';
import { cleanCardioMinutes } from '../../shared/trainingPlan';
import { planForAnswers } from './trainingPlan';
import { spendRequestBudget } from './requestBudget';
import { defaultAvatarFor } from '../../shared/defaultAvatars';
import { HANDLE_FORMAT_MESSAGE, HANDLE_TAKEN_MESSAGE, parseHandle } from '../../shared/profile';
import { handleProblem, nameProblem } from '../../shared/moderation';

export * from './social';
export * from './notifications';
export * from './moderation';
export * from './imageSafety';
export * from './profile';
export * from './xp';
export * from './schedule';
export * from './avatar';
export * from './trainingPlan';

const FUNCTIONS_REGION = 'us-east4';
const MIN_RECENT_AUTH_SECONDS = 5 * 60;

const app = getApps()[0] ?? initializeApp();
const auth = getAuth(app);
const db = getFirestore(app);

type CallableHandler = (request: CallableRequest<unknown>) => Promise<unknown>;

function callable(name: string, handler: CallableHandler, timeoutSeconds = 60) {
  return onCall({ region: FUNCTIONS_REGION, timeoutSeconds }, async (request) => {
    try {
      return await handler(request as CallableRequest<unknown>);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error(`Callable ${name} failed`, error);
      throw new HttpsError('internal', 'The request could not be completed. Please try again.');
    }
  });
}

function requireUid(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return uid;
}

function requireRecord(value: unknown, message = 'Request data is invalid.') {
  if (!isRecord(value)) throw new HttpsError('invalid-argument', message);
  return value;
}

function isValidTimezone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validateAnswers(value: unknown) {
  try {
    return validateOnboardingAnswers(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Onboarding answers are invalid.';
    throw new HttpsError('invalid-argument', message);
  }
}

export const getMembershipStatus = callable('getMembershipStatus', async (request) => {
  const uid = requireUid(request);
  const token = request.auth?.token;
  if (!Array.isArray(token?.revenueCatEntitlements) || !token.revenueCatEntitlements.includes('premium')) return { active: false, expiresAt: null };
  await spendRequestBudget(db, 'membership-status', { uid }, 40);
  const customer = await db.doc(`revenuecatCustomers/${uid}`).get();
  const expiry: unknown = customer.get('entitlements.premium.expires_date');
  if (expiry === null) return { active: true, expiresAt: null };
  const expiresAt = typeof expiry === 'string' ? Date.parse(expiry) : NaN;
  return { active: Number.isFinite(expiresAt) && expiresAt > Date.now(), expiresAt: Number.isFinite(expiresAt) ? expiresAt : null };
});

export const completeOnboarding = callable('completeOnboarding', async (request) => {
  const uid = requireUid(request);
  if (request.auth?.token.firebase?.sign_in_provider === 'password' && request.auth.token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Confirm your email before continuing.');
  }
  await spendRequestBudget(db, 'onboarding', { uid }, 12);
  const input = requireRecord(request.data);
  const answers = validateAnswers(input.answers);
  if (!isValidTimezone(input.timezone)) {
    throw new HttpsError('invalid-argument', 'A valid device timezone is required.');
  }

  const userRef = db.doc(`users/${uid}`);
  const deletionRef = db.doc(`deletingAccounts/${uid}`);
  const metricsRef = userRef.collection('bodyMetrics').doc('current');
  const profileRef = db.doc(`profiles/${uid}`);
  const now = FieldValue.serverTimestamp();

  // The username they picked on the username step (optional, so older clients still work). It
  // becomes their display name as typed, capitals kept; the stored handle is lowercase.
  let chosen: { handle: string; displayName: string } | null = null;
  if (input.handle !== undefined && input.handle !== null) {
    const parsed = parseHandle(input.handle);
    if (!parsed) throw new HttpsError('invalid-argument', HANDLE_FORMAT_MESSAGE);
    const blocked = handleProblem(parsed);
    if (blocked) throw new HttpsError('invalid-argument', blocked);
    chosen = { handle: parsed, displayName: String(input.handle).trim().replace(/^@/, '') };
  }
  const displayName = chosen?.displayName ?? answers.displayName;
  const badName = nameProblem(displayName);
  if (badName) throw new HttpsError('invalid-argument', badName);

  // Without a pick, every member gets a username made from their name; the first free one is
  // claimed below.
  const candidates = chosen
    ? []
    : handleCandidates(answers.displayName, uid).filter((handle) => parseHandle(handle) === handle && !handleProblem(handle));
  const taken = candidates.length
    ? await db.getAll(...candidates.map((handle) => db.doc(`handles/${handle}`)))
    : [];
  const autoHandle = chosen?.handle ?? candidates.find((_, i) => !taken[i].exists) ?? null;
  const handleRef = autoHandle ? db.doc(`handles/${autoHandle}`) : null;

  const plan = planForAnswers(answers);

  const initialized = await db.runTransaction(async (transaction) => {
    const [userSnapshot, deletion, profileSnapshot, handleSnapshot] = await transaction.getAll(
      userRef,
      deletionRef,
      profileRef,
      ...(handleRef ? [handleRef] : []),
    );
    if (deletion.exists) throw new HttpsError('failed-precondition', 'This account is being deleted.');
    const existing = userSnapshot.data();
    const onboarding = isRecord(existing?.onboarding) ? existing.onboarding : {};
    if (onboarding.status === 'complete') return false;
    const existingHandle = profileSnapshot.get('handle') ?? existing?.handle;
    let handle: string | null = null;
    if (chosen && handleRef) {
      // Their pick is refused if someone else claimed it since the username step checked.
      if (handleSnapshot?.exists && handleSnapshot.get('uid') !== uid) {
        throw new HttpsError('already-exists', HANDLE_TAKEN_MESSAGE);
      }
      handle = chosen.handle;
      const previous =
        typeof existingHandle === 'string' && existingHandle && existingHandle !== handle
          ? await transaction.get(db.doc(`handles/${existingHandle}`))
          : null;
      if (previous?.exists && previous.get('uid') === uid) transaction.delete(previous.ref);
      if (!handleSnapshot?.exists) transaction.create(handleRef, { uid, createdAt: now });
    } else {
      // Only when they have none yet, and only if nobody claimed it since it was picked.
      handle =
        !existingHandle && autoHandle && handleRef && handleSnapshot && !handleSnapshot.exists ? autoHandle : null;
      if (handle && handleRef) transaction.create(handleRef, { uid, createdAt: now });
    }

    transaction.set(
      userRef,
      {
        uid,
        displayName,
        timezone: input.timezone,
        weightUnit: answers.bodyWeightUnit,
        heightDisplayUnitPreference: 'locale',
        trainingPreferences: {
          goal: answers.goal,
          experienceLevel: answers.experienceLevel,
          workoutStyle: answers.workoutStyle,
          sessionsPerWeek: answers.sessionsPerWeek,
          ...(answers.trainingDays ? { trainingDays: answers.trainingDays } : {}),
          cardio: answers.cardio,
          // What the live workout's cardio timer reads (shared/trainingPlan.ts). Accounts from
          // before it have only \`cardio\`, so they start with no cardio until they turn it on.
          cardioPlacement: answers.cardio,
          cardioMinutes: cleanCardioMinutes(undefined, answers.cardio),
          muscleGroupEmphasis: answers.muscleGroupEmphasis,
          targetSessionMinutes: answers.targetSessionMinutes,
          trainingLocation: answers.trainingLocation,
          ...(answers.equipmentIds ? { equipmentIds: answers.equipmentIds } : {}),
        },
        ...(answers.referralSource ? { referralSource: answers.referralSource } : {}),
        // The plan built from every answer: the app adds its routines, offers them, or not.
        trainingPlan: plan,
        // Where the streak's weekly target starts (shared/streak.ts); changes are appended to it.
        ...(Array.isArray(existing?.weeklyGoalHistory)
          ? {}
          : { weeklyGoalHistory: [{ goal: answers.sessionsPerWeek, at: Date.now() }] }),
        ...(handle ? { handle } : {}),
        onboarding: {
          ...onboarding,
          schemaVersion: 1,
          status: 'complete',
          currentStep: 4,
          updatedAt: now,
          completedAt: now,
          ...(onboarding.startedAt ? {} : { startedAt: now }),
        },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true },
    );
    // The public name card other members see in search and on posts.
    transaction.set(
      profileRef,
      {
        uid,
        displayName,
        nameLower: displayName.toLowerCase(),
        socialEnabled: true,
        // Everyone starts with one of the two default avatars; they can switch or replace it.
        ...(typeof profileSnapshot.get('photo') === 'string' ? {} : { photo: defaultAvatarFor(uid, answers.gender).photo }),
        ...(handle ? { handle } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true },
    );
    transaction.set(
      metricsRef,
      {
        gender: answers.gender,
        ...(answers.genderSelfDescription ? { genderSelfDescription: answers.genderSelfDescription } : {}),
        birthDate: answers.birthDate,
        heightCm: answers.heightCm,
        heightDisplayUnit: answers.heightDisplayUnit,
        bodyWeightValue: answers.bodyWeightValue,
        bodyWeightUnit: answers.bodyWeightUnit,
        updatedAt: now,
        source: 'manual',
      },
      { merge: true },
    );
    return true;
  });

  return { status: 'complete', initialized, trainingPlan: { recommendation: plan.recommendation, status: plan.status } };
});

/**
 * Everything the account put into Discover and Party Queue: its posts, follows, profile,
 * presence and parties.
 */
async function deleteSocialData(uid: string) {
  const posts = await db.collection('posts').where('ownerUid', '==', uid).get();
  for (const post of posts.docs) await db.recursiveDelete(post.ref);
  // Remove the member's identity and progress from parties other people still use.
  const parties = await db.collection('parties').where('memberUids', 'array-contains', uid).get();
  for (const party of parties.docs) {
    if (party.get('leaderUid') === uid) await db.recursiveDelete(party.ref);
    else {
      const batch = db.batch();
      batch.update(party.ref,
        'memberUids', FieldValue.arrayRemove(uid),
        new FieldPath('names', uid), FieldValue.delete(),
        'updatedAt', FieldValue.serverTimestamp());
      batch.delete(party.ref.collection('members').doc(uid));
      await batch.commit();
    }
  }
  const [following, followers] = await Promise.all([
    db.collection('follows').where('followerUid', '==', uid).get(),
    db.collection('follows').where('followeeUid', '==', uid).get(),
  ]);
  // Kudos and comments left on other people's posts go too, and their counts drop.
  const [kudos, comments] = await Promise.all([
    db.collectionGroup('kudos').where('uid', '==', uid).get(),
    db.collectionGroup('comments').where('authorUid', '==', uid).get(),
  ]);
  const writer = db.bulkWriter();
  for (const gift of kudos.docs) {
    void writer.delete(gift.ref);
    const post = gift.ref.parent.parent;
    // The post may be gone already (its owner turned social off); then there's no count.
    if (post) writer.update(post, { kudosCount: FieldValue.increment(-1) }).catch(() => {});
  }
  for (const comment of comments.docs) {
    void writer.delete(comment.ref);
    const post = comment.ref.parent.parent;
    if (post) writer.update(post, { commentCount: FieldValue.increment(-1) }).catch(() => {});
  }
  for (const follow of [...following.docs, ...followers.docs]) void writer.delete(follow.ref);
  // Their username goes back to the pool.
  const handles = await db.collection('handles').where('uid', '==', uid).get();
  for (const handle of handles.docs) void writer.delete(handle.ref);
  void writer.delete(db.doc(`profiles/${uid}`));
  void writer.delete(db.doc(`presence/${uid}`));
  await writer.close();
}

export const deleteAccount = callable('deleteAccount', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  if (input.confirmation !== true) {
    throw new HttpsError('invalid-argument', 'Confirm account deletion to continue.');
  }
  const authTime = Number(request.auth?.token.auth_time ?? 0);
  if (authTime === 0 || Date.now() / 1000 - authTime > MIN_RECENT_AUTH_SECONDS) {
    throw new HttpsError('failed-precondition', 'Sign in again before deleting your account.');
  }

  const deletionRef = db.doc(`deletingAccounts/${uid}`);
  await deletionRef.set({ requestedAt: FieldValue.serverTimestamp() });
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await db.doc(`revenuecatCustomers/${uid}`).delete();
  await db.doc(`imageChecks/${uid}`).delete();
  await deleteSocialData(uid);

  // Billing event retention is governed by the store and Sevel's published retention policy.
  // Keep the deletion marker past the lifetime of already-issued ID tokens.
  try {
    await auth.deleteUser(uid);
  } catch (error) {
    if (!isRecord(error) || error.code !== 'auth/user-not-found') throw error;
  }
  await deletionRef.update({ expiresAt: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000) });
  return { status: 'deleted' };
}, 300);
