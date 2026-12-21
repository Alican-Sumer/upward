/**
 * Party Queue controls: inviting more, removing, handing off leadership. Runs against the
 * Firestore emulator under its own project id so it never touches app data:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/party.rules.test.ts
 */
import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { arrayUnion, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let environment: RulesTestEnvironment;
const PEOPLE = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank', 'stranger'];
// Alice follows everyone but the stranger; Bob follows only Frank.
const FOLLOWS = [
  ['alice', 'bob'], ['alice', 'carol'], ['alice', 'dave'], ['alice', 'erin'], ['alice', 'frank'],
  ['bob', 'frank'],
];

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-rules-party',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const uid of PEOPLE) {
      await setDoc(doc(db, `users/${uid}`), { onboarding: { status: 'complete' } });
      await setDoc(doc(db, `profiles/${uid}`), { uid, displayName: uid, nameLower: uid });
    }
    for (const [follower, followee] of FOLLOWS) {
      await setDoc(doc(db, `follows/${follower}_${followee}`), {
        followerUid: follower, followeeUid: followee, status: 'accepted',
      });
    }
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

function startParty(db: ReturnType<typeof as>, id: string, leader: string, invited: string[]) {
  const batch = writeBatch(db);
  const everyone = [leader, ...invited];
  batch.set(doc(db, `parties/${id}`), {
    leaderUid: leader,
    memberUids: everyone,
    names: Object.fromEntries(everyone.map((uid) => [uid, uid])),
    status: 'lobby',
    routine: null,
    routineVersion: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const uid of everyone) {
    batch.set(doc(db, `parties/${id}/members/${uid}`), memberDoc(uid, uid === leader ? 'joined' : 'invited'));
  }
  return batch.commit();
}

function memberDoc(uid: string, state: string) {
  return { uid, name: uid, state, readyFor: 0, setsDone: 0, finished: false, updatedAt: serverTimestamp() };
}

/** What the app's inviteMore() writes: the party list and names, plus each new member doc. */
function inviteMore(db: ReturnType<typeof as>, id: string, uids: string[], createDocs = true) {
  const batch = writeBatch(db);
  batch.update(doc(db, `parties/${id}`), {
    memberUids: arrayUnion(...uids),
    ...Object.fromEntries(uids.map((uid) => [`names.${uid}`, uid])),
    updatedAt: serverTimestamp(),
  });
  if (createDocs) for (const uid of uids) batch.set(doc(db, `parties/${id}/members/${uid}`), memberDoc(uid, 'invited'));
  return batch.commit();
}

const setState = (db: ReturnType<typeof as>, id: string, uid: string, state: string) =>
  updateDoc(doc(db, `parties/${id}/members/${uid}`), { state, updatedAt: serverTimestamp() });

const setStatus = (db: ReturnType<typeof as>, id: string, status: string) =>
  updateDoc(doc(db, `parties/${id}`), { status, updatedAt: serverTimestamp() });

describe('inviting more from the lobby', () => {
  it('lets the leader add followed friends with their member docs', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['carol']));
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['dave']));
  });

  it('caps the party at five people', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol', 'dave']);
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['erin']));
    await assertFails(inviteMore(as('alice'), 'p1', ['frank']));
  });

  it('one friend per write', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertFails(inviteMore(as('alice'), 'p1', ['carol', 'dave']));
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['carol']));
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['dave']));
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['erin']));
  });

  it('a full party of four friends can still be started in one go', async () => {
    await assertSucceeds(startParty(as('alice'), 'p1', 'alice', ['bob', 'carol', 'dave', 'erin']));
  });

  it('not someone blocked either way', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'blocks/carol_alice'), { blockerUid: 'carol', blockedUid: 'alice' });
      await setDoc(doc(context.firestore(), 'blocks/alice_dave'), { blockerUid: 'alice', blockedUid: 'dave' });
    });
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertFails(inviteMore(as('alice'), 'p1', ['carol']));
    await assertFails(inviteMore(as('alice'), 'p1', ['dave']));
    await assertSucceeds(inviteMore(as('alice'), 'p1', ['erin']));
  });

  it('only adds people the leader follows', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertFails(inviteMore(as('alice'), 'p1', ['stranger']));
    await assertFails(inviteMore(as('alice'), 'p1', ['bob']));
  });

  it('a guest cannot add members', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    // Bob follows Frank, but it isn't Bob's party.
    await assertFails(inviteMore(as('bob'), 'p1', ['frank']));
    await assertFails(inviteMore(as('bob'), 'p1', ['frank'], false));
  });

  it('only adds: nobody is dropped, reordered or renamed', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol']);
    const alice = as('alice');
    const write = (patch: Record<string, unknown>) =>
      updateDoc(doc(alice, 'parties/p1'), { ...patch, updatedAt: serverTimestamp() });
    await assertFails(write({ memberUids: ['alice', 'bob'], names: { alice: 'alice', bob: 'bob' } }));
    await assertFails(write({
      memberUids: ['alice', 'carol', 'bob', 'dave'],
      names: { alice: 'alice', bob: 'bob', carol: 'carol', dave: 'dave' },
    }));
    await assertFails(write({ memberUids: ['alice', 'bob', 'carol', 'dave'], 'names.dave': 'dave', 'names.bob': 'Bobby' }));
    // A name for everyone on the list.
    await assertFails(write({ memberUids: ['alice', 'bob', 'carol', 'dave'] }));
    // Not with anything else, e.g. the routine.
    await assertFails(write({ memberUids: arrayUnion('dave'), 'names.dave': 'dave', routineVersion: 1 }));
    await assertSucceeds(write({ memberUids: arrayUnion('dave'), 'names.dave': 'dave' }));
  });

  it('only in the lobby', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setStatus(as('alice'), 'p1', 'live');
    await assertFails(inviteMore(as('alice'), 'p1', ['carol']));
    await setStatus(as('alice'), 'p1', 'ended');
    await assertFails(inviteMore(as('alice'), 'p1', ['carol']));
  });

  it('new member docs start invited, and only for people on the list', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    const alice = as('alice');
    const batch = writeBatch(alice);
    batch.update(doc(alice, 'parties/p1'), { memberUids: arrayUnion('carol'), 'names.carol': 'carol', updatedAt: serverTimestamp() });
    batch.set(doc(alice, 'parties/p1/members/carol'), memberDoc('carol', 'joined'));
    await assertFails(batch.commit());
    await assertFails(setDoc(doc(alice, 'parties/p1/members/dave'), memberDoc('dave', 'invited')));
  });
});

