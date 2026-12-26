import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of push notifications against the running emulators. Real client code
 * (social.ts, party.ts, push.ts) does the follows, comments, kudos, parties, presence and mutes
 * where the rules allow it; the rest is written straight to the database with rules off. The
 * Cloud Functions in functions/src/notifications.ts (and the level-up hook in xp.ts) would send
 * a push for each; in the emulator they write each would-be Expo message to `pushLog` instead,
 * which this test reads with rules off.
 *
 * Every user is new for this run, and nothing is ever cleared, so the app's demo data is safe.
 *
 * Run: npx vitest run tests/e2e/push.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import type * as P from '../../src/backend/party';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { awardWorkout, levelForXp, readXpState, sanitizeXpWorkout, xpForLevel, type XpWorkout } from '../../shared/xp';

vi.setConfig({ testTimeout: 90_000 });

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

vi.mock('react-native', () => ({ Linking: { openSettings: vi.fn() }, Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));
vi.mock('expo-constants', () => ({ default: {} }));

const social = await import('../../src/backend/social');
const party = await import('../../src/backend/party');
const push = await import('../../src/backend/push');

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

let made = 0;
async function makeUser(label: string, prefs?: Record<string, boolean> | null): Promise<User> {
  const name = `${label}${run}`;
  const key = `${label.toLowerCase()}${made++}-${run}`;
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `push-${key}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `push-${key}@example.test`, 'test-pass-123');
  await httpsCallable(functions, 'completeOnboarding')({
    answers: { ...validAnswers, displayName: name },
    timezone: 'America/New_York',
  });
  const user = { app, auth, db, functions, uid: cred.user.uid, name, token: `ExponentPushToken[t-${key}]` };
  users.push(user);
  // null: no device registered at all.
  if (prefs !== null) await register(user, prefs);
  return user;
}

const users$ = (labels: string[], prefs?: Record<string, boolean>) =>
  Promise.all(labels.map((label) => makeUser(label, prefs)));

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

async function asAdmin<T>(fn: (db: Firestore) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await admin.withSecurityRulesDisabled(async (context) => {
    result = await fn(context.firestore() as unknown as Firestore);
  });
  return result as T;
}

type Log = {
  to: string;
  uid: string;
  type: string;
  kind: string;
  title: string;
  body: string;
  url: string;
  data: Record<string, unknown>;
  categoryId?: string;
  interruptionLevel: string;
  threadId?: string;
  collapseId?: string;
  tag?: string;
  sound?: string;
  priority?: string;
  createdAt?: Timestamp;
};

async function logsFor(uid: string): Promise<Log[]> {
  const logs = await asAdmin(async (db) =>
    (await getDocs(query(collection(db, 'pushLog'), where('uid', '==', uid)))).docs.map((d) => d.data() as Log),
  );
  return logs.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
}

const ofKind = (kind: string) => (log: Log) => log.kind === kind;

/** Waits until `uid` has at least `count` logs that pass `test`; returns them (oldest first). */
async function waitForLogs(uid: string, test: (log: Log) => boolean, count = 1, ms = 20_000): Promise<Log[]> {
  const end = Date.now() + ms;
  let found: Log[] = [];
  while (Date.now() < end) {
    found = (await logsFor(uid)).filter(test);
    if (found.length >= count) return found;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Expected ${count} push(es) for ${uid}, got ${found.length}`);
}

const waitForLog = async (uid: string, test: (log: Log) => boolean) => (await waitForLogs(uid, test))[0];

/** Gives the triggers time to run, then the logs for `uid` that pass `test`. */
async function settledLogs(uid: string, test: (log: Log) => boolean = () => true, ms = 5_000) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  return (await logsFor(uid)).filter(test);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `a` follows `b`, accepted (with the real client: a asks, b accepts). */
async function follow(a: User, b: User) {
  as(a);
  await social.requestFollow(a.uid, b.uid);
  as(b);
  await social.acceptFollower(b.uid, a.uid);
}

async function mutual(a: User, b: User) {
  await follow(a, b);
  await follow(b, a);
}

/** A follow created already accepted (a public account), straight in the database. */
const publicFollow = (a: User, b: User) =>
  asAdmin((db) =>
    setDoc(doc(db, 'follows', `${a.uid}_${b.uid}`), {
      followerUid: a.uid, followeeUid: b.uid, status: 'accepted', createdAt: new Date(), updatedAt: new Date(),
    }),
  );

const pendingFollow = (a: User, b: User) =>
  asAdmin((db) =>
    setDoc(doc(db, 'follows', `${a.uid}_${b.uid}`), {
      followerUid: a.uid, followeeUid: b.uid, status: 'pending', createdAt: new Date(), updatedAt: new Date(),
    }),
  );

const block = (blocker: User, blocked: User) =>
  asAdmin((db) =>
    setDoc(doc(db, 'blocks', `${blocker.uid}_${blocked.uid}`), {
      blockerUid: blocker.uid, blockedUid: blocked.uid, createdAt: new Date(),
    }),
  );

