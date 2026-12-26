import { spendRequestBudget } from './requestBudget';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { isRecord } from '../../shared/contracts';
import {
  displayNameProblem,
  HANDLE_FORMAT_MESSAGE,
  HANDLE_TAKEN_MESSAGE,
  normalizeDisplayName,
  parseHandle,
  photoProblem,
  type WeightUnit,
} from '../../shared/profile';
import { handleProblem } from '../../shared/moderation';
import { screenProfilePhoto } from './imageSafety';

const FUNCTIONS_REGION = 'us-east4';
/** How many of a member's posts and lobby parties a rename reaches. Older ones keep the old name. */
const RENAME_POSTS_LIMIT = 200;
const RENAME_PARTIES_LIMIT = 30;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

/**
 * Edits the signed-in member's profile: display name, weight unit, photo and username. Any of
 * them may be left out. Writes users/{uid} (displayName, weightUnit, handle) and profiles/{uid}
 * (displayName, nameLower, photo, handle), claims the username in handles/{handle} = { uid,
 * createdAt } (releasing the old one) in the same transaction, then best-effort renames them on
 * their recent posts, their lobby parties and their "training now" presence.
 *
 * Input: { displayName?: string, weightUnit?: 'kg' | 'lb', photo?: string | null, handle?: string | null }
 * Returns: { displayName, weightUnit, photo: string | null, handle: string | null, renamed: number }
 * Errors: invalid-argument (bad input), already-exists ("That username is taken."),
 * failed-precondition (onboarding unfinished or the account is being deleted).
 */