describe('removing a member', () => {
  it('lets the leader remove a guest from the lobby, and nothing else', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    const alice = as('alice');
    await assertFails(setState(alice, 'p1', 'bob', 'left'));
    await assertFails(updateDoc(doc(alice, 'parties/p1/members/bob'), { state: 'removed', readyFor: 1, updatedAt: serverTimestamp() }));
    await assertSucceeds(setState(alice, 'p1', 'bob', 'removed'));
    // Invited and not yet answered can be removed too.
    await assertSucceeds(setState(alice, 'p1', 'carol', 'removed'));
  });

  it('a guest cannot remove anyone', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    await assertFails(setState(as('bob'), 'p1', 'carol', 'removed'));
    await assertFails(setState(as('bob'), 'p1', 'alice', 'removed'));
    await assertFails(setState(as('stranger'), 'p1', 'carol', 'removed'));
  });

  it('nobody can mark themselves removed, and the leader cannot remove themselves', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertFails(setState(as('bob'), 'p1', 'bob', 'removed'));
    await assertFails(setState(as('alice'), 'p1', 'alice', 'removed'));
  });

  it('a removed member cannot rejoin or change anything', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('alice'), 'p1', 'bob', 'removed');
    const bob = as('bob');
    await assertFails(setState(bob, 'p1', 'bob', 'joined'));
    await assertFails(setState(bob, 'p1', 'bob', 'invited'));
    await assertFails(setState(bob, 'p1', 'bob', 'left'));
    await assertFails(updateDoc(doc(bob, 'parties/p1/members/bob'), { readyFor: 1, updatedAt: serverTimestamp() }));
  });

  it('only from the lobby', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    await setStatus(as('alice'), 'p1', 'live');
    await assertFails(setState(as('alice'), 'p1', 'bob', 'removed'));
  });

  it('touching the party with the removal still works in one batch', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    const alice = as('alice');
    const batch = writeBatch(alice);
    batch.update(doc(alice, 'parties/p1/members/bob'), { state: 'removed', updatedAt: serverTimestamp() });
    batch.update(doc(alice, 'parties/p1'), { updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });
});

