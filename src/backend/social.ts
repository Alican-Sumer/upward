// Discover's backend: public profiles, follows, posts, kudos, comments and "training now".
// Everything here is Firestore with security rules (see firestore.rules), so it works on the
// Spark plan without Cloud Functions.

import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import type { MuscleGroup } from '../exerciseLibrary';
import { EXERCISES } from '../exerciseLibrary';
import { type PastWorkout, workoutTotals } from '../myWorkoutsData';
import { localDayKey, workoutStreak } from '../workoutDays';
import { loadPreference, loadWorkoutHistory, savePreference } from '../workoutHistory';
import { type CardScene, readScene } from '../../shared/duoScenes';
import { censorText, textProblem } from '../../shared/moderation';
import { getFirebaseServices } from './firebase';

/** Refused before writing: the text has words we don't allow. `message` is ready to show. */
export class BlockedTextError extends Error {
  name = 'BlockedTextError';
}

function refuseBlocked(text: string | undefined) {
  const problem = text ? textProblem(text) : null;
  if (problem) throw new BlockedTextError(problem);
}

export type PublicProfile = {
  uid: string;
  displayName: string;
  socialEnabled: boolean;
  /** Accepted followers, kept by a Cloud Function. 0 when not counted yet. */
  followerCount: number;
  /** Accepted follows of other people. 0 when not counted yet. */
  followingCount: number;
  /** False on older profiles whose counts haven't been filled in (see recountFollows). */
  hasCounts: boolean;
  /** When they joined Upward (the profile's createdAt); null if unknown. */
  joinedAt: Date | null;
  /** Total XP, kept by the server (functions/src/xp.ts). 0 when not counted yet. */
  xp: number;
  /** False on profiles from before XP that haven't been counted (see recountXp). */
  hasXp: boolean;
};

export type Follow = {
  followerUid: string;
  followeeUid: string;
  status: 'pending' | 'accepted';
};

export type Visibility = 'followers' | 'public';
/** Who sees a finished workout: nobody (not shared), followers, or every member. */
export type ShareSetting = 'off' | Visibility;
/**
 * How finished workouts reach Discover: posted as soon as they end, only when the user posts
 * one from its workout page, or not at all (they can still post one by hand).
 */
export type PostMode = 'auto' | 'manual' | 'off';

export type PostExercise = { name: string; detail: string; pr?: boolean };

/** The highlighted exercise on a posted workout card (the share card's ShareLift). */
export type PostCardLift = { name: string; sets: number; weight: string; volume: string; pr: boolean };

/**
 * A workout posted as its share card, in place of the stats block: what the card draws and how
 * it was styled. The owner's name and photo come from their profile when it's shown. Only the
 * highlighted lift is kept, since it's the only one the card draws.
 */
export type PostCard = {
  /** The routine's name, e.g. "Push Day". */
  routine: string;
  /** e.g. "1:15", or "42 min" under an hour. */
  duration: string;
  /** First names of the friends in a Party Queue workout. */
  party: string | null;
  /** The lift in the highlight bar, or null for none. */
  lift: PostCardLift | null;
  theme: 'blue' | 'pink';
  volumeMode: 'rep' | 'total';
  /** The picture behind it (shared/duoScenes.ts); older posts say 'dap' or 'side'. */
  scene?: CardScene;
  /** The owner's username when the card was posted. */
  handle: string | null;
};

export type Post = {
  id: string;
  ownerUid: string;
  ownerName: string;
  kind: 'workout' | 'milestone';
  visibility: Visibility;
  title: string;
  caption?: string;
  place?: string;
  durationMin: number;
  volumeKg: number;
  sets: number;
  split: Partial<Record<MuscleGroup, number>>;
  exercises: PostExercise[];
  streak?: number;
  headline?: string;
  detail?: string;
  /** The workout this was posted from, when it was one. */
  workoutId?: string;
  /** Present when the workout was posted as its card rather than as stats. */
  card?: PostCard;
  kudosCount: number;
  commentCount: number;
  createdAt: Date;
};

export type Presence = { uid: string; name: string; doing: string };

export type Comment = {
  id: string;
  authorUid: string;
  authorName: string;
  text: string;
  createdAt: Date;
};

// Firestore's `in` filter takes at most 30 values.
const IN_LIMIT = 30;
const FEED_SIZE = 50;
const PRESENCE_MAX_AGE_MS = 3 * 60 * 60 * 1000;

function chunks<T>(items: T[], size = IN_LIMIT) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function db() {
  return getFirebaseServices().db;
}

