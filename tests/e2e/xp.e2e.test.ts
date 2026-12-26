import { createVerifiedAccount } from './verifiedAccount';
/**
 * XP against the running emulators (auth, Firestore, Functions): the onXpWorkoutWritten trigger
 * awards and takes back XP, a repeated event never counts twice, members can't write XP, and
 * recountXp backfills. The last test runs the app's own xpSync on a free account (an in-memory
 * SQLite "device"), from logging a workout to deleting it.
 *
 * Run: npx vitest run tests/e2e/xp.e2e.test.ts
 */
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  type Firestore,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { connectFunctionsEmulator, type Functions, getFunctions, httpsCallable } from 'firebase/functions';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { levelForXp, replayHistory, type XpWorkout } from '../../shared/xp';

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

const device = vi.hoisted(() => ({ sqlite: null as unknown as import('node:sqlite').DatabaseSync }));
vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => device.sqlite.exec(sql),
    runAsync: async (sql: string, ...parameters: SQLInputValue[]) => {
      const result = device.sqlite.prepare(sql).run(...(parameters.flat() as SQLInputValue[]));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      device.sqlite.prepare(sql).get(...(parameters.flat() as SQLInputValue[])) ?? null,
    getAllAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      device.sqlite.prepare(sql).all(...(parameters.flat() as SQLInputValue[])),
    withTransactionAsync: async (task: () => Promise<void>) => {
      device.sqlite.exec('BEGIN');
      try {
        await task();
        device.sqlite.exec('COMMIT');
      } catch (error) {
        device.sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  }),
}));

// The trigger's own code, run in this process against the emulator, to deliver an event twice.
process.env.FIRESTORE_EMULATOR_HOST ??= `${HOST}:8180`;
process.env.GCLOUD_PROJECT ??= PROJECT;
const load = createRequire(import.meta.url);
type Handler = { run: (event: unknown) => Promise<unknown> };
const triggers = load('../../functions/lib/functions/src/xp.js') as { onXpWorkoutWritten: Handler };
type AdminDoc = {
  get: () => Promise<unknown>;
  update: (data: Record<string, unknown>) => Promise<unknown>;
  delete: () => Promise<unknown>;
};
const { getFirestore: getAdminFirestore } = load('../../functions/node_modules/firebase-admin/lib/firestore') as {
  getFirestore: () => { doc: (path: string) => AdminDoc };
};
const admin = getAdminFirestore();

const run = `xp${Date.now().toString(36)}`;
const apps: FirebaseApp[] = [];
afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
});

