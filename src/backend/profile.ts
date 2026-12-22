// Editing your own profile (name, photo, weight unit) and reading members' public profile
// cards: photos for avatars and follower / following counts.
//
// Writes go through the `updateProfile` Cloud Function (functions/src/profile.ts); clients can't
// write displayName, nameLower or photo themselves (see firestore.rules).

import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { parseHandle, type ProfileUpdate, type WeightUnit } from '../../shared/profile';
import { getFirebaseServices } from './firebase';

export { BLOCKED_HANDLE_MESSAGE, handleProblem } from '../../shared/moderation';

export {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  displayNameProblem,
  HANDLE_FORMAT_MESSAGE,
  HANDLE_MAX,
  HANDLE_MIN,
  HANDLE_TAKEN_MESSAGE,
  normalizeDisplayName,
  parseHandle,
  PHOTO_MAX_BASE64,
  PHOTO_PREFIX,
  photoProblem,
  type ProfileUpdate,
  type WeightUnit,
} from '../../shared/profile';

export type UpdateProfileResult = {
  displayName: string;
  weightUnit: WeightUnit;
  photo: string | null;
  /** The username, lowercase without @, or null when they haven't picked one. */
  handle: string | null;
  /** How many posts, lobby parties and presence docs picked up a new name. */
  renamed: number;
};

/**
 * Saves profile changes through the `updateProfile` callable. Leave a field out to keep it;
 * `photo: null` removes the photo. The photo cache is updated, so avatars change right away.
 */
export async function updateProfile(update: ProfileUpdate): Promise<UpdateProfileResult> {
  const { auth, functions } = getFirebaseServices();
  const uid = auth.currentUser?.uid;
  const response = await httpsCallable<ProfileUpdate, UpdateProfileResult>(functions, 'updateProfile')(update);
  if (uid && 'photo' in update) primeMemberPhoto(uid, response.data.photo);
  return response.data;
}

export type HandleStatus = 'invalid' | 'available' | 'taken' | 'yours';

/**
 * Whether a username can be claimed, from handles/{handle} (readable by members). Advisory:
 * updateProfile makes the final call in a transaction.
 */
export async function checkHandle(value: string, myUid: string): Promise<HandleStatus> {
  const handle = parseHandle(value);
  if (!handle) return 'invalid';
  const snapshot = await getDoc(doc(getFirebaseServices().db, 'handles', handle));
  if (!snapshot.exists()) return 'available';
  return snapshot.data()?.uid === myUid ? 'yours' : 'taken';
}

/**
 * The same check for the onboarding username step, which runs before the account exists (or
 * before it's a member), so it asks the `checkHandleAvailability` callable instead of reading
 * handles/{handle}. Advisory too: completeOnboarding makes the final call.
 */
export async function checkHandleForSignup(value: string): Promise<HandleStatus> {
  if (!parseHandle(value)) return 'invalid';
  const response = await httpsCallable<{ handle: string }, { status: HandleStatus }>(
    getFirebaseServices().functions,
    'checkHandleAvailability',
  )({ handle: value });
  const { status } = response.data;
  return status === 'available' || status === 'taken' || status === 'yours' ? status : 'invalid';
}

// --- Member photos ---------------------------------------------------------------------------

/** uid → photo data URI, or null for no photo. Absent until loaded. */
const photos = new Map<string, string | null>();
const loading = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function readPhoto(data: Record<string, unknown> | undefined) {
  const photo = data?.photo;
  return typeof photo === 'string' && photo.startsWith('data:image/') ? photo : null;
}

/** Stores a photo you already have (from a profile snapshot or a save), so no read is needed. */
export function primeMemberPhoto(uid: string, photo: string | null) {
  if (photos.get(uid) === photo) return;
  photos.set(uid, photo);
  emit();
}

/** Loads a member's photo once; concurrent calls share one read. Null when there is none. */
export function loadMemberPhoto(uid: string): Promise<string | null> {
  if (photos.has(uid)) return Promise.resolve(photos.get(uid) ?? null);
  const pending = loading.get(uid);
  if (pending) return pending;
  const task = getDoc(doc(getFirebaseServices().db, 'profiles', uid))
    .then((snapshot) => readPhoto(snapshot.data()))
    // Unreadable (signed out, not a member yet) or offline: show initials, try again later.
    .catch(() => null)
    .then((photo) => {
      loading.delete(uid);
      primeMemberPhoto(uid, photo);
      return photo;
    });
  loading.set(uid, task);
  return task;
}

/** Forgets cached photos, e.g. on sign out. */
export function clearMemberPhotos() {
  photos.clear();
  emit();
}

function subscribePhotos(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * A member's profile photo as a data URI: undefined while loading, null when they have none.
 * Cached in memory for the session and shared across every avatar showing the same member.
 */
export function useMemberPhoto(uid: string | null | undefined): string | null | undefined {
  const photo = useSyncExternalStore(
    subscribePhotos,
    () => (uid ? photos.get(uid) : null),
    () => undefined,
  );
  useEffect(() => {
    if (uid && !photos.has(uid)) void loadMemberPhoto(uid);
  }, [uid]);
  return uid ? photo : null;
}

// --- Follower and following counts -------------------------------------------------------------

export type FollowCounts = { followers: number; following: number };

function count(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * profiles/{uid} kept live: its follower and following counts (absent counts are 0). The photo
 * cache is refreshed from the same snapshot.
 */
export function subscribeFollowCounts(
  uid: string,
  onChange: (counts: FollowCounts) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(getFirebaseServices().db, 'profiles', uid),
    (snapshot) => {
      const data = snapshot.data();
      primeMemberPhoto(uid, readPhoto(data));
      onChange({ followers: count(data?.followerCount), following: count(data?.followingCount) });
    },
    onError,
  );
}

/** A member's follower and following counts, live. Null until the first snapshot. */
export function useFollowCounts(uid: string | null | undefined): FollowCounts | null {
  const [state, setState] = useState<{ uid: string; counts: FollowCounts } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeFollowCounts(
      uid,
      (counts) => setState({ uid, counts }),
      (error) => console.warn('Could not load follow counts', error),
    );
  }, [uid]);
  return uid && state?.uid === uid ? state.counts : null;
}
