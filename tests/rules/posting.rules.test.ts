/**
 * Rules for posting workouts by hand: card posts, stats posts, and watching a workout's own
 * post id before it exists. Runs against the already-running Firestore emulator under its own
 * project, so it never touches the app's data:
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 npx vitest run tests/rules/posting.rules.test.ts
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT = 'demo-rules-posting';
let environment: RulesTestEnvironment;
const PEOPLE = ['alice', 'bob', 'carol'];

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
    // Bob follows Alice.
    await setDoc(doc(context.firestore(), 'follows/bob_alice'), {
      followerUid: 'bob',
      followeeUid: 'alice',
      status: 'accepted',
    });
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

function as(uid: string) {
  return environment.authenticatedContext(uid).firestore();
}

const lift = (extra: Record<string, unknown> = {}) => ({
  name: 'Bench Press',
  sets: 4,
  weight: '80 kg',
  volume: '2,560 kg',
  pr: true,
  ...extra,
});

function card(extra: Record<string, unknown> = {}) {
  return {
    routine: 'Push Day',
    duration: '45 min',
    party: null,
    lift: lift(),
    theme: 'blue',
    volumeMode: 'rep',
    scene: 'shards',
    handle: 'alice',
    ...extra,
  };
}

const without = (value: Record<string, unknown>, key: string) =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

function post(extra: Record<string, unknown> = {}) {
  return {
    ownerUid: 'alice',
    ownerName: 'alice',
    kind: 'workout',
    visibility: 'followers',
    title: 'Push Day',
    durationMin: 45,
    volumeKg: 5200,
    sets: 16,
    split: { chest: 0.6, arms: 0.4 },
    exercises: [{ name: 'Bench Press', detail: '4 × 6 · 80 kg', pr: true }],
    workoutId: 'w1',
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
    ...extra,
  };
}

const write = (data: Record<string, unknown>, id = 'alice_w1') => setDoc(doc(as('alice'), `posts/${id}`), data);

describe('Workout posts', () => {
  it('still accepts a stats post, with or without a caption', async () => {
    await assertSucceeds(write(post()));
    await assertSucceeds(write(post({ caption: 'Felt strong' }), 'alice_w2'));
    await assertFails(write(post({ caption: 'x'.repeat(501) }), 'alice_w3'));
  });

  it('accepts a valid card post that a follower can read', async () => {
    await assertSucceeds(write(post({ card: card(), caption: 'New bench PR' })));
    await assertSucceeds(
      write(post({ card: card({ lift: null, handle: null, theme: 'pink', volumeMode: 'total' }) }), 'alice_w2'),
    );
    // The scene is optional; a party workout names its friends.
    await assertSucceeds(write(post({ card: without(card(), 'scene') }), 'alice_w3'));
    await assertSucceeds(write(post({ card: card({ scene: 'dap', party: 'Maya' }) }), 'alice_w4'));
    // Every pair of characters in every pose, and the older names.
    await assertSucceeds(write(post({ card: card({ scene: 'hooded-jade-seated', party: 'Maya' }) }), 'alice_w6'));
    await assertSucceeds(write(post({ card: card({ scene: 'jade-rose-closeup', party: 'Maya' }) }), 'alice_w7'));
    await assertSucceeds(write(post({ card: card({ scene: 'side', party: 'Maya' }) }), 'alice_w8'));
    await assertSucceeds(write(post({ card: card({ lift: lift({ weight: 'BW', volume: 'BW', pr: false }) }) }), 'alice_w5'));
    await assertSucceeds(getDoc(doc(as('bob'), 'posts/alice_w1')));
    await assertFails(getDoc(doc(as('carol'), 'posts/alice_w1')));
  });

  it('rejects malformed cards', async () => {
    const bad: unknown[] = [
      'a card',
      ['Push Day'],
      card({ theme: 'green' }),
      card({ volumeMode: 'set' }),
      card({ scene: 'beach' }),
      card({ scene: 'jade-jade-dap' }),
      card({ scene: 'runner-hooded-dap' }),
      card({ scene: 'hooded-runner-sitting' }),
      card({ scene: 'hooded-runner-dap-blue' }),
      card({ scene: 'xhooded-runner-dap' }),
      card({ scene: 7 }),
      card({ media: 'https://example.com/photo.jpg' }),
      card({ routine: 12 }),
      card({ duration: null }),
      card({ party: 3 }),
      card({ handle: 7 }),
      card({ lift: 'Bench Press' }),
      card({ lift: lift({ sets: '4' }) }),
      card({ lift: lift({ sets: 4.5 }) }),
      card({ lift: lift({ pr: 'yes' }) }),
      card({ lift: lift({ name: '' }) }),
      card({ lift: lift({ weight: 80 }) }),
      card({ lift: lift({ extra: true }) }),
      card({ lift: without(lift(), 'volume') }),
      without(card(), 'handle'),
      without(card(), 'party'),
      without(card(), 'lift'),
      without(card(), 'routine'),
    ];
    for (const [i, value] of bad.entries()) {
      await assertFails(write(post({ card: value }), `alice_bad${i}`));
    }
    // Only workouts carry cards.
    await assertFails(write(post({ kind: 'milestone', card: card() }), 'alice_bad-milestone'));
  });

  it('rejects oversized cards', async () => {
    const big = [
      card({ routine: 'x'.repeat(121) }),
      card({ duration: 'x'.repeat(21) }),
      card({ party: 'x'.repeat(201) }),
      card({ handle: 'x'.repeat(41) }),
      card({ lift: lift({ name: 'x'.repeat(81) }) }),
      card({ lift: lift({ weight: 'x'.repeat(41) }) }),
      card({ lift: lift({ volume: 'x'.repeat(41) }) }),
      card({ lift: lift({ sets: 1001 }) }),
      card({ lift: lift({ sets: -1 }) }),
    ];
    for (const [i, value] of big.entries()) {
      await assertFails(write(post({ card: value }), `alice_big${i}`));
    }
    // The limits themselves are fine, multi-line text included.
    await assertSucceeds(
      write(
        post({
          card: card({
            routine: 'x'.repeat(120),
            duration: 'x'.repeat(20),
            party: 'x'.repeat(200),
            handle: 'x'.repeat(40),
            lift: lift({ name: `${'x'.repeat(40)}\n${'x'.repeat(39)}`, weight: 'x'.repeat(40), volume: 'x'.repeat(40), sets: 1000 }),
          }),
        }),
        'alice_limits',
      ),
    );
  });

  it('keeps the card fixed once posted, while caption and visibility can change', async () => {
    await assertSucceeds(write(post({ card: card() })));
    await assertSucceeds(updateDoc(doc(as('alice'), 'posts/alice_w1'), { caption: 'Edited', visibility: 'public' }));
    await assertFails(updateDoc(doc(as('alice'), 'posts/alice_w1'), { card: card({ theme: 'pink' }) }));
    await assertFails(updateDoc(doc(as('bob'), 'posts/alice_w1'), { caption: 'Mine' }));
    await assertFails(deleteDoc(doc(as('bob'), 'posts/alice_w1')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'posts/alice_w1')));
  });

  it('lets someone read their own not-yet-posted workout id, and nobody else’s', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'posts/alice_w9')));
    await assertFails(getDoc(doc(as('bob'), 'posts/alice_w9')));
    await assertFails(getDoc(doc(as('alice'), 'posts/alice')));
    // Starts with "alice" but isn't Alice's: only a `${uid}_` prefix counts.
    await assertFails(getDoc(doc(as('alice'), 'posts/alicex_w9')));
    // A hidden post still can't be read by its id.
    await write(post());
    await assertFails(getDoc(doc(as('carol'), 'posts/alice_w1')));
    await assertSucceeds(getDoc(doc(as('carol'), 'posts/carol_w1')));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), 'posts/alice_w9')));
  });
});
