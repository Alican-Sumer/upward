/**
 * Rules for blocking, reporting and editing posts. Runs against the already-running Firestore
 * emulator under its own project, so it never touches the app's data:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/social.rules.test.ts
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT = 'demo-rules-social';
let environment: RulesTestEnvironment;
const PEOPLE = ['alice', 'bob', 'carol', 'dan', 'erin'];

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    for (const uid of PEOPLE) {
      await setDoc(doc(context.firestore(), `users/${uid}`), { onboarding: { status: 'complete' } });
      await setDoc(doc(context.firestore(), `profiles/${uid}`), { uid, displayName: uid, nameLower: uid });
    }
    await setDoc(doc(context.firestore(), 'users/newbie'), { onboarding: { status: 'inProgress' } });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}
type Db = ReturnType<typeof as>;

function follow(db: Db, follower: string, followee: string) {
  return setDoc(doc(db, `follows/${follower}_${followee}`), {
    followerUid: follower,
    followeeUid: followee,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/** `follower` follows `followee`, and `followee` accepts. */
async function follows(follower: string, followee: string) {
  await follow(as(follower), follower, followee);
  await updateDoc(doc(as(followee), `follows/${follower}_${followee}`), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
}

/** A block, ending whichever of the given follows exist in the same batch. */
function block(blocker: string, blocked: string, endFollows: string[] = []) {
  const db = as(blocker);
  const batch = writeBatch(db);
  batch.set(doc(db, `blocks/${blocker}_${blocked}`), {
    blockerUid: blocker,
    blockedUid: blocked,
    createdAt: serverTimestamp(),
  });
  for (const id of endFollows) batch.delete(doc(db, `follows/${id}`));
  return batch.commit();
}

function post(ownerUid: string, visibility: 'followers' | 'public', extra: Record<string, unknown> = {}) {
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
    exercises: [{ name: 'Bench Press', detail: '4 × 6 · 80 kg' }],
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
    ...extra,
  };
}

function comment(db: Db, author: string, postId: string, id: string) {
  const batch = writeBatch(db);
  batch.set(doc(db, `posts/${postId}/comments/${id}`), {
    authorUid: author,
    authorName: author,
    text: 'Nice',
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, `posts/${postId}`), { commentCount: increment(1), lastCommentId: id });
  return batch.commit();
}

function startParty(db: Db, id: string, leader: string, invited: string[]) {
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
      uid,
      name: uid,
      state: uid === leader ? 'joined' : 'invited',
      readyFor: 0,
      setsDone: 0,
      finished: false,
      updatedAt: serverTimestamp(),
    });
  }
  return batch.commit();
}

const report = (extra: Record<string, unknown> = {}) => ({
  reporterUid: 'bob',
  targetUid: 'alice',
  kind: 'post',
  targetId: 'a1',
  postId: 'a1',
  reason: 'spam',
  createdAt: serverTimestamp(),
  ...extra,
});