function toDate(value: unknown) {
  return value && typeof (value as Timestamp).toDate === 'function'
    ? (value as Timestamp).toDate()
    : new Date();
}

// --- People and follows -----------------------------------------------------------------------

/** A Find friends result: a public profile plus the member's @username (null if none). */
export type SearchProfile = PublicProfile & { handle: string | null };

const SEARCH_LIMIT = 20;
const SEARCH_MIN_LENGTH = 2;
// Sorts after every character a name or handle can hold, so `<= prefix + END` is a prefix match.
const PREFIX_END = '\uf8ff';

/**
 * What a Find friends query searches for: trimmed, lowercased, without a leading "@". Null when
 * too short to search (fewer than 2 characters once the "@" is gone).
 */
export function normalizeSearchText(text: string): string | null {
  const prefix = text.trim().toLowerCase().replace(/^@+/, '').trim();
  return prefix.length >= SEARCH_MIN_LENGTH ? prefix : null;
}

/** A profile document's lowercase handle, or null. */
function readHandle(data: Record<string, unknown>) {
  return typeof data.handle === 'string' && data.handle ? data.handle.toLowerCase() : null;
}

/**
 * Merges the name and handle matches for `prefix`: drops duplicates, yourself, members with no
 * name or with social off, then puts exact handle or name matches first (each list keeps its
 * query order) and caps the list.
 */
export function mergeSearchResults(
  prefix: string,
  byName: SearchProfile[],
  byHandle: SearchProfile[],
  myUid: string,
  max = SEARCH_LIMIT,
): SearchProfile[] {
  const seen = new Set<string>();
  const exact: SearchProfile[] = [];
  const partial: SearchProfile[] = [];
  // Alternate username and name hits, so a common prefix in one can't crowd out the other.
  const longest = Math.max(byHandle.length, byName.length);
  const interleaved: SearchProfile[] = [];
  for (let i = 0; i < longest; i++) {
    if (byHandle[i]) interleaved.push(byHandle[i]);
    if (byName[i]) interleaved.push(byName[i]);
  }
  for (const profile of interleaved) {
    if (seen.has(profile.uid)) continue;
    seen.add(profile.uid);
    // People with social turned off don't show up in search.
    if (profile.uid === myUid || !profile.displayName || !profile.socialEnabled) continue;
    const isExact = profile.handle === prefix || profile.displayName.trim().toLowerCase() === prefix;
    (isExact ? exact : partial).push(profile);
  }
  return [...exact, ...partial].slice(0, max);
}

/** Members whose name or @username starts with `text`, for Find friends. */
export async function searchProfiles(text: string, myUid: string): Promise<SearchProfile[]> {
  const prefix = normalizeSearchText(text);
  if (!prefix) return [];
  // Single-field range + orderBy on the same field: no composite index needed.
  const byField = async (field: 'nameLower' | 'handle') => {
    const snapshot = await getDocs(
      query(
        collection(db(), 'profiles'),
        where(field, '>=', prefix),
        where(field, '<=', `${prefix}${PREFIX_END}`),
        orderBy(field),
        limit(SEARCH_LIMIT),
      ),
    );
    return snapshot.docs.map((item) => ({
      ...readProfile(item.id, item.data()),
      handle: readHandle(item.data()),
    }));
  };
  const [byName, byHandle] = await Promise.all([byField('nameLower'), byField('handle')]);
  return mergeSearchResults(prefix, byName, byHandle, myUid);
}

export function readProfile(uid: string, data: Record<string, unknown>): PublicProfile {
  const count = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);
  return {
    uid,
    displayName: String(data.displayName ?? ''),
    socialEnabled: data.socialEnabled !== false,
    followerCount: count(data.followerCount),
    followingCount: count(data.followingCount),
    hasCounts: typeof data.followerCount === 'number' && typeof data.followingCount === 'number',
    joinedAt:
      data.createdAt && typeof (data.createdAt as Timestamp).toDate === 'function'
        ? (data.createdAt as Timestamp).toDate()
        : null,
    xp: count(data.xp),
    hasXp: typeof data.xp === 'number',
  };
}

export async function loadProfile(uid: string): Promise<PublicProfile | null> {
  const snapshot = await getDoc(doc(db(), 'profiles', uid));
  return snapshot.exists() ? readProfile(uid, snapshot.data()) : null;
}

/** A member's public profile, kept live (null when there isn't one). */
export function subscribeProfile(
  uid: string,
  onChange: (profile: PublicProfile | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db(), 'profiles', uid),
    (snapshot) => onChange(snapshot.exists() ? readProfile(uid, snapshot.data()) : null),
    onError,
  );
}

