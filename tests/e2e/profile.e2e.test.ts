import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of profile editing against the running emulators: the `updateProfile`
 * callable (validation, the users and profiles writes, renaming denormalized copies) driven
 * through the app's own src/backend/profile.ts.
 *
 * Run: npx vitest run tests/e2e/profile.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { defaultAvatarFor } from '../../shared/defaultAvatars';
import { PHOTO_MAX_BASE64, PHOTO_PREFIX } from '../../shared/profile';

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

const profile = await import('../../src/backend/profile');
const social = await import('../../src/backend/social');

type User = Services & { uid: string; name: string; app: FirebaseApp };
const users: User[] = [];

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

async function makeUser(name: string, onboard = true): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `profile-${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `profile-${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
  const user = { app, auth, db, functions, uid: cred.user.uid, name };
  users.push(user);
  if (onboard) {
    await httpsCallable(functions, 'completeOnboarding')({
      answers: { ...validAnswers, displayName: name },
      timezone: 'America/New_York',
    });
  }
  return user;
}

function as(user: User) {
  state.current = user;
}

/** A tiny but well-formed JPEG data URI. */
const PHOTO = `${PHOTO_PREFIX}/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8U`;

let pia: User, quinn: User, rex: User;
// Seeds fixtures (a post, a lobby party) without going through follows. Never cleared: the
// emulator holds other people's data too.
let seeder: RulesTestEnvironment;

beforeAll(async () => {
  seeder = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: 8180 } });
  [pia, quinn, rex] = await Promise.all([
    makeUser(`Pia${run}`),
    makeUser(`Quinn${run}`),
    makeUser(`Rex${run}`, false),
  ]);
}, 60_000);

afterAll(async () => {
  await seeder?.cleanup();
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

const invalid = { code: 'functions/invalid-argument' };

describe('updateProfile validation', () => {
  it('rejects names that are too short or too long', async () => {
    as(pia);
    await expect(profile.updateProfile({ displayName: '  a  ' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ displayName: 'x'.repeat(41) })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ displayName: 42 as unknown as string })).rejects.toMatchObject(invalid);
  });

  it('rejects a weight unit other than kg or lb', async () => {
    as(pia);
    await expect(profile.updateProfile({ weightUnit: 'stone' as 'kg' })).rejects.toMatchObject(invalid);
  });

  it('rejects an oversized photo, a non-JPEG and garbage', async () => {
    as(pia);
    await expect(
      profile.updateProfile({ photo: PHOTO_PREFIX + 'A'.repeat(PHOTO_MAX_BASE64 + 4) }),
    ).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ photo: 'data:image/png;base64,iVBORw0KGgo=' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ photo: `${PHOTO_PREFIX}not base64!` })).rejects.toMatchObject(invalid);
  });

  it('rejects an empty update and unknown fields', async () => {
    as(pia);
    await expect(profile.updateProfile({})).rejects.toMatchObject(invalid);
    await expect(
      profile.updateProfile({ displayName: 'Fine Name', socialEnabled: false } as never),
    ).rejects.toMatchObject(invalid);
  });

  it('needs a finished onboarding and a signed-in user', async () => {
    as(rex);
    await expect(profile.updateProfile({ displayName: 'Rex Ready' })).rejects.toMatchObject({
      code: 'functions/failed-precondition',
    });
    const anonymous = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `profile-anon-${run}`);
    const functions = getFunctions(anonymous, 'us-east4');
    connectFunctionsEmulator(functions, HOST, 5001);
    await expect(httpsCallable(functions, 'updateProfile')({ displayName: 'Nobody' })).rejects.toMatchObject({
      code: 'functions/unauthenticated',
    });
    await deleteApp(anonymous);
  });
});

