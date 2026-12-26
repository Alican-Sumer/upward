import { createVerifiedAccount } from './verifiedAccount';
/**
 * Workout cloud sync against the running emulators: a workout logged on one "device" (an
 * in-memory SQLite) syncs up for a premium account and pulls down onto a fresh device.
 * Premium comes from RevenueCat as a custom claim; here it is set on the Auth emulator.
 *
 * Run: npm run test:e2e
 */
import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { collection, connectFirestoreEmulator, getDocs, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { afterAll, describe, expect, it, vi } from 'vitest';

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

const run = Date.now().toString(36);
const app = initializeApp({ projectId: 'demo-upward', apiKey: 'demo-key', appId: 'demo' }, `sync-${run}`);
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8180);
const functions = getFunctions(app, 'us-east4');
connectFunctionsEmulator(functions, '127.0.0.1', 5001);

afterAll(() => deleteApp(app));

/** What RevenueCat's Firebase integration does when someone subscribes. */
async function grantPremium(uid: string) {
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-upward/accounts:update',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({
        localId: uid,
        customAttributes: JSON.stringify({ revenueCatEntitlements: ['premium'] }),
      }),
    },
  );
  if (!response.ok) throw new Error(`Could not set the claim: ${await response.text()}`);
  await auth.currentUser?.getIdToken(true);
}

describe('Workout cloud sync', () => {
  it('free accounts keep workouts on the device; premium ones sync up and down', async () => {
    const { user } = await createVerifiedAccount(auth, `sync-${run}@example.test`, 'test-pass-123');
    await httpsCallable(functions, 'completeOnboarding')({
      answers: {
        displayName: `Sync${run}`,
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
      },
      timezone: 'America/New_York',
    });

    // Device one: log a workout.
    const phone = new DatabaseSync(':memory:');
    device.sqlite = phone;
    vi.resetModules();
    const history = await import('../../src/workoutHistory');
    const sync = await import('../../src/backend/workoutSync');
    await history.claimWorkoutDataForUser(user.uid);
    history.setWorkoutDataUser(user.uid);
    const started = Date.now() - 40 * 60_000;
    const id = await history.startWorkout(
      { id: 'push', name: 'Push Day', session: 'Strength' },
      started,
      user.uid,
      [{ uid: 'testpal-uid', name: 'Testpal' }],
    );
    await history.logSet(
      id,
      { exercise: 'Bench Press', setNumber: 1, weight: 80, reps: 8, durationMs: 40_000, completedAt: started + 60_000 },
      user.uid,
    );
    await history.finishWorkout(id, Date.now(), user.uid);

    // Free: nothing goes up, and the queue is kept for later.
    await sync.syncWorkoutData(db, user.uid, false, false, () => true);
    expect((await history.getPendingWorkoutWrites(user.uid)).length).toBeGreaterThan(0);

    await grantPremium(user.uid);
    await sync.syncWorkoutData(db, user.uid, true, false, () => true);
    expect(await history.getPendingWorkoutWrites(user.uid)).toHaveLength(0);
    const remote = await getDocs(collection(db, 'users', user.uid, 'workouts'));
    expect(remote.size).toBe(1);
    expect(remote.docs[0].data().party).toEqual([{ uid: 'testpal-uid', name: 'Testpal' }]);

    // Device two: a fresh install pulls it down.
    device.sqlite = new DatabaseSync(':memory:');
    vi.resetModules();
    const history2 = await import('../../src/workoutHistory');
    const sync2 = await import('../../src/backend/workoutSync');
    await history2.claimWorkoutDataForUser(user.uid);
    history2.setWorkoutDataUser(user.uid);
    await sync2.syncWorkoutData(db, user.uid, true, true, () => true);
    expect(await history2.loadWorkoutHistory(user.uid)).toMatchObject([
      {
        routine: 'Push Day',
        exercises: [{ name: 'Bench Press', sets: [{ weight: 80, reps: 8 }] }],
        party: ['Testpal'],
        partyMembers: [{ uid: 'testpal-uid', name: 'Testpal' }],
      },
    ]);

    // Deleting it on device two leaves a tombstone in the cloud…
    const [synced] = await history2.loadWorkoutHistory(user.uid);
    await history2.deleteWorkout(synced.id);
    expect(await history2.loadWorkoutHistory(user.uid)).toHaveLength(0);
    await sync2.syncWorkoutData(db, user.uid, true, false, () => true);
    expect(await history2.getPendingWorkoutWrites(user.uid)).toHaveLength(0);
    const tombstone = (await getDocs(collection(db, 'users', user.uid, 'workouts'))).docs[0].data();
    expect(tombstone).toMatchObject({ id: synced.id });
    expect(tombstone.deletedAt).toBeDefined();
    expect(tombstone.routineNameSnapshot).toBeUndefined();

    // …and device one drops it on its next pull.
    device.sqlite = phone;
    expect(await history.loadWorkoutHistory(user.uid)).toHaveLength(1);
    await sync.syncWorkoutData(db, user.uid, true, true, () => true);
    expect(await history.loadWorkoutHistory(user.uid)).toHaveLength(0);
    expect(phone.prepare('SELECT COUNT(*) AS n FROM workout_sets').get()).toMatchObject({ n: 0 });

    // A third install never sees it.
    device.sqlite = new DatabaseSync(':memory:');
    vi.resetModules();
    const history3 = await import('../../src/workoutHistory');
    const sync3 = await import('../../src/backend/workoutSync');
    await history3.claimWorkoutDataForUser(user.uid);
    history3.setWorkoutDataUser(user.uid);
    await sync3.syncWorkoutData(db, user.uid, true, true, () => true);
    expect(await history3.loadWorkoutHistory(user.uid)).toHaveLength(0);
  }, 60_000);
});