describe('Blocks', () => {
  it('only the blocker creates, reads and removes a block', async () => {
    await assertSucceeds(block('alice', 'bob'));
    await assertSucceeds(getDoc(doc(as('alice'), 'blocks/alice_bob')));
    await assertFails(getDoc(doc(as('bob'), 'blocks/alice_bob')));
    await assertFails(getDoc(doc(as('carol'), 'blocks/alice_bob')));
    await assertSucceeds(
      getDocs(query(collection(as('alice'), 'blocks'), where('blockerUid', '==', 'alice'))),
    );
    await assertFails(getDocs(query(collection(as('bob'), 'blocks'), where('blockedUid', '==', 'bob'))));
    await assertFails(deleteDoc(doc(as('bob'), 'blocks/alice_bob')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'blocks/alice_bob')));
  });

  it('rejects forged, self and malformed blocks', async () => {
    const db = as('bob');
    // Someone else's block.
    await assertFails(
      setDoc(doc(db, 'blocks/alice_carol'), { blockerUid: 'alice', blockedUid: 'carol', createdAt: serverTimestamp() }),
    );
    // Id doesn't match.
    await assertFails(
      setDoc(doc(db, 'blocks/bob_dan'), { blockerUid: 'bob', blockedUid: 'carol', createdAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(doc(db, 'blocks/bob_bob'), { blockerUid: 'bob', blockedUid: 'bob', createdAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(doc(db, 'blocks/bob_carol'), {
        blockerUid: 'bob', blockedUid: 'carol', createdAt: serverTimestamp(), note: 'x',
      }),
    );
    await assertFails(
      setDoc(doc(as('newbie'), 'blocks/newbie_carol'), {
        blockerUid: 'newbie', blockedUid: 'carol', createdAt: serverTimestamp(),
      }),
    );
  });

  it('must end follows both ways in the same write', async () => {
    await follows('alice', 'bob');
    await follows('bob', 'alice');
    await assertFails(block('alice', 'bob'));
    await assertFails(block('alice', 'bob', ['alice_bob']));
    await assertSucceeds(block('alice', 'bob', ['alice_bob', 'bob_alice']));
    await environment.withSecurityRulesDisabled(async (context) => {
      const admin = context.firestore();
      if ((await getDoc(doc(admin, 'follows/alice_bob'))).exists()) throw new Error('follow kept');
      if ((await getDoc(doc(admin, 'follows/bob_alice'))).exists()) throw new Error('follow kept');
    });
  });

  it('stops follows either way while it stands', async () => {
    await block('alice', 'bob');
    await assertFails(follow(as('bob'), 'bob', 'alice'));
    await assertFails(follow(as('alice'), 'alice', 'bob'));
    // Others are unaffected.
    await assertSucceeds(follow(as('carol'), 'carol', 'alice'));
    await deleteDoc(doc(as('alice'), 'blocks/alice_bob'));
    await assertSucceeds(follow(as('bob'), 'bob', 'alice'));
  });

  it('stops the blocked person commenting on the blocker’s posts', async () => {
    await setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'public'));
    await setDoc(doc(as('bob'), 'posts/b1'), post('bob', 'public'));
    await assertSucceeds(comment(as('bob'), 'bob', 'a1', 'k1'));
    await block('alice', 'bob');
    await assertFails(comment(as('bob'), 'bob', 'a1', 'k2'));
    // Nor the other way round.
    await assertFails(comment(as('alice'), 'alice', 'b1', 'k3'));
    await assertSucceeds(comment(as('carol'), 'carol', 'a1', 'k4'));
  });

  it('stops party invites either way', async () => {
    await follows('alice', 'bob');
    await follows('alice', 'carol');
    await follows('alice', 'dan');
    await follows('alice', 'erin');
    await assertSucceeds(startParty(as('alice'), 'p0', 'alice', ['bob', 'carol', 'erin']));
    // Erin blocks Alice: the block has to end Alice's follow, so Erin can't be invited.
    await assertFails(block('erin', 'alice'));
    await assertSucceeds(block('erin', 'alice', ['alice_erin']));
    await assertFails(startParty(as('alice'), 'p1', 'alice', ['bob', 'carol', 'erin']));
    await assertFails(startParty(as('alice'), 'p2', 'alice', ['erin']));
    // And Alice can't follow Erin again to get round it.
    await assertFails(follow(as('alice'), 'alice', 'erin'));
    await assertSucceeds(startParty(as('alice'), 'p3', 'alice', ['bob', 'carol', 'dan']));
    // Alice blocks Bob the normal way: the follow ends and so do invites.
    await block('alice', 'bob', ['alice_bob']);
    await assertFails(startParty(as('alice'), 'p4', 'alice', ['bob']));
  });
});

describe('Reports', () => {
  it('lets members file reports nobody can read back', async () => {
    const db = as('bob');
    await assertSucceeds(addDoc(collection(db, 'reports'), report()));
    await assertSucceeds(
      addDoc(collection(db, 'reports'), { reporterUid: 'bob', targetUid: 'alice', kind: 'user', targetId: 'alice', reason: 'harassment', createdAt: serverTimestamp() }),
    );
    await assertSucceeds(
      addDoc(collection(db, 'reports'), report({ kind: 'comment', targetId: 'k1', reason: 'other', detail: 'Rude' })),
    );
    await assertFails(getDocs(collection(db, 'reports')));
    await assertFails(getDocs(query(collection(db, 'reports'), where('reporterUid', '==', 'bob'))));
  });

  it('rejects forged, self, unknown and oversized reports', async () => {
    const db = as('bob');
    await assertFails(addDoc(collection(db, 'reports'), report({ reporterUid: 'carol' })));
    await assertFails(addDoc(collection(db, 'reports'), report({ targetUid: 'bob' })));
    await assertFails(addDoc(collection(db, 'reports'), report({ reason: 'boring' })));
    await assertFails(addDoc(collection(db, 'reports'), report({ kind: 'party' })));
    await assertFails(addDoc(collection(db, 'reports'), report({ detail: 'x'.repeat(501) })));
    await assertFails(addDoc(collection(db, 'reports'), report({ extra: true })));
    await assertFails(
      addDoc(collection(db, 'reports'), {
        reporterUid: 'bob', targetUid: 'alice', kind: 'comment', targetId: 'k1', reason: 'spam',
        createdAt: serverTimestamp(),
      }),
    );
    await assertFails(addDoc(collection(as('newbie'), 'reports'), report({ reporterUid: 'newbie' })));
  });

  it('can’t be changed or deleted by the reporter', async () => {
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'reports/r1'), { ...report(), createdAt: new Date() });
    });
    await assertFails(updateDoc(doc(as('bob'), 'reports/r1'), { reason: 'other' }));
    await assertFails(deleteDoc(doc(as('bob'), 'reports/r1')));
  });
});

describe('Editing a post', () => {
  it('lets only the owner change the caption and who sees it', async () => {
    await setDoc(doc(as('alice'), 'posts/a1'), post('alice', 'public'));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/a1'), { caption: 'Felt strong' }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/a1'), { visibility: 'followers' }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/a1'), { caption: 'x'.repeat(500), visibility: 'public' }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/a1'), { caption: deleteField() }));
    await assertFails(updateDoc(doc(as('alice'), 'posts/a1'), { caption: 'x'.repeat(501) }));
    await assertFails(updateDoc(doc(as('alice'), 'posts/a1'), { visibility: 'everyone' }));
    await assertFails(updateDoc(doc(as('alice'), 'posts/a1'), { title: 'Leg Day' }));
    await assertFails(updateDoc(doc(as('alice'), 'posts/a1'), { caption: 'Hi', kudosCount: 9 }));
    await assertFails(updateDoc(doc(as('bob'), 'posts/a1'), { caption: 'Mine now' }));
    await assertFails(updateDoc(doc(as('bob'), 'posts/a1'), { visibility: 'followers' }));
    await assertFails(deleteDoc(doc(as('bob'), 'posts/a1')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'posts/a1')));
  });
});
