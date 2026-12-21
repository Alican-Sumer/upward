import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, Timestamp, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let environment: RulesTestEnvironment;
const now = Timestamp.fromMillis(1_800_000_000_000);
const workout = {
  id: 'workout-1', ownerUid: 'owner', routineId: '', routineNameSnapshot: 'Freestyle',
  sessionNameSnapshot: 'Workout', status: 'inProgress', startedAt: now,
  timezoneAtCompletion: null, localDayKey: null, durationMs: 0,
  exercisePlanSnapshot: [], createdAt: now, updatedAt: now,
};
const set = {
  id: 'set-1', exerciseNameSnapshot: 'Bench Press', exerciseOrder: 0, setNumber: 1,
  measurementKind: 'reps', reps: 10, weight: 30, weightUnit: 'lb',
  setDurationMs: 1000, completedAt: now, updatedAt: now,
};

function owner(premium = false) {
  return environment.authenticatedContext('owner', premium ? { revenueCatEntitlements: ['premium'] } : {}).firestore();
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-upward',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/owner'), { onboarding: { status: 'complete' } });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

describe('MVP Firestore rules', () => {
  it('allows a subscriber to create a workout and its first set in one batch', async () => {
    const db = owner(true);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users/owner/workouts/workout-1'), workout);
    batch.set(doc(db, 'users/owner/workouts/workout-1/sets/set-1'), set);
    await assertSucceeds(batch.commit());
  });

  it('retains owner history reads after expiry and denies writes or cross-account reads', async () => {
    const db = owner(true);
    await assertSucceeds(setDoc(doc(db, 'users/owner/workouts/workout-1'), workout));
    await assertSucceeds(setDoc(doc(db, 'users/owner/workouts/workout-1/sets/set-1'), set));
    await assertSucceeds(getDoc(doc(owner(), 'users/owner/workouts/workout-1/sets/set-1')));
    await assertFails(setDoc(doc(owner(), 'users/owner/workouts/workout-1'), workout));
    await assertFails(getDoc(doc(owner(), 'users/owner/routines/routine-1')));
    const other = environment.authenticatedContext('other').firestore();
    await assertFails(getDoc(doc(other, 'users/owner/workouts/workout-1')));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), 'users/owner')));
  });

  it('rejects forged ownership, orphan sets, invalid units, and client profile writes', async () => {
    const db = owner(true);
    const ref = doc(db, 'users/owner/workouts/workout-1');
    const setRef = doc(db, 'users/owner/workouts/workout-1/sets/set-1');
    await assertFails(setDoc(ref, { ...workout, ownerUid: 'other' }));
    await assertFails(setDoc(setRef, set));
    await assertSucceeds(setDoc(ref, workout));
    await assertFails(setDoc(setRef, { ...set, weightUnit: 'stone' }));
    await assertFails(setDoc(setRef, { ...set, durationSeconds: 30 }));
    await assertFails(setDoc(doc(db, 'users/owner/bodyMetrics/current'), { bodyWeightValue: 70 }));
    await assertFails(setDoc(doc(db, 'users/owner'), { onboarding: { status: 'complete' } }));
    await assertFails(getDoc(doc(db, 'revenuecatCustomers/owner')));
  });

  it('allows tombstones, blocks resurrection, and denies direct deletes', async () => {
    const db = owner(true);
    const workoutRef = doc(db, 'users/owner/workouts/workout-1');
    const ref = doc(db, 'users/owner/workouts/workout-1/sets/set-1');
    await assertSucceeds(setDoc(workoutRef, workout));
    await assertSucceeds(setDoc(ref, set));
    await assertFails(deleteDoc(ref));
    await assertSucceeds(setDoc(ref, { id: set.id, deletedAt: now, updatedAt: now }));
    await assertFails(setDoc(ref, set));
  });

  it('denies previously issued premium credentials after deletion begins', async () => {
    const db = owner(true);
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'deletingAccounts/owner'), { requestedAt: now });
    });
    await assertFails(getDoc(doc(db, 'users/owner')));
    await assertFails(setDoc(doc(db, 'users/owner/workouts/workout-1'), workout));
  });
});