/**
 * Has the server recount the signed-in user's follower and following counts. The counts keep
 * themselves up to date after that; this only fills them in on profiles that predate them.
 */
/** Recounts your own counts, or fills in another member's that were never counted. */
export async function recountFollows(uid?: string) {
  const result = await httpsCallable<unknown, { followerCount: number; followingCount: number }>(
    getFirebaseServices().functions,
    'recountFollows',
  )(uid ? { uid } : {});
  return result.data;
}

export type FollowList = 'followers' | 'following';
export type FollowListPerson = { uid: string; displayName: string; handle: string | null };

/**
 * A member's accepted followers or following, from the listFollows callable (other people's
 * follow docs aren't readable directly). `hidden` when they've turned social off or either of
 * you blocked the other; people you've blocked or who blocked you are left out.
 */
export async function loadFollowList(uid: string, list: FollowList) {
  const result = await httpsCallable<
    { uid: string; list: FollowList },
    { hidden: boolean; people: FollowListPerson[]; truncated: boolean }
  >(getFirebaseServices().functions, 'listFollows')({ uid, list });
  return result.data;
}

// --- Social on or off ---------------------------------------------------------------------------

/** Whether the user takes part in Discover and Party Queue, kept live. Undefined while loading. */
export function subscribeSocialEnabled(
  myUid: string,
  onChange: (enabled: boolean) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db(), 'profiles', myUid),
    (snapshot) => onChange(snapshot.data()?.socialEnabled !== false),
    onError,
  );
}

export async function isSocialEnabled(myUid: string) {
  return (await loadProfile(myUid))?.socialEnabled !== false;
}

/**
 * Turns social features on or off for the account. Off hides the user from search, stops
 * follow requests, posts, "training now" and party invites, and takes their shared workouts
 * off Discover. The people they follow are kept, so turning it back on restores their feed.
 */
export async function setSocialEnabled(myUid: string, enabled: boolean) {
  await updateDoc(doc(db(), 'profiles', myUid), {
    socialEnabled: enabled,
    updatedAt: serverTimestamp(),
  });
  if (enabled) return;
  await deleteDoc(doc(db(), 'presence', myUid)).catch(() => {});
  const posts = await getDocs(query(collection(db(), 'posts'), where('ownerUid', '==', myUid)));
  for (const group of chunks(posts.docs, 400)) {
    const batch = writeBatch(db());
    for (const post of group) batch.delete(post.ref);
    await batch.commit();
  }
}

const followId = (follower: string, followee: string) => `${follower}_${followee}`;

