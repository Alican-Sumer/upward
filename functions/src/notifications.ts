/**
 * Push notifications for social activity: follow requests and accepts, comments, kudos, and
 * Party Queue invites and starts. Each device registers its Expo push token in
 * `pushSettings/{uid}` (see src/backend/push.ts); these triggers read the recipient's tokens and
 * preferences and send through the Expo Push Service.
 *
 * In the Functions emulator nothing goes over the network: each would-be message is written to
 * `pushLog/{autoId}` instead, so the end-to-end tests can see what would have been sent.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentData } from 'firebase-admin/firestore';
import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { censorText } from '../../shared/moderation';

const REGION = 'us-east4';
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

/** Matches the per-type switches in Settings → Notifications. */
export type PushType =
  | 'followRequests'
  | 'newFollowers'
  | 'comments'
  | 'kudos'
  | 'partyInvites'
  | 'partyUpdates';

type Notice = {
  type: PushType;
  title: string;
  body: string;
  url: string;
};

type ExpoTicket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

function isPushToken(value: unknown): value is string {
  return typeof value === 'string' && /^Expo(nent)?PushToken\[[^\]]{1,200}\]$/.test(value);
}

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

async function displayName(uid: string, fallback = 'Someone') {
  const profile = await db.doc(`profiles/${uid}`).get();
  const name = profile.get('displayName');
  return typeof name === 'string' && name.trim() ? clip(name, 60) : fallback;
}

/**
 * The tokens to notify `recipientUid` on, or none: no devices, notifications or this type
 * switched off, social switched off, or either person has blocked the other.
 */
async function recipientTokens(recipientUid: string, actorUid: string, type: PushType) {
  if (!recipientUid || recipientUid === actorUid) return [];
  const [settings, profile, blocked, blocking] = await Promise.all([
    db.doc(`pushSettings/${recipientUid}`).get(),
    db.doc(`profiles/${recipientUid}`).get(),
    db.doc(`blocks/${recipientUid}_${actorUid}`).get(),
    db.doc(`blocks/${actorUid}_${recipientUid}`).get(),
  ]);
  if (!settings.exists || blocked.exists || blocking.exists) return [];
  if (profile.exists && profile.get('socialEnabled') === false) return [];
  const prefs = settings.get('prefs');
  // Everything is on until the user turns it off.
  if (prefs && typeof prefs === 'object') {
    if ((prefs as Record<string, unknown>).enabled === false) return [];
    if ((prefs as Record<string, unknown>)[type] === false) return [];
  }
  const tokens = settings.get('tokens');
  return Array.isArray(tokens) ? [...new Set(tokens.filter(isPushToken))] : [];
}

async function notify(recipientUid: string, actorUid: string, notice: Notice) {
  const tokens = await recipientTokens(recipientUid, actorUid, notice.type);
  if (tokens.length === 0) return;

  if (isEmulator()) {
    const batch = db.batch();
    for (const to of tokens) {
      batch.set(db.collection('pushLog').doc(), {
        to,
        uid: recipientUid,
        type: notice.type,
        title: notice.title,
        body: notice.body,
        url: notice.url,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    return;
  }

  const dead: string[] = [];
  for (let start = 0; start < tokens.length; start += EXPO_BATCH_SIZE) {
    const chunk = tokens.slice(start, start + EXPO_BATCH_SIZE);
    const messages = chunk.map((to) => ({
      to,
      title: notice.title,
      body: notice.body,
      data: { url: notice.url },
      sound: 'default',
    }));
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, deflate',
          'content-type': 'application/json',
        },
        body: JSON.stringify(messages),
      });
      if (!response.ok) {
        console.error('Expo push request failed', response.status, await response.text().catch(() => ''));
        continue;
      }
      const result = (await response.json()) as { data?: ExpoTicket[] | ExpoTicket };
      const tickets = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
      tickets.forEach((ticket, index) => {
        if (ticket.status !== 'error') return;
        if (ticket.details?.error === 'DeviceNotRegistered') dead.push(chunk[index]);
        else console.warn('Expo push ticket error', ticket.details?.error, ticket.message);
      });
    } catch (error) {
      console.error('Could not reach the Expo push service', error);
    }
  }
  if (dead.length > 0) {
    await db
      .doc(`pushSettings/${recipientUid}`)
      .update({ tokens: FieldValue.arrayRemove(...dead) })
      .catch((error) => console.warn('Could not prune push tokens', error));
  }
}

/** Runs a trigger body, logging instead of retrying: a missed notification isn't worth a retry storm. */
async function safely(name: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    console.error(`Push trigger ${name} failed`, error);
  }
}

// --- Follows --------------------------------------------------------------------------------

export const notifyFollowRequest = onDocumentCreated(
  { document: 'follows/{followId}', region: REGION },
  (event) =>
    safely('notifyFollowRequest', async () => {
      const follow = event.data?.data();
      if (!follow || follow.status !== 'pending') return;
      const { followerUid, followeeUid } = follow as { followerUid: string; followeeUid: string };
      const name = await displayName(followerUid);
      await notify(followeeUid, followerUid, {
        type: 'followRequests',
        title: 'New follow request',
        body: `${name} wants to follow you`,
        url: 'upward://friends',
      });
    }),
);

export const notifyFollowAccepted = onDocumentUpdated(
  { document: 'follows/{followId}', region: REGION },
  (event) =>
    safely('notifyFollowAccepted', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!before || !after || before.status !== 'pending' || after.status !== 'accepted') return;
      const { followerUid, followeeUid } = after as { followerUid: string; followeeUid: string };
      const name = await displayName(followeeUid);
      await notify(followerUid, followeeUid, {
        type: 'newFollowers',
        title: 'Request accepted',
        body: `${name} accepted your follow request`,
        url: `upward://user/${encodeURIComponent(followeeUid)}`,
      });
    }),
);

