import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end checks for blocking, reporting, editing posts and follower counts, against the
 * running emulators (auth, Firestore, Functions). Uses the app's own social.ts.
 *
 * Run: npx vitest run tests/e2e/social2.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Comment, Post, PublicProfile } from '../../src/backend/social';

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

const run = `s2${Date.now().toString(36)}`;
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

/** Reads a document past the rules, straight from the emulator (read-only). */
async function adminExists(path: string) {
  const response = await fetch(
    `http://${HOST}:8180/v1/projects/${PROJECT}/databases/(default)/documents/${path}`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  return response.status === 200;
}

/** Writes fields past the rules, straight to the emulator: test setup only. */
async function adminPatch(path: string, fields: Record<string, unknown>) {
  const mask = Object.keys(fields)
    .map((field) => `updateMask.fieldPaths=${field}`)
    .join('&');
  const response = await fetch(
    `http://${HOST}:8180/v1/projects/${PROJECT}/databases/(default)/documents/${path}?${mask}`,
    { method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields }) },
  );
  expect(response.status).toBe(200);
}

/** Removes a profile's counts, as on profiles made before counts existed. */
function stripCounts(uid: string) {
  return fetch(
    `http://${HOST}:8180/v1/projects/${PROJECT}/databases/(default)/documents/profiles/${uid}` +
      '?updateMask.fieldPaths=followerCount&updateMask.fieldPaths=followingCount',
    { method: 'PATCH', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: {} }) },
  ).then((response) => expect(response.status).toBe(200));
}

