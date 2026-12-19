import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { FieldPath, FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';

import {
  isRecord,
  isWorkoutShareField,
  normalizeHandle,
  PREMIUM_ENTITLEMENT,
  validateHealthIntegration,
  validateOnboardingAnswers,
} from '../../shared/contracts';

const FUNCTIONS_REGION = 'us-east4';
const PRESENCE_TTL_MS = 120 * 60 * 1000;
const MAX_FEED_PAGE_SIZE = 50;
const MAX_SEARCH_PAGE_SIZE = 20;
const MIN_RECENT_AUTH_SECONDS = 5 * 60;
const SHARE_ID_DELIMITER = '__';

const app = getApps()[0] ?? initializeApp();
const auth = getAuth(app);
const db = getFirestore(app);

type CallableHandler = (request: CallableRequest<unknown>) => Promise<unknown>;

function callable(name: string, handler: CallableHandler) {
  return onCall({ region: FUNCTIONS_REGION }, async (request) => {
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

function requireString(value: unknown, field: string, maxLength = 200): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new HttpsError('invalid-argument', `${field} is required.`);
  }
  return value.trim();
}

function requirePremiumEntitlement(user: UserRecord) {
  const entitlements = user.customClaims?.revenueCatEntitlements;
  if (!Array.isArray(entitlements) || !entitlements.includes(PREMIUM_ENTITLEMENT)) {
    throw new HttpsError('permission-denied', 'An active subscription is required for this feature.');
  }
}

async function getUserRecord(uid: string): Promise<UserRecord> {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    console.error('Could not load Firebase user record', error);
    throw new HttpsError('unauthenticated', 'Your account could not be verified. Sign in again.');
  }
}

async function assertPremium(uid: string): Promise<UserRecord> {
  const user = await getUserRecord(uid);
  requirePremiumEntitlement(user);
  return user;
}

async function socialSettings(uid: string): Promise<Record<string, unknown>> {
  const snapshot = await db.doc(`users/${uid}`).get();
  const settings = snapshot.data()?.socialSettings;
  return isRecord(settings) ? settings : {};
}

async function assertSocialParticipation(uid: string): Promise<Record<string, unknown>> {
  await assertPremium(uid);
  const settings = await socialSettings(uid);
  if (settings.optedIn !== true) {
    throw new HttpsError('failed-precondition', 'Opt in to social features to continue.');
  }
  return settings;
}

async function hasAcceptedFollow(followerUid: string, followedUid: string): Promise<boolean> {
  const edge = await db.doc(`follows/${followerUid}_${followedUid}`).get();
  return edge.exists;
}

function optionalCursor(value: unknown, field = 'cursor'): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 512) {
    throw new HttpsError('invalid-argument', `${field} is invalid.`);
  }
  return value;
}

function pageSize(value: unknown, max: number, defaultValue: number): number {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new HttpsError('invalid-argument', `Page size must be between 1 and ${max}.`);
  }
  return value;
}

function parseFeedCursor(value: string | undefined): { sharedAtMs: number; shareId: string } | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      !isRecord(parsed) ||
      typeof parsed.sharedAtMs !== 'number' ||
      !Number.isFinite(parsed.sharedAtMs) ||
      typeof parsed.shareId !== 'string' ||
      parsed.shareId.length === 0
    ) {
      throw new Error('Invalid feed cursor payload.');
    }
    return { sharedAtMs: parsed.sharedAtMs, shareId: parsed.shareId };
  } catch {
    throw new HttpsError('invalid-argument', 'Feed cursor is invalid.');
  }
}