let posts = 0;
async function makePost(owner: User, title = 'Leg day') {
  const id = `${owner.uid}_post${posts++}`;
  await asAdmin((db) => setDoc(doc(db, 'posts', id), { ownerUid: owner.uid, title, kudosCount: 0, commentCount: 0 }));
  return id;
}

let comments = 0;
async function comment(postId: string, author: User, text = 'Nice one') {
  const id = `c${comments++}`;
  await asAdmin((db) =>
    setDoc(doc(db, 'posts', postId, 'comments', id), {
      authorUid: author.uid, authorName: author.name, text, createdAt: new Date(),
    }),
  );
  return id;
}

const kudos = (postId: string, giver: User) =>
  asAdmin((db) => setDoc(doc(db, 'posts', postId, 'kudos', giver.uid), { uid: giver.uid, createdAt: new Date() }));
const unkudos = (postId: string, giver: User) =>
  asAdmin((db) => deleteDoc(doc(db, 'posts', postId, 'kudos', giver.uid)));

/** Starts the user's "training now" presence with the real client. */
async function startTraining(user: User, doing = 'Pull day') {
  as(user);
  await social.startPresence(user.uid, user.name, doing);
}
async function stopTraining(user: User) {
  as(user);
  await social.endPresence(user.uid);
}

const windowDoc = (uid: string, key: string) => `pushState/${uid}/windows/${key}`;
const setWindow = (uid: string, key: string, data: Record<string, unknown>) =>
  asAdmin((db) => updateDoc(doc(db, windowDoc(uid, key)), data));
const clearWindow = (uid: string, key: string) => asAdmin((db) => deleteDoc(doc(db, windowDoc(uid, key))));

const routine = {
  id: 'push',
  name: 'Push Day',
  session: 'Strength',
  summary: '1 exercise',
  exercises: [{ name: 'Bench Press', sets: 3, reps: 8 }],
} as unknown as P.PartyRoutine;

beforeAll(async () => {
  admin = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: 8180 } });
}, 60_000);

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
  // Only tears down the test apps; never clears the shared emulator.
  await admin?.cleanup();
});

// --- Follow requests and accepts -----------------------------------------------------------------

describe('follow requests', () => {
  it('notifies the followee with the follow-request category and the ids to act on it', async () => {
    const [ana, ben] = await users$(['Ana', 'Ben']);
    as(ana);
    await social.requestFollow(ana.uid, ben.uid);
    const log = await waitForLog(ben.uid, ofKind('followRequest'));
    expect(log).toMatchObject({
      to: ben.token,
      type: 'followRequests',
      title: ana.name,
      body: 'wants to follow you.',
      url: 'upward://friends',
      categoryId: 'follow_request',
      interruptionLevel: 'active',
      sound: 'default',
      threadId: 'follows',
      data: {
        url: 'upward://friends', type: 'followRequests', kind: 'followRequest',
        followId: `${ana.uid}_${ben.uid}`, followerUid: ana.uid,
      },
    });
    expect(push.pushUrlToPath(log.url)).toBe('/friends');
    // The ids are enough to accept from the notification with the existing client call.
    as(ben);
    await social.acceptFollower(ben.uid, log.data.followerUid as string);
    const accepted = await waitForLog(ana.uid, ofKind('followAccepted'));
    expect(accepted).toMatchObject({
      type: 'followRequests',
      title: ben.name,
      body: 'accepted your follow request. You can see their workouts now.',
      url: `upward://user/${ben.uid}`,
      categoryId: 'request_accepted',
      interruptionLevel: 'passive',
      data: { followId: `${ana.uid}_${ben.uid}`, uid: ben.uid, kind: 'followAccepted' },
    });
    expect(accepted.sound).toBeUndefined();
    // Accepting a request is not a "new follower" for either side.
    expect(await settledLogs(ben.uid, ofKind('newFollower'), 2_000)).toHaveLength(0);
  });

  it('counts friends in common', async () => {
    const [asker, target, pal] = await users$(['Ask', 'Tgt', 'Pal']);
    // The target follows Pal, and Pal follows the asker.
    await publicFollow(target, pal);
    await publicFollow(pal, asker);
    await pause(1_000);
    as(asker);
    await social.requestFollow(asker.uid, target.uid);
    const log = await waitForLog(target.uid, ofKind('followRequest'));
    expect(log.body).toBe('wants to follow you. You have 1 friend in common.');
  });

  it('drops a repeat after a cancel for 24 h', async () => {
    const [ana, ben] = await users$(['Rep', 'Rec']);
    as(ana);
    await social.requestFollow(ana.uid, ben.uid);
    await waitForLog(ben.uid, ofKind('followRequest'));
    await social.unfollow(ana.uid, ben.uid);
    await social.requestFollow(ana.uid, ben.uid);
    expect(await settledLogs(ben.uid, ofKind('followRequest'))).toHaveLength(1);
    // A day later it's announced again.
    await setWindow(ben.uid, `followRequest_${ana.uid}`, { sentAt: Date.now() - 25 * 3_600_000 });
    await social.unfollow(ana.uid, ben.uid);
    await social.requestFollow(ana.uid, ben.uid);
    await waitForLogs(ben.uid, ofKind('followRequest'), 2);
  });

  it('respects the master switch, the followRequests switch and default-on', async () => {
    const asker = await makeUser('Asker');
    const [off, typeOff, othersOff, noDevice] = await Promise.all([
      makeUser('Moff', { enabled: false }),
      makeUser('Froff', { followRequests: false }),
      // newFollowers off doesn't touch requests or accepts any more.
      makeUser('Nfoff', { newFollowers: false }),
      makeUser('Nodev', null),
    ]);
    as(asker);
    for (const user of [off, typeOff, othersOff, noDevice]) await social.requestFollow(asker.uid, user.uid);
    await waitForLog(othersOff.uid, ofKind('followRequest'));
    // Accepts go by followRequests too: the asker gets one for othersOff, typeOff's own ask is dropped.
    as(typeOff);
    await social.requestFollow(typeOff.uid, asker.uid);
    as(asker);
    await social.acceptFollower(asker.uid, typeOff.uid);
    as(othersOff);
    await social.acceptFollower(othersOff.uid, asker.uid);
    await waitForLog(asker.uid, (l) => l.kind === 'followAccepted' && l.data.uid === othersOff.uid);
    expect(await settledLogs(off.uid)).toHaveLength(0);
    expect(await logsFor(typeOff.uid)).toHaveLength(0);
    expect(await logsFor(noDevice.uid)).toHaveLength(0);
  });

  it('nothing between people where either blocked the other', async () => {
    const [ana, eve, fay] = await users$(['Bla', 'Bev', 'Bfa']);
    await block(eve, ana); // the recipient blocked the actor
    await block(ana, fay); // the actor blocked the recipient
    await pendingFollow(ana, eve);
    await pendingFollow(ana, fay);
    await Promise.all([eve, fay].map((u) => settledLogs(u.uid)));
    expect(await logsFor(eve.uid)).toHaveLength(0);
    expect(await logsFor(fay.uid)).toHaveLength(0);
  });
});

