/**
 * One-time migration: every member's display name becomes their username.
 *
 * - Members with a username: displayName = the username, unless their name already is it in
 *   other capitals ("Jnnyfitness" for @jnnyfitness), which is kept.
 * - Members without one get a username the way completeOnboarding picks one
 *   (shared/autoHandle.ts), claimed in handles/{handle} in a transaction, then the same rule.
 * - The name is mirrored everywhere updateProfile renames it: profiles/{uid} (displayName,
 *   nameLower), users/{uid}.displayName (when it has one), ownerName on all their posts, their
 *   lobby parties and their "training now" presence.
 *
 * Idempotent: a second run changes nothing. Never deletes anything and never touches Auth.
 *
 * Run against the emulator (from functions/):
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 GCLOUD_PROJECT=demo-upward npm run migrate:names
 * Add `-- --dry-run` to only report. A real project also needs `-- --production` and
 * Application Default Credentials.
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore';

import { handleCandidates } from '../../shared/autoHandle';
import { migratedDisplayName } from '../../shared/nameMigration';
import { parseHandle } from '../../shared/profile';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const projectId = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? 'demo-upward';

if (!process.env.FIRESTORE_EMULATOR_HOST && !args.has('--production')) {
  console.error('Refusing to run without FIRESTORE_EMULATOR_HOST. Pass --production to migrate a real project.');
  process.exit(1);
}

const db = getFirestore(initializeApp({ projectId }));
const PAGE = 300;

type Change = {
  uid: string;
  before: string;
  after: string;
  handle: string;
  claimed: boolean;
  copies: number;
};

function storedHandle(...snapshots: DocumentSnapshot[]) {
  for (const snapshot of snapshots) {
    const handle = parseHandle(snapshot.get('handle'));
    if (handle && handle === snapshot.get('handle')) return handle;
  }
  return null;
}

/** Their username, claiming one (or claiming the stored one's handles doc) if needed. */
async function ensureHandle(uid: string): Promise<{ handle: string; claimed: boolean } | { skip: string }> {
  const userRef = db.doc(`users/${uid}`);
  const profileRef = db.doc(`profiles/${uid}`);
  const [profile, user] = await db.getAll(profileRef, userRef);
  const existing = storedHandle(profile, user);
  if (existing) {
    const claim = await db.doc(`handles/${existing}`).get();
    if (claim.exists && claim.get('uid') !== uid) return { skip: `@${existing} is claimed by ${claim.get('uid')}` };
    if (claim.exists) return { handle: existing, claimed: false };
  }

  const name = String(profile.get('displayName') ?? user.get('displayName') ?? '');
  const candidates = existing
    ? [existing]
    : handleCandidates(name, uid).filter((handle) => parseHandle(handle) === handle);
  const claims = await db.getAll(...candidates.map((handle) => db.doc(`handles/${handle}`)));
  const free = candidates.find((_, i) => !claims[i].exists);
  if (!free) return { skip: 'no free username' };
  if (dryRun) return { handle: free, claimed: true };

  return db.runTransaction(async (transaction) => {
    const handleRef = db.doc(`handles/${free}`);
    const [claim, freshProfile, freshUser] = await transaction.getAll(handleRef, profileRef, userRef);
    const now = FieldValue.serverTimestamp();
    const current = storedHandle(freshProfile, freshUser);
    if (current && current !== free) throw new Error(`users/${uid} got @${current} meanwhile; run again`);
    if (claim.exists && claim.get('uid') !== uid) throw new Error(`@${free} was taken meanwhile; run again`);
    if (!claim.exists) transaction.create(handleRef, { uid, createdAt: now });
    transaction.set(profileRef, { handle: free }, { merge: true });
    if (freshUser.exists) transaction.update(userRef, { handle: free });
    return { handle: free, claimed: true };
  });
}