async function poll(test: () => Promise<boolean>, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

async function gone(db: Firestore, path: string) {
  try {
    return !(await getDoc(doc(db, path))).exists();
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return true;
    throw error;
  }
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

/** Waits for a profile's counts to settle at these values (the trigger runs asynchronously). */
function counts(viewer: User, of: User, followers: number, following: number) {
  as(viewer);
  return until<PublicProfile | null>(
    (onChange, onError) => social.subscribeProfile(of.uid, onChange, onError),
    (profile) =>
      !!profile && profile.followerCount === followers && profile.followingCount === following,
  );
}

const workout = (id: string) => ({
  id,
  routine: 'Push Day',
  session: 'Strength',
  startedAt: new Date().toISOString(),
  durationSec: 2400,
  localDayKey: undefined,
  exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg', pr: true }] }],
});

/** `a` follows `b`, and `b` accepts. */
async function mutual(a: User, b: User) {
  as(a);
  await social.requestFollow(a.uid, b.uid);
  as(b);
  await social.acceptFollower(b.uid, a.uid);
}

async function share(user: User, workoutId: string, setting: 'followers' | 'public' = 'followers') {
  as(user);
  state.prefs.set('shareWorkouts', setting);
  state.history = [workout(workoutId)];
  await social.shareLatestWorkout(user.uid);
  return `${user.uid}_${workoutId}`;
}

let ana: User, ben: User, cal: User, dee: User;

beforeAll(async () => {
  [ana, ben, cal, dee] = await Promise.all(['Ana', 'Ben', 'Cal', 'Dee'].map((n) => makeUser(`${n}${run}`)));
}, 60_000);

beforeEach(() => {
  state.prefs.clear();
});

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

describe('Blocking', () => {
  it('ends follows both ways, and stops follows and comments until unblocked', async () => {
    await mutual(ana, ben);
    await mutual(ben, ana);
    const postId = await share(ana, `blk-${run}`, 'public');

    as(ana);
    await social.blockUser(ana.uid, ben.uid);
    expect(await gone(ana.db, `follows/${ana.uid}_${ben.uid}`)).toBe(true);
    expect(await gone(ana.db, `follows/${ben.uid}_${ana.uid}`)).toBe(true);
    const blocked = await until<string[]>((onChange, onError) => social.subscribeBlocks(ana.uid, onChange, onError));
    expect(blocked).toEqual([ben.uid]);

    // Ben can't follow Ana back or comment on her posts; Ana can't follow Ben either.
    as(ben);
    await expect(social.requestFollow(ben.uid, ana.uid)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(social.addComment(ben.uid, ben.name, postId, 'Hi')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    // Ben can't see who blocked him.
    await expect(getDocs(collection(ben.db, 'blocks'))).rejects.toMatchObject({ code: 'permission-denied' });
    as(ana);
    await expect(social.requestFollow(ana.uid, ben.uid)).rejects.toMatchObject({ code: 'permission-denied' });

    // Counts drop for both once the follows end.
    await counts(cal, ana, 0, 0);
    await counts(cal, ben, 0, 0);

    as(ana);
    await social.unblockUser(ana.uid, ben.uid);
    await until<string[]>(
      (onChange, onError) => social.subscribeBlocks(ana.uid, onChange, onError),
      (list) => list.length === 0,
    );
    as(ben);
    await social.requestFollow(ben.uid, ana.uid);
    await social.addComment(ben.uid, ben.name, postId, 'Back again');
    await social.unfollow(ben.uid, ana.uid);
  }, 60_000);

  it('blocks someone you have no follows with', async () => {
    as(cal);
    await social.blockUser(cal.uid, dee.uid);
    as(dee);
    await expect(social.requestFollow(dee.uid, cal.uid)).rejects.toMatchObject({ code: 'permission-denied' });
    as(cal);
    await social.unblockUser(cal.uid, dee.uid);
  });
});

describe('Reporting', () => {
  it('files user, post and comment reports nobody can read back', async () => {
    const postId = await share(ana, `rep-${run}`, 'public');
    as(ben);
    await social.addComment(ben.uid, ben.name, postId, 'Spammy');
    const comments = await until<Comment[]>(
      (onChange, onError) => social.subscribeComments(postId, onChange, onError),
      (list) => list.length > 0,
    );

    as(cal);
    await social.reportContent(cal.uid, { kind: 'user', targetUid: ana.uid }, 'harassment');
    await social.reportContent(cal.uid, { kind: 'post', targetUid: ana.uid, postId }, 'spam', 'Selling stuff');
    await social.reportContent(
      cal.uid,
      { kind: 'comment', targetUid: ben.uid, postId, commentId: comments[0].id },
      'other',
      'x'.repeat(800), // trimmed to the limit
    );
    await expect(getDocs(collection(cal.db, 'reports'))).rejects.toMatchObject({ code: 'permission-denied' });
    // Can't report yourself.
    await expect(
      social.reportContent(cal.uid, { kind: 'user', targetUid: cal.uid }, 'spam'),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('Editing and deleting a post', () => {
  it('lets the owner change the caption and who sees it, and nobody else', async () => {
    await mutual(dee, cal);
    const postId = await share(cal, `edit-${run}`, 'followers');

    as(cal);
    await social.updatePost(postId, { caption: '  New PR on bench!  ', visibility: 'public' });
    as(ana);
    // Ana doesn't follow Cal, so she sees it only once it's public.
    const seen = await until<Post | null>(
      (onChange, onError) => social.subscribePost(postId, onChange, onError),
      (post) => post?.caption === 'New PR on bench!',
    );
    expect(seen?.visibility).toBe('public');

    as(cal);
    await social.updatePost(postId, { caption: '', visibility: 'followers' });
    as(dee);
    const cleared = await until<Post | null>(
      (onChange, onError) => social.subscribePost(postId, onChange, onError),
      (post) => post?.visibility === 'followers',
    );
    expect(cleared?.caption).toBeUndefined();
    // Dee follows Cal but can't edit his post.
    await expect(social.updatePost(postId, { caption: 'Mine', visibility: 'public' })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    as(ana);
    expect(await gone(ana.db, `posts/${postId}`)).toBe(true);
  });

  it('lets only the owner delete it', async () => {
    const postId = await share(dee, `del-${run}`, 'public');
    as(ana);
    await expect(social.deletePost(postId)).rejects.toMatchObject({ code: 'permission-denied' });
    as(dee);
    await social.deletePost(postId);
    as(ana);
    expect(await gone(ana.db, `posts/${postId}`)).toBe(true);
  });
});

describe('Follower counts', () => {
  it('counts accepted follows through request, accept, unfollow and remove', async () => {
    const [fay, gus] = await Promise.all([makeUser(`Fay${run}`), makeUser(`Gus${run}`)]);
    as(fay);
    await social.requestFollow(fay.uid, gus.uid);
    // A pending request doesn't count.
    as(gus);
    await social.acceptFollower(gus.uid, fay.uid);
    await counts(gus, gus, 1, 0);
    await counts(gus, fay, 0, 1);

    as(fay);
    await social.unfollow(fay.uid, gus.uid);
    await counts(fay, gus, 0, 0);
    await counts(fay, fay, 0, 0);

    // Request, then the request is declined: never counted.
    await social.requestFollow(fay.uid, gus.uid);
    as(gus);
    await social.removeFollower(gus.uid, fay.uid);
    // Accepted, then removed by the followee.
    as(fay);
    await social.requestFollow(fay.uid, gus.uid);
    as(gus);
    await social.acceptFollower(gus.uid, fay.uid);
    await counts(gus, gus, 1, 0);
    await social.removeFollower(gus.uid, fay.uid);
    await counts(gus, gus, 0, 0);
    await counts(gus, fay, 0, 0);
  }, 90_000);

  it('drops the other side’s counts when an account is deleted', async () => {
    const [hal, eve] = await Promise.all([makeUser(`Hal${run}`), makeUser(`Eve${run}`)]);
    await mutual(hal, eve);
    await mutual(eve, hal);
    await counts(hal, hal, 1, 1);
    as(eve);
    await social.blockUser(eve.uid, dee.uid);
    await social.reportContent(eve.uid, { kind: 'user', targetUid: dee.uid }, 'spam');
    expect(await adminExists(`blocks/${eve.uid}_${dee.uid}`)).toBe(true);

    await httpsCallable(eve.functions, 'deleteAccount', { timeout: 120_000 })({ confirmation: true });

    await counts(hal, hal, 0, 0);
    expect(await gone(hal.db, `profiles/${eve.uid}`)).toBe(true);
    // Eve's blocks went with her account.
    expect(await poll(async () => !(await adminExists(`blocks/${eve.uid}_${dee.uid}`)))).toBe(true);
  }, 120_000);

  it('recountFollows fills in counts on a profile that has none', async () => {
    const ivy = await makeUser(`Ivy${run}`);
    as(ivy);
    expect((await social.loadProfile(ivy.uid))?.hasCounts).toBe(false);
    await mutual(ana, ivy);
    as(ivy);
    // The trigger fills them in too; recount gives the same answer.
    const result = await social.recountFollows();
    expect(result).toEqual({ followerCount: 1, followingCount: 0 });
    const profile = await counts(ivy, ivy, 1, 0);
    expect(profile?.hasCounts).toBe(true);
    // Only when signed in.
    const anon = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `anon-${run}`);
    const anonFunctions = getFunctions(anon, 'us-east4');
    connectFunctionsEmulator(anonFunctions, HOST, 5001);
    await expect(httpsCallable(anonFunctions, 'recountFollows')({})).rejects.toMatchObject({
      code: 'functions/unauthenticated',
    });
    await deleteApp(anon);
  }, 60_000);

  it('recountFollows fills in someone else’s counts only while they have none', async () => {
    const [jo, kit] = await Promise.all([makeUser(`Jo${run}`), makeUser(`Kit${run}`)]);
    await mutual(jo, kit);
    await mutual(kit, jo);
    await counts(ana, jo, 1, 1);
    // Like a profile from before counts existed, whose owner hasn't opened the app since.
    await stripCounts(jo.uid);
    as(ana);
    expect((await social.loadProfile(jo.uid))?.hasCounts).toBe(false);

    // Anyone looking at the profile can have them filled in.
    expect(await social.recountFollows(jo.uid)).toEqual({ followerCount: 1, followingCount: 1 });
    expect((await counts(ana, jo, 1, 1))?.hasCounts).toBe(true);

    // Once kept, another member's call doesn't rewrite them: it only reports them.
    await adminPatch(`profiles/${jo.uid}`, { followerCount: { integerValue: '7' } });
    expect(await social.recountFollows(jo.uid)).toEqual({ followerCount: 7, followingCount: 1 });
    await counts(ana, jo, 7, 1);
    // Their own recount still fixes them.
    as(jo);
    expect(await social.recountFollows()).toEqual({ followerCount: 1, followingCount: 1 });

    // A missing member, or a malformed id, changes nothing.
    as(ana);
    expect(await social.recountFollows(`nobody-${run}`)).toEqual({ followerCount: 0, followingCount: 0 });
    expect(await adminExists(`profiles/nobody-${run}`)).toBe(false);
    await expect(social.recountFollows('bad/id')).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
  }, 90_000);
});
