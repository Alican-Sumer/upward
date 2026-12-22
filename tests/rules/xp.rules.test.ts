/**
 * XP: members upload one summary per finished workout (create and delete only, bounded), only
 * the owner reads them, and nobody but the server writes awards or the xp/level on profiles.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/xp.rules.test.ts
 */
import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let environment: RulesTestEnvironment;

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}

function summary(id: string, overrides: Record<string, unknown> = {}) {
  const end = Date.now() - 60_000;
  return {
    id,
    startedAt: Timestamp.fromMillis(end - 3_600_000),
    endedAt: Timestamp.fromMillis(end),
    localDayKey: '2026-12-21',
    sets: 18,
    reps: 160,
    volumeKg: 7000.5,
    partySize: 1,
    tops: [{ key: 'bench press', score: 80 }],
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-rules-xp',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const uid of ['alice', 'bob']) {
      await setDoc(doc(db, `users/${uid}`), { uid, onboarding: { status: 'complete' } });
      await setDoc(doc(db, `profiles/${uid}`), { uid, displayName: uid, socialEnabled: true, xp: 100, level: 1 });
    }
    await setDoc(doc(db, 'users/newbie'), { onboarding: { status: 'inProgress' } });
    await setDoc(doc(db, 'users/alice/xpWorkouts/old'), summary('old', { createdAt: Timestamp.now() }));
    await setDoc(doc(db, 'users/alice/xpAwards/old'), { xp: 135, day: 1, revoked: false });
    await setDoc(doc(db, 'users/alice/xpState/current'), { xp: 135 });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

describe('users/{uid}/xpWorkouts', () => {
  it('the owner creates a summary, free or premium', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'users/alice/xpWorkouts/w1'), summary('w1')));
  });

  it('accepts a summary with no day key', async () => {
    const { localDayKey: _, ...rest } = summary('w2');
    await assertSucceeds(setDoc(doc(as('alice'), 'users/alice/xpWorkouts/w2'), rest));
  });

  it('nobody writes into someone else’s', async () => {
    await assertFails(setDoc(doc(as('bob'), 'users/alice/xpWorkouts/w1'), summary('w1')));
  });

  it('needs onboarding finished', async () => {
    await assertFails(setDoc(doc(as('newbie'), 'users/newbie/xpWorkouts/w1'), summary('w1')));
  });

  it('can’t be edited once it’s there', async () => {
    const db = as('alice');
    await assertFails(setDoc(doc(db, 'users/alice/xpWorkouts/old'), summary('old')));
    await assertFails(updateDoc(doc(db, 'users/alice/xpWorkouts/old'), { sets: 400 }));
  });

  it('only the owner reads or deletes it', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users/alice/xpWorkouts/old')));
    await assertFails(getDoc(doc(as('bob'), 'users/alice/xpWorkouts/old')));
    await assertFails(deleteDoc(doc(as('bob'), 'users/alice/xpWorkouts/old')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'users/alice/xpWorkouts/old')));
  });

  it('keeps every field in bounds', async () => {
    const db = as('alice');
    const bad: Record<string, unknown>[] = [
      { id: 'other' },
      { sets: 501 },
      { sets: 3.5 },
      { sets: -1 },
      { reps: 20001 },
      { volumeKg: 200001 },
      { volumeKg: -1 },
      { partySize: 5 },
      { tops: Array.from({ length: 41 }, () => ({ key: 'x', score: 1 })) },
      { tops: 'bench' },
      { localDayKey: 'yesterday' },
      { endedAt: Timestamp.fromMillis(Date.now() + 3_600_000) },
      { startedAt: Timestamp.fromMillis(Date.now()) },
      { createdAt: Timestamp.fromMillis(0) },
      { xp: 5000 },
    ];
    for (const [i, overrides] of bad.entries()) {
      await assertFails(setDoc(doc(db, `users/alice/xpWorkouts/b${i}`), summary(`b${i}`, overrides)));
    }
    const { sets: _, ...missing } = summary('b99');
    await assertFails(setDoc(doc(db, 'users/alice/xpWorkouts/b99'), missing));
  });
});

describe('XP kept by the server', () => {
  it('the owner reads their awards; nobody writes them', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users/alice/xpAwards/old')));
    await assertFails(getDoc(doc(as('bob'), 'users/alice/xpAwards/old')));
    await assertFails(setDoc(doc(as('alice'), 'users/alice/xpAwards/new'), { xp: 300 }));
    await assertFails(updateDoc(doc(as('alice'), 'users/alice/xpAwards/old'), { xp: 300 }));
    await assertFails(deleteDoc(doc(as('alice'), 'users/alice/xpAwards/old')));
  });

  it('the XP state is server only', async () => {
    await assertFails(getDoc(doc(as('alice'), 'users/alice/xpState/current')));
    await assertFails(setDoc(doc(as('alice'), 'users/alice/xpState/current'), { xp: 1e6 }));
  });

  it('members can’t write xp or level on any profile, their own included', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { xp: 1e6, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { level: 100, updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(doc(db, 'profiles/alice'), { socialEnabled: true, xp: 1e6, updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(as('bob'), 'profiles/alice'), { xp: 0 }));
    // Others see it.
    await assertSucceeds(getDoc(doc(as('bob'), 'profiles/alice')));
  });
});
