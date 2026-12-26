import { spendRequestBudget } from './requestBudget';
// Discover's server side: follower and following counts on public profiles, and cleaning up
// blocks and reports when an account is deleted.
//
// Contract: `profiles/{uid}.followerCount` and `profiles/{uid}.followingCount` count ACCEPTED
// follows only. They're absent on profiles that predate them until the first follow change or
// a `recountFollows` call fills them in; read them as 0 when absent.

import { getApps, initializeApp } from 'firebase-admin/app';
import {
  type DocumentReference,
  type DocumentSnapshot,
  getFirestore,
  type Transaction,
  Timestamp,
} from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

const REGION = 'us-east4';
// Trigger receipts only need to outlive retries.
const RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

type CountField = 'followerCount' | 'followingCount';

function acceptedCount(field: CountField, uid: string) {
  return db
    .collection('follows')
    .where(field === 'followerCount' ? 'followeeUid' : 'followerUid', '==', uid)
    .where('status', '==', 'accepted')
    .count();
}

/**
 * The new value of one profile's count after moving by `delta`, read inside a transaction. A
 * profile without the count yet gets an exact recount instead (the follow change is already
 * committed, so the recount includes it). Null for profiles that are gone or being deleted.
 */
async function nextCount(
  tx: Transaction,
  profile: DocumentSnapshot,
  deleting: DocumentSnapshot,
  field: CountField,
  delta: number,
) {
  if (!profile.exists || deleting.exists) return null;
  const current = profile.get(field);
  if (typeof current === 'number') return Math.max(0, current + delta);
  const counted = await tx.get(acceptedCount(field, profile.id));
  return counted.data().count;
}

/**
 * Keeps follower and following counts in step with accepted follows: a follow counts once it's
 * accepted, and stops counting when it's deleted (unfollow, remove, block, account deletion).
 * Pending requests never count. Each event is applied once, even when it's delivered twice.
 */
export const onFollowWritten = onDocumentWritten(
  { document: 'follows/{followId}', region: REGION },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    const wasAccepted = before?.status === 'accepted';
    const isAccepted = after?.status === 'accepted';
    if (wasAccepted === isAccepted) return;
    const follow = after ?? before;
    const followerUid = typeof follow?.followerUid === 'string' ? follow.followerUid : null;
    const followeeUid = typeof follow?.followeeUid === 'string' ? follow.followeeUid : null;
    if (!followerUid || !followeeUid) return;
    const delta = isAccepted ? 1 : -1;

    const receipt = db.doc(`followCountEvents/${event.id}`);
    const follower = db.doc(`profiles/${followerUid}`);
    const followee = db.doc(`profiles/${followeeUid}`);
    const deleting = (uid: string) => db.doc(`deletingAccounts/${uid}`) as DocumentReference;

    await db.runTransaction(async (tx) => {
      const [seen, followerSnap, followeeSnap, followerDeleting, followeeDeleting] = await tx.getAll(
        receipt,
        follower,
        followee,
        deleting(followerUid),
        deleting(followeeUid),
      );
      if (seen.exists) return;
      // Every read comes before any write in a transaction.
      const following = await nextCount(tx, followerSnap, followerDeleting, 'followingCount', delta);
      const followers = await nextCount(tx, followeeSnap, followeeDeleting, 'followerCount', delta);
      if (following !== null) tx.update(follower, { followingCount: following });
      if (followers !== null) tx.update(followee, { followerCount: followers });
      tx.create(receipt, { expiresAt: Timestamp.fromMillis(Date.now() + RECEIPT_TTL_MS) });
    });
  },
);

/**
 * Recounts follower and following counts from accepted follows. By default the caller's own; with
 * `{ uid }`, another member's, but only while that profile has no counts yet (profiles from before
 * counts existed, whose owner hasn't been back), so viewing someone fills theirs in once and can't
 * be used to rewrite counts that are already kept up to date.
 */
