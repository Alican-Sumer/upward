import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of Find friends search (searchProfiles in src/backend/social.ts) against the
 * running emulators under the real security rules: matches by @username prefix, full username,
 * a leading "@" and display-name prefix; leaves out members with social off, and yourself.
 *
 * Creates its own test-only members with a random suffix; never clears or deletes data.
 *
 * Run: npx vitest run tests/e2e/search.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 20_000 });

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

type User = Services & { uid: string; app: FirebaseApp; handle: string; name: string };
const users: User[] = [];
// Lowercase letters and digits only, so it is valid inside a username.
const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
// Every username this run makes starts with `zs_${run}_`, so a prefix search only sees them.
const handlePrefix = `zs_${run}_`;
const namePrefix = `Srchtest ${run}`;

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

/** A fresh member with username `${handlePrefix}${tag}` and display name `${namePrefix} ${tag}`. */
async function makeUser(tag: string): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `search-${tag}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `search-${tag}-${run}@example.test`, 'test-pass-123');
  const handle = `${handlePrefix}${tag}`;
  const name = `${namePrefix} ${tag.toUpperCase()}`;
  await httpsCallable(functions, 'completeOnboarding')({
    answers: { ...answers, displayName: name },
    timezone: 'America/New_York',
    handle,
  });
  // The chosen username becomes the display name at sign-up; set a different one so name and
  // username matches can be told apart.
  await httpsCallable(functions, 'updateProfile')({ displayName: name });
  const user = { app, auth, db, functions, uid: cred.user.uid, handle, name };
  users.push(user);
  return user;
}

function as(user: User) {
  state.current = user;
}

const uids = (people: { uid: string }[]) => people.map((person) => person.uid);

let me: User, target: User, other: User, off: User;

beforeAll(async () => {
  [me, target, other, off] = await Promise.all(['me', 'a', 'a2', 'off'].map((tag) => makeUser(tag)));
  as(off);
  await social.setSocialEnabled(off.uid, false);
}, 60_000);

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

describe('searchProfiles', () => {
  it('has seeded profiles with the expected handle and name', async () => {
    as(me);
    const card = (await getDoc(doc(me.db, 'profiles', target.uid))).data();
    expect(card).toMatchObject({ handle: target.handle, displayName: target.name, socialEnabled: true });
    expect(card?.nameLower).toBe(target.name.toLowerCase());
    expect((await getDoc(doc(me.db, 'profiles', off.uid))).data()?.socialEnabled).toBe(false);
  });

  it('finds members by username prefix, with their handle', async () => {
    as(me);
    const found = await social.searchProfiles(handlePrefix, me.uid);
    expect(uids(found).sort()).toEqual(uids([target, other]).sort());
    expect(found.find((person) => person.uid === target.uid)?.handle).toBe(target.handle);
    // A shorter prefix, still unique to this run.
    expect(uids(await social.searchProfiles(`zs_${run}`, me.uid)).sort()).toEqual(uids([target, other]).sort());
  });

  it('finds a member by full username, exact match first', async () => {
    as(me);
    const found = await social.searchProfiles(target.handle, me.uid);
    // `${prefix}a` is also a prefix of `${prefix}a2`; the exact match comes first.
    expect(uids(found)).toEqual([target.uid, other.uid]);
    expect(uids(await social.searchProfiles(other.handle, me.uid))).toEqual([other.uid]);
  });

  it('accepts a leading @ and any case', async () => {
    as(me);
    expect(uids(await social.searchProfiles(`@${target.handle}`, me.uid))[0]).toBe(target.uid);
    expect(uids(await social.searchProfiles(`  @${other.handle.toUpperCase()} `, me.uid))).toEqual([other.uid]);
  });

  it('finds members by display-name prefix', async () => {
    as(me);
    const found = await social.searchProfiles(namePrefix.toLowerCase(), me.uid);
    expect(uids(found).sort()).toEqual(uids([target, other]).sort());
    expect(uids(await social.searchProfiles(`${namePrefix} A`, me.uid)).sort()).toEqual(uids([target, other]).sort());
    expect(uids(await social.searchProfiles(target.name, me.uid))[0]).toBe(target.uid);
  });

  it('leaves out members with social off, but finds them once it is back on', async () => {
    as(me);
    expect(uids(await social.searchProfiles(off.handle, me.uid))).toEqual([]);
    expect(uids(await social.searchProfiles(off.name, me.uid))).toEqual([]);
    as(off);
    await social.setSocialEnabled(off.uid, true);
    try {
      as(me);
      expect(uids(await social.searchProfiles(off.handle, me.uid))).toEqual([off.uid]);
    } finally {
      as(off);
      await social.setSocialEnabled(off.uid, false);
    }
  });

  it("doesn't find yourself", async () => {
    as(me);
    expect(uids(await social.searchProfiles(me.handle, me.uid))).toEqual([]);
    expect(uids(await social.searchProfiles(me.name, me.uid))).toEqual([]);
    // Others do find you.
    as(target);
    expect(uids(await social.searchProfiles(me.handle, target.uid))).toEqual([me.uid]);
  });

  it('skips the query for too-short input, including a bare "@x"', async () => {
    as(me);
    expect(await social.searchProfiles('@z', me.uid)).toEqual([]);
    expect(await social.searchProfiles(' ', me.uid)).toEqual([]);
  });
});