describe('handing off leadership', () => {
  const handOff = (db: ReturnType<typeof as>, id: string, me: string, to: string) => {
    const batch = writeBatch(db);
    batch.update(doc(db, `parties/${id}`), { leaderUid: to, updatedAt: serverTimestamp() });
    batch.update(doc(db, `parties/${id}/members/${me}`), { state: 'left', updatedAt: serverTimestamp() });
    return batch.commit();
  };

  it('lets the leader hand the party to a joined member, who then runs it', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    await assertSucceeds(handOff(as('alice'), 'p1', 'alice', 'bob'));
    const bob = as('bob');
    const routine = { id: 'r', name: 'Push', session: 'Push', summary: '', exercises: [] };
    await assertSucceeds(updateDoc(doc(bob, 'parties/p1'), { routine, routineVersion: 1, updatedAt: serverTimestamp() }));
    // And the old leader can't any more.
    await assertFails(updateDoc(doc(as('alice'), 'parties/p1'), { routine: null, routineVersion: 2, updatedAt: serverTimestamp() }));
    await assertFails(inviteMore(as('alice'), 'p1', ['dave']));
    await assertSucceeds(setStatus(bob, 'p1', 'live'));
  });

  it('the new leader can invite people they follow, not the old leader’s friends', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    await handOff(as('alice'), 'p1', 'alice', 'bob');
    await assertFails(inviteMore(as('bob'), 'p1', ['carol']));
    await assertSucceeds(inviteMore(as('bob'), 'p1', ['frank']));
  });

  it('not to someone who hasn’t joined, left, or isn’t in the party', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob', 'carol', 'dave']);
    await setState(as('dave'), 'p1', 'dave', 'joined');
    await setState(as('dave'), 'p1', 'dave', 'left');
    const alice = as('alice');
    await assertFails(handOff(alice, 'p1', 'alice', 'bob'));
    await assertFails(handOff(alice, 'p1', 'alice', 'dave'));
    await assertFails(handOff(alice, 'p1', 'alice', 'stranger'));
    await setState(as('carol'), 'p1', 'carol', 'joined');
    await setState(alice, 'p1', 'carol', 'removed');
    await assertFails(handOff(alice, 'p1', 'alice', 'carol'));
  });

  it('a guest cannot take the leadership', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    const bob = as('bob');
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { leaderUid: 'bob', updatedAt: serverTimestamp() }));
  });

  it('only the leader field changes, and only in the lobby', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await setState(as('bob'), 'p1', 'bob', 'joined');
    const alice = as('alice');
    await assertFails(updateDoc(doc(alice, 'parties/p1'), { leaderUid: 'bob', status: 'live', updatedAt: serverTimestamp() }));
    await setStatus(alice, 'p1', 'live');
    await assertFails(updateDoc(doc(alice, 'parties/p1'), { leaderUid: 'bob', updatedAt: serverTimestamp() }));
  });
});

describe('ending and leaving', () => {
  it('the leader ends the party from the lobby or live; a guest leaves a live one', async () => {
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    await assertSucceeds(setStatus(as('alice'), 'p1', 'ended'));
    await startParty(as('alice'), 'p2', 'alice', ['bob']);
    await setState(as('bob'), 'p2', 'bob', 'joined');
    await setStatus(as('alice'), 'p2', 'live');
    await assertSucceeds(setState(as('bob'), 'p2', 'bob', 'left'));
    await assertSucceeds(setStatus(as('alice'), 'p2', 'ended'));
  });
});