// --- New followers (public accounts) -------------------------------------------------------------

describe('new followers', () => {
  it('a follow created accepted notifies; several within the hour fold into one, in place', async () => {
    const [star, sam, tom, uma, vic] = await users$(['Star', 'Sam', 'Tom', 'Uma', 'Vic']);
    await publicFollow(sam, star);
    const first = await waitForLog(star.uid, ofKind('newFollower'));
    expect(first).toMatchObject({
      type: 'newFollowers',
      title: sam.name,
      body: 'started following you. Follow back?',
      url: `upward://user/${sam.uid}`,
      categoryId: 'new_follower',
      interruptionLevel: 'passive',
      collapseId: 'new-followers',
      tag: 'new-followers',
      data: { followId: `${sam.uid}_${star.uid}`, followerUid: sam.uid, uid: sam.uid, count: 1 },
    });
    await publicFollow(tom, star);
    await waitForLogs(star.uid, ofKind('newFollower'), 2);
    await publicFollow(uma, star);
    const logs = await waitForLogs(star.uid, ofKind('newFollower'), 3);
    const grouped = logs[2];
    expect(grouped).toMatchObject({
      title: 'New followers',
      body: `${sam.name} and 2 others started following you.`,
      url: `upward://follows/${star.uid}?tab=followers`,
      collapseId: 'new-followers',
      data: { count: 3 },
    });
    expect(grouped.categoryId).toBeUndefined();
    expect(push.pushUrlToPath(grouped.url)).toBe(`/follows/${star.uid}?tab=followers`);
    // After the hour, the next one stands alone again.
    await setWindow(star.uid, 'newFollowers', { since: Date.now() - 2 * 3_600_000 });
    await publicFollow(vic, star);
    const after = await waitForLogs(star.uid, ofKind('newFollower'), 4);
    expect(after[3]).toMatchObject({ title: vic.name, data: { count: 1 }, categoryId: 'new_follower' });
  });

  it('respects newFollowers off, and a pending follow is a request, not a new follower', async () => {
    const [off, priv, fan] = await Promise.all([makeUser('Nfo', { newFollowers: false }), makeUser('Priv'), makeUser('Fan')]);
    await publicFollow(fan, off);
    await pendingFollow(fan, priv);
    await waitForLog(priv.uid, ofKind('followRequest'));
    expect(await settledLogs(off.uid)).toHaveLength(0);
    expect((await logsFor(priv.uid)).filter(ofKind('newFollower'))).toHaveLength(0);
  });
});

// --- Comments and kudos --------------------------------------------------------------------------

