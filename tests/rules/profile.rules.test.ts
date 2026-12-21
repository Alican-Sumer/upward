/**
 * Profile editing goes through the `updateProfile` Cloud Function only: clients can't write
 * their own display name, search key or photo. Run against the running Firestore emulator:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/profile.rules.test.ts
 */
import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, deleteField, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let environment: RulesTestEnvironment;
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-rules-profile',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const uid of ['alice', 'bob']) {
      await setDoc(doc(db, `users/${uid}`), {
        uid,
        displayName: uid,
        weightUnit: 'kg',
        onboarding: { status: 'complete' },
      });
      await setDoc(doc(db, `profiles/${uid}`), {
        uid,
        displayName: uid,
        nameLower: uid,
        socialEnabled: true,
        photo: PHOTO,
      });
    }
    await setDoc(doc(db, 'users/newbie'), { onboarding: { status: 'inProgress' } });
    await setDoc(doc(db, 'handles/alice'), { uid: 'alice', createdAt: serverTimestamp() });
    await updateDoc(doc(db, 'profiles/alice'), { handle: 'alice' });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

describe('profiles/{uid}', () => {
  it('members can read a profile, photo included', async () => {
    await assertSucceeds(getDoc(doc(as('bob'), 'profiles/alice')));
  });

  it('people who have not finished onboarding cannot read profiles', async () => {
    await assertFails(getDoc(doc(as('newbie'), 'profiles/alice')));
  });

  it('the owner cannot change their display name or search key directly', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { displayName: 'Mallory', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { nameLower: 'mallory', updatedAt: serverTimestamp() }));
  });

  it('the owner cannot set or remove their photo directly', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { photo: PHOTO + 'AA', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { photo: deleteField(), updatedAt: serverTimestamp() }));
  });

  it('the owner cannot change follower counts', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'profiles/alice'), { followerCount: 999, updatedAt: serverTimestamp() }));
  });

  it('nobody can overwrite another member’s profile', async () => {
    await assertFails(setDoc(doc(as('bob'), 'profiles/alice'), { uid: 'alice', displayName: 'Bob was here' }));
    await assertFails(updateDoc(doc(as('bob'), 'profiles/alice'), { socialEnabled: false, updatedAt: serverTimestamp() }));
  });

  it('the owner can still switch social features off (the one field they own)', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'profiles/alice'), { socialEnabled: false, updatedAt: serverTimestamp() }));
  });
});

describe('users/{uid}', () => {
  it('the owner can read their account', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users/alice')));
  });

  it('the owner cannot change their display name or weight unit directly', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'users/alice'), { displayName: 'Mallory' }));
    await assertFails(updateDoc(doc(db, 'users/alice'), { weightUnit: 'lb' }));
    await assertFails(setDoc(doc(db, 'users/alice'), { displayName: 'Mallory' }, { merge: true }));
  });

  it('other members cannot read someone else’s account', async () => {
    await assertFails(getDoc(doc(as('bob'), 'users/alice')));
  });
});

describe('handles/{handle}', () => {
  it('members can read a username claim, to check availability', async () => {
    await assertSucceeds(getDoc(doc(as('bob'), 'handles/alice')));
    await assertSucceeds(getDoc(doc(as('bob'), 'handles/nobody_yet')));
  });

  it('people who have not finished onboarding cannot read claims', async () => {
    await assertFails(getDoc(doc(as('newbie'), 'handles/alice')));
  });

  it('nobody can claim, steal or release a username directly', async () => {
    await assertFails(setDoc(doc(as('bob'), 'handles/bob'), { uid: 'bob', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('bob'), 'handles/alice'), { uid: 'bob', createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'handles/alice'), { uid: 'bob' }));
    await assertFails(deleteDoc(doc(as('alice'), 'handles/alice')));
  });

  it('the owner cannot write their username on their profile or account directly', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { handle: 'queen', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'profiles/alice'), { handle: deleteField(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users/alice'), { handle: 'queen' }));
  });
});
