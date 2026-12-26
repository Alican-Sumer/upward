import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of real profile photos in iOS notifications, against the running emulators:
 * every person-sent push (functions/src/notifications.ts) is mutable and carries the sender's
 * uid, name and a signed `avatarUrl`; that link (functions/src/avatar.ts) serves the stored photo
 * as image/jpeg, and refuses tampered or expired links (403), members without a photo and
 * blocked pairs (404).
 *
 * Every user is new for this run, and nothing is ever cleared, so the app's demo data is safe.
 * The emulator signs with functions/.secret.local's AVATAR_URL_SECRET (the dev default).
 *
 * Run: (cd functions && npm run build) && npx vitest run tests/e2e/avatar.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteField,
  doc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { DEV_AVATAR_SECRET, signAvatar } from '../../functions/src/avatar';
import type * as P from '../../src/backend/party';

vi.setConfig({ testTimeout: 120_000 });

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

type Services = { auth: Auth; db: Firestore; functions: Functions };

const state = vi.hoisted(() => ({ current: null as Services | null }));

vi.mock('../../src/backend/firebase', () => ({
  FUNCTIONS_REGION: 'us-east4',
  SPARK_PREVIEW: false,
  getFirebaseServices: () => {
    if (!state.current) throw new Error('No user selected');
    return state.current;
  },
}));
vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async () => null,
  savePreference: async () => {},
  loadWorkoutHistory: async () => [],
}));
vi.mock('react-native', () => ({ Linking: { openSettings: vi.fn() }, Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));
vi.mock('expo-constants', () => ({ default: {} }));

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

let made = 0;
async function makeUser(label: string, prefs?: Record<string, boolean>): Promise<User> {
  const name = `${label}${run}`;
  const key = `${label.toLowerCase()}${made++}-${run}`;
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `avatar-${key}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `avatar-${key}@example.test`, 'test-pass-123');
  // Onboarding gives everyone one of the default avatars as their photo.
  await httpsCallable(functions, 'completeOnboarding')({ answers: { ...validAnswers, displayName: name }, timezone: 'UTC' });
  const user = { app, auth, db, functions, uid: cred.user.uid, name, token: `ExponentPushToken[a-${key}]` };
  users.push(user);
  await setDoc(doc(db, 'pushSettings', user.uid), { tokens: [user.token], ...(prefs ? { prefs } : {}), updatedAt: serverTimestamp() });
  return user;
}

const as = (user: User) => {
  state.current = user;
};

async function asAdmin<T>(fn: (db: Firestore) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await admin.withSecurityRulesDisabled(async (context) => {
    result = await fn(context.firestore() as unknown as Firestore);
  });
  return result as T;
}

type Log = { uid: string; kind: string; title: string; mutableContent?: boolean; data: Record<string, unknown> };

async function waitForLog(uid: string, kind: string, ms = 25_000): Promise<Log> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const logs = await asAdmin(async (db) =>
      (await getDocs(query(collection(db, 'pushLog'), where('uid', '==', uid)))).docs.map((d) => d.data() as Log),
    );
    const found = logs.find((log) => log.kind === kind);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Expected a ${kind} push for ${uid}`);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function follow(a: User, b: User) {
  as(a);
  await social.requestFollow(a.uid, b.uid);
  as(b);
  await social.acceptFollower(b.uid, a.uid);
}

/** The push names `sender` and links to their photo, signed for the recipient. */
function expectFrom(log: Log, sender: User, recipient: User) {
  expect(log.mutableContent).toBe(true);
  expect(log.data).toMatchObject({ senderUid: sender.uid, senderName: sender.name });
  const url = new URL(String(log.data.avatarUrl));
  expect(url.pathname).toBe(`/${PROJECT}/us-east4/avatar`);
  expect(url.searchParams.get('uid')).toBe(sender.uid);
  expect(url.searchParams.get('to')).toBe(recipient.uid);
  return url;
}

const routine = {
  id: 'push', name: 'Push Day', session: 'Strength', summary: '1 exercise',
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

describe('person pushes carry the sender’s photo', () => {
  it('follow request, accept, new follower, comment, kudos, party invite and live, friend training', async () => {
    const [ana, ben, cat] = await Promise.all([
      makeUser('Ava'),
      makeUser('Avb', { friendTraining: true }),
      makeUser('Avc'),
    ]);

    as(ana);
    await social.requestFollow(ana.uid, ben.uid);
    expectFrom(await waitForLog(ben.uid, 'followRequest'), ana, ben);
    as(ben);
    await social.acceptFollower(ben.uid, ana.uid);
    expectFrom(await waitForLog(ana.uid, 'followAccepted'), ben, ana);

    // A public follow (created accepted) is a new follower.
    await asAdmin((db) =>
      setDoc(doc(db, 'follows', `${cat.uid}_${ana.uid}`), {
        followerUid: cat.uid, followeeUid: ana.uid, status: 'accepted', createdAt: new Date(), updatedAt: new Date(),
      }),
    );
    expectFrom(await waitForLog(ana.uid, 'newFollower'), cat, ana);

    const postId = `${ana.uid}_avpost`;
    await asAdmin((db) => setDoc(doc(db, 'posts', postId), { ownerUid: ana.uid, title: 'Leg day', kudosCount: 0, commentCount: 0 }));
    await asAdmin((db) =>
      setDoc(doc(db, 'posts', postId, 'comments', 'c1'), { authorUid: ben.uid, authorName: ben.name, text: 'Nice', createdAt: new Date() }),
    );
    expectFrom(await waitForLog(ana.uid, 'comment'), ben, ana);
    await asAdmin((db) => setDoc(doc(db, 'posts', postId, 'kudos', ben.uid), { uid: ben.uid, createdAt: new Date() }));
    const kudos = await waitForLog(ana.uid, 'kudos');
    expectFrom(kudos, ben, ana);

    // Party: Ana leads, Ben is invited, joins, and it goes live.
    await follow(ben, ana);
    as(ana);
    const partyId = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    expectFrom(await waitForLog(ben.uid, 'partyInvite'), ana, ben);
    as(ben);
    await party.joinParty(partyId, ben.uid);
    as(ana);
    await party.confirmRoutine(partyId, routine, 1);
    await party.setPartyStatus(partyId, 'live');
    expectFrom(await waitForLog(ben.uid, 'partyLive'), ana, ben);
    await party.setPartyStatus(partyId, 'ended');

    // Friend training: Ana and Ben follow each other; Ben switched it on.
    await pause(1_500);
    as(ana);
    await social.startPresence(ana.uid, ana.name, 'Pull day');
    expectFrom(await waitForLog(ben.uid, 'friendTraining'), ana, ben);
    await social.endPresence(ana.uid);
  });
});

describe('the avatar link', () => {
  it('serves the photo as JPEG; refuses tampered and expired links; 404 without a photo or once blocked', async () => {
    const [dan, eve] = await Promise.all([makeUser('Avd'), makeUser('Ave')]);
    as(dan);
    await social.requestFollow(dan.uid, eve.uid);
    const url = expectFrom(await waitForLog(eve.uid, 'followRequest'), dan, eve);

    const ok = await fetch(url);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toMatch(/^image\/jpeg/);
    expect(ok.headers.get('cache-control')).toMatch(/private/);
    const bytes = new Uint8Array(await ok.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);

    const tampered = new URL(url);
    const sig = tampered.searchParams.get('sig') ?? '';
    tampered.searchParams.set('sig', `${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`);
    expect((await fetch(tampered)).status).toBe(403);
    const otherUid = new URL(url);
    otherUid.searchParams.set('uid', eve.uid);
    expect((await fetch(otherUid)).status).toBe(403);
    const dropTo = new URL(url);
    dropTo.searchParams.delete('to');
    expect((await fetch(dropTo)).status).toBe(403);

    const base = `${url.origin}${url.pathname}`;
    const past = Math.floor(Date.now() / 1000) - 60;
    const expired = `${base}?uid=${dan.uid}&exp=${past}&to=${eve.uid}&sig=${signAvatar(dan.uid, past, DEV_AVATAR_SECRET, eve.uid)}`;
    expect((await fetch(expired)).status).toBe(403);

    // A correctly signed link for a member without a photo.
    const later = Math.floor(Date.now() / 1000) + 600;
    await asAdmin((db) => updateDoc(doc(db, 'profiles', eve.uid), { photo: deleteField() }));
    const noPhoto = `${base}?uid=${eve.uid}&exp=${later}&sig=${signAvatar(eve.uid, later, DEV_AVATAR_SECRET)}`;
    expect((await fetch(noPhoto)).status).toBe(404);

    // Eve blocks Dan after the push arrived: the link in it stops working.
    await asAdmin((db) =>
      setDoc(doc(db, 'blocks', `${eve.uid}_${dan.uid}`), { blockerUid: eve.uid, blockedUid: dan.uid, createdAt: new Date() }),
    );
    expect((await fetch(url)).status).toBe(404);
  });
});