describe('comments', () => {
  it('notifies the owner with the comment category, threaded per post (real client)', async () => {
    const [ana, ben] = await users$(['Coa', 'Cob']);
    await follow(ana, ben);
    as(ben);
    state.prefs.clear();
    state.history = [
      {
        id: `push-${run}`, routine: 'Push Day', session: 'Strength', startedAt: new Date().toISOString(),
        durationSec: 2400, localDayKey: undefined,
        exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg' }] }],
      },
    ];
    await social.shareLatestWorkout(ben.uid);
    const postId = `${ben.uid}_push-${run}`;
    const post = await getDoc(doc(ben.db, 'posts', postId));
    expect(post.exists()).toBe(true);
    const title = post.get('title') as string;

    as(ana);
    await social.addComment(ana.uid, ana.name, postId, 'Clean lockout on that last set.');
    await social.addComment(ana.uid, ana.name, postId, 'What was the top weight?');
    const [log, second] = await waitForLogs(ben.uid, ofKind('comment'), 2);
    const commentId = log.data.commentId as string;
    expect((await getDoc(doc(ben.db, 'posts', postId, 'comments', commentId))).exists()).toBe(true);
    expect(log).toMatchObject({
      type: 'comments',
      title: `${ana.name} on ${title}`,
      body: 'Clean lockout on that last set.',
      url: `upward://post/${postId}?comment=${commentId}`,
      categoryId: 'comment',
      interruptionLevel: 'active',
      threadId: `post-${postId}`,
      data: { postId, commentId, authorUid: ana.uid, kind: 'comment' },
    });
    expect(second.threadId).toBe(`post-${postId}`);
    expect(push.pushUrlToPath(log.url)).toBe(`/post/${postId}?comment=${commentId}`);

    // Your own comments notify nobody.
    as(ben);
    await social.addComment(ben.uid, ben.name, postId, 'Talking to myself');
    expect(await settledLogs(ben.uid, ofKind('comment'), 3_000)).toHaveLength(2);
  });

  it('respects comments off and filters the text', async () => {
    const [ana, owner, offOwner] = await Promise.all([makeUser('Cfa'), makeUser('Cfb'), makeUser('Cfc', { comments: false })]);
    const post = await makePost(owner);
    const offPost = await makePost(offOwner);
    await comment(post, ana, 'fuck yes');
    await comment(offPost, ana);
    const log = await waitForLog(owner.uid, ofKind('comment'));
    expect(log.body).not.toContain('fuck');
    expect(await settledLogs(offOwner.uid)).toHaveLength(0);
  });
});

describe('kudos', () => {
  it('the first in an hour notifies; later ones re-summarise in place', async () => {
    const [owner, maya, dan, pia, tim] = await users$(['Kow', 'Maya', 'Dan', 'Pia', 'Tim']);
    const postId = await makePost(owner, 'Leg day');
    await kudos(postId, maya);
    const first = await waitForLog(owner.uid, ofKind('kudos'));
    expect(first).toMatchObject({
      type: 'kudos',
      title: maya.name,
      body: 'gave you kudos on Leg day.',
      url: `upward://post/${postId}`,
      interruptionLevel: 'passive',
      threadId: `kudos-${postId}`,
      collapseId: `kudos-${postId}`,
      tag: `kudos-${postId}`,
      data: { postId, count: 1 },
    });
    expect(first.sound).toBeUndefined();
    expect(first.categoryId).toBeUndefined();

    await kudos(postId, dan);
    const two = await waitForLogs(owner.uid, ofKind('kudos'), 2);
    expect(two[1]).toMatchObject({
      title: 'Leg day',
      body: `${maya.name} and 1 other gave kudos.`,
      url: `upward://post/${postId}?focus=kudos`,
      collapseId: `kudos-${postId}`,
      data: { count: 2 },
    });
    await kudos(postId, pia);
    const three = await waitForLogs(owner.uid, ofKind('kudos'), 3);
    expect(three[2].body).toBe(`${maya.name} and 2 others gave kudos.`);
    // Taking kudos back and giving it again doesn't count twice.
    await unkudos(postId, dan);
    await kudos(postId, dan);
    expect(await settledLogs(owner.uid, ofKind('kudos'))).toHaveLength(3);
    // After the hour a new kudos is a first again.
    await setWindow(owner.uid, `kudos_${postId}`, { since: Date.now() - 2 * 3_600_000 });
    await kudos(postId, tim);
    const after = await waitForLogs(owner.uid, ofKind('kudos'), 4);
    expect(after[3]).toMatchObject({ title: tim.name, data: { count: 1 } });
  });

  it('kudos on different posts fold separately; respects kudos off and self-kudos', async () => {
    const [owner, giver, offOwner] = await Promise.all([makeUser('Kfa'), makeUser('Kfb'), makeUser('Kfc', { kudos: false })]);
    const [p1, p2, offPost] = await Promise.all([makePost(owner, 'Upper A'), makePost(owner, 'Upper B'), makePost(offOwner)]);
    await kudos(p1, giver);
    await kudos(p2, giver);
    await kudos(p1, owner);
    await kudos(offPost, giver);
    const logs = await waitForLogs(owner.uid, ofKind('kudos'), 2);
    expect(logs.map((l) => l.collapseId).sort()).toEqual([`kudos-${p1}`, `kudos-${p2}`].sort());
    expect(logs.every((l) => l.data.count === 1)).toBe(true);
    expect(await settledLogs(owner.uid, ofKind('kudos'))).toHaveLength(2);
    expect(await logsFor(offOwner.uid)).toHaveLength(0);
  });
});

