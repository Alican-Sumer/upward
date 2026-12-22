import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
    // Its own project: clearFirestore below must never wipe demo-upward, the app's dev data.
    projectId: 'demo-rules-legacy',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/owner'), { onboarding: { status: 'complete' } });
    for (const uid of ['alice', 'bob', 'carol']) {
      await setDoc(doc(context.firestore(), `users/${uid}`), { onboarding: { status: 'complete' } });
      await setDoc(doc(context.firestore(), `profiles/${uid}`), { uid, displayName: uid, nameLower: uid });
    }
    await setDoc(doc(context.firestore(), 'users/newbie'), { onboarding: { status: 'inProgress' } });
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
    await assertSucceeds(setDoc(setRef, { ...set, rir: 2, isWarmup: false }));
    await assertFails(setDoc(setRef, { ...set, rir: 6 }));
    await assertFails(setDoc(setRef, { ...set, rir: -1 }));
    await assertFails(setDoc(setRef, { ...set, isWarmup: 'yes' }));
    await assertFails(setDoc(doc(db, 'users/owner/bodyMetrics/current'), { bodyWeightValue: 70 }));
    await assertFails(setDoc(doc(db, 'users/owner'), { onboarding: { status: 'complete' } }));
    await assertFails(getDoc(doc(db, 'revenuecatCustomers/owner')));
  });

  it('accepts a Party Queue workout’s friends within bounds and rejects anything else', async () => {
    const db = owner(true);
    const ref = doc(db, 'users/owner/workouts/workout-1');
    const friend = (n: number) => ({ uid: `friend-${n}`, name: `Friend ${n}` });
    await assertSucceeds(setDoc(ref, { ...workout, party: [friend(1)] }));
    await assertSucceeds(setDoc(ref, { ...workout, party: [1, 2, 3, 4].map(friend) }));
    await assertSucceeds(setDoc(ref, { ...workout, party: [{ uid: null, name: 'Testpal' }, { name: 'Old' }] }));
    await assertSucceeds(setDoc(ref, { ...workout, party: [{ uid: 'u'.repeat(128), name: 'n'.repeat(80) }] }));
    await assertSucceeds(setDoc(ref, { ...workout, party: [] }));
    await assertFails(setDoc(ref, { ...workout, party: [1, 2, 3, 4, 5].map(friend) }));
    await assertFails(setDoc(ref, { ...workout, party: [{ uid: 'u'.repeat(129), name: 'Testpal' }] }));
    await assertFails(setDoc(ref, { ...workout, party: [{ uid: 'friend', name: 'n'.repeat(81) }] }));
    await assertFails(setDoc(ref, { ...workout, party: [{ uid: '', name: 'Testpal' }] }));
    await assertFails(setDoc(ref, { ...workout, party: [{ uid: 'friend', name: '' }] }));
    await assertFails(setDoc(ref, { ...workout, party: [{ uid: 'friend' }] }));
    await assertFails(setDoc(ref, { ...workout, party: [friend(1), { ...friend(2), photo: 'x' }] }));
    await assertFails(setDoc(ref, { ...workout, party: ['Testpal'] }));
    await assertFails(setDoc(ref, { ...workout, party: { uid: 'friend', name: 'Testpal' } }));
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

  it('deletes a workout with a tombstone that an old edit can’t bring back', async () => {
    const db = owner(true);
    const ref = doc(db, 'users/owner/workouts/workout-1');
    await assertSucceeds(setDoc(ref, workout));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(ref, { id: 'other', deletedAt: now, updatedAt: now }));
    await assertSucceeds(setDoc(ref, { id: workout.id, deletedAt: now, updatedAt: now }));
    await assertFails(setDoc(ref, workout));
    // Free accounts don't sync at all, deletions included.
    await assertFails(setDoc(doc(owner(false), 'users/owner/workouts/workout-2'), { id: 'workout-2', deletedAt: now, updatedAt: now }));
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

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}

function follow(db: ReturnType<typeof as>, follower: string, followee: string) {
  return setDoc(doc(db, `follows/${follower}_${followee}`), {
    followerUid: follower,
    followeeUid: followee,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

function post(ownerUid: string, visibility: 'followers' | 'public') {
  return {
    ownerUid,
    ownerName: ownerUid,
    kind: 'workout',
    visibility,
    title: 'Push Day',
    durationMin: 45,
    volumeKg: 5200,
    sets: 16,
    split: { chest: 0.6, arms: 0.4 },
    exercises: [{ name: 'Bench Press', detail: '4 × 6 · 80 kg', pr: true }],
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
  };
}

/** Bob follows Alice, and Alice accepts. */
async function bobFollowsAlice() {
  await follow(as('bob'), 'bob', 'alice');
  await updateDoc(doc(as('alice'), 'follows/bob_alice'), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
}

describe('Discover rules', () => {
  it('lets members find each other but keeps profiles server-written', async () => {
    await assertSucceeds(getDoc(doc(as('bob'), 'profiles/alice')));
    await assertFails(getDoc(doc(as('newbie'), 'profiles/alice')));
    await assertFails(setDoc(doc(as('bob'), 'profiles/bob'), { uid: 'bob', displayName: 'Bob', nameLower: 'bob' }));
  });

  it('starts follows pending, and only the followee can accept', async () => {
    await assertFails(
      setDoc(doc(as('bob'), 'follows/bob_alice'), {
        followerUid: 'bob', followeeUid: 'alice', status: 'accepted',
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(follow(as('bob'), 'carol', 'alice'));
    await assertFails(follow(as('bob'), 'bob', 'nobody'));
    await assertSucceeds(follow(as('bob'), 'bob', 'alice'));
    await assertFails(
      updateDoc(doc(as('bob'), 'follows/bob_alice'), { status: 'accepted', updatedAt: serverTimestamp() }),
    );
    await assertFails(getDoc(doc(as('carol'), 'follows/bob_alice')));
    await assertSucceeds(
      getDocs(query(collection(as('alice'), 'follows'), where('followeeUid', '==', 'alice'))),
    );
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'follows/bob_alice'), { status: 'accepted', updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(deleteDoc(doc(as('alice'), 'follows/bob_alice')));
  });

  it('shows followers-only posts to accepted followers and public posts to every member', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'followers')));
    await assertSucceeds(setDoc(doc(as('carol'), 'posts/c1'), post('carol', 'public')));
    await assertFails(setDoc(doc(as('bob'), 'posts/forged'), post('alice', 'public')));
    await assertFails(setDoc(doc(as('bob'), 'posts/b1'), { ...post('bob', 'public'), kudosCount: 50 }));
    await assertFails(setDoc(doc(as('newbie'), 'posts/n1'), post('newbie', 'public')));

    await assertFails(getDoc(doc(as('bob'), 'posts/a1')));
    await follow(as('bob'), 'bob', 'alice');
    await assertFails(getDoc(doc(as('bob'), 'posts/a1')));
    await updateDoc(doc(as('alice'), 'follows/bob_alice'), { status: 'accepted', updatedAt: serverTimestamp() });
    await assertSucceeds(getDoc(doc(as('bob'), 'posts/a1')));
    await assertFails(getDoc(doc(as('carol'), 'posts/a1')));
    await assertSucceeds(getDoc(doc(as('bob'), 'posts/c1')));

    // The queries the feed runs.
    await assertSucceeds(
      getDocs(
        query(
          collection(as('bob'), 'posts'),
          where('ownerUid', 'in', ['bob', 'alice']),
          orderBy('createdAt', 'desc'),
        ),
      ),
    );
    await assertFails(
      getDocs(query(collection(as('carol'), 'posts'), where('ownerUid', 'in', ['carol', 'alice']))),
    );
    await assertSucceeds(
      getDocs(
        query(collection(as('carol'), 'posts'), where('visibility', '==', 'public'), orderBy('createdAt', 'desc')),
      ),
    );
    await assertFails(updateDoc(doc(as('bob'), 'posts/a1'), { title: 'Mine now' }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/a1'), { visibility: 'public' }));
    await assertFails(deleteDoc(doc(as('bob'), 'posts/a1')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'posts/a1')));
  });

  it('moves kudos one at a time, alongside the reader’s kudos document', async () => {
    await setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'followers'));
    await bobFollowsAlice();
    const db = as('bob');
    const give = () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts/a1/kudos/bob'), { uid: 'bob', createdAt: serverTimestamp() });
      batch.update(doc(db, 'posts/a1'), { kudosCount: increment(1) });
      return batch.commit();
    };
    await assertFails(updateDoc(doc(db, 'posts/a1'), { kudosCount: increment(1) }));
    await assertSucceeds(give());
    await assertFails(give());
    await assertFails(updateDoc(doc(as('carol'), 'posts/a1'), { kudosCount: increment(1) }));
    const take = writeBatch(db);
    take.delete(doc(db, 'posts/a1/kudos/bob'));
    take.update(doc(db, 'posts/a1'), { kudosCount: increment(-1) });
    await assertSucceeds(take.commit());
  });

  it('keeps the comment count in step with comments', async () => {
    await setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'followers'));
    await bobFollowsAlice();
    const db = as('bob');
    const add = writeBatch(db);
    add.set(doc(db, 'posts/a1/comments/k1'), {
      authorUid: 'bob', authorName: 'bob', text: 'Strong!', createdAt: serverTimestamp(),
    });
    add.update(doc(db, 'posts/a1'), { commentCount: increment(1), lastCommentId: 'k1' });
    await assertSucceeds(add.commit());
    await assertFails(
      setDoc(doc(db, 'posts/a1/comments/k2'), {
        authorUid: 'bob', authorName: 'bob', text: 'No count', createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDocs(collection(db, 'posts/a1/comments')));
    await assertFails(getDocs(collection(as('carol'), 'posts/a1/comments')));
    // The post's owner can remove comments on it.
    const alice = as('alice');
    const remove = writeBatch(alice);
    remove.delete(doc(alice, 'posts/a1/comments/k1'));
    remove.update(doc(alice, 'posts/a1'), { commentCount: increment(-1), lastCommentId: 'k1' });
    await assertSucceeds(remove.commit());
  });

  it('shows who is training only to followers', async () => {
    await bobFollowsAlice();
    const presence = { uid: 'alice', name: 'alice', doing: 'Push', active: true, updatedAt: serverTimestamp() };
    await assertFails(setDoc(doc(as('bob'), 'presence/alice'), presence));
    await assertSucceeds(setDoc(doc(as('alice'), 'presence/alice'), presence));
    await assertSucceeds(
      getDocs(
        query(collection(as('bob'), 'presence'), where('uid', 'in', ['alice']), where('active', '==', true)),
      ),
    );
    await assertFails(getDoc(doc(as('carol'), 'presence/alice')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'presence/alice')));
  });
});

/** Alice follows Bob, and Bob accepts. */
async function aliceFollowsBob() {
  await follow(as('alice'), 'alice', 'bob');
  await updateDoc(doc(as('bob'), 'follows/alice_bob'), { status: 'accepted', updatedAt: serverTimestamp() });
}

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
    batch.set(doc(db, `parties/${id}/members/${uid}`), {
      uid, name: uid, state: uid === leader ? 'joined' : 'invited',
      readyFor: 0, setsDone: 0, finished: false, updatedAt: serverTimestamp(),
    });
  }
  return batch.commit();
}