export const updateProfile = onCall({ region: FUNCTIONS_REGION, timeoutSeconds: 60 }, async (request) => {
  try {
    const uid = request.auth?.uid;
    if (uid) await spendRequestBudget(db, 'profile-update', { uid }, 30);
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
    if (!isRecord(request.data)) invalid('Request data is invalid.');
    const input = request.data;
    const unknown = Object.keys(input).filter((key) => !['displayName', 'weightUnit', 'photo', 'handle'].includes(key));
    if (unknown.length > 0) invalid('Request data is invalid.');

    let displayName: string | undefined;
    if ('displayName' in input) {
      if (typeof input.displayName !== 'string') invalid('Enter a name.');
      displayName = normalizeDisplayName(input.displayName);
      const problem = displayNameProblem(displayName);
      if (problem) invalid(problem);
    }
    let weightUnit: WeightUnit | undefined;
    if ('weightUnit' in input) {
      if (input.weightUnit !== 'kg' && input.weightUnit !== 'lb') invalid('Choose kilograms or pounds.');
      weightUnit = input.weightUnit;
    }
    let photo: string | null | undefined;
    if ('photo' in input) {
      if (input.photo !== null && typeof input.photo !== 'string') invalid('The photo could not be read.');
      if (typeof input.photo === 'string') {
        const problem = photoProblem(input.photo);
        if (problem) invalid(problem);
      }
      photo = input.photo;
    }
    let handle: string | null | undefined;
    if ('handle' in input) {
      if (input.handle === null) handle = null;
      else {
        const parsed = parseHandle(input.handle);
        if (!parsed) invalid(HANDLE_FORMAT_MESSAGE);
        const blocked = handleProblem(parsed);
        if (blocked) invalid(blocked);
        handle = parsed;
      }
    }
    if (displayName === undefined && weightUnit === undefined && photo === undefined && handle === undefined) {
      invalid('Nothing to update.');
    }

    // A new photo is checked with SafeSearch before anything is written.
    if (typeof photo === 'string') await screenProfilePhoto(uid, photo);

    const userRef = db.doc(`users/${uid}`);
    const profileRef = db.doc(`profiles/${uid}`);
    const deletionRef = db.doc(`deletingAccounts/${uid}`);
    const now = FieldValue.serverTimestamp();

    const result = await db.runTransaction(async (transaction) => {
      const [user, profile, deletion] = await transaction.getAll(userRef, profileRef, deletionRef);
      if (deletion.exists) throw new HttpsError('failed-precondition', 'This account is being deleted.');
      const onboarding = user.get('onboarding');
      if (!isRecord(onboarding) || onboarding.status !== 'complete') {
        throw new HttpsError('failed-precondition', 'Finish setting up your account first.');
      }
      const previousName = String(user.get('displayName') ?? '');
      const storedHandle = profile.get('handle');
      const previousHandle = typeof storedHandle === 'string' && storedHandle ? storedHandle : null;
      const handleChanged = handle !== undefined && handle !== previousHandle;
      // All reads come before the writes: the wanted username, and the old one being released.
      const [wanted, old] = await Promise.all([
        handleChanged && handle ? transaction.get(db.doc(`handles/${handle}`)) : null,
        handleChanged && previousHandle ? transaction.get(db.doc(`handles/${previousHandle}`)) : null,
      ]);
      if (wanted?.exists && wanted.get('uid') !== uid) {
        throw new HttpsError('already-exists', HANDLE_TAKEN_MESSAGE);
      }
      if (handleChanged) {
        if (old?.exists && old.get('uid') === uid) transaction.delete(old.ref);
        if (handle && !wanted?.exists) transaction.create(db.doc(`handles/${handle}`), { uid, createdAt: now });
      }
      const renamed = displayName !== undefined && displayName !== previousName;

      transaction.update(userRef, {
        ...(displayName !== undefined ? { displayName } : {}),
        ...(weightUnit !== undefined ? { weightUnit } : {}),
        ...(handleChanged ? { handle: handle ?? FieldValue.delete() } : {}),
        updatedAt: now,
      });
      if (displayName !== undefined || photo !== undefined || handleChanged || !profile.exists) {
        const name = displayName ?? previousName;
        transaction.set(
          profileRef,
          {
            uid,
            displayName: name,
            nameLower: name.toLowerCase(),
            ...(photo === undefined ? {} : { photo: photo ?? FieldValue.delete() }),
            ...(handleChanged ? { handle: handle ?? FieldValue.delete() } : {}),
            ...(profile.exists ? {} : { socialEnabled: true, createdAt: now }),
            updatedAt: now,
          },
          { merge: true },
        );
      }
      const storedUnit = user.get('weightUnit');
      return {
        renamed,
        displayName: displayName ?? previousName,
        weightUnit: (weightUnit ?? (storedUnit === 'lb' ? 'lb' : 'kg')) as WeightUnit,
        photo: photo === undefined ? (typeof profile.get('photo') === 'string' ? profile.get('photo') as string : null) : photo,
        handle: handle === undefined ? previousHandle : handle,
      };
    });

    let renamedDocs = 0;
    if (result.renamed) {
      try {
        renamedDocs = await renameEverywhere(uid, result.displayName);
      } catch (error) {
        // The profile itself is saved; older copies of the name catch up on the next rename.
        console.warn('updateProfile: could not rename denormalized copies', error);
      }
    }
    return {
      displayName: result.displayName,
      weightUnit: result.weightUnit,
      photo: result.photo,
      handle: result.handle,
      renamed: renamedDocs,
    };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Callable updateProfile failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});

/** The member's name on their newest posts, their lobby parties and their presence. */
async function renameEverywhere(uid: string, name: string) {
  const [posts, parties, presence] = await Promise.all([
    db.collection('posts').where('ownerUid', '==', uid).limit(RENAME_POSTS_LIMIT).get(),
    db.collection('parties').where('memberUids', 'array-contains', uid).limit(RENAME_PARTIES_LIMIT).get(),
    db.doc(`presence/${uid}`).get(),
  ]);
  const writer = db.bulkWriter();
  let count = 0;
  const failed = (error: unknown) => console.warn('updateProfile: rename write failed', error);
  for (const post of posts.docs) {
    if (post.get('ownerName') === name) continue;
    writer.update(post.ref, { ownerName: name }).catch(failed);
    count += 1;
  }
  for (const party of parties.docs) {
    // Live and ended parties keep the names they started with.
    if (party.get('status') !== 'lobby') continue;
    writer.update(party.ref, { [`names.${uid}`]: name }).catch(failed);
    writer.update(party.ref.collection('members').doc(uid), { name }).catch(failed);
    count += 1;
  }
  if (presence.exists) {
    writer.update(presence.ref, { name }).catch(failed);
    count += 1;
  }
  await writer.close();
  return count;
}

/**
 * Whether a username is free, for the onboarding username step. That step comes before the
 * account exists, so it can't read handles/{handle} itself (members only). Advisory:
 * completeOnboarding and updateProfile make the final call in a transaction. Only the status
 * is returned, never who holds it.
 *
 * Input: { handle: string } (with or without @, any case)
 * Returns: { status: 'invalid' | 'available' | 'taken' | 'yours' }
 */
export const checkHandleAvailability = onCall({ region: FUNCTIONS_REGION }, async (request) => {
  try {
    const handle = parseHandle(isRecord(request.data) ? request.data.handle : undefined);
    if (!handle || handleProblem(handle)) return { status: 'invalid' };
    await spendRequestBudget(db, 'handle-check', request.auth ? { uid: request.auth.uid } : { ip: request.rawRequest.ip ?? 'unknown' }, 45);
    const claimed = await db.doc(`handles/${handle}`).get();
    if (!claimed.exists) return { status: 'available' };
    return { status: claimed.get('uid') === request.auth?.uid ? 'yours' : 'taken' };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Callable checkHandleAvailability failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});