// --- Party Queue ---------------------------------------------------------------------------------

describe('Party Queue', () => {
  it('invites each friend (active, party-invite), and goes live time-sensitively for those not already in', async () => {
    const [lead, ben, cal, dee] = await users$(['Pld', 'Pbe', 'Pca', 'Pde']);
    for (const friend of [ben, cal, dee]) await follow(lead, friend);
    as(lead);
    const partyId = await party.createParty({ uid: lead.uid, name: lead.name }, [
      { uid: ben.uid, name: ben.name },
      { uid: cal.uid, name: cal.name },
    ]);
    const invite = await waitForLog(ben.uid, ofKind('partyInvite'));
    expect(invite).toMatchObject({
      type: 'partyInvites',
      title: `${lead.name} invited you`,
      body: 'Party Queue, starting in the lobby now.',
      url: `upward://workout?party=${partyId}`,
      categoryId: 'party_invite',
      interruptionLevel: 'active',
      threadId: `party-${partyId}`,
      data: { partyId, leaderUid: lead.uid, kind: 'partyInvite' },
    });
    await waitForLog(cal.uid, ofKind('partyInvite'));

    // Ben and Cal join; Cal readies up (watching the lobby). Dee is added later.
    as(ben);
    await party.joinParty(partyId, ben.uid);
    as(cal);
    await party.joinParty(partyId, cal.uid);
    as(lead);
    await party.inviteMore({ id: partyId, memberUids: [lead.uid, ben.uid, cal.uid] }, [{ uid: dee.uid, name: dee.name }]);
    const late = await waitForLog(dee.uid, ofKind('partyInvite'));
    expect(late.body).toBe('Party Queue, starting in the lobby now. 2 friends are in.');
    await party.confirmRoutine(partyId, routine, 1);
    as(cal);
    await party.setReady(partyId, cal.uid, 1);
    as(lead);
    await party.setPartyStatus(partyId, 'live');

    const live = await waitForLog(ben.uid, ofKind('partyLive'));
    expect(live).toMatchObject({
      type: 'partyInvites',
      title: 'Party is live',
      body: `${lead.name}’s party started Push Day. Jump in before the first set ends.`,
      url: `upward://workout?party=${partyId}`,
      categoryId: 'party_live',
      interruptionLevel: 'time-sensitive',
      priority: 'high',
      threadId: `party-${partyId}`,
      data: { partyId, leaderUid: lead.uid },
    });
    await Promise.all([cal, dee, lead].map((u) => settledLogs(u.uid, ofKind('partyLive'), 3_000)));
    // Cal was already in; Dee never joined; the leader started it.
    expect(await logsFor(cal.uid).then((l) => l.filter(ofKind('partyLive')))).toHaveLength(0);
    expect(await logsFor(dee.uid).then((l) => l.filter(ofKind('partyLive')))).toHaveLength(0);
    expect(await logsFor(lead.uid).then((l) => l.filter((x) => x.type === 'partyInvites'))).toHaveLength(0);
    // One per party per person.
    expect((await logsFor(ben.uid)).filter(ofKind('partyInvite'))).toHaveLength(1);
    await party.setPartyStatus(partyId, 'ended');
  });

  it('partyInvites off stops both; a legacy partyUpdates false stops only the live one', async () => {
    const lead = await makeUser('Plg');
    const [off, legacy] = await Promise.all([
      makeUser('Poff', { partyInvites: false }),
      makeUser('Pleg', { partyUpdates: false }),
    ]);
    await follow(lead, off);
    await follow(lead, legacy);
    as(lead);
    const partyId = await party.createParty({ uid: lead.uid, name: lead.name }, [
      { uid: off.uid, name: off.name },
      { uid: legacy.uid, name: legacy.name },
    ]);
    await waitForLog(legacy.uid, ofKind('partyInvite'));
    for (const user of [off, legacy]) {
      as(user);
      await party.joinParty(partyId, user.uid);
    }
    as(lead);
    await party.confirmRoutine(partyId, routine, 1);
    await party.setPartyStatus(partyId, 'live');
    const partyKinds = (l: Log) => l.type === 'partyInvites';
    expect(await settledLogs(off.uid, partyKinds)).toHaveLength(0);
    expect((await logsFor(legacy.uid)).filter(partyKinds).map((l) => l.kind)).toEqual(['partyInvite']);
    await party.setPartyStatus(partyId, 'ended');
  });
});