const answers = {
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

async function makeUser(name: string) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `${name}-${run}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const { user } = await createVerifiedAccount(auth, `${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
  await httpsCallable(functions, 'completeOnboarding')({
    answers: { ...answers, displayName: `${name}${run}` },
    timezone: 'America/New_York',
  });
  return { db, functions, uid: user.uid };
}

const HOUR = 3_600_000;
function summary(id: string, endedAt: number, overrides: Partial<XpWorkout> = {}): XpWorkout {
  return {
    id,
    startedAt: endedAt - HOUR,
    endedAt,
    localDayKey: null,
    sets: 18,
    reps: 160,
    volumeKg: 7000,
    partySize: 0,
    tops: [{ key: 'bench press', score: 80 }],
    ...overrides,
  };
}

function upload(db: Firestore, uid: string, workout: XpWorkout) {
  return setDoc(doc(db, 'users', uid, 'xpWorkouts', workout.id), {
    ...workout,
    startedAt: Timestamp.fromMillis(workout.startedAt),
    endedAt: Timestamp.fromMillis(workout.endedAt),
    createdAt: serverTimestamp(),
  });
}

async function profileXp(db: Firestore, uid: string) {
  const snapshot = await getDoc(doc(db, 'profiles', uid));
  return { xp: snapshot.get('xp') as number | undefined, level: snapshot.get('level') as number | undefined };
}

async function waitForXp(db: Firestore, uid: string, test: (xp: number | undefined) => boolean, ms = 20_000) {
  const end = Date.now() + ms;
  let last: number | undefined;
  while (Date.now() < end) {
    last = (await profileXp(db, uid)).xp;
    if (test(last)) return last as number;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`XP never settled; last ${last}`);
}

async function award(db: Firestore, uid: string, id: string) {
  const snapshot = await getDoc(doc(db, 'users', uid, 'xpAwards', id));
  return snapshot.data() as { xp: number; revoked: boolean } | undefined;
}

describe('XP trigger', () => {
  it('awards on create, takes back on delete, and members can’t write XP', async () => {
    const { db, uid } = await makeUser('Xena');
    expect((await profileXp(db, uid)).xp).toBeUndefined();
    const now = Date.now();

    // The first summary of a member with no XP yet: a replay, which awards it.
    const first = summary('first', now - 2 * 86_400_000);
    await upload(db, uid, first);
    const afterFirst = await waitForXp(db, uid, (xp) => typeof xp === 'number' && xp > 0);
    expect(afterFirst).toBe(replayHistory([first]).xp);
    expect((await profileXp(db, uid)).level).toBe(levelForXp(afterFirst).level);

    // The next one is awarded on its own.
    const second = summary('second', now - 60_000, { tops: [{ key: 'bench press', score: 85 }] });
    await upload(db, uid, second);
    const afterSecond = await waitForXp(db, uid, (xp) => (xp ?? 0) > afterFirst);
    expect(afterSecond).toBe(replayHistory([first, second]).xp);
    expect((await award(db, uid, 'second'))?.xp).toBe(afterSecond - afterFirst);

    // Deleting it takes exactly its XP back.
    await deleteDoc(doc(db, 'users', uid, 'xpWorkouts', 'second'));
    expect(await waitForXp(db, uid, (xp) => xp === afterFirst)).toBe(afterFirst);
    expect((await award(db, uid, 'second'))?.revoked).toBe(true);

    // A trivially short one earns nothing.
    await upload(db, uid, summary('quick', now - 30_000, { sets: 1, startedAt: now - 90_000 }));
    await expect.poll(() => award(db, uid, 'quick'), { timeout: 15_000 }).toMatchObject({ xp: 0 });
    expect((await profileXp(db, uid)).xp).toBe(afterFirst);

    // XP is the server's alone.
    await expect(updateDoc(doc(db, 'profiles', uid), { xp: 1e6 })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      updateDoc(doc(db, 'profiles', uid), { socialEnabled: true, level: 100, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(db, 'users', uid, 'xpAwards', 'fake'), { xp: 5000 })).rejects.toMatchObject({
      code: 'permission-denied',
    });
  }, 90_000);

  it('applies a repeated event only once, for awards and for deletions', async () => {
    const { db, uid } = await makeUser('Yuri');
    const now = Date.now();
    await upload(db, uid, summary('base', now - 3 * 86_400_000));
    const base = await waitForXp(db, uid, (xp) => (xp ?? 0) > 0);

    const ref = admin.doc(`users/${uid}/xpWorkouts/again`);
    await upload(db, uid, summary('again', now - 60_000));
    const once = await waitForXp(db, uid, (xp) => (xp ?? 0) > base);
    const missing = await admin.doc(`users/${uid}/xpWorkouts/never-there`).get();
    const created = await ref.get();
    const event = (before: unknown, after: unknown) => ({
      id: `dup-${run}`,
      params: { uid, workoutId: 'again' },
      data: { before, after },
    });
    // The same create delivered twice more.
    await triggers.onXpWorkoutWritten.run(event(missing, created));
    await triggers.onXpWorkoutWritten.run(event(missing, created));
    expect((await profileXp(db, uid)).xp).toBe(once);

    // And the delete, three times in all.
    await deleteDoc(doc(db, 'users', uid, 'xpWorkouts', 'again'));
    await waitForXp(db, uid, (xp) => xp === base);
    const gone = await ref.get();
    await triggers.onXpWorkoutWritten.run(event(created, gone));
    await triggers.onXpWorkoutWritten.run(event(created, gone));
    expect((await profileXp(db, uid)).xp).toBe(base);

    // Putting the same summary back can't earn it again (no create/delete farming).
    await upload(db, uid, summary('again', now - 60_000));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect((await profileXp(db, uid)).xp).toBe(base);
  }, 90_000);
});

describe('recountXp', () => {
  it('backfills from the app’s history, and running it again never adds twice', async () => {
    const { db, functions, uid } = await makeUser('Zoe');
    const now = Date.now();
    const history = Array.from({ length: 12 }, (_, i) =>
      summary(`old${i}`, now - (40 - i * 3) * 86_400_000, { tops: [{ key: 'squat', score: 60 + i * 2.5 }] }),
    );
    const expected = replayHistory(history).xp;
    const recount = httpsCallable<unknown, { xp: number; level: number }>(functions, 'recountXp');

    expect((await recount({ workouts: history })).data).toEqual({ xp: expected, level: levelForXp(expected).level });
    expect((await profileXp(db, uid)).xp).toBe(expected);
    // Its summaries are on the server now, so a later recount without them agrees.
    expect((await getDoc(doc(db, 'users', uid, 'xpWorkouts', 'old3'))).exists()).toBe(true);
    expect((await recount({ workouts: history })).data.xp).toBe(expected);
    expect((await recount({})).data.xp).toBe(expected);
    // The trigger runs for each backfilled summary too, and must not add anything.
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect((await profileXp(db, uid)).xp).toBe(expected);

    // A new workout after the backfill adds on top.
    const next = summary('next', now - 60_000, { tops: [{ key: 'squat', score: 100 }] });
    await upload(db, uid, next);
    expect(await waitForXp(db, uid, (xp) => (xp ?? 0) > expected)).toBe(replayHistory([...history, next]).xp);
  }, 90_000);

  it('lets a viewer fill in a member’s missing XP, but not rewrite it', async () => {
    const viewer = await makeUser('Vic');
    const member = await makeUser('Mia');
    const recount = httpsCallable<unknown, { xp: number }>(viewer.functions, 'recountXp');
    await upload(member.db, member.uid, summary('m1', Date.now() - 86_400_000));
    const counted = await waitForXp(viewer.db, member.uid, (xp) => (xp ?? 0) > 0);
    // Strip it, as on a profile from before XP.
    await admin.doc(`profiles/${member.uid}`).update({ xp: null, level: null });
    await admin.doc(`users/${member.uid}/xpState/current`).delete();
    expect((await recount({ uid: member.uid })).data.xp).toBe(counted);
    expect((await profileXp(viewer.db, member.uid)).xp).toBe(counted);
    // Once it's kept, viewers only read it.
    await admin.doc(`profiles/${member.uid}`).update({ xp: 7 });
    expect((await recount({ uid: member.uid })).data.xp).toBe(7);
    expect((await profileXp(viewer.db, member.uid)).xp).toBe(7);
  }, 90_000);
});

describe('xpSync on a free account', () => {
  it('backfills the device’s history, uploads new workouts and takes deleted ones back', async () => {
    const { db, functions, uid } = await makeUser('Fay');
    device.sqlite = new DatabaseSync(':memory:');
    vi.resetModules();
    const history = await import('../../src/workoutHistory');
    const { syncXp } = await import('../../src/backend/xpSync');
    await history.claimWorkoutDataForUser(uid);
    history.setWorkoutDataUser(uid);
    const current = () => true;

    async function logWorkout(endedAt: number, weight: number) {
      const started = endedAt - 50 * 60_000;
      const id = await history.startWorkout({ id: 'push', name: 'Push Day', session: 'Strength' }, started, uid);
      for (let set = 1; set <= 4; set += 1) {
        await history.logSet(
          id,
          { exercise: 'Bench Press', setNumber: set, weight, reps: 8, durationMs: 40_000, completedAt: started + set * 120_000 },
          uid,
        );
      }
      await history.finishWorkout(id, endedAt, uid);
      return history.historyIdOf(id, uid);
    }

    // Trained before XP existed.
    await logWorkout(Date.now() - 3 * 86_400_000, 60);
    await logWorkout(Date.now() - 2 * 86_400_000, 62.5);
    await syncXp(db, functions, uid, current);
    const backfilled = (await profileXp(db, uid)).xp ?? 0;
    expect(backfilled).toBeGreaterThan(0);

    // A new workout goes up on the next sync and earns on top.
    const latest = await logWorkout(Date.now() - 60_000, 65);
    await syncXp(db, functions, uid, current);
    const withLatest = await waitForXp(db, uid, (xp) => (xp ?? 0) > backfilled);
    // Syncing again changes nothing.
    await syncXp(db, functions, uid, current);
    expect((await profileXp(db, uid)).xp).toBe(withLatest);

    // Deleting it on the device takes its XP back.
    await history.deleteWorkout(latest, uid);
    await syncXp(db, functions, uid, current);
    expect(await waitForXp(db, uid, (xp) => xp === backfilled)).toBe(backfilled);
    expect((await getDoc(doc(db, 'users', uid, 'xpWorkouts', latest))).exists()).toBe(false);
  }, 90_000);
});