/** Asks to follow someone. They see it as a request until they accept. */
export function requestFollow(myUid: string, theirUid: string) {
  return setDoc(doc(db(), 'follows', followId(myUid, theirUid)), {
    followerUid: myUid,
    followeeUid: theirUid,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** Unfollow, or cancel a request. */
export function unfollow(myUid: string, theirUid: string) {
  return deleteDoc(doc(db(), 'follows', followId(myUid, theirUid)));
}

export function acceptFollower(myUid: string, theirUid: string) {
  return updateDoc(doc(db(), 'follows', followId(theirUid, myUid)), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
}

/** Decline a request, or remove someone who follows you. */
export function removeFollower(myUid: string, theirUid: string) {
  return deleteDoc(doc(db(), 'follows', followId(theirUid, myUid)));
}

/** Who the user follows (or asked to) and who follows them (or asked to), kept live. */
export function subscribeFollows(
  myUid: string,
  onChange: (follows: { outgoing: Follow[]; incoming: Follow[] }) => void,
  onError: (error: Error) => void,
) {
  let outgoing: Follow[] = [];
  let incoming: Follow[] = [];
  const read = (data: Record<string, unknown>): Follow => ({
    followerUid: String(data.followerUid),
    followeeUid: String(data.followeeUid),
    status: data.status === 'accepted' ? 'accepted' : 'pending',
  });
  const stopOut = onSnapshot(
    query(collection(db(), 'follows'), where('followerUid', '==', myUid)),
    (snapshot) => {
      outgoing = snapshot.docs.map((item) => read(item.data()));
      onChange({ outgoing, incoming });
    },
    onError,
  );
  const stopIn = onSnapshot(
    query(collection(db(), 'follows'), where('followeeUid', '==', myUid)),
    (snapshot) => {
      incoming = snapshot.docs.map((item) => read(item.data()));
      onChange({ outgoing, incoming });
    },
    onError,
  );
  return () => {
    stopOut();
    stopIn();
  };
}

// --- Blocking and reporting --------------------------------------------------------------------

/** The follow documents between two people, either way round, that exist right now. */
async function followsBetween(myUid: string, theirUid: string) {
  const [mine, theirs] = await Promise.all([
    getDocs(
      query(
        collection(db(), 'follows'),
        where('followerUid', '==', myUid),
        where('followeeUid', '==', theirUid),
      ),
    ),
    getDocs(
      query(
        collection(db(), 'follows'),
        where('followerUid', '==', theirUid),
        where('followeeUid', '==', myUid),
      ),
    ),
  ]);
  return [...mine.docs, ...theirs.docs].map((item) => item.ref);
}

/**
 * Blocks someone: neither can follow the other or comment on the other's posts, they can't
 * invite each other to a party, and they drop out of the user's feed, search and lists.
 * Follows both ways end in the same write (the rules insist).
 */
export async function blockUser(myUid: string, theirUid: string) {
  // A follow request can land between reading the follows and writing; then try again.
  for (let attempt = 0; ; attempt += 1) {
    const follows = await followsBetween(myUid, theirUid);
    const batch = writeBatch(db());
    batch.set(doc(db(), 'blocks', `${myUid}_${theirUid}`), {
      blockerUid: myUid,
      blockedUid: theirUid,
      createdAt: serverTimestamp(),
    });
    for (const ref of follows) batch.delete(ref);
    try {
      await batch.commit();
      return;
    } catch (error) {
      if (attempt >= 2) throw error;
    }
  }
}

/** Lifts a block. Follows that ended with it stay ended. */
export function unblockUser(myUid: string, theirUid: string) {
  return deleteDoc(doc(db(), 'blocks', `${myUid}_${theirUid}`));
}

/** The people the user has blocked, newest first, kept live. */
export function subscribeBlocks(
  myUid: string,
  onChange: (blockedUids: string[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    query(collection(db(), 'blocks'), where('blockerUid', '==', myUid)),
    (snapshot) =>
      onChange(
        snapshot.docs
          .map((item) => ({ uid: String(item.data().blockedUid), at: toDate(item.data().createdAt) }))
          .sort((a, b) => b.at.getTime() - a.at.getTime())
          .map((item) => item.uid),
      ),
    onError,
  );
}

export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'other';

export const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'spam', label: 'Spam' },
  { id: 'harassment', label: 'Harassment' },
  { id: 'inappropriate', label: 'Inappropriate' },
  { id: 'other', label: 'Other' },
];

export type ReportTarget =
  | { kind: 'user'; targetUid: string }
  | { kind: 'post'; targetUid: string; postId: string }
  | { kind: 'comment'; targetUid: string; postId: string; commentId: string };

export const MAX_REPORT_DETAIL = 500;

/** Files a report for review. Reports can't be read back from the app. */
export async function reportContent(
  myUid: string,
  target: ReportTarget,
  reason: ReportReason,
  detail?: string,
) {
  const note = detail?.trim().slice(0, MAX_REPORT_DETAIL);
  await addDoc(collection(db(), 'reports'), {
    reporterUid: myUid,
    targetUid: target.targetUid,
    kind: target.kind,
    targetId:
      target.kind === 'user' ? target.targetUid : target.kind === 'post' ? target.postId : target.commentId,
    ...(target.kind === 'user' ? {} : { postId: target.postId }),
    reason,
    ...(note ? { detail: note } : {}),
    createdAt: serverTimestamp(),
  });
}

// --- Feed ---------------------------------------------------------------------------------------

const clipText = (value: unknown, max: number) => String(value ?? '').slice(0, max);

function readCardLift(value: unknown): PostCardLift | null {
  if (!value || typeof value !== 'object') return null;
  const lift = value as Record<string, unknown>;
  return {
    name: String(lift.name ?? ''),
    sets: Number(lift.sets ?? 0),
    weight: String(lift.weight ?? ''),
    volume: String(lift.volume ?? ''),
    pr: lift.pr === true,
  };
}

/** A post's card, if it has one. */
export function readCard(value: unknown): PostCard | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const card = value as Record<string, unknown>;
  return {
    routine: String(card.routine ?? ''),
    duration: String(card.duration ?? ''),
    party: typeof card.party === 'string' && card.party ? card.party : null,
    lift: readCardLift(card.lift),
    theme: card.theme === 'pink' ? 'pink' : 'blue',
    volumeMode: card.volumeMode === 'total' ? 'total' : 'rep',
    scene: readScene(card.scene),
    handle: typeof card.handle === 'string' && card.handle ? card.handle : null,
  };
}

/** A card cut to the sizes the rules accept, so a long name never fails the post. */
export function cleanCard(card: PostCard): PostCard {
  const lift = card.lift && card.lift.name.trim() ? card.lift : null;
  return {
    routine: censorText(clipText(card.routine, 120)),
    duration: clipText(card.duration, 20),
    party: card.party ? clipText(card.party, 200) : null,
    lift: lift && {
      name: clipText(lift.name, 80),
      sets: Math.max(0, Math.min(1000, Math.round(Number(lift.sets) || 0))),
      weight: clipText(lift.weight, 40),
      volume: clipText(lift.volume, 40),
      pr: lift.pr === true,
    },
    theme: card.theme === 'pink' ? 'pink' : 'blue',
    volumeMode: card.volumeMode === 'total' ? 'total' : 'rep',
    scene: readScene(card.scene),
    handle: card.handle ? clipText(card.handle, 40) : null,
  };
}

function readPost(id: string, data: Record<string, unknown>): Post {
  return {
    id,
    ownerUid: String(data.ownerUid),
    ownerName: String(data.ownerName ?? ''),
    kind: data.kind === 'milestone' ? 'milestone' : 'workout',
    visibility: data.visibility === 'public' ? 'public' : 'followers',
    title: String(data.title ?? ''),
    caption: typeof data.caption === 'string' ? data.caption : undefined,
    place: typeof data.place === 'string' ? data.place : undefined,
    durationMin: Number(data.durationMin ?? 0),
    volumeKg: Number(data.volumeKg ?? 0),
    sets: Number(data.sets ?? 0),
    split: (data.split as Post['split']) ?? {},
    exercises: Array.isArray(data.exercises) ? (data.exercises as PostExercise[]) : [],
    streak: typeof data.streak === 'number' ? data.streak : undefined,
    headline: typeof data.headline === 'string' ? data.headline : undefined,
    detail: typeof data.detail === 'string' ? data.detail : undefined,
    workoutId: typeof data.workoutId === 'string' ? data.workoutId : undefined,
    card: readCard(data.card),
    kudosCount: Number(data.kudosCount ?? 0),
    commentCount: Number(data.commentCount ?? 0),
    createdAt: toDate(data.createdAt),
  };
}

/**
 * The feed, newest first. "following" is the user's own posts plus everyone they follow;
 * "everyone" is posts members chose to share with every member.
 */
export function subscribeFeed(
  scope: 'following' | 'everyone',
  myUid: string,
  followingUids: string[],
  onChange: (posts: Post[]) => void,
  onError: (error: Error) => void,
) {
  if (scope === 'everyone') {
    return onSnapshot(
      query(
        collection(db(), 'posts'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(FEED_SIZE),
      ),
      (snapshot) => onChange(snapshot.docs.map((item) => readPost(item.id, item.data()))),
      onError,
    );
  }

  const owners = [myUid, ...followingUids.filter((uid) => uid !== myUid)];
  const pages = new Map<number, Post[]>();
  const stops = chunks(owners).map((group, index) =>
    onSnapshot(
      query(
        collection(db(), 'posts'),
        where('ownerUid', 'in', group),
        orderBy('createdAt', 'desc'),
        limit(FEED_SIZE),
      ),
      (snapshot) => {
        pages.set(index, snapshot.docs.map((item) => readPost(item.id, item.data())));
        const merged = [...pages.values()]
          .flat()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, FEED_SIZE);
        onChange(merged);
      },
      onError,
    ),
  );
  return () => stops.forEach((stop) => stop());
}

/**
 * One member's posts, newest first, for their profile. Followers see everything they share;
 * anyone else sees only what they shared with every member.
 */
export function subscribeUserPosts(
  theirUid: string,
  canSeeAll: boolean,
  onChange: (posts: Post[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    query(
      collection(db(), 'posts'),
      where('ownerUid', '==', theirUid),
      ...(canSeeAll ? [] : [where('visibility', '==', 'public')]),
      orderBy('createdAt', 'desc'),
      limit(FEED_SIZE),
    ),
    (snapshot) => onChange(snapshot.docs.map((item) => readPost(item.id, item.data()))),
    onError,
  );
}

export function subscribePost(
  postId: string,
  onChange: (post: Post | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db(), 'posts', postId),
    (snapshot) => onChange(snapshot.exists() ? readPost(snapshot.id, snapshot.data()) : null),
    onError,
  );
}

/** Which of these posts the user has given kudos to. */
export async function loadMyKudos(myUid: string, postIds: string[]): Promise<Set<string>> {
  const given = await Promise.all(
    postIds.map(async (postId) => {
      const snapshot = await getDoc(doc(db(), 'posts', postId, 'kudos', myUid));
      return snapshot.exists() ? postId : null;
    }),
  );
  return new Set(given.filter((id): id is string => id !== null));
}

/** Gives kudos (or takes it back), keeping the post's count in step. */
export async function setKudos(myUid: string, postId: string, give: boolean) {
  const batch = writeBatch(db());
  const mine = doc(db(), 'posts', postId, 'kudos', myUid);
  if (give) batch.set(mine, { uid: myUid, createdAt: serverTimestamp() });
  else batch.delete(mine);
  batch.update(doc(db(), 'posts', postId), { kudosCount: increment(give ? 1 : -1) });
  await batch.commit();
}

export function subscribeComments(
  postId: string,
  onChange: (comments: Comment[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    query(collection(db(), 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(100)),
    (snapshot) =>
      onChange(
        snapshot.docs.map((item) => ({
          id: item.id,
          authorUid: String(item.data().authorUid),
          authorName: String(item.data().authorName ?? ''),
          text: String(item.data().text ?? ''),
          createdAt: toDate(item.data().createdAt),
        })),
      ),
    onError,
  );
}

export async function addComment(myUid: string, myName: string, postId: string, text: string) {
  refuseBlocked(text);
  const comment = doc(collection(db(), 'posts', postId, 'comments'));
  const batch = writeBatch(db());
  batch.set(comment, {
    authorUid: myUid,
    authorName: myName,
    text: text.trim(),
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db(), 'posts', postId), { commentCount: increment(1), lastCommentId: comment.id });
  await batch.commit();
}

export async function deleteComment(postId: string, commentId: string) {
  const batch = writeBatch(db());
  batch.delete(doc(db(), 'posts', postId, 'comments', commentId));
  batch.update(doc(db(), 'posts', postId), { commentCount: increment(-1), lastCommentId: commentId });
  await batch.commit();
}

/** Takes down the Discover post shared from a workout, if there was one. */
export async function deleteWorkoutPost(myUid: string, workoutId: string) {
  try {
    await deleteDoc(doc(db(), 'posts', `${myUid}_${workoutId}`));
  } catch {
    // Never shared (or already gone): the rules can't read a post that isn't there.
  }
}

export function deletePost(postId: string) {
  return deleteDoc(doc(db(), 'posts', postId));
}

export const MAX_CAPTION = 500;

/** Changes a post's caption (empty removes it) and who sees it. Only its owner can. */
export async function updatePost(postId: string, changes: { caption: string; visibility: Visibility }) {
  const caption = changes.caption.trim().slice(0, MAX_CAPTION);
  refuseBlocked(caption);
  return updateDoc(doc(db(), 'posts', postId), {
    caption: caption ? caption : deleteField(),
    visibility: changes.visibility,
  });
}

// --- Training now -------------------------------------------------------------------------------

/** Shows followers the user is mid-workout, and what on. */
export function startPresence(myUid: string, name: string, doing: string) {
  return setDoc(doc(db(), 'presence', myUid), {
    uid: myUid,
    name: name.slice(0, 80),
    doing: censorText(doing).slice(0, 40),
    active: true,
    updatedAt: serverTimestamp(),
  });
}

export function endPresence(myUid: string) {
  return deleteDoc(doc(db(), 'presence', myUid));
}

/** Followed people with a workout going right now. */
export function subscribePresence(
  followingUids: string[],
  onChange: (people: Presence[]) => void,
  onError: (error: Error) => void,
) {
  if (followingUids.length === 0) {
    onChange([]);
    return () => {};
  }
  const pages = new Map<number, Presence[]>();
  const stops = chunks(followingUids).map((group, index) =>
    onSnapshot(
      query(collection(db(), 'presence'), where('uid', 'in', group), where('active', '==', true)),
      (snapshot) => {
        // A workout the app never got to close (killed, crashed) stops showing after a while.
        const cutoff = Date.now() - PRESENCE_MAX_AGE_MS;
        pages.set(
          index,
          snapshot.docs
            .filter((item) => toDate(item.data().updatedAt).getTime() > cutoff)
            .map((item) => ({
              uid: item.id,
              name: String(item.data().name ?? ''),
              doing: String(item.data().doing ?? ''),
            })),
        );
        onChange([...pages.values()].flat());
      },
      onError,
    ),
  );
  return () => stops.forEach((stop) => stop());
}

// --- Sharing finished workouts ------------------------------------------------------------------

/** Who sees posted workouts. Older installs also stored 'off' here, before PostMode existed. */
const SHARE_KEY = 'shareWorkouts';
/** How workouts get posted: 'auto', 'manual' or 'off'. */
const POST_MODE_KEY = 'postMode';

/**
 * The posting mode from what's stored. Without a saved mode it follows the older setting:
 * sharing switched off means off, anything else means automatic (the default).
 */
export function postModeFrom(mode: string | null, legacyShare: string | null): PostMode {
  if (mode === 'auto' || mode === 'manual' || mode === 'off') return mode;
  return legacyShare === 'off' ? 'off' : 'auto';
}

/** Who sees posts from what's stored: followers unless it says everyone. */
export function postVisibilityFrom(value: string | null): Visibility {
  return value === 'public' ? 'public' : 'followers';
}

export async function loadPostMode(): Promise<PostMode> {
  const [mode, legacy] = await Promise.all([loadPreference(POST_MODE_KEY), loadPreference(SHARE_KEY)]);
  return postModeFrom(mode, legacy);
}

export async function savePostMode(mode: PostMode) {
  await savePreference(POST_MODE_KEY, mode);
  // The older 'off' has moved to the mode; the visibility key keeps only who sees posts.
  if ((await loadPreference(SHARE_KEY)) === 'off') await savePreference(SHARE_KEY, 'followers');
}

/**
 * How new members post: they pick each workout to share. Saved when onboarding completes, so
 * it only reaches new sign-ups; installs from before posting modes have nothing stored and keep
 * automatic posting (postModeFrom), the way they've always worked.
 */
export const NEW_MEMBER_POST_MODE: PostMode = 'manual';

export function saveNewMemberPostMode() {
  return savePostMode(NEW_MEMBER_POST_MODE);
}

export async function loadPostVisibility(): Promise<Visibility> {
  return postVisibilityFrom(await loadPreference(SHARE_KEY));
}

export function savePostVisibility(visibility: Visibility) {
  return savePreference(SHARE_KEY, visibility);
}

/** Both settings at once, for the settings screen and the post sheet. */
export async function loadPostSettings(): Promise<{ mode: PostMode; visibility: Visibility }> {
  const [mode, legacy] = await Promise.all([loadPreference(POST_MODE_KEY), loadPreference(SHARE_KEY)]);
  return { mode: postModeFrom(mode, legacy), visibility: postVisibilityFrom(legacy) };
}

/**
 * The older single setting: 'off' when posting is off, otherwise who sees posts. "Training
 * now" still keys off it, so manual posting keeps showing followers a live workout.
 */
export async function loadShareSetting(): Promise<ShareSetting> {
  const { mode, visibility } = await loadPostSettings();
  return mode === 'off' ? 'off' : visibility;
}

/** The older single setting: off, or automatic posting seen by followers or everyone. */
export async function saveShareSetting(setting: ShareSetting) {
  if (setting === 'off') return savePostMode('off');
  await savePostVisibility(setting);
  await savePreference(POST_MODE_KEY, 'auto');
}

const MUSCLE_BY_EXERCISE = new Map(EXERCISES.map((item) => [item.name.toLowerCase(), item.muscle]));

const PLACE_NAMES: Record<string, string> = {
  commercialGym: 'Commercial gym',
  smallGym: 'Small gym',
  homeGym: 'Home gym',
  bodyweightOnly: 'Bodyweight',
};

/** The post for a finished workout: totals, the muscle split and its top exercises. */
export function postFromWorkout(workout: PastWorkout) {
  const totals = workoutTotals(workout);
  const setsByGroup = new Map<MuscleGroup, number>();
  for (const exercise of workout.exercises) {
    const group = MUSCLE_BY_EXERCISE.get(exercise.name.toLowerCase());
    if (group) setsByGroup.set(group, (setsByGroup.get(group) ?? 0) + exercise.sets.length);
  }
  const grouped = [...setsByGroup.values()].reduce((sum, count) => sum + count, 0);
  const split: Partial<Record<MuscleGroup, number>> = {};
  for (const [group, count] of setsByGroup) split[group] = Math.round((count / grouped) * 100) / 100;

  const exercises: PostExercise[] = workout.exercises.slice(0, 6).map((exercise) => {
    const top = exercise.sets.reduce(
      (best, set) => (set.weight * set.reps > best.weight * best.reps ? set : best),
      exercise.sets[0],
    );
    const detail = exercise.timed
      ? `${exercise.sets.length} × ${top?.reps ?? 0}s`
      : top && top.weight > 0
        ? `${exercise.sets.length} × ${top.reps} · ${top.weight} ${top.weightUnit}`
        : `${exercise.sets.length} × ${top?.reps ?? 0}`;
    return { name: exercise.name, detail, ...(exercise.sets.some((set) => set.pr) ? { pr: true } : {}) };
  });

  return {
    title: censorText(workout.routine || workout.session || 'Workout'),
    durationMin: Math.max(1, Math.round(workout.durationSec / 60)),
    volumeKg: Math.round(totals.volume),
    sets: totals.sets,
    split,
    exercises,
  };
}

/** The post document for a workout, before its visibility, caption and card. */
async function workoutPostBase(myUid: string, workout: PastWorkout, history: PastWorkout[]) {
  const [account, profile] = await Promise.all([
    getDoc(doc(db(), 'users', myUid)),
    loadProfile(myUid),
  ]);
  const name = profile?.displayName || String(account.data()?.displayName ?? '');
  if (!name) return null;
  const location = account.data()?.trainingPreferences?.trainingLocation;

  // The streak as of that workout's day, counting only workouts up to it.
  const day = (item: PastWorkout) => item.localDayKey ?? localDayKey(new Date(item.startedAt));
  const until = new Date(workout.startedAt).getTime();
  const days = new Set(
    history.filter((item) => new Date(item.startedAt).getTime() <= until).map(day),
  );
  days.add(day(workout));
  const streak = workoutStreak(days, new Date(workout.startedAt));

  return {
    ownerUid: myUid,
    ownerName: name.slice(0, 80),
    kind: 'workout' as const,
    ...postFromWorkout(workout),
    ...(typeof location === 'string' && PLACE_NAMES[location] ? { place: PLACE_NAMES[location] } : {}),
    ...(streak > 1 ? { streak } : {}),
    workoutId: workout.id,
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
  };
}

/** The Discover post id for one of the user's workouts. One post per workout. */
export function workoutPostId(myUid: string, workoutId: string) {
  return `${myUid}_${workoutId}`;
}

/**
 * Posts the user's most recent finished workout to Discover, if they post automatically.
 * Called right after a workout ends.
 */
export async function shareLatestWorkout(myUid: string) {
  const { mode, visibility } = await loadPostSettings();
  if (mode !== 'auto' || !(await isSocialEnabled(myUid))) return;
  const history = await loadWorkoutHistory(myUid);
  const latest = history[0];
  if (!latest || latest.exercises.every((exercise) => exercise.sets.length === 0)) return;

  const base = await workoutPostBase(myUid, latest, history);
  if (!base) return;
  // One post per workout, so a retry never doubles it up.
  await setDoc(doc(db(), 'posts', workoutPostId(myUid, latest.id)), { ...base, visibility });
}

export type ManualPost = {
  visibility: Visibility;
  caption?: string;
  /** Post the workout card; left out, the post shows the workout's stats. */
  card?: PostCard;
};

/**
 * Posts one of the user's workouts to Discover by hand, as stats or as its card. Posting it
 * again replaces the earlier post (its kudos and comments start over).
 */
export async function postWorkout(myUid: string, workout: PastWorkout, options: ManualPost) {
  refuseBlocked(options.caption?.trim());
  if (!(await isSocialEnabled(myUid))) throw new Error('Social features are off.');
  if (workout.exercises.every((exercise) => exercise.sets.length === 0)) {
    throw new Error('This workout has no sets to post.');
  }
  const history = await loadWorkoutHistory(myUid);
  const base = await workoutPostBase(myUid, workout, history);
  if (!base) throw new Error('Set a display name before posting.');
  const caption = options.caption?.trim().slice(0, MAX_CAPTION);
  const id = workoutPostId(myUid, workout.id);
  await setDoc(doc(db(), 'posts', id), {
    ...base,
    visibility: options.visibility,
    ...(caption ? { caption } : {}),
    ...(options.card ? { card: cleanCard(options.card) } : {}),
  });
  return id;
}

/** Whether one of the user's workouts is on Discover right now, kept live. */
export function subscribeWorkoutPost(
  myUid: string,
  workoutId: string,
  onChange: (post: Post | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db(), 'posts', workoutPostId(myUid, workoutId)),
    (snapshot) => onChange(snapshot.exists() ? readPost(snapshot.id, snapshot.data()) : null),
    // The rules can't read a post that isn't there, so a denied read means "not posted".
    (error) => {
      if ((error as { code?: string }).code === 'permission-denied') onChange(null);
      else onError(error);
    },
  );
}