// --- Friend training now -------------------------------------------------------------------------

describe('friend training now', () => {
  it('notifies mutual follows who switched it on, with the party id when the trainer leads a lobby', async () => {
    const [diego, fan, oneWay, defaults] = await Promise.all([
      makeUser('Diego'),
      makeUser('Ftfan', { friendTraining: true }),
      makeUser('Ftone', { friendTraining: true }),
      makeUser('Ftdef'),
    ]);
    await mutual(diego, fan);
    await mutual(diego, defaults); // default is off
    await follow(oneWay, diego); // not mutual
    await pause(1_500);

    await startTraining(diego, 'Pull day');
    const log = await waitForLog(fan.uid, ofKind('friendTraining'));
    expect(log).toMatchObject({
      type: 'friendTraining',
      title: `${diego.name} is training`,
      body: 'Pull day, started just now.',
      url: `upward://user/${diego.uid}`,
      categoryId: 'friend_training',
      interruptionLevel: 'active',
      data: { friendUid: diego.uid, kind: 'friendTraining' },
    });
    expect(log.data.partyId).toBeUndefined();
    expect(await settledLogs(oneWay.uid, ofKind('friendTraining'), 3_000)).toHaveLength(0);
    expect((await logsFor(defaults.uid)).filter(ofKind('friendTraining'))).toHaveLength(0);
    // An update while still active is not a new start.
    await startTraining(diego, 'Pull day');
    await stopTraining(diego);

    // Leading a lobby: the push carries the party.
    await clearWindow(fan.uid, 'friendTraining');
    as(diego);
    const partyId = await party.createParty({ uid: diego.uid, name: diego.name }, [{ uid: fan.uid, name: fan.name }]);
    await startTraining(diego, 'Pull day');
    const withParty = (await waitForLogs(fan.uid, ofKind('friendTraining'), 2))[1];
    expect(withParty).toMatchObject({
      body: 'Pull day, started just now. Join the party?',
      url: `upward://workout?party=${partyId}`,
      data: { friendUid: diego.uid, partyId },
    });
    await stopTraining(diego);
    as(diego);
    await party.setPartyStatus(partyId, 'ended');
  });

  it('at most 2 a day per recipient, once per friend', async () => {
    const recipient = await makeUser('Ftr', { friendTraining: true });
    const trainers = await users$(['Fta', 'Ftb', 'Ftc']);
    for (const trainer of trainers) await mutual(trainer, recipient);
    await pause(1_500);
    await startTraining(trainers[0]);
    await waitForLog(recipient.uid, ofKind('friendTraining'));
    // The same friend again the same day: dropped.
    await stopTraining(trainers[0]);
    await startTraining(trainers[0]);
    await startTraining(trainers[1]);
    await waitForLogs(recipient.uid, ofKind('friendTraining'), 2);
    await startTraining(trainers[2]);
    const logs = await settledLogs(recipient.uid, ofKind('friendTraining'));
    expect(logs.map((l) => l.data.friendUid)).toEqual([trainers[0].uid, trainers[1].uid]);
    await Promise.all(trainers.map(stopTraining));
  });

  it('never while the recipient is training, and not from a friend muted for today', async () => {
    const recipient = await makeUser('Ftm', { friendTraining: true });
    const [muted, other] = await users$(['Ftx', 'Fty']);
    await mutual(muted, recipient);
    await mutual(other, recipient);
    await pause(1_500);

    // Mid-workout: nothing.
    await startTraining(recipient, 'Legs');
    await startTraining(muted);
    expect(await settledLogs(recipient.uid, ofKind('friendTraining'))).toHaveLength(0);
    await stopTraining(recipient);
    await stopTraining(muted);

    // Mute from the notification (the client helper calls muteFriendToday).
    as(recipient);
    const result = await push.muteFriendToday(muted.uid);
    expect(result.friendUid).toBe(muted.uid);
    expect(result.mutedUntil).toBeGreaterThan(Date.now());
    expect(result.mutedUntil).toBeLessThanOrEqual(Date.now() + 36 * 3_600_000);
    const settings = await getDoc(doc(recipient.db, 'pushSettings', recipient.uid));
    expect(settings.get('mutedUntil')).toEqual({ [muted.uid]: result.mutedUntil });
    // The client can still save its prefs with mutedUntil on the doc, but can't touch mutedUntil.
    await push.savePushPrefs(recipient.uid, { ...push.DEFAULT_PUSH_PREFS, friendTraining: true });
    await expect(
      setDoc(doc(recipient.db, 'pushSettings', recipient.uid), { mutedUntil: { [muted.uid]: 1 }, updatedAt: serverTimestamp() }, { merge: true }),
    ).rejects.toThrow();

    await startTraining(muted);
    await startTraining(other);
    const logs = await waitForLogs(recipient.uid, ofKind('friendTraining'));
    expect(await settledLogs(recipient.uid, ofKind('friendTraining'), 4_000)).toHaveLength(1);
    expect(logs[0].data.friendUid).toBe(other.uid);
    await stopTraining(muted);
    await stopTraining(other);

    // Bad input.
    as(recipient);
    await expect(push.muteFriendToday(recipient.uid)).rejects.toThrow();
    await expect(push.muteFriendToday('../x')).rejects.toThrow();
  });
});

