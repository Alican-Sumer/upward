import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of the SafeSearch image checks against the running emulators, with
 * tests/support/visionMock.ts standing in for Google Cloud Vision: the `checkImage` callable,
 * updateProfile's photo check, the default-avatar exemption, failures and the hourly limit.
 * Never clears the emulator: it holds other people's data too.
 *
 * Run: npx vitest run tests/e2e/image-safety.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
  type Functions,
} from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { DEFAULT_AVATARS } from '../../shared/defaultAvatars';
import {
  IMAGE_BLOCKED_MESSAGE,
  IMAGE_CHECK_LIMIT,
  IMAGE_LIMIT_MESSAGE,
  IMAGE_UNCHECKED_MESSAGE,
  safeSearchVerdict,
} from '../../shared/imageSafety';
import { PHOTO_PREFIX } from '../../shared/profile';
import { readableMessage } from '../../src/backend/callableError';
import { startVisionMock, taggedJpeg, type VisionMock } from '../support/visionMock';

vi.setConfig({ testTimeout: 30_000 });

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

const images = await import('../../src/backend/imageSafety');
const profile = await import('../../src/backend/profile');

const run = Date.now().toString(36);
const answers = {
  displayName: `Img${run}`,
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
  muscleGroupEmphasis: ['legs'],
  targetSessionMinutes: 45,
  trainingLocation: 'commercialGym',
};

type User = Services & { uid: string; app: FirebaseApp };
const apps: FirebaseApp[] = [];