// --- Comments and kudos ---------------------------------------------------------------------

export const notifyComment = onDocumentCreated(
  { document: 'posts/{postId}/comments/{commentId}', region: REGION },
  (event) =>
    safely('notifyComment', async () => {
      const comment = event.data?.data();
      if (!comment) return;
      const postId = event.params.postId;
      const post = await db.doc(`posts/${postId}`).get();
      const ownerUid = post.get('ownerUid');
      const authorUid = comment.authorUid;
      if (typeof ownerUid !== 'string' || typeof authorUid !== 'string') return;
      const name = typeof comment.authorName === 'string' && comment.authorName.trim()
        ? clip(comment.authorName, 60)
        : await displayName(authorUid);
      const text = typeof comment.text === 'string' ? clip(censorText(comment.text), 120) : '';
      await notify(ownerUid, authorUid, {
        type: 'comments',
        title: 'New comment',
        body: text ? `${name} commented: ${text}` : `${name} commented on your workout`,
        url: `upward://post/${encodeURIComponent(postId)}`,
      });
    }),
);

export const notifyKudos = onDocumentCreated(
  { document: 'posts/{postId}/kudos/{giverUid}', region: REGION },
  (event) =>
    safely('notifyKudos', async () => {
      const postId = event.params.postId;
      const giverUid = event.params.giverUid;
      const post = await db.doc(`posts/${postId}`).get();
      const ownerUid = post.get('ownerUid');
      if (typeof ownerUid !== 'string') return;
      const name = await displayName(giverUid);
      const title = post.get('title');
      await notify(ownerUid, giverUid, {
        type: 'kudos',
        title: 'Kudos',
        body: typeof title === 'string' && title.trim()
          ? `${name} gave you kudos on ${clip(censorText(title), 60)}`
          : `${name} gave you kudos`,
        url: `upward://post/${encodeURIComponent(postId)}`,
      });
    }),
);

// --- Party Queue ----------------------------------------------------------------------------

function partyUrl(partyId: string) {
  return `upward://workout?party=${encodeURIComponent(partyId)}`;
}

function leaderName(party: DocumentData) {
  const names = party.names as Record<string, unknown> | undefined;
  const name = names?.[party.leaderUid];
  return typeof name === 'string' && name.trim() ? clip(name, 60) : null;
}

export const notifyPartyInvite = onDocumentCreated(
  { document: 'parties/{partyId}', region: REGION },
  (event) =>
    safely('notifyPartyInvite', async () => {
      const party = event.data?.data();
      if (!party || party.status !== 'lobby' || !Array.isArray(party.memberUids)) return;
      const leaderUid = party.leaderUid as string;
      const name = leaderName(party) ?? (await displayName(leaderUid));
      const invitees = (party.memberUids as unknown[]).filter(
        (uid): uid is string => typeof uid === 'string' && uid !== leaderUid,
      );
      await Promise.all(
        invitees.map((uid) =>
          notify(uid, leaderUid, {
            type: 'partyInvites',
            title: 'Party Queue',
            body: `${name} invited you to Party Queue`,
            url: partyUrl(event.params.partyId),
          }),
        ),
      );
    }),
);

export const notifyPartyLive = onDocumentUpdated(
  { document: 'parties/{partyId}', region: REGION },
  (event) =>
    safely('notifyPartyLive', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!before || !after || before.status !== 'lobby' || after.status !== 'live') return;
      const leaderUid = after.leaderUid as string;
      const members = await db.collection(`parties/${event.params.partyId}/members`)
        .where('state', '==', 'joined')
        .get();
      const name = leaderName(after) ?? (await displayName(leaderUid));
      const routine = after.routine as { name?: unknown } | null;
      const what = routine && typeof routine.name === 'string' ? clip(routine.name, 60) : 'the workout';
      await Promise.all(
        members.docs
          .map((member) => member.id)
          .filter((uid) => uid !== leaderUid)
          .map((uid) =>
            notify(uid, leaderUid, {
              type: 'partyUpdates',
              title: 'Party starting',
              body: `${name}'s party is starting ${what} now`,
              url: partyUrl(event.params.partyId),
            }),
          ),
      );
    }),
);

// --- Token hygiene --------------------------------------------------------------------------

/**
 * A device belongs to whoever signed in on it last. When a token shows up on one account,
 * it comes off any other, so a shared phone doesn't keep getting the previous user's alerts
 * (for example after a sign-out that couldn't reach the server).
 */
export const claimPushTokens = onDocumentWritten(
  { document: 'pushSettings/{uid}', region: REGION },
  (event) =>
    safely('claimPushTokens', async () => {
      const before = event.data?.before.get('tokens');
      const after = event.data?.after.get('tokens');
      if (!Array.isArray(after)) return;
      const previous = new Set(Array.isArray(before) ? before : []);
      const added = after.filter((token) => isPushToken(token) && !previous.has(token));
      for (const token of added) {
        const others = await db.collection('pushSettings').where('tokens', 'array-contains', token).get();
        await Promise.all(
          others.docs
            .filter((other) => other.id !== event.params.uid)
            .map((other) => other.ref.update({ tokens: FieldValue.arrayRemove(token) })),
        );
      }
    }),
);

/** Deleting an account takes its devices with it. */
export const deletePushSettingsOnAccountDeletion = onDocumentCreated(
  { document: 'deletingAccounts/{uid}', region: REGION },
  (event) =>
    safely('deletePushSettingsOnAccountDeletion', async () => {
      await db.doc(`pushSettings/${event.params.uid}`).delete();
    }),
);
