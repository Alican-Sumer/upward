/**
 * End-to-end check of push notifications against the running emulators. Real client code
 * (social.ts, party.ts) does the follows, comments, kudos and parties; the Cloud Functions
 * triggers in functions/src/notifications.ts would send a push for each. In the emulator they
 * write each would-be message to `pushLog` instead, which this test reads with rules off.
 *
 * Every user is new for this run, and nothing is ever cleared, so the app's demo data is safe.
 *
 * Run: npx vitest run tests/e2e/push.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import type * as P from '../../src/backend/party';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 });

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
const party = await import('../../src/backend/party');

type User = Services & { uid: string; name: string; app: FirebaseApp; token: string };
const users: User[] = [];
let admin: RulesTestEnvironment;

const run = Date.now().toString(36);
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
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `push-${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createUserWithEmailAndPassword(auth, `push-${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
  await httpsCallable(functions, 'completeOnboarding')({
    answers: { ...validAnswers, displayName: name },
    timezone: 'America/New_York',
  });
  const user = { app, auth, db, functions, uid: cred.user.uid, name, token: `ExponentPushToken[test-${name.toLowerCase()}-${run}]` };
  users.push(user);
  return user;
}

const as = (user: User) => {
  state.current = user;
};

/** Registers the user's (fake) device, as the app does, with optional preferences. */
async function register(user: User, prefs?: Record<string, boolean>) {
  await setDoc(doc(user.db, 'pushSettings', user.uid), {
    tokens: [user.token],
    ...(prefs ? { prefs } : {}),
    updatedAt: serverTimestamp(),
  });
}

type Log = { to: string; uid: string; type: string; title: string; body: string; url: string };

async function logsFor(uid: string): Promise<Log[]> {
  let logs: Log[] = [];
  await admin.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDocs(query(collection(context.firestore(), 'pushLog'), where('uid', '==', uid)));
    logs = snapshot.docs.map((d) => d.data() as Log);
  });
  return logs;
}

/** Waits for a pushLog entry for `uid` that passes `test`. */
async function waitForLog(uid: string, test: (log: Log) => boolean, ms = 15_000): Promise<Log> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const found = (await logsFor(uid)).find(test);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`No push logged for ${uid}`);
}

/** Gives the triggers time to run, then the logs for `uid` that pass `test` (expected none). */
async function settledLogs(uid: string, test: (log: Log) => boolean, ms = 5_000) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  return (await logsFor(uid)).filter(test);
}

const workout = (id: string) => ({
  id,
  routine: 'Push Day',
  session: 'Strength',
  startedAt: new Date().toISOString(),
  durationSec: 2400,
  localDayKey: undefined,
  exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg' }] }],
});

const routine = {
  id: 'push',
  name: 'Push Day',
  session: 'Strength',
  summary: '1 exercise',
  exercises: [{ name: 'Bench Press', sets: 3, reps: 8 }],
} as unknown as P.PartyRoutine;

// Ana and Ben are the main pair. Cal has notifications switched off, Dee has follow requests
// off, Eve has blocked Ana.
let ana: User, ben: User, cal: User, dee: User, eve: User;
let postId = '';

beforeAll(async () => {
  admin = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: 8180 } });
  [ana, ben, cal, dee, eve] = await Promise.all(
    ['Ana', 'Ben', 'Cal', 'Dee', 'Eve'].map((n) => makeUser(`P${n}${run}`)),
  );
  await Promise.all([
    register(ana),
    register(ben),
    register(cal, { enabled: false }),
    register(dee, { enabled: true, followRequests: false }),
    register(eve),
  ]);
}, 60_000);

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
  // Only tears down the test apps; never clears the shared emulator.
  await admin?.cleanup();
});

