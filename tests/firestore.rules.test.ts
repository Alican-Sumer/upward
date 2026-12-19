import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

let testEnvironment: RulesTestEnvironment;

beforeAll(async () => {
  testEnvironment = await initializeTestEnvironment({
    projectId: 'demo-upward',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  });
});

afterEach(async () => {
  await testEnvironment.clearFirestore();
});

afterAll(async () => {
  await testEnvironment.cleanup();
});

describe('Firestore security rules', () => {
  it('allows an owner to read workout history without an active entitlement', async () => {
    await testEnvironment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/owner/workouts/workout-1'), {
        ownerUid: 'owner',
        status: 'completed',
      });
      await setDoc(
        doc(context.firestore(), 'users/owner/workouts/workout-1/sets/set-1'),
        { exerciseNameSnapshot: 'Bench Press' },
      );
    });

    const ownerDb = testEnvironment.authenticatedContext('owner').firestore();
    await assertSucceeds(getDoc(doc(ownerDb, 'users/owner/workouts/workout-1')));
    await assertSucceeds(getDoc(doc(ownerDb, 'users/owner/workouts/workout-1/sets/set-1')));
    await assertFails(setDoc(doc(ownerDb, 'users/owner/workouts/workout-2'), { ownerUid: 'owner' }));
    await assertFails(getDoc(doc(ownerDb, 'users/owner/routines/routine-1')));
  });

  it('denies access to another account’s workout history and social projections', async () => {
    await testEnvironment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users/owner/workouts/workout-1'), {
        ownerUid: 'owner',
      });
      await setDoc(doc(context.firestore(), 'socialProfiles/owner'), { displayName: 'Owner' });
    });

    const otherDb = testEnvironment.authenticatedContext('other').firestore();
    await assertFails(getDoc(doc(otherDb, 'users/owner/workouts/workout-1')));
    await assertFails(getDoc(doc(otherDb, 'socialProfiles/owner')));
  });

  it('allows an active subscriber to write owned workout data', async () => {
    const ownerDb = testEnvironment
      .authenticatedContext('owner', { revenueCatEntitlements: ['premium'] })
      .firestore();

    await assertSucceeds(
      setDoc(doc(ownerDb, 'users/owner/workouts/workout-1'), {
        ownerUid: 'owner',
        status: 'completed',
      }),
    );
  });
});