// --- Nothing social mid-workout ------------------------------------------------------------------

describe('mid-workout', () => {
  it('drops social pushes while the recipient trains, but not their own party; resumes after', async () => {
    const [ben, ana, sam] = await users$(['Mwb', 'Mwa', 'Mws']);
    await follow(ana, ben); // so Ana can invite Ben to a party
    await pause(1_000);
    const before = (await logsFor(ben.uid)).length;
    const postId = await makePost(ben);
    await startTraining(ben, 'Legs');
    await comment(postId, ana);
    await kudos(postId, ana);
    await pendingFollow(sam, ben);
    as(ana);
    const partyId = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    await waitForLog(ben.uid, ofKind('partyInvite'));
    const during = (await settledLogs(ben.uid)).slice(before);
    expect(during.map((l) => l.kind)).toEqual(['partyInvite']);

    await stopTraining(ben);
    await comment(postId, ana, 'After the workout');
    const after = await waitForLog(ben.uid, ofKind('comment'));
    expect(after.body).toBe('After the workout');
    as(ana);
    await party.setPartyStatus(partyId, 'ended');
  });

  it('a stale presence (app killed hours ago) does not count as training', async () => {
    const [ben, ana] = await users$(['Msb', 'Msa']);
    const postId = await makePost(ben);
    await asAdmin((db) =>
      setDoc(doc(db, 'presence', ben.uid), {
        uid: ben.uid, name: ben.name, doing: 'Legs', active: true, updatedAt: Timestamp.fromMillis(Date.now() - 4 * 3_600_000),
      }),
    );
    await comment(postId, ana);
    await waitForLog(ben.uid, ofKind('comment'));
  });
});

// --- Social off, deleted accounts, rules ---------------------------------------------------------

describe('social off and deleted accounts', () => {
  it('nothing social to or from someone with social turned off', async () => {
    const [quiet, ana, loud, gone] = await users$(['Sqo', 'Sqa', 'Sql', 'Sqg']);
    await asAdmin(async (db) => {
      await updateDoc(doc(db, 'profiles', quiet.uid), { socialEnabled: false });
      await updateDoc(doc(db, 'profiles', gone.uid), { socialEnabled: false });
    });
    const quietPost = await makePost(quiet);
    const loudPost = await makePost(loud);
    await comment(quietPost, ana); // to someone social-off
    await comment(loudPost, gone); // from someone social-off
    await kudos(quietPost, ana);
    expect(await settledLogs(quiet.uid)).toHaveLength(0);
    expect(await logsFor(loud.uid)).toHaveLength(0);
  });

  it('nothing to or from an account being deleted; deleting removes push settings and state', async () => {
    const [eve, ana, zed] = await users$(['Dle', 'Dla', 'Dlz']);
    // Give Eve some rate-limit state first.
    await publicFollow(ana, eve);
    await waitForLog(eve.uid, ofKind('newFollower'));
    // Zed is mid-deletion: nothing from Zed.
    const anaPost = await makePost(ana);
    await asAdmin((db) => setDoc(doc(db, 'deletingAccounts', zed.uid), { requestedAt: new Date() }));
    await comment(anaPost, zed);
    expect(await settledLogs(ana.uid, ofKind('comment'))).toHaveLength(0);

    as(eve);
    await httpsCallable(eve.functions, 'deleteAccount')({ confirmation: true });
    const end = Date.now() + 20_000;
    let left = { settings: true, state: true };
    while (Date.now() < end && (left.settings || left.state)) {
      await pause(300);
      left = await asAdmin(async (db) => ({
        settings: (await getDoc(doc(db, 'pushSettings', eve.uid))).exists(),
        state: !(await getDocs(collection(db, 'pushState', eve.uid, 'windows'))).empty,
      }));
    }
    expect(left).toEqual({ settings: false, state: false });
    const before = (await logsFor(eve.uid)).length;
    await pendingFollow(ana, eve);
    expect(await settledLogs(eve.uid)).toHaveLength(before);
  });

  it('pushState is server only', async () => {
    const [owner, giver] = await users$(['Rso', 'Rsg']);
    const postId = await makePost(owner);
    await kudos(postId, giver);
    await waitForLog(owner.uid, ofKind('kudos'));
    const ref = doc(owner.db, 'pushState', owner.uid, 'windows', `kudos_${postId}`);
    await expect(getDoc(ref)).rejects.toThrow();
    await expect(setDoc(ref, { since: 0 })).rejects.toThrow();
    await expect(getDocs(collection(owner.db, 'pushState', owner.uid, 'windows'))).rejects.toThrow();
  });
});