describe('follows', () => {
  it('a follow request notifies the followee, linking to Friends', async () => {
    as(ana);
    await social.requestFollow(ana.uid, ben.uid);
    const log = await waitForLog(ben.uid, (l) => l.type === 'followRequests');
    expect(log).toMatchObject({
      to: ben.token,
      url: 'upward://friends',
      title: 'New follow request',
      body: `${ana.name} wants to follow you`,
    });
  });

  it('accepting notifies the follower, linking to the accepter’s profile', async () => {
    as(ben);
    await social.acceptFollower(ben.uid, ana.uid);
    const log = await waitForLog(ana.uid, (l) => l.type === 'newFollowers');
    expect(log).toMatchObject({ to: ana.token, url: `upward://user/${ben.uid}` });
    expect(log.body).toContain(ben.name);
  });

  it('respects the master switch and per-type switches', async () => {
    as(ana);
    await social.requestFollow(ana.uid, cal.uid);
    await social.requestFollow(ana.uid, dee.uid);
    // Dee still gets other kinds: accepting Dee's own request to Ana notifies Dee.
    as(dee);
    await social.requestFollow(dee.uid, ana.uid);
    as(ana);
    await social.acceptFollower(ana.uid, dee.uid);
    await waitForLog(dee.uid, (l) => l.type === 'newFollowers');
    expect(await settledLogs(cal.uid, () => true, 3_000)).toHaveLength(0);
    expect((await logsFor(dee.uid)).filter((l) => l.type === 'followRequests')).toHaveLength(0);
  });

  it('nothing is sent to someone who blocked the actor', async () => {
    // Eve blocked Ana (CONTRACT: blocks/{blockerUid}_{blockedUid}). The follow is written
    // straight to the database, so this checks the trigger even if the rules would refuse it.
    await admin.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'blocks', `${eve.uid}_${ana.uid}`), {
        blockerUid: eve.uid, blockedUid: ana.uid, createdAt: new Date(),
      });
      await setDoc(doc(db, 'follows', `${ana.uid}_${eve.uid}`), {
        followerUid: ana.uid, followeeUid: eve.uid, status: 'pending', createdAt: new Date(), updatedAt: new Date(),
      });
    });
    expect(await settledLogs(eve.uid, () => true)).toHaveLength(0);
  });
});

describe('comments and kudos', () => {
  it('a comment notifies the post owner, linking to the post', async () => {
    as(ben);
    state.prefs.clear();
    state.history = [workout(`push-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    postId = `${ben.uid}_push-${run}`;
    expect((await getDoc(doc(ben.db, 'posts', postId))).exists()).toBe(true);

    as(ana);
    await social.addComment(ana.uid, ana.name, postId, 'Strong session!');
    const log = await waitForLog(ben.uid, (l) => l.type === 'comments');
    expect(log).toMatchObject({
      url: `upward://post/${postId}`,
      body: `${ana.name} commented: Strong session!`,
    });
  });

  it('kudos notify the post owner', async () => {
    as(ana);
    await social.setKudos(ana.uid, postId, true);
    const log = await waitForLog(ben.uid, (l) => l.type === 'kudos');
    expect(log.url).toBe(`upward://post/${postId}`);
    expect(log.body).toContain(ana.name);
  });

  it('your own comments and kudos notify nobody', async () => {
    as(ben);
    await social.addComment(ben.uid, ben.name, postId, 'Talking to myself');
    await social.setKudos(ben.uid, postId, true);
    const own = await settledLogs(ben.uid, (l) => (l.type === 'comments' || l.type === 'kudos'));
    // Only Ana's comment and kudos from above.
    expect(own).toHaveLength(2);
  });
});

describe('Party Queue', () => {
  let partyId = '';

  it('an invite notifies each invited friend, linking to the party', async () => {
    as(ana);
    partyId = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    const log = await waitForLog(ben.uid, (l) => l.type === 'partyInvites');
    expect(log).toMatchObject({
      url: `upward://workout?party=${partyId}`,
      body: `${ana.name} invited you to Party Queue`,
    });
    expect((await logsFor(ana.uid)).filter((l) => l.type === 'partyInvites')).toHaveLength(0);
  });

  it('going live notifies the joined guests, not the leader', async () => {
    as(ben);
    await party.joinParty(partyId, ben.uid);
    as(ana);
    await party.confirmRoutine(partyId, routine, 1);
    await party.setPartyStatus(partyId, 'live');
    const log = await waitForLog(ben.uid, (l) => l.type === 'partyUpdates');
    expect(log.url).toBe(`upward://workout?party=${partyId}`);
    expect(log.body).toContain('Push Day');
    expect(await settledLogs(ana.uid, (l) => l.type === 'partyUpdates', 2_000)).toHaveLength(0);
    await party.setPartyStatus(partyId, 'ended');
  });
});

describe('token hygiene', () => {
  it('a device token moves to whoever registers it last', async () => {
    as(dee);
    await setDoc(doc(dee.db, 'pushSettings', dee.uid), { tokens: [dee.token, eve.token], updatedAt: serverTimestamp() });
    const end = Date.now() + 15_000;
    let tokens: string[] = [eve.token];
    while (Date.now() < end && tokens.includes(eve.token)) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      tokens = (await getDoc(doc(eve.db, 'pushSettings', eve.uid))).data()?.tokens ?? [];
    }
    expect(tokens).not.toContain(eve.token);
  });

  it('deleting the account deletes its push settings', async () => {
    as(eve);
    await httpsCallable(eve.functions, 'deleteAccount')({ confirmation: true });
    let exists = true;
    const end = Date.now() + 15_000;
    while (Date.now() < end && exists) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await admin.withSecurityRulesDisabled(async (context) => {
        exists = (await getDoc(doc(context.firestore(), 'pushSettings', eve.uid))).exists();
      });
    }
    expect(exists).toBe(false);
  });
});