export const recountFollows = onCall({ region: REGION }, async (request) => {
  const caller = request.auth?.uid;
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  await spendRequestBudget(db, 'recountFollows', { uid: caller }, 8);
  const asked = (request.data as { uid?: unknown } | null)?.uid;
  if (asked !== undefined && (typeof asked !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(asked))) {
    throw new HttpsError('invalid-argument', 'That member could not be found.');
  }
  const uid = asked ?? caller;
  try {
    return await db.runTransaction(async (tx) => {
      const profile = db.doc(`profiles/${uid}`);
      const snapshot = await tx.get(profile);
      const kept =
        typeof snapshot.get('followerCount') === 'number' &&
        typeof snapshot.get('followingCount') === 'number';
      if (uid !== caller && (!snapshot.exists || kept)) {
        return {
          followerCount: snapshot.get('followerCount') ?? 0,
          followingCount: snapshot.get('followingCount') ?? 0,
        };
      }
      const [followers, following] = await Promise.all([
        tx.get(acceptedCount('followerCount', uid)),
        tx.get(acceptedCount('followingCount', uid)),
      ]);
      const counts = {
        followerCount: followers.data().count,
        followingCount: following.data().count,
      };
      if (snapshot.exists) tx.update(profile, counts);
      return counts;
    });
  } catch (error) {
    console.error('Callable recountFollows failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});

/**
 * When an account starts being deleted, the blocks it made or received and the reports it
 * filed go too. Runs again harmlessly if deleteAccount is retried.
 */
export const onAccountDeleting = onDocumentWritten(
  { document: 'deletingAccounts/{uid}', region: REGION },
  async (event) => {
    const after = event.data?.after.data();
    // Only on the first marker write, not the final "expiresAt" update.
    if (!after || after.expiresAt) return;
    const uid = event.params.uid;
    const [made, received, reports] = await Promise.all([
      db.collection('blocks').where('blockerUid', '==', uid).get(),
      db.collection('blocks').where('blockedUid', '==', uid).get(),
      db.collection('reports').where('reporterUid', '==', uid).get(),
    ]);
    const writer = db.bulkWriter();
    for (const item of [...made.docs, ...received.docs, ...reports.docs]) void writer.delete(item.ref);
    await writer.close();
  },
);

// Most people one list call returns. Lists past this are cut short and say so.
const FOLLOW_LIST_LIMIT = 500;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export type FollowListPerson = { uid: string; displayName: string; handle: string | null };

/**
 * A member's accepted followers or following, for their profile's Followers and Following
 * lists. Follow docs are only readable by the two people in them (see firestore.rules), so
 * other members' lists come through here, filtered for the caller:
 *  - only set-up members (onboarded, not mid-deletion) can ask;
 *  - a member with social turned off, or one the caller has blocked or is blocked by, shows no
 *    lists (`hidden`);
 *  - people the caller has blocked or is blocked by, people with social off, and accounts that
 *    are gone or being deleted are left out of the list.
 * Only names and usernames are returned, the same fields any member already reads on profiles.
 */
export const listFollows = onCall({ region: REGION }, async (request) => {
  const caller = request.auth?.uid;
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  await spendRequestBudget(db, 'listFollows', { uid: caller }, 60);
  const data = (request.data ?? {}) as { uid?: unknown; list?: unknown };
  if (typeof data.uid !== 'string' || !UID_PATTERN.test(data.uid)) {
    throw new HttpsError('invalid-argument', 'That member could not be found.');
  }
  if (data.list !== 'followers' && data.list !== 'following') {
    throw new HttpsError('invalid-argument', 'Ask for followers or following.');
  }
  const uid = data.uid;
  const list = data.list;
  try {
    const [me, meDeleting, profile, deleting, block, blockedBy] = await db.getAll(
      db.doc(`users/${caller}`),
      db.doc(`deletingAccounts/${caller}`),
      db.doc(`profiles/${uid}`),
      db.doc(`deletingAccounts/${uid}`),
      db.doc(`blocks/${caller}_${uid}`),
      db.doc(`blocks/${uid}_${caller}`),
    );
    if (me.get('onboarding.status') !== 'complete' || meDeleting.exists) {
      throw new HttpsError('permission-denied', 'Finish setting up your account first.');
    }
    if (!profile.exists || deleting.exists) {
      throw new HttpsError('not-found', 'That member could not be found.');
    }
    const self = uid === caller;
    if (!self && (profile.get('socialEnabled') === false || block.exists || blockedBy.exists)) {
      return { hidden: true, people: [] as FollowListPerson[], truncated: false };
    }

    const [follows, blocked, blockers] = await Promise.all([
      db
        .collection('follows')
        .where(list === 'followers' ? 'followeeUid' : 'followerUid', '==', uid)
        .where('status', '==', 'accepted')
        .limit(FOLLOW_LIST_LIMIT + 1)
        .get(),
      db.collection('blocks').where('blockerUid', '==', caller).get(),
      db.collection('blocks').where('blockedUid', '==', caller).get(),
    ]);
    const hide = new Set<string>([
      ...blocked.docs.map((item) => String(item.get('blockedUid'))),
      ...blockers.docs.map((item) => String(item.get('blockerUid'))),
    ]);
    const truncated = follows.size > FOLLOW_LIST_LIMIT;
    const others = [
      ...new Set(
        follows.docs
          .slice(0, FOLLOW_LIST_LIMIT)
          .map((item) => String(item.get(list === 'followers' ? 'followerUid' : 'followeeUid'))),
      ),
    ].filter((other) => UID_PATTERN.test(other) && !hide.has(other));
    if (others.length === 0) return { hidden: false, people: [] as FollowListPerson[], truncated };

    const snapshots = await db.getAll(
      ...others.map((other) => db.doc(`profiles/${other}`)),
      ...others.map((other) => db.doc(`deletingAccounts/${other}`)),
    );
    const people: FollowListPerson[] = [];
    others.forEach((other, index) => {
      const person = snapshots[index];
      const gone = snapshots[others.length + index].exists;
      const displayName = person.get('displayName');
      if (!person.exists || gone || typeof displayName !== 'string' || !displayName) return;
      // People who turned social off don't appear in anyone else's lists (they're out of search
      // too). The caller always sees themselves.
      if (other !== caller && person.get('socialEnabled') === false) return;
      const handle = person.get('handle');
      people.push({
        uid: other,
        displayName,
        handle: typeof handle === 'string' && handle ? handle : null,
      });
    });
    people.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return { hidden: false, people, truncated };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Callable listFollows failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});