describe('Party Queue rules', () => {
  it('lets a leader invite only people they follow', async () => {
    await assertFails(startParty(as('alice'), 'p1', 'alice', ['bob']));
    await aliceFollowsBob();
    await assertFails(startParty(as('alice'), 'p1', 'alice', ['bob', 'carol']));
    await assertFails(startParty(as('alice'), 'p1', 'alice', ['bob', 'bob']));
    await assertFails(startParty(as('bob'), 'p1', 'alice', ['bob']));
    await assertSucceeds(startParty(as('alice'), 'p1', 'alice', ['bob']));
  });

  it('runs the lobby: invites, joining, readying up and progress', async () => {
    await aliceFollowsBob();
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    const bob = as('bob');
    await assertSucceeds(
      getDocs(query(collection(bob, 'parties'), where('memberUids', 'array-contains', 'bob'), where('status', '==', 'lobby'))),
    );
    await assertFails(getDoc(doc(as('carol'), 'parties/p1')));
    await assertFails(getDocs(collection(as('carol'), 'parties/p1/members')));
    await assertSucceeds(getDocs(collection(bob, 'parties/p1/members')));

    await assertSucceeds(updateDoc(doc(bob, 'parties/p1/members/bob'), { state: 'joined', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'parties/p1/members/alice'), { readyFor: 1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { status: 'live', updatedAt: serverTimestamp() }));

    const alice = as('alice');
    const routine = { id: 'r', name: 'Push', session: 'Push', summary: '', exercises: [{ name: 'Bench Press', sets: 3, reps: '8' }] };
    await assertSucceeds(updateDoc(doc(alice, 'parties/p1'), { routine, routineVersion: 1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, 'parties/p1'), { routineVersion: 0, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, 'parties/p1'), { memberUids: ['alice', 'bob', 'carol'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob, 'parties/p1/members/bob'), { readyFor: 1, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice, 'parties/p1'), { status: 'live', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob, 'parties/p1/members/bob'), { setsDone: 3, finished: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'parties/p1/members/bob'), { setsDone: -1, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(bob, 'parties/p1')));
    await assertSucceeds(updateDoc(doc(alice, 'parties/p1'), { status: 'ended', updatedAt: serverTimestamp() }));
  });

  it('lets any member close a live party, and nothing more', async () => {
    await aliceFollowsBob();
    await startParty(as('alice'), 'p1', 'alice', ['bob']);
    const bob = as('bob');
    // Not from the lobby: only the leader cancels a party that hasn't started.
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { status: 'ended', updatedAt: serverTimestamp() }));
    await updateDoc(doc(as('alice'), 'parties/p1'), { status: 'live', updatedAt: serverTimestamp() });
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { status: 'lobby', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { status: 'ended', routineVersion: 5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('carol'), 'parties/p1'), { status: 'ended', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob, 'parties/p1'), { status: 'ended', updatedAt: serverTimestamp() }));
    // Once ended it stays ended for guests.
    await assertFails(updateDoc(doc(bob, 'parties/p1'), { status: 'live', updatedAt: serverTimestamp() }));
  });
});

