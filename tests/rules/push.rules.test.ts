/**
 * Rules for push notification settings. Runs against the already-running Firestore emulator
 * under its own project, so clearing it never touches the app's demo data:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/push.rules.test.ts
 */
import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let environment: RulesTestEnvironment;

const as = (uid: string) => environment.authenticatedContext(uid).firestore();
const tokenA = 'ExponentPushToken[test-a]';
const tokenB = 'ExponentPushToken[test-b]';

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-rules-push',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'pushSettings/bob'), { tokens: [tokenB], updatedAt: new Date() });
    await setDoc(doc(context.firestore(), 'pushLog/one'), { uid: 'alice', to: tokenA });
    await setDoc(doc(context.firestore(), 'deletingAccounts/gone'), { requestedAt: new Date() });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

describe('pushSettings', () => {
  it('lets the owner create, read, update and delete their settings', async () => {
    const db = as('alice');
    const ref = doc(db, 'pushSettings/alice');
    await assertSucceeds(setDoc(ref, {
      tokens: [tokenA],
      prefs: { enabled: true, comments: false },
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref, { prefs: { enabled: false, kudos: true }, updatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(updateDoc(ref, { tokens: [], updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('accepts a prefs-only document (no tokens yet)', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'pushSettings/alice'), {
      prefs: { enabled: true, followRequests: true, newFollowers: true, comments: true, kudos: true,
        partyInvites: true, partyUpdates: true, workoutReminders: false, friendTraining: false,
        restTimer: true, achievements: true, weeklyGoal: true, weeklyRecap: false, coaching: true },
      updatedAt: serverTimestamp(),
    }));
  });

  it('keeps everyone else out', async () => {
    const db = as('alice');
    await assertFails(getDoc(doc(db, 'pushSettings/bob')));
    await assertFails(setDoc(doc(db, 'pushSettings/bob'), { tokens: [tokenA], updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, 'pushSettings/bob')));
    await assertFails(getDocs(collection(db, 'pushSettings')));
    const anonymous = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymous, 'pushSettings/bob')));
  });

  it('refuses an account that is being deleted', async () => {
    await assertFails(setDoc(doc(as('gone'), 'pushSettings/gone'), { tokens: [tokenA], updatedAt: serverTimestamp() }));
  });

  it('validates the token list', async () => {
    const ref = doc(as('alice'), 'pushSettings/alice');
    const write = (tokens: unknown) => setDoc(ref, { tokens, updatedAt: serverTimestamp() });
    await assertSucceeds(write(['ExpoPushToken[abc]', tokenA]));
    await assertFails(write('ExponentPushToken[x]'));
    await assertFails(write(['not-a-token']));
    await assertFails(write([tokenA, 42]));
    await assertFails(write([tokenA, tokenA]));
    await assertFails(write(['ExponentPushToken[]']));
    const eleven = Array.from({ length: 11 }, (_, i) => `ExponentPushToken[t${i}]`);
    await assertSucceeds(write(eleven.slice(0, 10)));
    await assertFails(write(eleven));
    await assertFails(write([...eleven.slice(0, 9), 'junk']));
  });

  it('validates prefs and the field list', async () => {
    const ref = doc(as('alice'), 'pushSettings/alice');
    await assertFails(setDoc(ref, { prefs: { enabled: 'yes' }, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { prefs: { marketing: true }, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { prefs: true, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { tokens: [tokenA], extra: 1, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { tokens: [tokenA], updatedAt: new Date(0) }));
    await assertFails(setDoc(ref, { tokens: [tokenA] }));
  });
});

describe('pushLog', () => {
  it('has no client access at all', async () => {
    const db = as('alice');
    await assertFails(getDoc(doc(db, 'pushLog/one')));
    await assertFails(getDocs(collection(db, 'pushLog')));
    await assertFails(addDoc(collection(db, 'pushLog'), { uid: 'alice' }));
    await assertFails(deleteDoc(doc(db, 'pushLog/one')));
  });
});
