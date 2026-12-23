// Editing your own profile (name, photo, weight unit) and reading members' public profile
// cards: photos for avatars and follower / following counts.
//
// Writes go through the `updateProfile` Cloud Function (functions/src/profile.ts); clients can't
// write displayName, nameLower or photo themselves (see firestore.rules).

import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { parseHandle, type ProfileUpdate, type WeightUnit } from '../../shared/profile';
import { getFirebaseServices } from './firebase';
import {
  clearMembers,
  endMemberLive,
  getMember,
  markMemberFailed,
  type MemberEntry,
  memberGeneration,
  primeMember,
  primeMemberDoc,
  subscribeMember,
} from './memberCache';
import { readProfile } from './profileRead';

export { memberGeneration, primeMember } from './memberCache';
export type { MemberEntry } from './memberCache';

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

// --- Members' public profiles ----------------------------------------------------------------
//
// Everything below reads the one member cache (src/backend/memberCache.ts): photos, usernames,
// counts and levels all come from the same entry, so a profile draws in one go.

/**
 * Stores a whole profile document you just read, so no other read is needed. A one-off read
 * (the default) doesn't replace what a live listener keeps; pass `since: memberGeneration()`
 * from before the read so one that lands after a sign out is dropped.
 */
export function primeMemberSnapshot(
  uid: string,
  data: Record<string, unknown> | undefined,
  options: { live?: boolean; since?: number } = {},
) {
  primeMemberDoc(uid, data ? readProfile(uid, data) : null, data, options);
}

/** Stores a photo you already have (from a profile snapshot or a save), so no read is needed. */
export function primeMemberPhoto(uid: string, photo: string | null) {
  primeMember(uid, { photo });
}

const loading = new Map<string, Promise<string | null>>();

/**
 * Loads a member's profile once (it fills the whole cache entry, not just the photo);
 * concurrent calls share one read. Resolves to the photo, null when there is none.
 */
export function loadMemberPhoto(uid: string): Promise<string | null> {
  const cached = getMember(uid)?.photo;
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = loading.get(uid);
  if (pending) return pending;
  const since = memberGeneration();
  const task = getDoc(doc(getFirebaseServices().db, 'profiles', uid))
    .then((snapshot) => {
      primeMemberSnapshot(uid, snapshot.exists() ? snapshot.data() : undefined, { since });
      return getMember(uid)?.photo ?? null;
    })
    // Unreadable (signed out, not a member yet) or offline: show initials, try again later.
    .catch(() => {
      primeMember(uid, { photo: null }, { fill: true, since });
      return null;
    })
    .finally(() => {
      if (loading.get(uid) === task) loading.delete(uid);
    });
  loading.set(uid, task);
  return task;
}

/** Forgets every cached member (photos, names, counts), e.g. on sign out. */
export function clearMemberPhotos() {
  // Reads in flight are dropped too (clearMembers bumps the generation they were sent in).
  loading.clear();
  clearMembers();
}

// One live listener per member however many hooks show them; closed when the last one unmounts.
// Firestore ends a listener that errors, so it's opened again after a short, growing wait while
// anything still shows that member.
type Watcher = { count: number; stop: () => void; retry: ReturnType<typeof setTimeout> | null; failures: number };
const watchers = new Map<string, Watcher>();
const RETRY_BASE_MS = 2_000;
const RETRY_MAX_MS = 30_000;

function listen(uid: string, watcher: Watcher) {
  watcher.stop = onSnapshot(
    doc(getFirebaseServices().db, 'profiles', uid),
    (snapshot) => {
      watcher.failures = 0;
      primeMemberSnapshot(uid, snapshot.exists() ? snapshot.data() : undefined, { live: true });
    },
    (error) => {
      console.warn('Could not load the profile', error);
      endMemberLive(uid);
      markMemberFailed(uid);
      watcher.stop = () => {};
      if (watchers.get(uid) !== watcher) return;
      const wait = Math.min(RETRY_BASE_MS * 2 ** watcher.failures, RETRY_MAX_MS);
      watcher.failures += 1;
      watcher.retry = setTimeout(() => {
        watcher.retry = null;
        if (watchers.get(uid) === watcher) listen(uid, watcher);
      }, wait);
    },
  );
}

/** Keeps a member's cache entry live from profiles/{uid}. Returns the release. */
export function watchMember(uid: string) {
  let watcher = watchers.get(uid);
  if (watcher) {
    watcher.count += 1;
  } else {
    watcher = { count: 1, stop: () => {}, retry: null, failures: 0 };
    watchers.set(uid, watcher);
    listen(uid, watcher);
  }
  const held = watcher;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.count -= 1;
    if (held.count > 0 || watchers.get(uid) !== held) return;
    watchers.delete(uid);
    if (held.retry) clearTimeout(held.retry);
    held.retry = null;
    held.stop();
    endMemberLive(uid);
  };
}

/**
 * What's known about a member, from the shared cache: undefined until anything is. While
 * `live`, the entry is kept up to date from profiles/{uid} (one listener shared by every hook).
 */
export function useMemberProfile(
  uid: string | null | undefined,
  live = true,
): MemberEntry | undefined {
  const subscribe = useCallback(
    (listener: () => void) => (uid ? subscribeMember(uid, listener) : () => {}),
    [uid],
  );
  const entry = useSyncExternalStore(
    subscribe,
    () => (uid ? getMember(uid) : undefined),
    () => undefined,
  );
  useEffect(() => {
    if (!uid || !live) return;
    return watchMember(uid);
  }, [uid, live]);
  return uid ? entry : undefined;
}

/**
 * A member's profile photo as a data URI: undefined while loading, null when they have none.
 * Cached in memory for the session and shared across every avatar showing the same member.
 */
export function useMemberPhoto(uid: string | null | undefined): string | null | undefined {
  const subscribe = useCallback(
    (listener: () => void) => (uid ? subscribeMember(uid, listener) : () => {}),
    [uid],
  );
  const photo = useSyncExternalStore(
    subscribe,
    () => (uid ? getMember(uid)?.photo : null),
    () => undefined,
  );
  useEffect(() => {
    if (uid && getMember(uid)?.photo === undefined) void loadMemberPhoto(uid);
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
      primeMemberSnapshot(uid, snapshot.exists() ? data : undefined);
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