async function makeUser(name: string, onboard = true): Promise<User> {
  const app = initializeApp(
    { projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' },
    `img-${name}-${run}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(
    auth,
    `img-${name}-${run}@example.test`,
    'test-pass-123',
  );
  const user = { app, auth, db, functions, uid: cred.user.uid };
  if (onboard) {
    await httpsCallable(
      functions,
      'completeOnboarding',
    )({
      answers: { ...answers, displayName: `${name}${run}` },
      timezone: 'America/New_York',
    });
  }
  return user;
}

let vision: VisionMock;
let seeder: RulesTestEnvironment;
let member: User;
let other: User;

async function read(path: string) {
  let data: Record<string, any> = {};
  await seeder.withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore(), path))).data() ?? {};
  });
  return data;
}

async function setChecks(uid: string, value: Record<string, unknown>) {
  await seeder.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'imageChecks', uid), value);
  });
}

const sent = (tag: string) => vision.requests.filter((text) => text.includes(tag)).length;

beforeAll(async () => {
  vision = await startVisionMock();
  seeder = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { host: HOST, port: 8180 },
  });
  [member, other] = await Promise.all([makeUser('Member'), makeUser('Other')]);
}, 60_000);

afterAll(async () => {
  await vision?.close();
  await seeder?.cleanup();
  await Promise.all(apps.map((app) => deleteApp(app)));
});

describe('the verdict', () => {
  it('refuses adult or violent images, and racy ones only when very likely', () => {
    expect(safeSearchVerdict({ adult: 'LIKELY' })).toBe('blocked');
    expect(safeSearchVerdict({ adult: 'POSSIBLE' })).toBe('allowed');
    expect(safeSearchVerdict({ violence: 'VERY_LIKELY' })).toBe('blocked');
    expect(safeSearchVerdict({ racy: 'LIKELY' })).toBe('allowed');
    expect(safeSearchVerdict({ racy: 'VERY_LIKELY' })).toBe('blocked');
    expect(safeSearchVerdict({ medical: 'VERY_LIKELY', spoof: 'VERY_LIKELY' })).toBe('allowed');
    expect(safeSearchVerdict({})).toBe('allowed');
  });
});

describe('checkImage', () => {
  it('allows an ordinary photo, sent to Vision once', async () => {
    state.current = member;
    await expect(images.checkImage(taggedJpeg('SAFE', `a-${run}`))).resolves.toEqual({ ok: true });
    expect(sent(`SAFE a-${run}`)).toBe(1);
  });

  it('allows a gym photo that is only likely racy', async () => {
    state.current = member;
    await expect(images.checkImage(taggedJpeg('SAFESEARCH racy=LIKELY', run))).resolves.toEqual({
      ok: true,
    });
  });

  it('refuses nudity, violence and very racy photos', async () => {
    state.current = member;
    for (const tag of [
      'SAFESEARCH adult=VERY_LIKELY',
      'SAFESEARCH adult=LIKELY',
      'SAFESEARCH violence=LIKELY',
      'SAFESEARCH racy=VERY_LIKELY',
    ]) {
      await expect(images.checkImage(taggedJpeg(tag, run)), tag).resolves.toEqual({
        ok: false,
        message: IMAGE_BLOCKED_MESSAGE,
      });
    }
  });

  it('takes a data URI as well as bare base64', async () => {
    state.current = member;
    await expect(
      images.checkImage(`${PHOTO_PREFIX}${taggedJpeg('SAFESEARCH adult=VERY_LIKELY', run)}`),
    ).resolves.toMatchObject({ ok: false });
  });

  it('refuses, asking to try again, when Vision fails', async () => {
    state.current = member;
    for (const tag of ['VISION_HTTP 503', 'VISION_HTTP 403', 'VISION_ERROR']) {
      await expect(images.checkImage(taggedJpeg(tag, run)), tag).resolves.toEqual({
        ok: false,
        message: IMAGE_UNCHECKED_MESSAGE,
      });
    }
  });

  it('refuses unreadable or oversized input without calling Vision', async () => {
    state.current = member;
    const before = vision.requests.length;
    const call = httpsCallable(member.functions, 'checkImage');
    await expect(call({ image: 'not base64 !!' })).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
    await expect(call({ image: 42 })).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    await expect(call({ image: 'A'.repeat(2 * 1024 * 1024 + 4) })).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
    expect(vision.requests.length).toBe(before);
  });

  it('needs a signed-in member', async () => {
    const app = initializeApp(
      { projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' },
      `img-anon-${run}`,
    );
    apps.push(app);
    const functions = getFunctions(app, 'us-east4');
    connectFunctionsEmulator(functions, HOST, 5001);
    await expect(
      httpsCallable(functions, 'checkImage')({ image: taggedJpeg('SAFE') }),
    ).rejects.toMatchObject({
      code: 'functions/unauthenticated',
    });
  });

  it('stops after the hourly allowance, and starts again after an hour', async () => {
    state.current = other;
    await setChecks(other.uid, { windowStart: Date.now(), count: IMAGE_CHECK_LIMIT });
    await expect(images.checkImage(taggedJpeg('SAFE', `limit-${run}`))).resolves.toEqual({
      ok: false,
      message: IMAGE_LIMIT_MESSAGE,
    });
    expect(sent(`SAFE limit-${run}`)).toBe(0);
    await setChecks(other.uid, {
      windowStart: Date.now() - 61 * 60 * 1000,
      count: IMAGE_CHECK_LIMIT,
    });
    await expect(images.checkImage(taggedJpeg('SAFE', `limit-${run}`))).resolves.toEqual({
      ok: true,
    });
    expect((await read(`imageChecks/${other.uid}`)).count).toBe(1);
  });

  it('keeps the allowance away from members', async () => {
    await expect(getDoc(doc(member.db, 'imageChecks', member.uid))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      setDoc(doc(member.db, 'imageChecks', member.uid), { count: 0, windowStart: 0 }),
    ).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('updateProfile photos', () => {
  it('saves a safe photo', async () => {
    state.current = member;
    const photo = `${PHOTO_PREFIX}${taggedJpeg('SAFE', `profile-${run}`)}`;
    await expect(profile.updateProfile({ photo })).resolves.toMatchObject({ photo });
    expect((await read(`profiles/${member.uid}`)).photo).toBe(photo);
  });

  it('refuses a flagged photo and keeps the old one', async () => {
    state.current = member;
    const before = (await read(`profiles/${member.uid}`)).photo;
    const photo = `${PHOTO_PREFIX}${taggedJpeg('SAFESEARCH adult=VERY_LIKELY', run)}`;
    const error = await profile
      .updateProfile({ photo })
      .catch((cause: Error & { code: string }) => cause);
    expect(error).toMatchObject({ code: 'functions/invalid-argument' });
    expect(readableMessage((error as Error).message)).toBe(IMAGE_BLOCKED_MESSAGE);
    expect((await read(`profiles/${member.uid}`)).photo).toBe(before);
  });

  it('refuses when the photo couldn’t be checked, and saves nothing else either', async () => {
    state.current = member;
    await expect(
      profile.updateProfile({
        photo: `${PHOTO_PREFIX}${taggedJpeg('VISION_HTTP 500', run)}`,
        displayName: `Changed${run}`,
      }),
    ).rejects.toMatchObject({
      code: 'functions/aborted',
      message: `${IMAGE_UNCHECKED_MESSAGE} [409]`,
    });
    expect((await read(`profiles/${member.uid}`)).displayName).not.toBe(`Changed${run}`);
  });

  it('never sends the default avatars to Vision, and removing a photo needs no check', async () => {
    state.current = member;
    const before = vision.requests.length;
    for (const avatar of DEFAULT_AVATARS) {
      await expect(profile.updateProfile({ photo: avatar.photo })).resolves.toMatchObject({
        photo: avatar.photo,
      });
    }
    await expect(profile.updateProfile({ photo: null })).resolves.toMatchObject({ photo: null });
    expect(vision.requests.length).toBe(before);
  });

  it('a name-only change needs no check', async () => {
    state.current = member;
    const before = vision.requests.length;
    await expect(profile.updateProfile({ displayName: `Renamed${run}` })).resolves.toBeTruthy();
    expect(vision.requests.length).toBe(before);
  });
});

describe('local development', () => {
  it('allows images on the emulator when no Vision stand-in is running', async () => {
    await vision.close();
    state.current = member;
    await expect(
      images.checkImage(taggedJpeg('SAFESEARCH adult=VERY_LIKELY', `offline-${run}`)),
    ).resolves.toEqual({ ok: true });
    vision = await startVisionMock();
  });
});
