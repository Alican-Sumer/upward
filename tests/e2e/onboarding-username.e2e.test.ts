import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of the onboarding username against the running emulators: the
 * `checkHandleAvailability` callable (through src/backend/profile.ts) and `completeOnboarding`
 * claiming the username the member picked, with their display name as typed.
 *
 * Run: npx vitest run tests/e2e/onboarding-username.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 20_000 });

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

const profile = await import('../../src/backend/profile');

type Client = Services & { app: FirebaseApp; uid: string | null };
const clients: Client[] = [];
const run = Date.now().toString(36);

const answers = {
  displayName: 'ignored',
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

/** An emulator client, signed in to a fresh account unless `signedIn` is false. */
async function client(name: string, signedIn = true): Promise<Client> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `onb-${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const uid = signedIn
    ? (await createVerifiedAccount(auth, `onb-${name}-${run}@example.test`, 'test-pass-123')).user.uid
    : null;
  const made = { app, auth, db, functions, uid };
  clients.push(made);
  return made;
}

function onboard(user: Client, handle?: unknown) {
  return httpsCallable(user.functions, 'completeOnboarding')({
    answers: { ...answers, displayName: `Auto ${run}` },
    timezone: 'America/New_York',
    ...(handle === undefined ? {} : { handle }),
  });
}

afterAll(async () => {
  await Promise.all(clients.map((made) => deleteApp(made.app)));
});

// Typed with capitals; stored lowercase.
const typed = `JnnyFit${run}`;
const handle = typed.toLowerCase();

describe('onboarding with a chosen username', () => {
  it('checks availability before the account is a member, even signed out', async () => {
    const guest = await client('guest', false);
    state.current = guest;
    expect(await profile.checkHandleForSignup(typed)).toBe('available');
    expect(await profile.checkHandleForSignup('ab')).toBe('invalid');
    expect(await profile.checkHandleForSignup('bad-name!')).toBe('invalid');
  });

  it('claims it, with the display name as typed and social on', async () => {
    const jenny = await client('jenny');
    await onboard(jenny, `@${typed}`);
    const card = (await getDoc(doc(jenny.db, 'profiles', jenny.uid!))).data();
    expect(card).toMatchObject({ displayName: typed, nameLower: handle, handle, socialEnabled: true });
    const account = (await getDoc(doc(jenny.db, 'users', jenny.uid!))).data();
    expect(account).toMatchObject({ displayName: typed, handle, onboarding: { status: 'complete' } });
    expect((await getDoc(doc(jenny.db, 'handles', handle))).data()?.uid).toBe(jenny.uid);

    state.current = jenny;
    expect(await profile.checkHandleForSignup(handle)).toBe('yours');
    // A retry once it's done is a no-op, not a "taken".
    await expect(onboard(jenny, typed)).resolves.toBeTruthy();
  });

  it('refuses a username someone else has, in any capitals, and leaves them unfinished', async () => {
    const late = await client('late');
    state.current = late;
    expect(await profile.checkHandleForSignup(handle.toUpperCase())).toBe('taken');
    const refused = onboard(late, handle.toUpperCase());
    await expect(refused).rejects.toMatchObject({ code: 'functions/already-exists' });
    await expect(refused).rejects.toThrow('That username is taken.');
    expect((await getDoc(doc(late.db, 'users', late.uid!))).exists()).toBe(false);

    // Picking another one then finishes.
    const other = `Late_${run}`;
    await onboard(late, other);
    const card = (await getDoc(doc(late.db, 'profiles', late.uid!))).data();
    expect(card).toMatchObject({ displayName: other, handle: other.toLowerCase(), socialEnabled: true });
  });

  it('refuses an invalid username', async () => {
    const bad = await client('bad');
    for (const value of ['ab', 'has space', 'x'.repeat(21), 7]) {
      await expect(onboard(bad, value)).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    }
  });

  it('older clients without a username still get one made from their name', async () => {
    const old = await client('old');
    await onboard(old);
    const card = (await getDoc(doc(old.db, 'profiles', old.uid!))).data();
    expect(card?.displayName).toBe(`Auto ${run}`);
    expect(card?.handle).toMatch(/^[a-z0-9_]{3,20}$/);
    expect(card?.socialEnabled).toBe(true);
  });
});