// --- Level up ------------------------------------------------------------------------------------

describe('level up', () => {
  const HOUR = 3_600_000;
  const summary = (id: string, endedAt: number): XpWorkout => ({
    id, startedAt: endedAt - HOUR, endedAt, localDayKey: null, sets: 18, reps: 160, volumeKg: 7000,
    partySize: 0, tops: [{ key: 'bench press', score: 80 }],
  });
  const upload = (user: User, workout: XpWorkout) =>
    setDoc(doc(user.db, 'users', user.uid, 'xpWorkouts', workout.id), {
      ...workout,
      startedAt: Timestamp.fromMillis(workout.startedAt),
      endedAt: Timestamp.fromMillis(workout.endedAt),
      createdAt: serverTimestamp(),
    });
  async function waitForAward(user: User, id: string) {
    const end = Date.now() + 20_000;
    while (Date.now() < end) {
      if ((await getDoc(doc(user.db, 'users', user.uid, 'xpAwards', id))).exists()) return;
      await pause(250);
    }
    throw new Error('No award');
  }

  /**
   * Gives `user` a first workout (a replay: never announced), then sets their XP so `next`
   * lands `offset` XP past the next level (offset 0: exactly on it; -1: one short).
   */
  async function primeFor(user: User, next: XpWorkout, offset: number) {
    const first = summary('first', next.endedAt - 3 * 86_400_000);
    await upload(user, first);
    await waitForAward(user, 'first');
    const stored = await asAdmin(async (db) => (await getDoc(doc(db, 'users', user.uid, 'xpState', 'current'))).data());
    const xpState = readXpState(stored)!;
    const { award } = awardWorkout(xpState, sanitizeXpWorkout(next)!);
    expect(award.xp).toBeGreaterThan(0);
    const target = xpForLevel(levelForXp(xpState.xp).level + 1);
    const xp = target - award.xp + offset;
    await asAdmin(async (db) => {
      await updateDoc(doc(db, 'users', user.uid, 'xpState', 'current'), { xp });
      await updateDoc(doc(db, 'profiles', user.uid), { xp, level: levelForXp(xp).level });
    });
    return levelForXp(target).level;
  }

  it('a workout that lands exactly on a level announces it, once, to the profile level card', async () => {
    const user = await makeUser('Lvl');
    const next = summary('next', Date.now() - 60_000);
    const level = await primeFor(user, next, 0);
    expect((await logsFor(user.uid)).filter(ofKind('levelUp'))).toHaveLength(0); // the replay
    await upload(user, next);
    const log = await waitForLog(user.uid, ofKind('levelUp'));
    expect(log).toMatchObject({
      type: 'achievements',
      title: `Level ${level}`,
      url: 'upward://profile?focus=level',
      interruptionLevel: 'active',
      threadId: 'progress',
      data: { level, workoutId: 'next', kind: 'levelUp' },
    });
    expect(log.body.startsWith('That workout pushed you up a level.')).toBe(true);
    expect(log.categoryId).toBeUndefined();
    expect(push.pushUrlToPath(log.url)).toBe('/profile?focus=level');
    expect((await getDoc(doc(user.db, 'profiles', user.uid))).get('level')).toBe(level);
    expect(await settledLogs(user.uid, ofKind('levelUp'), 3_000)).toHaveLength(1);
  });

  it('one XP short: no level change, no push', async () => {
    const user = await makeUser('Lvs');
    const next = summary('next', Date.now() - 60_000);
    const level = await primeFor(user, next, -1);
    await upload(user, next);
    await waitForAward(user, 'next');
    expect(await settledLogs(user.uid, ofKind('levelUp'), 4_000)).toHaveLength(0);
    expect((await getDoc(doc(user.db, 'profiles', user.uid))).get('level')).toBe(level - 1);
  });

  it('respects achievements off and the master switch, but not social off', async () => {
    const [off, master, socialOff] = await Promise.all([
      makeUser('Lvo', { achievements: false }),
      makeUser('Lvm', { enabled: false }),
      makeUser('Lvq'),
    ]);
    await asAdmin((db) => updateDoc(doc(db, 'profiles', socialOff.uid), { socialEnabled: false }));
    await Promise.all(
      [off, master, socialOff].map(async (user) => {
        const next = summary('next', Date.now() - 60_000);
        await primeFor(user, next, 0);
        await upload(user, next);
        await waitForAward(user, 'next');
      }),
    );
    await waitForLog(socialOff.uid, ofKind('levelUp'));
    expect(await settledLogs(off.uid)).toHaveLength(0);
    expect(await logsFor(master.uid)).toHaveLength(0);
  });
});
