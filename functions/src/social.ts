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
