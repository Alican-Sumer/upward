// One in-memory cache of members' public profiles (profiles/{uid}), shared by every hook that
// shows part of one: name, photo, @username, counts, XP and join date. Screens that already read
// a profile (search, follow lists, avatars) prime it, so opening that member's profile draws
// everything at once from here; a live listener (src/backend/profile.ts) only refreshes it.
//
// No Firebase here, so the merging rules can be unit tested.

import type { PublicProfile } from './profileRead';

/** What's known about a member. A field that's absent hasn't been read yet. */
export type MemberFields = {
  displayName?: string;
  socialEnabled?: boolean;
  followerCount?: number;
  followingCount?: number;
  /** False on older profiles whose counts haven't been filled in. */
  hasCounts?: boolean;
  joinedAt?: Date | null;
  xp?: number;
  /** False on profiles from before XP that haven't been counted. */
  hasXp?: boolean;
  /** Lowercase, without the "@"; null when they have none. */
  handle?: string | null;
  /** A data URI; null when they have none. */
  photo?: string | null;
};

export type MemberEntry = MemberFields & {
  uid: string;
  /** The whole profile document has been read at least once (not just a name from a list). */
  complete: boolean;
  /** The profile document doesn't exist. */
  missing: boolean;
  /** The last read failed (offline, not allowed); what's cached is kept. */
  failed: boolean;
};

const FIELDS: (keyof MemberFields)[] = [
  'displayName',
  'socialEnabled',
  'followerCount',
  'followingCount',
  'hasCounts',
  'joinedAt',
  'xp',
  'hasXp',
  'handle',
  'photo',
];

const entries = new Map<string, MemberEntry>();
const listeners = new Map<string, Set<() => void>>();
// Members whose entry came from a live snapshot that's still open: one-off reads, which may
// have been sent before it, can't put back older data.
const live = new Set<string>();
// Bumped by clearMembers, so a read that was in flight then (e.g. at sign out) is dropped.
let generation = 0;

/** The cache's current generation: pass it as `since` to a prime made after an await. */
export function memberGeneration() {
  return generation;
}

function emit(uid: string) {
  const set = listeners.get(uid);
  if (set) for (const listener of [...set]) listener();
}

function same(a: unknown, b: unknown) {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function store(uid: string, next: MemberEntry) {
  const current = entries.get(uid);
  if (
    current &&
    current.complete === next.complete &&
    current.missing === next.missing &&
    current.failed === next.failed &&
    FIELDS.every((field) => same(current[field], next[field]))
  ) {
    return;
  }
  // A new object each change, so useSyncExternalStore sees it.
  entries.set(uid, next);
  emit(uid);
}

function blank(uid: string): MemberEntry {
  return { uid, complete: false, missing: false, failed: false };
}

/** What's cached for a member, or undefined when nothing is. */
export function getMember(uid: string): MemberEntry | undefined {
  return entries.get(uid);
}

/**
 * Merges what you already know about a member into the cache. Fields left out (or undefined)
 * are kept. With `fill`, only fields not known yet are set: for a name from a post or a list,
 * which may be older than a profile that was read.
 */
export function primeMember(
  uid: string,
  fields: MemberFields,
  options: { fill?: boolean; since?: number } = {},
) {
  if (!uid || (options.since !== undefined && options.since !== generation)) return;
  const current = entries.get(uid) ?? blank(uid);
  const next: MemberEntry = { ...current };
  for (const field of FIELDS) {
    const value = fields[field];
    if (value === undefined) continue;
    if (options.fill && current[field] !== undefined) continue;
    (next as Record<string, unknown>)[field] = value;
  }
  store(uid, next);
}

/** A profile document's photo: a data URI, or null. */
export function readPhoto(data: Record<string, unknown> | undefined): string | null {
  const photo = data?.photo;
  return typeof photo === 'string' && photo.startsWith('data:image/') ? photo : null;
}

/** A profile document's username, lowercase, or null. */
export function readHandle(data: Record<string, unknown> | undefined): string | null {
  const handle = data?.handle;
  return typeof handle === 'string' && handle ? handle.toLowerCase() : null;
}

/**
 * Stores a whole profile document just read (a snapshot, a search hit): its parsed public
 * profile plus the raw data for the photo and username. Null when the document doesn't exist.
 * Only a `live` snapshot replaces an entry a live listener is keeping; a one-off read then is
 * ignored, since it may be older. `since` (see memberGeneration) drops reads from before a clear.
 */
export function primeMemberDoc(
  uid: string,
  profile: PublicProfile | null,
  data?: Record<string, unknown>,
  options: { live?: boolean; since?: number } = {},
) {
  if (!uid || (options.since !== undefined && options.since !== generation)) return;
  if (options.live) live.add(uid);
  else if (live.has(uid)) return;
  if (!profile) {
    store(uid, { uid, complete: true, missing: true, failed: false, handle: null, photo: null });
    return;
  }
  store(uid, {
    uid,
    complete: true,
    missing: false,
    failed: false,
    displayName: profile.displayName,
    socialEnabled: profile.socialEnabled,
    followerCount: profile.followerCount,
    followingCount: profile.followingCount,
    hasCounts: profile.hasCounts,
    joinedAt: profile.joinedAt,
    xp: profile.xp,
    hasXp: profile.hasXp,
    handle: readHandle(data),
    photo: readPhoto(data),
  });
}

/** The member's live listener closed or failed: one-off reads may update the entry again. */
export function endMemberLive(uid: string) {
  live.delete(uid);
}

/** Notes that reading a member's profile failed, keeping whatever is cached. */
export function markMemberFailed(uid: string) {
  const current = entries.get(uid) ?? blank(uid);
  store(uid, { ...current, failed: true });
}

/** Calls `listener` whenever what's cached for `uid` changes. Returns the unsubscribe. */
export function subscribeMember(uid: string, listener: () => void) {
  let set = listeners.get(uid);
  if (!set) {
    set = new Set();
    listeners.set(uid, set);
  }
  set.add(listener);
  return () => {
    const current = listeners.get(uid);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(uid);
  };
}

/** Forgets every cached member, e.g. on sign out. */
export function clearMembers() {
  const uids = [...entries.keys()];
  generation += 1;
  live.clear();
  entries.clear();
  for (const uid of uids) emit(uid);
}
