import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end checks for the posting modes (automatic, manual, off) and posting a workout by
 * hand as stats or as its card, against the running emulators (auth, Firestore, Functions).
 * Uses the app's own social.ts.
 *
 * Run: npx vitest run tests/e2e/posting.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Post, PostCard } from '../../src/backend/social';
import type { PastWorkout } from '../../src/myWorkoutsData';

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

type Services = { auth: Auth; db: Firestore; functions: Functions };

const state = vi.hoisted(() => ({
  current: null as Services | null,
  prefs: new Map<string, string>(),
  history: [] as unknown[],
}));

vi.mock('../../src/backend/firebase', () => ({
  FUNCTIONS_REGION: 'us-east4',
  SPARK_PREVIEW: false,
  getFirebaseServices: () => {
    if (!state.current) throw new Error('No user selected');
    return state.current;
  },
}));

vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async (key: string) => state.prefs.get(key) ?? null,
  savePreference: async (key: string, value: string) => void state.prefs.set(key, value),
  loadWorkoutHistory: async () => state.history,
}));

const social = await import('../../src/backend/social');

type User = Services & { uid: string; name: string; app: FirebaseApp };
const users: User[] = [];

const run = `po${Date.now().toString(36)}`;
const validAnswers = {
  displayName: 'x',
  gender: 'preferNotToSay',
  birthDate: '1996-04-12',
  heightCm: 170,
  heightDisplayUnit: 'cm',
  bodyWeightValue: 70,
  bodyWeightUnit: 'kg',
  goal: 'buildMuscle',
  experienceLevel: 'beginner',
  workoutStyle: 'guided',
  sessionsPerWeek: 3,
  cardio: 'end',
  muscleGroupEmphasis: ['legs', 'chest'],
  targetSessionMinutes: 45,
  trainingLocation: 'commercialGym',
};

async function makeUser(name: string): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
  const user = { app, auth, db, functions, uid: cred.user.uid, name };
  users.push(user);
  await httpsCallable(functions, 'completeOnboarding')({
    answers: { ...validAnswers, displayName: name },
    timezone: 'America/New_York',
  });
  return user;
}

