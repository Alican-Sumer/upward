import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of the word filter against the running emulators: the callables refuse
 * blocked names and usernames, the app refuses blocked comments and captions before writing,
 * and the moderatePost / moderateComment triggers mask anything written past the app.
 * Never clears the emulator: it holds other people's data too.
 *
 * Run: npx vitest run tests/e2e/moderation.e2e.test.ts
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async () => null,
  savePreference: async () => undefined,
  loadWorkoutHistory: async () => [],
}));

const profile = await import('../../src/backend/profile');
const social = await import('../../src/backend/social');

const run = Date.now().toString(36);
const answers = {
  displayName: `Mo${run}`,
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

async function makeUser(name: string): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `moderation-${name}-${run}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `moderation-${name}-${run}@example.test`, 'test-pass-123');
  return { app, auth, db, functions, uid: cred.user.uid };
}

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean) {
  let value = await read();
  for (let i = 0; i < 40 && !done(value); i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await read();
  }
  return value;
}

const invalid = { code: 'functions/invalid-argument' };
let member: User;
let reader: User;
let seeder: RulesTestEnvironment;

async function read(path: string) {
  let data: Record<string, any> = {};
  await seeder.withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore(), path))).data() ?? {};
  });
  return data;
}

/** A post the rules accept, written by its owner's own client (as an altered app could). */
async function ownPost(user: User, id: string, fields: Record<string, unknown>) {
  await setDoc(doc(user.db, 'posts', id), {
    ownerUid: user.uid,
    ownerName: 'Mo',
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
    ...fields,
  });
}

/** A comment written through the rules, the way addComment does, without the app's check. */
async function rawComment(user: User, postId: string, commentId: string, text: string) {
  const batch = writeBatch(user.db);
  batch.set(doc(user.db, 'posts', postId, 'comments', commentId), {
    authorUid: user.uid,
    authorName: 'Reader',
    text,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(user.db, 'posts', postId), { commentCount: increment(1), lastCommentId: commentId });
  await batch.commit();
}

beforeAll(async () => {
  seeder = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: 8180 } });
  [member, reader] = await Promise.all([makeUser('member'), makeUser('reader')]);
  await Promise.all(
    [member, reader].map((user, i) =>
      httpsCallable(user.functions, 'completeOnboarding')({
        answers: { ...answers, displayName: `${i ? 'Reader' : 'Mo'}${run}` },
        timezone: 'America/New_York',
      }),
    ),
  );
}, 60_000);

afterAll(async () => {
  await seeder?.cleanup();
  await Promise.all(apps.map((app) => deleteApp(app)));
});

describe('onboarding', () => {
  it('refuses a blocked username or name', async () => {
    const fresh = await makeUser('fresh');
    const complete = httpsCallable(fresh.functions, 'completeOnboarding');
    await expect(complete({ answers, handle: 'fuckboy99', timezone: 'America/New_York' })).rejects.toMatchObject(invalid);
    await expect(complete({ answers, handle: 'admin', timezone: 'America/New_York' })).rejects.toMatchObject(invalid);
    await expect(
      complete({ answers: { ...answers, displayName: 'Shit Head' }, timezone: 'America/New_York' }),
    ).rejects.toMatchObject(invalid);
  });

  it('says a blocked username is invalid when checked before signup', async () => {
    const check = httpsCallable<{ handle: string }, { status: string }>(member.functions, 'checkHandleAvailability');
    expect((await check({ handle: 'big_dick' })).data.status).toBe('invalid');
    expect((await check({ handle: 'upward_official' })).data.status).toBe('invalid');
  });
});

describe('updateProfile', () => {
  it('refuses blocked names and usernames', async () => {
    state.current = member;
    await expect(profile.updateProfile({ displayName: 'Big Cunt' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ handle: 'sexy_lifter' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ handle: 'moderator' })).rejects.toMatchObject(invalid);
  });
});

describe('posts and comments', () => {
  it('the app refuses blocked comments and captions before writing', async () => {
    state.current = member;
    await expect(social.addComment(member.uid, 'Mo', 'any-post', 'you are shit')).rejects.toBeInstanceOf(
      social.BlockedTextError,
    );
    await expect(social.updatePost('any-post', { caption: 'f u c k', visibility: 'followers' })).rejects.toBeInstanceOf(
      social.BlockedTextError,
    );
  });

  it('masks blocked words written past the app', async () => {
    const postId = `moderation-${run}`;
    await seeder.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'posts', postId), {
        ownerUid: member.uid,
        ownerName: 'Mo',
        kind: 'workout',
        visibility: 'followers',
        title: 'Fuck Day',
        caption: 'what the shit',
        card: { routine: 'Fuck Day' },
      });
      await setDoc(doc(db, 'posts', postId, 'comments', 'c1'), { authorUid: member.uid, authorName: 'Mo', text: 'kys loser' });
    });
    const read = async (path: string) => {
      let data: Record<string, any> = {};
      await seeder.withSecurityRulesDisabled(async (context) => {
        data = (await getDoc(doc(context.firestore(), path))).data() ?? {};
      });
      return data;
    };

    const post = await eventually(() => read(`posts/${postId}`), (data) => data.caption !== 'what the shit');
    expect(post.title).toBe('**** Day');
    expect(post.caption).toBe('what the ****');
    expect(post.card.routine).toBe('**** Day');
    const comment = await eventually(() => read(`posts/${postId}/comments/c1`), (data) => data.text !== 'kys loser');
    expect(comment.text).toBe('*** loser');
  });
});

describe('edge cases on the endpoints', () => {
  it('sees through invisible characters, mixed case and a leading @', async () => {
    state.current = member;
    await expect(profile.updateProfile({ displayName: 'F​uck Face' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ handle: '@ADMIN' })).rejects.toMatchObject(invalid);
    await expect(profile.updateProfile({ handle: 'Lifter_1488' })).rejects.toMatchObject(invalid);
  });

  it('still saves ordinary names, accents included, and keeps the username it has', async () => {
    state.current = member;
    const saved = await profile.updateProfile({ displayName: 'Zoë Assassin' });
    expect(saved.displayName).toBe('Zoë Assassin');
    const handle = (await read(`profiles/${member.uid}`)).handle;
    await expect(profile.updateProfile({ handle })).resolves.toMatchObject({ handle });
    await expect(profile.updateProfile({ handle: `class_${run}`.slice(0, 20) })).resolves.toBeTruthy();
  });

  it('never gives a reserved username automatically', async () => {
    const fresh = await makeUser('support');
    await httpsCallable(fresh.functions, 'completeOnboarding')({
      answers: { ...answers, displayName: 'Support' },
      timezone: 'America/New_York',
    });
    const handle = (await read(`profiles/${fresh.uid}`)).handle;
    expect(typeof handle).toBe('string');
    expect(handle).not.toMatch(/^support/);
  });

  it('says a normal username is available', async () => {
    const check = httpsCallable<{ handle: string }, { status: string }>(member.functions, 'checkHandleAvailability');
    expect((await check({ handle: `ok_${run}`.slice(0, 20) })).data.status).toBe('available');
  });

  it('the app refuses a blocked caption when posting a workout', async () => {
    state.current = member;
    const workout = { id: 'w', exercises: [{ sets: [{ weight: 50, reps: 5 }] }] } as never;
    await expect(
      social.postWorkout(member.uid, workout, { visibility: 'public', caption: 'sh1t lift' }),
    ).rejects.toBeInstanceOf(social.BlockedTextError);
  });

  it('leaves a clean post untouched', async () => {
    const id = `${member.uid}_clean-${run}`;
    await ownPost(member, id, { title: 'Push Day', caption: 'Assassin squats, cumin rice after' });
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const post = await read(`posts/${id}`);
    expect(post.caption).toBe('Assassin squats, cumin rice after');
    expect(post.title).toBe('Push Day');
  });

  it('masks a blocked post written by an altered app, and a caption edited later', async () => {
    const id = `${member.uid}_raw-${run}`;
    await ownPost(member, id, { title: 'B1tch Day', caption: 'clean for now' });
    let post = await eventually(() => read(`posts/${id}`), (data) => data.title !== 'B1tch Day');
    expect(post.title).toBe('***** Day');
    await updateDoc(doc(member.db, 'posts', id), { caption: 'f u c k this' });
    post = await eventually(() => read(`posts/${id}`), (data) => data.caption === 'f u c k this' || data.caption?.includes('*'));
    post = await eventually(() => read(`posts/${id}`), (data) => data.caption !== 'f u c k this');
    expect(post.caption).toBe('* * * * this');
  });

  it('masks a comment written past the app, and its push notification', async () => {
    const id = `${member.uid}_comments-${run}`;
    await ownPost(member, id, {});
    await setDoc(doc(member.db, 'pushSettings', member.uid), {
      tokens: [`ExponentPushToken[moderation-${run}]`],
      updatedAt: serverTimestamp(),
    });
    await rawComment(reader, id, 'c1', 'kys you fuck​ing loser');
    const comment = await eventually(() => read(`posts/${id}/comments/c1`), (data) => !/kys/.test(data.text ?? 'kys'));
    expect(comment.text).not.toMatch(/kys|fuck/i);
    expect(comment.text).toContain('loser');

    let bodies: string[] = [];
    for (let i = 0; i < 40 && bodies.length === 0; i++) {
      await seeder.withSecurityRulesDisabled(async (context) => {
        const logs = await getDocs(query(collection(context.firestore(), 'pushLog'), where('uid', '==', member.uid)));
        bodies = logs.docs.filter((d) => d.data().kind === 'comment').map((d) => String(d.data().body));
      });
      if (!bodies.length) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) expect(body).not.toMatch(/kys|fuck/i);
  });

  it('masks a long comment and keeps it within the 500 character limit', async () => {
    const id = `${member.uid}_long-${run}`;
    await ownPost(member, id, {});
    const text = `${'great work '.repeat(44)}shit`.slice(0, 500);
    await rawComment(reader, id, 'c1', text);
    const comment = await eventually(() => read(`posts/${id}/comments/c1`), (data) => data.text !== text);
    expect(comment.text.endsWith('****')).toBe(true);
    expect(comment.text.length).toBeLessThanOrEqual(500);
  });
});