function encodeFeedCursor(sharedAtMs: number, shareId: string): string {
  return Buffer.from(JSON.stringify({ sharedAtMs, shareId }), 'utf8').toString('base64url');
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

function validateHealthConsent(value: unknown) {
  try {
    return validateHealthIntegration(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Health integration settings are invalid.';
    throw new HttpsError('invalid-argument', message);
  }
}

export const completeOnboarding = callable('completeOnboarding', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  const answers = validateAnswers(input.answers);
  const healthIntegration =
    input.healthIntegration === undefined
      ? undefined
      : validateHealthConsent(input.healthIntegration);
  if (!isValidTimezone(input.timezone)) {
    throw new HttpsError('invalid-argument', 'A valid device timezone is required.');
  }

  const userRef = db.doc(`users/${uid}`);
  const metricsRef = userRef.collection('bodyMetrics').doc('current');
  const now = FieldValue.serverTimestamp();

  await db.runTransaction(async (transaction) => {
    const userSnapshot = await transaction.get(userRef);
    const existing = userSnapshot.data();
    const onboarding = isRecord(existing?.onboarding) ? existing.onboarding : {};

    transaction.set(
      userRef,
      {
        uid,
        displayName: answers.displayName,
        timezone: input.timezone,
        weightUnit: answers.bodyWeightUnit,
        heightDisplayUnitPreference: 'locale',
        trainingPreferences: {
          goal: answers.goal,
          experienceLevel: answers.experienceLevel,
          workoutStyle: answers.workoutStyle,
          sessionsPerWeek: answers.sessionsPerWeek,
          includeCardio: answers.includeCardio,
          muscleGroupEmphasis: answers.muscleGroupEmphasis,
          targetSessionMinutes: answers.targetSessionMinutes,
          trainingLocation: answers.trainingLocation,
          ...(answers.equipmentIds ? { equipmentIds: answers.equipmentIds } : {}),
        },
        ...(healthIntegration ? { healthIntegration: { ...healthIntegration, updatedAt: now } } : {}),
        onboarding: {
          ...onboarding,
          schemaVersion: 1,
          status: 'complete',
          currentStep: 4,
          answers,
          updatedAt: now,
          completedAt: now,
          ...(onboarding.startedAt ? {} : { startedAt: now }),
        },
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
        ageYears: answers.ageYears,
        heightCm: answers.heightCm,
        heightDisplayUnit: answers.heightDisplayUnit,
        bodyWeightValue: answers.bodyWeightValue,
        bodyWeightUnit: answers.bodyWeightUnit,
        updatedAt: now,
        source: 'manual',
      },
      { merge: true },
    );
  });

  return { status: 'complete' };
});

export const requestFollow = callable('requestFollow', async (request) => {
  const requesterUid = requireUid(request);
  const input = requireRecord(request.data);
  const targetUid = requireString(input.targetUid, 'targetUid', 128);
  if (targetUid === requesterUid) throw new HttpsError('invalid-argument', 'You cannot follow yourself.');

  await assertSocialParticipation(requesterUid);
  await assertSocialParticipation(targetUid);

  const requestId = `${requesterUid}_${targetUid}`;
  const requestRef = db.doc(`followRequests/${requestId}`);
  const edgeRef = db.doc(`follows/${requesterUid}_${targetUid}`);
  await db.runTransaction(async (transaction) => {
    const [existingRequest, existingEdge] = await Promise.all([
      transaction.get(requestRef),
      transaction.get(edgeRef),
    ]);
    if (existingEdge.exists) throw new HttpsError('already-exists', 'You already follow this account.');
    if (existingRequest.data()?.status === 'pending') {
      throw new HttpsError('already-exists', 'A follow request is already pending.');
    }
    transaction.set(requestRef, {
      requesterUid,
      targetUid,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      respondedAt: null,
    });
  });
  return { requestId, status: 'pending' };
});

export const respondToFollowRequest = callable('respondToFollowRequest', async (request) => {
  const targetUid = requireUid(request);
  const input = requireRecord(request.data);
  const requestId = requireString(input.requestId, 'requestId', 300);
  const decision = input.decision;
  if (decision !== 'accept' && decision !== 'reject') {
    throw new HttpsError('invalid-argument', 'Choose accept or reject.');
  }
  await assertSocialParticipation(targetUid);

  const requestRef = db.doc(`followRequests/${requestId}`);
  let requesterUid = '';
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(requestRef);
    const followRequest = snapshot.data();
    if (!followRequest || followRequest.targetUid !== targetUid) {
      throw new HttpsError('not-found', 'Follow request was not found.');
    }
    if (followRequest.status !== 'pending') {
      throw new HttpsError('failed-precondition', 'This follow request has already been resolved.');
    }
    requesterUid = String(followRequest.requesterUid);
    if (decision === 'accept') {
      const requester = await getUserRecord(requesterUid);
      requirePremiumEntitlement(requester);
      const requesterSettings = await socialSettings(requesterUid);
      if (requesterSettings.optedIn !== true) {
        throw new HttpsError('failed-precondition', 'The requester is not participating in social features.');
      }
      transaction.set(db.doc(`follows/${requesterUid}_${targetUid}`), {
        followerUid: requesterUid,
        followedUid: targetUid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.update(requestRef, {
      status: decision === 'accept' ? 'accepted' : 'rejected',
      respondedAt: FieldValue.serverTimestamp(),
    });
  });
  return { status: decision === 'accept' ? 'accepted' : 'rejected' };
});

export const removeFollow = callable('removeFollow', async (request) => {
  const followerUid = requireUid(request);
  const input = requireRecord(request.data);
  const followedUid = requireString(input.targetUid, 'targetUid', 128);
  if (followedUid === followerUid) throw new HttpsError('invalid-argument', 'Target account is invalid.');

  await db.doc(`follows/${followerUid}_${followedUid}`).delete();
  await db.doc(`followRequests/${followerUid}_${followedUid}`).delete();
  return { removed: true };
});

export const setSocialConsent = callable('setSocialConsent', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  if (typeof input.enabled !== 'boolean' || typeof input.leaderboardOptIn !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Social and leaderboard consent choices are required.');
  }
  const enabled = input.enabled;
  if (enabled) await assertPremium(uid);

  const userRef = db.doc(`users/${uid}`);
  const profileRef = db.doc(`socialProfiles/${uid}`);
  const userSnapshot = await userRef.get();
  if (!userSnapshot.exists) throw new HttpsError('failed-precondition', 'Complete onboarding first.');
  const userData = userSnapshot.data() ?? {};
  const oldSettings = isRecord(userData.socialSettings) ? userData.socialSettings : {};
  const displayName = requireString(userData.displayName, 'displayName', 80);

  if (!enabled) {
    await db.runTransaction(async (transaction) => {
      transaction.update(userRef, {
        socialSettings: {
          ...oldSettings,
          optedIn: false,
          optedInAt: null,
          leaderboardOptIn: false,
          leaderboardOptInAt: null,
          updatedAt: FieldValue.serverTimestamp(),
        },
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.delete(profileRef);
    });
    return { enabled: false, leaderboardOptIn: false };
  }

  let handle: string;
  try {
    handle = normalizeHandle(input.handle ?? oldSettings.handle);
  } catch {
    throw new HttpsError('invalid-argument', 'Enter a handle containing 3 to 20 letters, numbers, or underscores.');
  }
  const oldHandle =
    typeof oldSettings.normalizedHandle === 'string' ? oldSettings.normalizedHandle : undefined;
  const newHandleRef = db.doc(`socialHandles/${handle}`);
  const oldHandleRef = oldHandle ? db.doc(`socialHandles/${oldHandle}`) : null;
  const newSettings = {
    ...oldSettings,
    optedIn: true,
    optedInAt: oldSettings.optedIn === true ? oldSettings.optedInAt ?? FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
    leaderboardOptIn: input.leaderboardOptIn,
    leaderboardOptInAt: input.leaderboardOptIn
      ? oldSettings.leaderboardOptIn === true
        ? oldSettings.leaderboardOptInAt ?? FieldValue.serverTimestamp()
        : FieldValue.serverTimestamp()
      : null,
    handle: `@${handle}`,
    normalizedHandle: handle,
    updatedAt: FieldValue.serverTimestamp(),
  };

  await db.runTransaction(async (transaction) => {
    const newHandleSnapshot = await transaction.get(newHandleRef);
    if (newHandleSnapshot.exists && newHandleSnapshot.data()?.uid !== uid) {
      throw new HttpsError('already-exists', 'That handle is already in use.');
    }
    if (oldHandleRef && oldHandleRef.path !== newHandleRef.path) {
      const oldHandleSnapshot = await transaction.get(oldHandleRef);
      if (oldHandleSnapshot.data()?.uid === uid) transaction.delete(oldHandleRef);
    }
    transaction.set(newHandleRef, {
      uid,
      claimedAt: newHandleSnapshot.data()?.claimedAt ?? FieldValue.serverTimestamp(),
    });
    transaction.update(userRef, {
      socialSettings: newSettings,
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.set(profileRef, {
      uid,
      displayName,
      handle: `@${handle}`,
      normalizedHandle: handle,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { enabled: true, leaderboardOptIn: input.leaderboardOptIn };
});

export const setSocialSharingPreferences = callable('setSocialSharingPreferences', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  if (
    typeof input.liveActivitySharingEnabled !== 'boolean' ||
    typeof input.placeSharingEnabled !== 'boolean'
  ) {
    throw new HttpsError('invalid-argument', 'Choose both live activity and place sharing preferences.');
  }

  const enabled =
    input.liveActivitySharingEnabled === true || input.placeSharingEnabled === true;
  if (enabled) await assertSocialParticipation(uid);
  const userRef = db.doc(`users/${uid}`);
  const presenceRef = db.doc(`users/${uid}/presence/current`);
  await db.runTransaction(async (transaction) => {
    const [userSnapshot, presenceSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(presenceRef),
    ]);
    if (!userSnapshot.exists) throw new HttpsError('failed-precondition', 'Complete onboarding first.');
    const userData = userSnapshot.data() ?? {};
    const currentSettings = isRecord(userData.socialSettings) ? userData.socialSettings : {};
    if (enabled && currentSettings.optedIn !== true) {
      throw new HttpsError('failed-precondition', 'Opt in to social features to enable sharing.');
    }
    transaction.update(userRef, {
      socialSettings: {
        ...currentSettings,
        liveActivitySharingEnabled: input.liveActivitySharingEnabled,
        placeSharingEnabled: input.placeSharingEnabled,
        updatedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (!input.liveActivitySharingEnabled) transaction.delete(presenceRef);
    else if (!input.placeSharingEnabled && presenceSnapshot.exists) {
      transaction.update(presenceRef, { placeLabel: FieldValue.delete() });
    }
  });
  return {
    liveActivitySharingEnabled: input.liveActivitySharingEnabled,
    placeSharingEnabled: input.placeSharingEnabled,
  };
});

export const searchSocialProfiles = callable('searchSocialProfiles', async (request) => {
  const uid = requireUid(request);
  await assertSocialParticipation(uid);
  const input = requireRecord(request.data);
  const rawQuery = requireString(input.query, 'query', 24).replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{2,20}$/.test(rawQuery)) {
    throw new HttpsError('invalid-argument', 'Search with at least two letters, numbers, or underscores.');
  }
  const limit = pageSize(input.pageSize, MAX_SEARCH_PAGE_SIZE, 20);
  const cursor = optionalCursor(input.cursor);
  const profilesQuery = db
    .collection('socialProfiles')
    .where('normalizedHandle', '>=', rawQuery)
    .where('normalizedHandle', '<=', `${rawQuery}\uf8ff`)
    .orderBy('normalizedHandle')
    .limit(limit + 1);
  const query = cursor ? profilesQuery.startAfter(cursor) : profilesQuery;
  const snapshot = await query.get();
  const page = snapshot.docs.slice(0, limit);
  const activeProfiles = await Promise.all(
    page.map(async (profile) => {
      const profileData = profile.data();
      if (profileData.uid === uid) return null;
      const [account, settings] = await Promise.all([
        getUserRecord(String(profileData.uid)).catch(() => null),
        socialSettings(String(profileData.uid)),
      ]);
      if (
        !account ||
        !Array.isArray(account.customClaims?.revenueCatEntitlements) ||
        !account.customClaims.revenueCatEntitlements.includes(PREMIUM_ENTITLEMENT) ||
        settings.optedIn !== true
      ) {
        return null;
      }
      return {
        uid: String(profileData.uid),
        displayName: String(profileData.displayName),
        handle: String(profileData.handle),
      };
    }),
  );
  const profiles = activeProfiles.filter((profile) => profile !== null);
  const nextCursor = snapshot.docs.length > limit ? page.at(-1)?.get('normalizedHandle') : undefined;
  return { profiles, ...(nextCursor ? { nextCursor } : {}) };
});

export const getFeedPage = callable('getFeedPage', async (request) => {
  const uid = requireUid(request);
  await assertSocialParticipation(uid);
  const input = requireRecord(request.data);
  if (input.scope !== 'following' && input.scope !== 'everyone') {
    throw new HttpsError('invalid-argument', 'Choose a feed scope.');
  }
  const limit = pageSize(input.pageSize, MAX_FEED_PAGE_SIZE, 20);
  const cursor = parseFeedCursor(optionalCursor(input.cursor));
  const follows = await db.collection('follows').where('followerUid', '==', uid).get();
  const followedUids = [...new Set(follows.docs.map((edge) => String(edge.get('followedUid'))))];
  if (followedUids.length === 0) return { items: [], nextCursor: null };
  if (followedUids.length > 1000) {
    throw new HttpsError('resource-exhausted', 'Your follow list is too large to load in one feed request.');
  }

  const cursorTimestamp = cursor ? Timestamp.fromMillis(cursor.sharedAtMs) : null;
  const chunks = chunk(followedUids, 30);
  const snapshots = await Promise.all(
    chunks.map((uids) => {
      let query = db
        .collection('workoutShares')
        .where('authorUid', 'in', uids)
        .orderBy('sharedAt', 'desc')
        .orderBy(FieldPath.documentId(), 'desc');
      if (cursorTimestamp && cursor) query = query.startAfter(cursorTimestamp, cursor.shareId);
      return query.limit(limit + 1).get();
    }),
  );

  const candidates = snapshots
    .flatMap((snapshot) => snapshot.docs)
    .sort((a, b) => {
      const timeDifference =
        (b.get('sharedAt') as Timestamp).toMillis() - (a.get('sharedAt') as Timestamp).toMillis();
      return timeDifference || b.id.localeCompare(a.id);
    });
  const activeAuthorIds = await activeSocialAuthorIds(
    [...new Set(candidates.map((candidate) => String(candidate.get('authorUid'))))],
  );
  const eligible = candidates.filter((candidate) => activeAuthorIds.has(String(candidate.get('authorUid'))));
  const page = eligible.slice(0, limit);
  const profiles = await Promise.all(
    [...new Set(page.map((item) => String(item.get('authorUid'))))].map(async (authorUid) => {
      const snapshot = await db.doc(`socialProfiles/${authorUid}`).get();
      return [authorUid, snapshot.data()] as const;
    }),
  );
  const profileMap = new Map(profiles);
  const items = page.flatMap((item) => {
    const data = item.data();
    const sharedAt = data.sharedAt as Timestamp;
    const author = profileCard(String(data.authorUid), profileMap.get(String(data.authorUid)));
    if (!author) return [];
    return [{
      ...data,
      id: item.id,
      sharedAt: sharedAt.toDate().toISOString(),
      author,
    }];
  });
  const hasMore = eligible.length > limit || snapshots.some((snapshot) => snapshot.docs.length > limit);
  const last = page.at(-1);
  const lastScanned = candidates.at(-1);
  const cursorDocument = last ?? (hasMore ? lastScanned : undefined);
  const nextCursor =
    hasMore && cursorDocument
      ? encodeFeedCursor((cursorDocument.get('sharedAt') as Timestamp).toMillis(), cursorDocument.id)
      : null;
  return { items, nextCursor };
});

export const shareWorkout = callable('shareWorkout', async (request) => {
  const uid = requireUid(request);
  await assertSocialParticipation(uid);
  const input = requireRecord(request.data);
  const workoutId = requireString(input.workoutId, 'workoutId', 200);
  if (
    !Array.isArray(input.selectedFields) ||
    input.selectedFields.length === 0 ||
    input.selectedFields.some((field) => !isWorkoutShareField(field)) ||
    new Set(input.selectedFields).size !== input.selectedFields.length
  ) {
    throw new HttpsError('invalid-argument', 'Select one or more valid workout fields to share.');
  }
  const selectedFields = input.selectedFields.filter(
    (field): field is string => typeof field === 'string',
  );
  if (
    selectedFields.some(
      (field) => field === 'prMarkers' || field === 'prCount' || field === 'streak',
    )
  ) {
    throw new HttpsError('failed-precondition', 'Progression sharing is not available until its rules are defined.');
  }
  const settings = await socialSettings(uid);
  if (selectedFields.includes('placeLabel') && settings.placeSharingEnabled !== true) {
    throw new HttpsError('failed-precondition', 'Enable place sharing before sharing a place label.');
  }
  const workoutRef = db.doc(`users/${uid}/workouts/${workoutId}`);
  const workoutSnapshot = await workoutRef.get();
  const workout = workoutSnapshot.data();
  if (!workoutSnapshot.exists || workout?.ownerUid !== uid) {
    throw new HttpsError('not-found', 'Workout was not found.');
  }
  if (workout.status !== 'completed') {
    throw new HttpsError('failed-precondition', 'Only completed workouts can be shared.');
  }

  const sharedAt = Timestamp.now();
  const selectedData: Record<string, unknown> = {};
  const selectedSet = new Set(selectedFields);
  if (selectedSet.has('title')) {
    selectedData.title = requireString(input.title ?? workout.routineNameSnapshot, 'title', 120);
  }
  if (selectedSet.has('session')) selectedData.session = String(workout.sessionNameSnapshot ?? '');
  if (selectedSet.has('caption')) {
    if (typeof input.caption !== 'string' || input.caption.length > 500) {
      throw new HttpsError('invalid-argument', 'Caption must be 500 characters or fewer.');
    }
    selectedData.caption = input.caption.trim();
  }
  if (selectedSet.has('duration')) {
    selectedData.durationSeconds =
      typeof workout.durationMs === 'number' ? Math.max(0, Math.round(workout.durationMs / 1000)) : null;
  }
  if (selectedSet.has('placeLabel')) {
    selectedData.placeLabel = requireString(input.placeLabel, 'placeLabel', 80);
  }

  const needsSets =
    selectedSet.has('volume') ||
    selectedSet.has('setCount') ||
    selectedSet.has('exerciseNames') ||
    selectedSet.has('exerciseDetails');
  if (needsSets) {
    const setSnapshot = await workoutRef.collection('sets').get();
    const sets = setSnapshot.docs
      .map((document) => document.data())
      .filter((set) => !set.deletedAt);
    if (selectedSet.has('setCount')) selectedData.setCount = sets.length;
    if (selectedSet.has('volume')) {
      selectedData.volumeKg = sets.reduce((total, set) => {
        if (typeof set.weight !== 'number' || typeof set.reps !== 'number') return total;
        const weightKg = set.weightUnit === 'lb' ? set.weight * 0.45359237 : set.weight;
        return total + weightKg * set.reps;
      }, 0);
    }
    if (selectedSet.has('exerciseNames')) {
      selectedData.exerciseNames = [...new Set(sets.map((set) => String(set.exerciseNameSnapshot ?? '')))].filter(
        Boolean,
      );
    }
    if (selectedSet.has('exerciseDetails')) {
      selectedData.exerciseSummaries = sets.map((set) => ({
        exerciseName: String(set.exerciseNameSnapshot ?? ''),
        setNumber: Number(set.setNumber ?? 0),
        ...(typeof set.weight === 'number' ? { weight: set.weight } : {}),
        ...(typeof set.weightUnit === 'string' ? { weightUnit: set.weightUnit } : {}),
        ...(typeof set.reps === 'number' ? { reps: set.reps } : {}),
        ...(typeof set.durationSeconds === 'number' ? { durationSeconds: set.durationSeconds } : {}),
      }));
    }
  }
  if (selectedSet.has('muscleSplit')) {
    const exercisePlan = Array.isArray(workout.exercisePlanSnapshot) ? workout.exercisePlanSnapshot : [];
    selectedData.muscleSplit = [
      ...new Set(
        exercisePlan.flatMap((exercise) =>
          isRecord(exercise) && Array.isArray(exercise.muscleGroups)
            ? exercise.muscleGroups.filter((group): group is string => typeof group === 'string')
            : [],
        ),
      ),
    ];
  }
  if (selectedSet.has('sharedTime')) selectedData.sharedTime = sharedAt.toDate().toISOString();

  const shareId = `${uid}${SHARE_ID_DELIMITER}${workoutId}`;
  await db.doc(`workoutShares/${shareId}`).set({
    id: shareId,
    authorUid: uid,
    workoutId,
    sharedAt,
    visibility: 'acceptedFollowers',
    selectedFields,
    selectedData,
  });
  return { shareId, sharedAt: sharedAt.toDate().toISOString() };
});

export const unshareWorkout = callable('unshareWorkout', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  const shareId = requireString(input.shareId, 'shareId', 300);
  const shareRef = db.doc(`workoutShares/${shareId}`);
  const share = await shareRef.get();
  if (!share.exists || share.get('authorUid') !== uid) {
    throw new HttpsError('not-found', 'Shared workout was not found.');
  }
  const kudos = await shareRef.collection('kudos').get();
  const batch = db.batch();
  for (const reaction of kudos.docs) batch.delete(reaction.ref);
  batch.delete(shareRef);
  await batch.commit();
  return { removed: true };
});

export const setWorkoutKudos = callable('setWorkoutKudos', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  const shareId = requireString(input.shareId, 'shareId', 300);
  if (typeof input.given !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Choose whether to give kudos.');
  }
  const shareRef = db.doc(`workoutShares/${shareId}`);
  const share = await shareRef.get();
  if (!share.exists) throw new HttpsError('not-found', 'Shared workout was not found.');
  const authorUid = String(share.get('authorUid'));
  if (input.given) {
    await assertSocialParticipation(uid);
    await assertSocialParticipation(authorUid);
    if (!(await hasAcceptedFollow(uid, authorUid))) {
      throw new HttpsError('permission-denied', 'Only accepted followers can react to this workout.');
    }
  }
  const reactionRef = shareRef.collection('kudos').doc(uid);
  if (input.given) {
    await reactionRef.set({ uid, createdAt: FieldValue.serverTimestamp() });
  } else {
    await reactionRef.delete();
  }
  const count = await shareRef.collection('kudos').count().get();
  return { given: input.given, kudosCount: count.data().count };
});

export const setLiveActivity = callable('setLiveActivity', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  if (typeof input.active !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Choose whether live activity is on.');
  }
  const presenceRef = db.doc(`users/${uid}/presence/current`);
  if (!input.active) {
    await presenceRef.delete();
    return { active: false };
  }
  const settings = await assertSocialParticipation(uid);
  if (settings.liveActivitySharingEnabled !== true) {
    throw new HttpsError('failed-precondition', 'Enable live activity sharing before going live.');
  }
  if (typeof input.activityLabel !== 'string' || input.activityLabel.trim().length > 80) {
    throw new HttpsError('invalid-argument', 'Activity label must be 80 characters or fewer.');
  }
  const presence: Record<string, unknown> = {
    activityLabel: input.activityLabel.trim(),
    startedAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + PRESENCE_TTL_MS),
  };
  if (input.placeLabel !== undefined) {
    if (settings.placeSharingEnabled !== true) {
      throw new HttpsError('failed-precondition', 'Enable place sharing before adding a place label.');
    }
    presence.placeLabel = requireString(input.placeLabel, 'placeLabel', 80);
  }
  await presenceRef.set(presence);
  return { active: true, expiresAt: (presence.expiresAt as Timestamp).toDate().toISOString() };
});

export const getFollowedPresence = callable('getFollowedPresence', async (request) => {
  const uid = requireUid(request);
  await assertSocialParticipation(uid);
  const input = requireRecord(request.data);
  if (
    !Array.isArray(input.targetUids) ||
    input.targetUids.length > 50 ||
    input.targetUids.some((target) => typeof target !== 'string')
  ) {
    throw new HttpsError('invalid-argument', 'Provide up to 50 followed account IDs.');
  }
  const targetUids = [...new Set(input.targetUids.filter((target): target is string => typeof target === 'string'))];
  const allowedTargets = await Promise.all(
    targetUids.map(async (targetUid) => ({
      targetUid,
      allowed: targetUid !== uid && (await hasAcceptedFollow(uid, targetUid)),
    })),
  );
  const authorized = allowedTargets.filter((entry) => entry.allowed).map((entry) => entry.targetUid);
  const presences = await Promise.all(
    authorized.map(async (targetUid) => {
      const [target, settings, snapshot] = await Promise.all([
        getUserRecord(targetUid).catch(() => null),
        socialSettings(targetUid),
        db.doc(`users/${targetUid}/presence/current`).get(),
      ]);
      if (
        !target ||
        !Array.isArray(target.customClaims?.revenueCatEntitlements) ||
        !target.customClaims.revenueCatEntitlements.includes(PREMIUM_ENTITLEMENT) ||
        settings.optedIn !== true ||
        settings.liveActivitySharingEnabled !== true ||
        !snapshot.exists
      ) {
        return null;
      }
      const data = snapshot.data() ?? {};
      const expiresAt = data.expiresAt;
      if (!(expiresAt instanceof Timestamp) || expiresAt.toMillis() <= Date.now()) return null;
      return {
        uid: targetUid,
        activityLabel: String(data.activityLabel ?? ''),
        ...(settings.placeSharingEnabled === true && typeof data.placeLabel === 'string'
          ? { placeLabel: data.placeLabel }
          : {}),
        expiresAt: expiresAt.toDate().toISOString(),
      };
    }),
  );
  return { items: presences.filter((presence) => presence !== null) };
});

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

  const deletionId = crypto.randomUUID();
  const userRef = db.doc(`users/${uid}`);
  await db.runTransaction(async (transaction) => {
    const userSnapshot = await transaction.get(userRef);
    transaction.delete(db.doc(`socialProfiles/${uid}`));
    if (userSnapshot.exists) {
      transaction.set(
        userRef,
        { socialSettings: { optedIn: false, leaderboardOptIn: false, updatedAt: FieldValue.serverTimestamp() } },
        { merge: true },
      );
    }
  });

  const [
    shares,
    outgoingFollows,
    incomingFollows,
    outgoingRequests,
    incomingRequests,
    handles,
    kudos,
  ] =
    await Promise.all([
      db.collection('workoutShares').where('authorUid', '==', uid).get(),
      db.collection('follows').where('followerUid', '==', uid).get(),
      db.collection('follows').where('followedUid', '==', uid).get(),
      db.collection('followRequests').where('requesterUid', '==', uid).get(),
      db.collection('followRequests').where('targetUid', '==', uid).get(),
      db.collection('socialHandles').where('uid', '==', uid).get(),
      db.collectionGroup('kudos').where('uid', '==', uid).get(),
    ]);

  await Promise.all(shares.docs.map((share) => db.recursiveDelete(share.ref)));
  const deletions = new Map<string, FirebaseFirestore.DocumentReference>();
  for (const document of [
    ...outgoingFollows.docs,
    ...incomingFollows.docs,
    ...outgoingRequests.docs,
    ...incomingRequests.docs,
    ...handles.docs,
    ...kudos.docs,
  ]) {
    deletions.set(document.ref.path, document.ref);
  }
  for (const document of deletions.values()) await document.delete();
  if ((await userRef.get()).exists) await db.recursiveDelete(userRef);
  await auth.deleteUser(uid);
  return { status: 'accepted', deletionId };
});

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

async function activeSocialAuthorIds(uids: string[]): Promise<Set<string>> {
  const active = new Set<string>();
  const chunks = chunk(uids, 100);
  for (const group of chunks) {
    const [users, profiles, accounts] = await Promise.all([
      Promise.all(group.map((uid) => getUserRecord(uid).catch(() => null))),
      db.getAll(...group.map((uid) => db.doc(`socialProfiles/${uid}`))),
      db.getAll(...group.map((uid) => db.doc(`users/${uid}`))),
    ]);
    group.forEach((uid, index) => {
      const user = users[index];
      const settings = accounts[index].data()?.socialSettings;
      if (
        user &&
        Array.isArray(user.customClaims?.revenueCatEntitlements) &&
        user.customClaims.revenueCatEntitlements.includes(PREMIUM_ENTITLEMENT) &&
        isRecord(settings) &&
        settings.optedIn === true &&
        profiles[index].exists
      ) {
        active.add(uid);
      }
    });
  }
  return active;
}

function profileCard(uid: string, profile: FirebaseFirestore.DocumentData | undefined) {
  return profile
    ? {
        uid,
        displayName: String(profile.displayName),
        handle: String(profile.handle),
      }
    : null;
}
