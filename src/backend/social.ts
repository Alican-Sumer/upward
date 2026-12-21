// Discover's backend: public profiles, follows, posts, kudos, comments and "training now".
// Everything here is Firestore with security rules (see firestore.rules), so it works on the
// Spark plan without Cloud Functions.

import {
  collection,
  deleteDoc,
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

import type { MuscleGroup } from '../exerciseLibrary';
import { EXERCISES } from '../exerciseLibrary';
import { type PastWorkout, workoutTotals } from '../myWorkoutsData';
import { localDayKey, workoutStreak } from '../workoutDays';
import { loadPreference, loadWorkoutHistory, savePreference } from '../workoutHistory';
import { getFirebaseServices } from './firebase';

export type PublicProfile = { uid: string; displayName: string; socialEnabled: boolean };

export type Follow = {
  followerUid: string;
  followeeUid: string;
  status: 'pending' | 'accepted';
};

export type Visibility = 'followers' | 'public';
/** Who sees a finished workout: nobody (not shared), followers, or every member. */
export type ShareSetting = 'off' | Visibility;

export type PostExercise = { name: string; detail: string; pr?: boolean };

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

/** Members whose name starts with `text`, for Find friends. */
export async function searchProfiles(text: string, myUid: string): Promise<PublicProfile[]> {
  const prefix = text.trim().toLowerCase();
  if (prefix.length < 2) return [];
  const snapshot = await getDocs(
    query(
      collection(db(), 'profiles'),
      where('nameLower', '>=', prefix),
      where('nameLower', '<=', `${prefix}`),
      orderBy('nameLower'),
      limit(20),
    ),
  );
  return snapshot.docs
    .map((item) => readProfile(item.id, item.data()))
    // People with social turned off don't show up in search.
    .filter((profile) => profile.uid !== myUid && profile.displayName && profile.socialEnabled);
}

function readProfile(uid: string, data: Record<string, unknown>): PublicProfile {
  return {
    uid,
    displayName: String(data.displayName ?? ''),
    socialEnabled: data.socialEnabled !== false,
  };
}

export async function loadProfile(uid: string): Promise<PublicProfile | null> {
  const snapshot = await getDoc(doc(db(), 'profiles', uid));
  return snapshot.exists() ? readProfile(uid, snapshot.data()) : null;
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

// --- Feed ---------------------------------------------------------------------------------------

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

export function deletePost(postId: string) {
  return deleteDoc(doc(db(), 'posts', postId));
}

// --- Training now -------------------------------------------------------------------------------

/** Shows followers the user is mid-workout, and what on. */
export function startPresence(myUid: string, name: string, doing: string) {
  return setDoc(doc(db(), 'presence', myUid), {
    uid: myUid,
    name: name.slice(0, 80),
    doing: doing.slice(0, 40),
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

const SHARE_KEY = 'shareWorkouts';

export async function loadShareSetting(): Promise<ShareSetting> {
  const value = await loadPreference(SHARE_KEY);
  return value === 'off' || value === 'public' ? value : 'followers';
}

export function saveShareSetting(setting: ShareSetting) {
  return savePreference(SHARE_KEY, setting);
}

const MUSCLE_BY_EXERCISE = new Map(EXERCISES.map((item) => [item.name.toLowerCase(), item.muscle]));

const PLACE_NAMES: Record<string, string> = {
  commercialGym: 'Commercial gym',
  smallGym: 'Small gym',
  homeGym: 'Home gym',
  bodyweightOnly: 'Bodyweight',
};

/** The post for a finished workout: totals, the muscle split and its top exercises. */
function postFromWorkout(workout: PastWorkout) {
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
    title: workout.routine || workout.session || 'Workout',
    durationMin: Math.max(1, Math.round(workout.durationSec / 60)),
    volumeKg: Math.round(totals.volume),
    sets: totals.sets,
    split,
    exercises,
  };
}

/**
 * Posts the user's most recent finished workout to Discover, if they share workouts.
 * Called right after a workout ends.
 */
export async function shareLatestWorkout(myUid: string) {
  const setting = await loadShareSetting();
  if (setting === 'off' || !(await isSocialEnabled(myUid))) return;
  const history = await loadWorkoutHistory(myUid);
  const latest = history[0];
  if (!latest || latest.exercises.every((exercise) => exercise.sets.length === 0)) return;

  const [account, profile] = await Promise.all([
    getDoc(doc(db(), 'users', myUid)),
    loadProfile(myUid),
  ]);
  const name = profile?.displayName || String(account.data()?.displayName ?? '');
  if (!name) return;
  const location = account.data()?.trainingPreferences?.trainingLocation;

  const days = new Set(history.map((item) => item.localDayKey ?? localDayKey(new Date(item.startedAt))));
  const streak = workoutStreak(days, new Date());

  // One post per workout, so a retry never doubles it up.
  await setDoc(doc(db(), 'posts', `${myUid}_${latest.id}`), {
    ownerUid: myUid,
    ownerName: name,
    kind: 'workout',
    visibility: setting,
    ...postFromWorkout(latest),
    ...(typeof location === 'string' && PLACE_NAMES[location] ? { place: PLACE_NAMES[location] } : {}),
    ...(streak > 1 ? { streak } : {}),
    workoutId: latest.id,
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
  });
}