/** The name on their posts, lobby parties and presence, as updateProfile renames it. */
async function renameCopies(uid: string, name: string) {
  const [posts, parties, presence] = await Promise.all([
    db.collection('posts').where('ownerUid', '==', uid).get(),
    db.collection('parties').where('memberUids', 'array-contains', uid).get(),
    db.doc(`presence/${uid}`).get(),
  ]);
  let count = 0;
  const writer = dryRun ? null : db.bulkWriter();
  const failed = (error: unknown) => console.warn(`  write failed for ${uid}`, error);
  for (const post of posts.docs) {
    if (post.get('ownerName') === name) continue;
    writer?.update(post.ref, { ownerName: name }).catch(failed);
    count += 1;
  }
  for (const party of parties.docs) {
    // Live and ended parties keep the names they started with.
    if (party.get('status') !== 'lobby' || party.get(`names.${uid}`) === name) continue;
    writer?.update(party.ref, { [`names.${uid}`]: name }).catch(failed);
    writer?.update(party.ref.collection('members').doc(uid), { name }).catch(failed);
    count += 1;
  }
  if (presence.exists && presence.get('name') !== name) {
    writer?.update(presence.ref, { name }).catch(failed);
    count += 1;
  }
  await writer?.close();
  return count;
}

async function migrate(uid: string): Promise<Change | { skip: string } | null> {
  if ((await db.doc(`deletingAccounts/${uid}`).get()).exists) return { skip: 'account is being deleted' };
  const owned = await ensureHandle(uid);
  if ('skip' in owned) return owned;
  const { handle, claimed } = owned;

  const userRef = db.doc(`users/${uid}`);
  const profileRef = db.doc(`profiles/${uid}`);
  const [profile, user] = await db.getAll(profileRef, userRef);
  const before = String(profile.get('displayName') ?? '');
  const after = migratedDisplayName(before, handle);
  const userName = user.get('displayName');
  const profileStale = before !== after || profile.get('nameLower') !== after.toLowerCase();
  const userStale = typeof userName === 'string' && userName !== after;

  if (!dryRun && (profileStale || userStale)) {
    const batch = db.batch();
    const now = FieldValue.serverTimestamp();
    if (profileStale) batch.update(profileRef, { displayName: after, nameLower: after.toLowerCase(), updatedAt: now });
    if (userStale) batch.update(userRef, { displayName: after, updatedAt: now });
    await batch.commit();
  }
  const copies = await renameCopies(uid, after);
  if (!profileStale && !userStale && !claimed && copies === 0) return null;
  return { uid, before, after, handle, claimed, copies };
}

async function main() {
  console.log(`Migrating display names in ${projectId}${dryRun ? ' (dry run)' : ''}`);
  const changes: Change[] = [];
  const skipped: { uid: string; reason: string }[] = [];
  let seen = 0;
  let last: string | null = null;
  for (;;) {
    let page = db.collection('profiles').orderBy('__name__').limit(PAGE);
    if (last) page = page.startAfter(last);
    const snapshot = await page.get();
    if (snapshot.empty) break;
    for (const profile of snapshot.docs) {
      seen += 1;
      try {
        const result = await migrate(profile.id);
        if (result && 'skip' in result) skipped.push({ uid: profile.id, reason: result.skip });
        else if (result) changes.push(result);
      } catch (error) {
        skipped.push({ uid: profile.id, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    last = snapshot.docs[snapshot.docs.length - 1].id;
  }

  for (const change of changes) {
    console.log(
      `  ${change.uid}: "${change.before}" -> "${change.after}" (@${change.handle}${change.claimed ? ', newly claimed' : ''}; ${change.copies} copies renamed)`,
    );
  }
  for (const skip of skipped) console.log(`  skipped ${skip.uid}: ${skip.reason}`);
  console.log(
    `Profiles: ${seen}. Changed: ${changes.length} (names ${changes.filter((c) => c.before !== c.after).length}, usernames claimed ${changes.filter((c) => c.claimed).length}, post/party/presence copies ${changes.reduce((sum, c) => sum + c.copies, 0)}). Skipped: ${skipped.length}.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