/** Whether a document exists, read past the rules straight from the emulator (read-only). */
async function adminExists(path: string) {
  const response = await fetch(
    `http://${HOST}:8180/v1/projects/${PROJECT}/databases/(default)/documents/${path}`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  return response.status === 200;
}

function as(user: User) {
  state.current = user;
}

function until<T>(
  subscribe: (onChange: (value: T) => void, onError: (error: Error) => void) => () => void,
  test: (value: T) => boolean = () => true,
  ms = 15000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    let last: T | undefined;
    const timer = setTimeout(() => {
      done = true;
      stop?.();
      reject(new Error(`Timed out waiting for a subscription; last value: ${JSON.stringify(last)}`));
    }, ms);
    stop = subscribe(
      (value) => {
        last = value;
        if (done || !test(value)) return;
        done = true;
        clearTimeout(timer);
        queueMicrotask(() => stop?.());
        resolve(value);
      },
      (error) => {
        done = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const workout = (id: string): PastWorkout => ({
  id,
  routine: 'Push Day',
  session: 'Strength',
  startedAt: Date.now(),
  durationSec: 2700,
  exercises: [
    { name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg', pr: true }] },
    { name: 'Overhead Press', sets: [{ weight: 40, reps: 10, weightUnit: 'kg' }] },
  ],
} as PastWorkout);

const card: PostCard = {
  routine: 'Push Day',
  duration: '45 min',
  party: null,
  lift: { name: 'Bench Press', sets: 1, weight: '80 kg', volume: '640 kg', pr: true },
  theme: 'pink',
  volumeMode: 'total',
  scene: 'shards',
  handle: null,
};

/** Finishes a workout the way the app does: saved, then shareLatestWorkout. */
async function finish(user: User, workoutId: string, prefs: Record<string, string>) {
  as(user);
  state.prefs.clear();
  for (const [key, value] of Object.entries(prefs)) state.prefs.set(key, value);
  const done = workout(workoutId);
  state.history = [done];
  await social.shareLatestWorkout(user.uid);
  return { done, postId: `${user.uid}_${workoutId}` };
}

let ana: User, ben: User, cal: User;

beforeAll(async () => {
  [ana, ben, cal] = await Promise.all(['Ana', 'Ben', 'Cal'].map((n) => makeUser(`${n}${run}`)));
  // Ben follows Ana; Cal follows nobody.
  as(ben);
  await social.requestFollow(ben.uid, ana.uid);
  as(ana);
  await social.acceptFollower(ana.uid, ben.uid);
}, 60_000);

beforeEach(() => {
  state.prefs.clear();
});

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

describe('Posting modes', () => {
  it('posts automatically by default, and for the older sharing setting', async () => {
    const first = await finish(ana, `auto-${run}`, {});
    expect(await adminExists(`posts/${first.postId}`)).toBe(true);
    const legacy = await finish(ana, `auto-legacy-${run}`, { shareWorkouts: 'public' });
    as(ana);
    const post = (await getDoc(doc(ana.db, `posts/${legacy.postId}`))).data();
    expect(post).toMatchObject({ visibility: 'public', workoutId: `auto-legacy-${run}` });
    expect(post?.card).toBeUndefined();
  });

  it('doesn’t auto-post in manual mode', async () => {
    const { postId } = await finish(ana, `manual-${run}`, { postMode: 'manual', shareWorkouts: 'public' });
    expect(await adminExists(`posts/${postId}`)).toBe(false);
  });

  it('doesn’t auto-post when off, whether saved as a mode or by the older setting', async () => {
    const mode = await finish(ana, `off-${run}`, { postMode: 'off' });
    expect(await adminExists(`posts/${mode.postId}`)).toBe(false);
    const legacy = await finish(ana, `off-legacy-${run}`, { shareWorkouts: 'off' });
    expect(await adminExists(`posts/${legacy.postId}`)).toBe(false);
    // Training now stays off with posting off, and on for manual.
    expect(await social.loadShareSetting()).toBe('off');
    state.prefs.set('postMode', 'manual');
    expect(await social.loadShareSetting()).toBe('followers');
  });
});

describe('Posting by hand', () => {
  it('posts the stats, and the workout page sees it go up live', async () => {
    const { done, postId } = await finish(ana, `hand-stats-${run}`, { postMode: 'manual' });
    as(ana);
    // Watched before it exists: the page starts on "not posted".
    const states: (Post | null)[] = [];
    const posted = until<Post | null>(
      (onChange, onError) =>
        social.subscribeWorkoutPost(ana.uid, done.id, (post) => {
          states.push(post);
          onChange(post);
        }, onError),
      (post) => post !== null,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(states[0]).toBeNull();

    const id = await social.postWorkout(ana.uid, done, { visibility: 'followers', caption: '  Hand posted  ' });
    expect(id).toBe(postId);
    const post = (await posted)!;
    expect(post).toMatchObject({
      id: postId,
      ownerUid: ana.uid,
      kind: 'workout',
      title: 'Push Day',
      caption: 'Hand posted',
      visibility: 'followers',
      workoutId: done.id,
      durationMin: 45,
      sets: 2,
    });
    expect(post.card).toBeUndefined();
    expect(post.exercises.map((exercise) => exercise.name)).toEqual(['Bench Press', 'Overhead Press']);
  });

  it('posts the card, which a follower reads in their feed and a stranger can’t see', async () => {
    const { done, postId } = await finish(ana, `hand-card-${run}`, { postMode: 'manual' });
    as(ana);
    await social.postWorkout(ana.uid, done, {
      visibility: 'followers',
      caption: 'New bench PR',
      card: { ...card, routine: 'x'.repeat(300) },
    });

    as(ben);
    const feed = await until<Post[]>(
      (onChange, onError) => social.subscribeFeed('following', ben.uid, [ana.uid], onChange, onError),
      (posts) => posts.some((post) => post.id === postId),
    );
    const post = feed.find((item) => item.id === postId)!;
    expect(post.ownerUid).toBe(ana.uid);
    expect(post.caption).toBe('New bench PR');
    // The stats are still there for older clients and the post page.
    expect(post).toMatchObject({ title: 'Push Day', sets: 2, durationMin: 45 });
    // Cut to what the rules accept on the way up.
    expect(post.card).toEqual({ ...card, routine: 'x'.repeat(120) });

    as(cal);
    await expect(getDoc(doc(cal.db, `posts/${postId}`))).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('posts a public card everyone can read', async () => {
    const { done, postId } = await finish(ana, `hand-public-${run}`, { postMode: 'off' });
    as(ana);
    await social.postWorkout(ana.uid, done, { visibility: 'public', card: { ...card, lift: null } });
    as(cal);
    const feed = await until<Post[]>(
      (onChange, onError) => social.subscribeFeed('everyone', cal.uid, [], onChange, onError),
      (posts) => posts.some((post) => post.id === postId),
    );
    expect(feed.find((post) => post.id === postId)?.card).toMatchObject({ lift: null, theme: 'pink' });
  });

  it('removes the post, and the page sees it go', async () => {
    const { done, postId } = await finish(ana, `hand-remove-${run}`, { postMode: 'manual' });
    as(ana);
    await social.postWorkout(ana.uid, done, { visibility: 'followers', card });
    expect(await adminExists(`posts/${postId}`)).toBe(true);
    const gone = until<Post | null>(
      (onChange, onError) => social.subscribeWorkoutPost(ana.uid, done.id, onChange, onError),
      (post) => post === null,
    );
    await until<Post | null>(
      (onChange, onError) => social.subscribeWorkoutPost(ana.uid, done.id, onChange, onError),
      (post) => post !== null,
    );
    await social.deleteWorkoutPost(ana.uid, done.id);
    expect(await gone).toBeNull();
    expect(await adminExists(`posts/${postId}`)).toBe(false);
  });

  it('can’t watch someone else’s workout post id before it exists', async () => {
    as(ben);
    await expect(getDoc(doc(ben.db, `posts/${ana.uid}_nothing-${run}`))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    as(ana);
    expect((await getDoc(doc(ana.db, `posts/${ana.uid}_nothing-${run}`))).exists()).toBe(false);
  });

  it('won’t post while social features are off', async () => {
    const { done, postId } = await finish(cal, `hand-social-off-${run}`, { postMode: 'manual' });
    as(cal);
    await social.setSocialEnabled(cal.uid, false);
    await expect(social.postWorkout(cal.uid, done, { visibility: 'public' })).rejects.toThrow();
    expect(await adminExists(`posts/${postId}`)).toBe(false);
    await social.setSocialEnabled(cal.uid, true);
  });
});