describe('updateProfile saves', () => {
  const newName = `Pia Renamed ${run}`;
  let postId = '';
  let partyId = '';

  it('sets up a post and a lobby party carrying the old name', async () => {
    postId = `${pia.uid}_w-${run}`;
    partyId = `party-${run}`;
    await seeder.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'posts', postId), {
        ownerUid: pia.uid,
        ownerName: pia.name,
        kind: 'workout',
        visibility: 'public',
        title: 'Push Day',
        durationMin: 40,
        volumeKg: 1200,
        sets: 12,
        split: {},
        exercises: [],
        kudosCount: 0,
        commentCount: 0,
        createdAt: serverTimestamp(),
      });
      const batch = writeBatch(db);
      const party = doc(db, 'parties', partyId);
      batch.set(party, {
        leaderUid: pia.uid,
        memberUids: [pia.uid, quinn.uid],
        names: { [pia.uid]: pia.name, [quinn.uid]: quinn.name },
        status: 'lobby',
        routine: null,
        routineVersion: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const member of [pia, quinn]) {
        batch.set(doc(party, 'members', member.uid), {
          uid: member.uid,
          name: member.name,
          state: member === pia ? 'joined' : 'invited',
          readyFor: 0,
          setsDone: 0,
          finished: false,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    });
  });

  it('renames and switches units on users and profiles, trimming the name', async () => {
    as(pia);
    const result = await profile.updateProfile({ displayName: `  ${newName}  `, weightUnit: 'lb' });
    // New members start on their default avatar, and a rename leaves it alone.
    expect(result).toMatchObject({ displayName: newName, weightUnit: 'lb', photo: defaultAvatarFor(pia.uid).photo });
    expect(result.renamed).toBeGreaterThanOrEqual(2);
    const account = (await getDoc(doc(pia.db, 'users', pia.uid))).data();
    expect(account).toMatchObject({ displayName: newName, weightUnit: 'lb' });
    const card = (await getDoc(doc(pia.db, 'profiles', pia.uid))).data();
    expect(card).toMatchObject({ displayName: newName, nameLower: newName.toLowerCase(), socialEnabled: true });
  });

  it('search finds the member by their new name', async () => {
    as(quinn);
    const found = await social.searchProfiles(newName.slice(0, -1), quinn.uid);
    expect(found.map((p) => p.uid)).toContain(pia.uid);
    // The old name no longer matches her name. Search also matches usernames, and her
    // auto-made username came from the old name, so she's still found, but only that way.
    const old = await social.searchProfiles(pia.name, quinn.uid);
    const match = old.find((p) => p.uid === pia.uid);
    if (match) {
      expect(match.displayName).toBe(newName);
      expect(match.handle?.startsWith(pia.name.toLowerCase())).toBe(true);
    }
  });

  it('their post and lobby party pick up the new name', async () => {
    const post = (await getDoc(doc(quinn.db, 'posts', postId))).data();
    expect(post?.ownerName).toBe(newName);
    const party = (await getDoc(doc(quinn.db, 'parties', partyId))).data();
    expect(party?.names?.[pia.uid]).toBe(newName);
    expect(party?.names?.[quinn.uid]).toBe(quinn.name);
    const member = (await getDoc(doc(quinn.db, 'parties', partyId, 'members', pia.uid))).data();
    expect(member?.name).toBe(newName);
  });

  it('sets a photo other members can see, and removes it', async () => {
    as(pia);
    const set = await profile.updateProfile({ photo: PHOTO });
    expect(set.photo).toBe(PHOTO);
    expect(set.displayName).toBe(newName);
    // The saver's cache updates at once; other members load it from the profile.
    expect(await profile.loadMemberPhoto(pia.uid)).toBe(PHOTO);
    expect((await getDoc(doc(quinn.db, 'profiles', pia.uid))).data()?.photo).toBe(PHOTO);

    const removed = await profile.updateProfile({ photo: null });
    expect(removed.photo).toBeNull();
    const card = (await getDoc(doc(pia.db, 'profiles', pia.uid))).data();
    expect(card && 'photo' in card).toBe(false);
    expect(card?.displayName).toBe(newName);
    expect(await profile.loadMemberPhoto(pia.uid)).toBeNull();
  });

  it('a units-only change leaves the name and photo alone', async () => {
    as(pia);
    const result = await profile.updateProfile({ weightUnit: 'kg' });
    expect(result).toMatchObject({ displayName: newName, weightUnit: 'kg', renamed: 0 });
    expect((await getDoc(doc(pia.db, 'users', pia.uid))).data()?.weightUnit).toBe('kg');
  });

  it('follow counts read live from the profile (absent counts are 0)', async () => {
    as(quinn);
    const counts = await new Promise<{ followers: number; following: number }>((resolve, reject) => {
      const stop = profile.subscribeFollowCounts(quinn.uid, (value) => {
        queueMicrotask(stop);
        resolve(value);
      }, reject);
    });
    expect(counts.followers).toBeGreaterThanOrEqual(0);
    expect(counts.following).toBeGreaterThanOrEqual(0);
  });
});