describe('Member profiles', () => {
  it('shows a profile’s public posts to anyone, and the rest only to followers', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'posts/a1'), post('alice', 'public'));
      await setDoc(doc(context.firestore(), 'posts/a2'), post('alice', 'followers'));
    });
    const everything = (db: ReturnType<typeof as>) =>
      getDocs(query(collection(db, 'posts'), where('ownerUid', '==', 'alice'), orderBy('createdAt', 'desc')));
    const shared = (db: ReturnType<typeof as>) =>
      getDocs(query(collection(db, 'posts'), where('ownerUid', '==', 'alice'), where('visibility', '==', 'public'), orderBy('createdAt', 'desc')));
    await assertSucceeds(shared(as('bob')));
    await assertFails(everything(as('bob')));
    await bobFollowsAlice();
    await assertSucceeds(everything(as('bob')));
    await assertFails(shared(environment.authenticatedContext('newbie').firestore()));
  });
});

describe('Turning social off', () => {
  it('only lets the owner flip their own switch', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'profiles/alice'), { socialEnabled: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'profiles/alice'), { displayName: 'Someone else', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'profiles/alice'), { socialEnabled: false, updatedAt: serverTimestamp() }));
  });

  it('stops posts, presence, follows and parties while it’s off', async () => {
    await aliceFollowsBob();
    await updateDoc(doc(as('alice'), 'profiles/alice'), { socialEnabled: false, updatedAt: serverTimestamp() });
    await assertFails(setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'public')));
    await assertFails(
      setDoc(doc(as('alice'), 'presence/alice'), { uid: 'alice', name: 'alice', doing: 'Push', active: true, updatedAt: serverTimestamp() }),
    );
    await assertFails(follow(as('carol'), 'carol', 'alice'));
    await assertFails(follow(as('alice'), 'alice', 'carol'));
    await assertFails(startParty(as('alice'), 'p1', 'alice', ['bob']));

    await updateDoc(doc(as('alice'), 'profiles/alice'), { socialEnabled: true, updatedAt: serverTimestamp() });
    await assertSucceeds(setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'public')));
    await assertSucceeds(follow(as('carol'), 'carol', 'alice'));
  });
});
