import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end checks for the listFollows callable behind a member's Followers and Following
 * lists, against the running emulators (auth, Firestore, Functions). Uses the app's social.ts.
 *
 * Run: npx vitest run tests/e2e/follows-list.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

type Services = { auth: Auth; db: Firestore; functions: Functions };

const state = vi.hoisted(() => ({
  current: null as Services | null,
  prefs: new Map<string, string>(),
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
  loadWorkoutHistory: async () => [],
}));

const social = await import('../../src/backend/social');

type User = Services & { uid: string; name: string; app: FirebaseApp };
const users: User[] = [];
const run = `fl${Date.now().toString(36)}`;

const answers = {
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

async function makeUser(name: string, onboard = true): Promise<User> {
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
  if (onboard) {
    await httpsCallable(functions, 'completeOnboarding')({
      answers: { ...answers, displayName: `${name} ${run}` },
      timezone: 'America/New_York',
    });
  }
  return user;
}

function as(user: User) {
  state.current = user;
}

/** `a` follows `b`, and `b` accepts. */
async function follow(a: User, b: User, accept = true) {
  as(a);
  await social.requestFollow(a.uid, b.uid);
  if (!accept) return;
  as(b);
  await social.acceptFollower(b.uid, a.uid);
}

async function list(viewer: User, of: User, which: 'followers' | 'following') {
  as(viewer);
  return social.loadFollowList(of.uid, which);
}

const uids = (people: { uid: string }[]) => people.map((person) => person.uid).sort();

let ana: User, ben: User, cal: User, dee: User, eve: User, fay: User, gus: User;

beforeAll(async () => {
  [ana, ben, cal, dee, eve, fay, gus] = await Promise.all(
    ['Ana', 'Ben', 'Cal', 'Dee', 'Eve', 'Fay', 'Gus'].map((name) => makeUser(name)),
  );
  // Ben's followers: Ana, Cal, Eve, Fay (accepted) and Dee (still pending).
  await follow(ana, ben);
  await follow(cal, ben);
  await follow(eve, ben);
  await follow(fay, ben);
  await follow(dee, ben, false);
  // Ben follows Ana and Cal.
  await follow(ben, ana);
  await follow(ben, cal);
}, 60000);

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

describe('listFollows', () => {
  it("returns another member's accepted followers and following, with names", async () => {
    const followers = await list(gus, ben, 'followers');
    expect(followers.hidden).toBe(false);
    expect(uids(followers.people)).toEqual(uids([ana, cal, eve, fay]));
    expect(followers.people.find((person) => person.uid === ana.uid)?.displayName).toBe(`Ana ${run}`);
    expect(followers.people.every((person) => person.handle === null || typeof person.handle === 'string')).toBe(true);

    const following = await list(gus, ben, 'following');
    expect(uids(following.people)).toEqual(uids([ana, cal]));
  });

  it('includes the caller in a list they belong to', async () => {
    const followers = await list(ana, ben, 'followers');
    expect(uids(followers.people)).toContain(ana.uid);
  });

  it('leaves out people the caller blocked, or who blocked the caller', async () => {
    // Eve blocks Gus; Gus blocks Fay. Neither touches their follows of Ben.
    as(eve);
    await social.blockUser(eve.uid, gus.uid);
    as(gus);
    await social.blockUser(gus.uid, fay.uid);

    const seenByGus = await list(gus, ben, 'followers');
    expect(uids(seenByGus.people)).toEqual(uids([ana, cal]));
    // Others still see them.
    const seenByAna = await list(ana, ben, 'followers');
    expect(uids(seenByAna.people)).toEqual(uids([ana, cal, eve, fay]));

    as(eve);
    await social.unblockUser(eve.uid, gus.uid);
    as(gus);
    await social.unblockUser(gus.uid, fay.uid);
  });

  it('hides the lists between people who blocked each other', async () => {
    as(dee);
    await social.blockUser(dee.uid, ben.uid);
    const blocker = await list(dee, ben, 'followers');
    expect(blocker).toEqual({ hidden: true, people: [], truncated: false });
    const blocked = await list(ben, dee, 'following');
    expect(blocked).toEqual({ hidden: true, people: [], truncated: false });
    as(dee);
    await social.unblockUser(dee.uid, ben.uid);
  });

  it('hides the lists of a member with social off, and leaves them out of others’ lists', async () => {
    as(cal);
    await social.setSocialEnabled(cal.uid, false);
    try {
      expect(await list(gus, cal, 'followers')).toEqual({ hidden: true, people: [], truncated: false });
      expect(uids((await list(gus, ben, 'followers')).people)).toEqual(uids([ana, eve, fay]));
      // Their own lists still come back, and they still see themselves.
      expect((await list(cal, cal, 'followers')).hidden).toBe(false);
      expect(uids((await list(cal, ben, 'followers')).people)).toContain(cal.uid);
    } finally {
      as(cal);
      await social.setSocialEnabled(cal.uid, true);
    }
  });

  it('turns away the signed-out, members still setting up, and bad requests', async () => {
    const newbie = await makeUser('Newbie', false);
    as(newbie);
    await expect(social.loadFollowList(ben.uid, 'followers')).rejects.toMatchObject({
      code: 'functions/permission-denied',
    });
    as(gus);
    await expect(
      social.loadFollowList(ben.uid, 'everyone' as 'followers'),
    ).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    await expect(social.loadFollowList('no/such', 'followers')).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
    await expect(social.loadFollowList('nobody-here', 'followers')).rejects.toMatchObject({
      code: 'functions/not-found',
    });
    await gus.auth.signOut();
    await expect(social.loadFollowList(ben.uid, 'followers')).rejects.toMatchObject({
      code: 'functions/unauthenticated',
    });
  });
});