describe('usernames', () => {
  const first = `pia_${run}`;
  const second = `pia2_${run}`;

  it('claims a username: lowercase, no @, on profiles, users and handles/{handle}', async () => {
    as(pia);
    const result = await profile.updateProfile({ handle: `@${first.toUpperCase()}` });
    expect(result.handle).toBe(first);
    expect((await getDoc(doc(pia.db, 'profiles', pia.uid))).data()?.handle).toBe(first);
    expect((await getDoc(doc(pia.db, 'users', pia.uid))).data()?.handle).toBe(first);
    expect((await getDoc(doc(quinn.db, 'handles', first))).data()?.uid).toBe(pia.uid);
    expect(await profile.checkHandle(first, pia.uid)).toBe('yours');
  });

  it('a taken username is refused', async () => {
    as(quinn);
    // Quinn already has the username made from their name at sign-up; a refused claim keeps it.
    const before = (await getDoc(doc(quinn.db, 'profiles', quinn.uid))).data()?.handle;
    expect(before).toMatch(/^[a-z0-9_]{3,20}$/);
    expect(await profile.checkHandle(`@${first}`, quinn.uid)).toBe('taken');
    const refused = profile.updateProfile({ handle: first });
    await expect(refused).rejects.toMatchObject({ code: 'functions/already-exists' });
    await expect(refused).rejects.toThrow('That username is taken.');
    expect((await getDoc(doc(quinn.db, 'profiles', quinn.uid))).data()?.handle).toBe(before);
  });

  it('invalid usernames are refused', async () => {
    as(quinn);
    for (const bad of ['ab', 'bad-name!', 'has space', 'x'.repeat(21), 'dot.name']) {
      expect(await profile.checkHandle(bad, quinn.uid)).toBe('invalid');
      await expect(profile.updateProfile({ handle: bad })).rejects.toMatchObject(invalid);
    }
    await expect(profile.updateProfile({ handle: 7 as unknown as string })).rejects.toMatchObject(invalid);
  });

  it('changing it releases the old one for someone else', async () => {
    as(pia);
    expect((await profile.updateProfile({ handle: second })).handle).toBe(second);
    expect((await getDoc(doc(quinn.db, 'handles', first))).exists()).toBe(false);
    expect((await getDoc(doc(quinn.db, 'handles', second))).data()?.uid).toBe(pia.uid);
    as(quinn);
    expect(await profile.checkHandle(first, quinn.uid)).toBe('available');
    expect((await profile.updateProfile({ handle: first })).handle).toBe(first);
  });

  it('null releases it', async () => {
    as(pia);
    expect((await profile.updateProfile({ handle: null })).handle).toBeNull();
    expect((await getDoc(doc(quinn.db, 'handles', second))).exists()).toBe(false);
    const card = (await getDoc(doc(pia.db, 'profiles', pia.uid))).data();
    expect(card && 'handle' in card).toBe(false);
  });

  it('deleting the account releases its username', async () => {
    const sid = await makeUser(`Sid${run}`);
    const mine = `sid_${run}`;
    as(sid);
    await profile.updateProfile({ handle: mine });
    expect((await getDoc(doc(quinn.db, 'handles', mine))).data()?.uid).toBe(sid.uid);
    await httpsCallable(sid.functions, 'deleteAccount', { timeout: 120_000 })({ confirmation: true });
    expect((await getDoc(doc(quinn.db, 'handles', mine))).exists()).toBe(false);
    as(quinn);
    expect(await profile.checkHandle(mine, quinn.uid)).toBe('available');
  }, 60_000);
});
