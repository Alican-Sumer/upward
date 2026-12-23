/**
 * Push notifications, sent by the server: follow requests and accepts, new followers, comments,
 * kudos, Party Queue invites and starts, friends starting a workout, and level ups (the hook is
 * in xp.ts). Each device registers its Expo push token in `pushSettings/{uid}` (see
 * src/backend/push.ts, which holds the client half of this contract); these triggers read the
 * recipient's tokens and preferences and send through the Expo Push Service.
 *
 * Copy, triggers, interruption levels, threads and rate limits follow the Notifications design
 * board. House rules enforced for every type:
 * - Nothing to or from someone who has blocked the other, turned social off (all but level
 *   ups), or is deleting their account.
 * - Nothing social while the recipient is mid-workout (an active, fresh `presence/{uid}`),
 *   except their own party. Suppressed pushes are dropped, not deferred: by the time the
 *   workout ends they're stale, and the in-app lists still show them.
 * - Rate-limit state lives in `pushState/{uid}/windows/{key}`, server only (no client access).
 *
 * In the Functions emulator nothing goes over the network: each would-be message is written to
 * `pushLog/{autoId}` instead (with every Expo field), so the end-to-end tests can see it.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type DocumentData } from 'firebase-admin/firestore';
import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { censorText } from '../../shared/moderation';
import { avatarSecret, avatarUrlFor } from './avatar';

const REGION = 'us-east4';
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** A workout the app never closed stops counting as "training now" after this (as in the app). */
export const PRESENCE_MAX_AGE_MS = 3 * HOUR_MS;
/** Kudos on one post, and new followers, fold together for this long. */
export const FOLD_WINDOW_MS = HOUR_MS;
/** A follow request from the same person isn't repeated for this long (cancel and re-request). */
export const FOLLOW_REQUEST_REPEAT_MS = DAY_MS;
/** "Friend training now" pushes one person gets per local day. */
export const FRIEND_TRAINING_PER_DAY = 2;
/** Most givers a kudos window remembers (it still counts past this). */
const MAX_WINDOW_UIDS = 50;
/** How many follows the "friends in common" count reads on each side. */
const COMMON_SCAN_LIMIT = 500;
/** Most mutual follows one workout start fans out to. */
const MAX_TRAINING_FANOUT = 500;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

// --- Contract (mirrors src/backend/push.ts) ------------------------------------------------------

/** Switches the server reads, in `pushSettings/{uid}.prefs`. Missing = the default here. */
export const SERVER_PREF_DEFAULTS = {
  followRequests: true,
  newFollowers: true,
  comments: true,
  kudos: true,
  partyInvites: true,
  friendTraining: false,
  achievements: true,
} as const;
export type PushType = keyof typeof SERVER_PREF_DEFAULTS;

/** Never delivered while the recipient is mid-workout. */
export const SOCIAL_TYPES: readonly PushType[] = [
  'followRequests',
  'newFollowers',
  'comments',
  'kudos',
  'friendTraining',
];

export type PushKind =
  | 'followRequest'
  | 'followAccepted'
  | 'newFollower'
  | 'comment'
  | 'kudos'
  | 'partyInvite'
  | 'partyLive'
  | 'friendTraining'
  | 'levelUp';

/** iOS notification categories; the app registers these ids and their actions. */
export const CATEGORY = {
  followRequest: 'follow_request', // accept, decline
  requestAccepted: 'request_accepted', // view_profile
  comment: 'comment', // reply (text input), kudos_comment
  partyInvite: 'party_invite', // join, not_now
  partyLive: 'party_live', // join
  friendTraining: 'friend_training', // join, mute_today
  newFollower: 'new_follower', // follow_back
} as const;

export type InterruptionLevel = 'passive' | 'active' | 'time-sensitive';

export const URLS = {
  friends: 'upward://friends',
  user: (uid: string) => `upward://user/${encodeURIComponent(uid)}`,
  post: (postId: string) => `upward://post/${encodeURIComponent(postId)}`,
  comment: (postId: string, commentId: string) =>
    `upward://post/${encodeURIComponent(postId)}?comment=${encodeURIComponent(commentId)}`,
  postKudos: (postId: string) => `upward://post/${encodeURIComponent(postId)}?focus=kudos`,
  party: (partyId: string) => `upward://workout?party=${encodeURIComponent(partyId)}`,
  followers: (uid: string) => `upward://follows/${encodeURIComponent(uid)}?tab=followers`,
  profileLevel: 'upward://profile?focus=level',
};

type Ids = {
  followId?: string;
  followerUid?: string;
  uid?: string;
  postId?: string;
  commentId?: string;
  authorUid?: string;
  partyId?: string;
  leaderUid?: string;
  friendUid?: string;
  level?: number;
  workoutId?: string;
  count?: number;
};

export type Notice = {
  type: PushType;
  kind: PushKind;
  title: string;
  body: string;
  url: string;
  level: InterruptionLevel;
  ids?: Ids;
  categoryId?: string;
  /** Groups related alerts into one stack (`aps.thread-id`). */
  threadId?: string;
  /** Replaces an earlier alert with the same id: iOS `apns-collapse-id`, Android `tag`. */
  collapseId?: string;
  /**
   * The one person it's from. Their face leads it on iOS: the push is sent mutable, so the
   * Notification Service Extension (plugins/withNotificationService.js) can fetch `avatarUrl`
   * and make it a communication notification. Left out for grouped alerts.
   */
  sender?: { uid: string; name: string };
};

/**
 * The Expo push message for one device (see docs.expo.dev push-notifications/sending-notifications).
 * `avatarUrl` is the sender's signed photo link (./avatar.ts), for person-sent notices.
 */
export function expoMessage(to: string, notice: Notice, avatarUrl?: string | null) {
  const sender = notice.sender;
  return {
    to,
    title: notice.title,
    body: notice.body,
    data: {
      url: notice.url,
      type: notice.type,
      kind: notice.kind,
      ...(notice.ids ?? {}),
      ...(sender ? { senderUid: sender.uid, senderName: sender.name } : {}),
      ...(sender && avatarUrl ? { avatarUrl } : {}),
    },
    // Lets the iOS Notification Service Extension put the sender's face on it.
    ...(sender ? { mutableContent: true } : {}),
    interruptionLevel: notice.level,
    // Passive alerts are silent by design.
    ...(notice.level === 'passive' ? {} : { sound: 'default' as const }),
    ...(notice.level === 'time-sensitive' ? { priority: 'high' as const } : {}),
    ...(notice.categoryId ? { categoryId: notice.categoryId } : {}),
    ...(notice.threadId ? { threadId: notice.threadId } : {}),
    ...(notice.collapseId ? { collapseId: notice.collapseId, tag: notice.collapseId } : {}),
  };
}

// --- Pure helpers (unit-tested in tests/unit/push-server.test.ts) -------------------------------

export function isPushToken(value: unknown): value is string {
  return typeof value === 'string' && /^Expo(nent)?PushToken\[[^\]]{1,200}\]$/.test(value);
}

export function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Whether stored prefs let `type` through (master switch, the type's switch or its default). */
export function prefAllows(prefs: unknown, type: PushType, kind?: PushKind): boolean {
  const stored = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {};
  if (stored.enabled === false) return false;
  // "Party starting" used to have its own switch; a stored false still turns it off.
  if (kind === 'partyLive' && stored.partyUpdates === false) return false;
  const value = stored[type];
  return typeof value === 'boolean' ? value : SERVER_PREF_DEFAULTS[type];
}

function millis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

/** A `presence` doc that means "mid-workout right now". */
export function isTraining(presence: DocumentData | undefined, now: number) {
  if (!presence || presence.active !== true) return false;
  const at = millis(presence.updatedAt);
  return at !== null && now - at < PRESENCE_MAX_AGE_MS;
}

/** Whether `friendUid` is muted in a `pushSettings.mutedUntil` map. */
export function isMuted(mutedUntil: unknown, friendUid: string, now: number) {
  if (!mutedUntil || typeof mutedUntil !== 'object') return false;
  const until = (mutedUntil as Record<string, unknown>)[friendUid];
  return typeof until === 'number' && until > now;
}

/** "Maya and 3 others" (or just "Maya"). */
export function andOthers(first: string, count: number) {
  const others = count - 1;
  if (others <= 0) return first;
  return `${first} and ${others} ${others === 1 ? 'other' : 'others'}`;
}

/** A fold window (kudos on a post, new followers) still open at `now`. */
export function windowOpen(since: unknown, now: number, length = FOLD_WINDOW_MS) {
  return typeof since === 'number' && now - since >= 0 && now - since < length;
}

/** The calendar day (YYYY-MM-DD) at `now` in `timezone`, falling back to UTC. */
export function localDayKey(now: number, timezone?: unknown) {
  const zone = typeof timezone === 'string' && timezone ? timezone : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

/** The end of the local day containing `now` in `timezone` (epoch ms, to the minute). */
export function endOfLocalDay(now: number, timezone?: unknown) {
  const zone = typeof timezone === 'string' && timezone ? timezone : 'UTC';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return endOfLocalDay(now, 'UTC');
  }
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const elapsed = ((part('hour') * 60 + part('minute')) * 60 + part('second')) * 1000 + (now % 1000);
  return now - elapsed + DAY_MS;
}

/** The level a workout pushed someone up to, or null if it didn't change level. */
export function levelUpTo(levelBefore: number, levelAfter: number) {
  return levelAfter > levelBefore ? levelAfter : null;
}

export function levelUpCopy(level: number, weeksTraining: number | null) {
  const weeks = weeksTraining !== null && weeksTraining >= 2 ? ` ${weeksTraining} weeks of training in.` : '';
  return { title: `Level ${level}`, body: `That workout pushed you up a level.${weeks}` };
}

export function commonCopy(count: number) {
  if (count <= 0) return '';
  return count === 1 ? ' You have 1 friend in common.' : ` You have ${count} friends in common.`;
}

// --- Sending ------------------------------------------------------------------------------------

type ExpoTicket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } };

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

async function displayName(uid: string, fallback = 'Someone') {
  const profile = await db.doc(`profiles/${uid}`).get();
  const name = profile.get('displayName');
  return typeof name === 'string' && name.trim() ? clip(name, 60) : fallback;
}

/**
 * The tokens to notify `recipientUid` on for `notice`, or none. `actorUid` is who caused it
 * (null for the member's own progress, like a level up).
 */
async function recipientTokens(recipientUid: string, actorUid: string | null, notice: Notice) {
  if (!recipientUid || recipientUid === actorUid) return [];
  const social = notice.type !== 'achievements';
  const reads = [
    db.doc(`pushSettings/${recipientUid}`).get(),
    db.doc(`deletingAccounts/${recipientUid}`).get(),
    db.doc(`profiles/${recipientUid}`).get(),
    db.doc(`presence/${recipientUid}`).get(),
  ];
  if (actorUid) {
    reads.push(
      db.doc(`blocks/${recipientUid}_${actorUid}`).get(),
      db.doc(`blocks/${actorUid}_${recipientUid}`).get(),
      db.doc(`deletingAccounts/${actorUid}`).get(),
      db.doc(`profiles/${actorUid}`).get(),
    );
  }
  const [settings, deleting, profile, presence, blocked, blocking, actorDeleting, actorProfile] =
    await Promise.all(reads);
  if (!settings.exists || deleting.exists) return [];
  if (actorUid && (blocked.exists || blocking.exists || actorDeleting.exists)) return [];
  if (social && profile.exists && profile.get('socialEnabled') === false) return [];
  if (social && actorProfile?.exists && actorProfile.get('socialEnabled') === false) return [];
  if (!prefAllows(settings.get('prefs'), notice.type, notice.kind)) return [];
  if (SOCIAL_TYPES.includes(notice.type) && isTraining(presence.data(), Date.now())) return [];
  if (notice.type === 'friendTraining' && actorUid && isMuted(settings.get('mutedUntil'), actorUid, Date.now())) {
    return [];
  }
  const tokens = settings.get('tokens');
  return Array.isArray(tokens) ? [...new Set(tokens.filter(isPushToken))] : [];
}

async function send(recipientUid: string, tokens: string[], notice: Notice) {
  // Signed for this recipient, so a block placed later also hides the photo.
  const avatarUrl = notice.sender ? avatarUrlFor(notice.sender.uid, recipientUid) : null;
  if (isEmulator()) {
    const batch = db.batch();
    for (const to of tokens) {
      const message = expoMessage(to, notice, avatarUrl);
      batch.set(db.collection('pushLog').doc(), {
        ...message,
        uid: recipientUid,
        type: notice.type,
        kind: notice.kind,
        url: notice.url,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    // Phone testing against the emulators: PUSH_SEND_FROM_EMULATOR=true (functions/.env.local)
    // also sends through the Expo push service, so a real device gets the notification.
    if (process.env.PUSH_SEND_FROM_EMULATOR !== 'true') return;
  }

  const dead: string[] = [];
  for (let start = 0; start < tokens.length; start += EXPO_BATCH_SIZE) {
    const chunk = tokens.slice(start, start + EXPO_BATCH_SIZE);
    const messages = chunk.map((to) => expoMessage(to, notice, avatarUrl));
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
  // Never prune tokens from the emulator: test accounts carry made-up tokens.
  if (dead.length > 0 && !isEmulator()) {
    await db
      .doc(`pushSettings/${recipientUid}`)
      .update({ tokens: FieldValue.arrayRemove(...dead) })
      .catch((error) => console.warn('Could not prune push tokens', error));
  }
}

/**
 * Sends `notice` if every rule lets it through. `build` may instead compute the notice from the
 * recipient's rate-limit state (and return null to drop it); it runs only once the recipient
 * would get it, so a suppressed push never uses up a rate-limit slot.
 */
async function notify(
  recipientUid: string,
  actorUid: string | null,
  notice: Notice,
  build?: () => Promise<Notice | null>,
) {
  const tokens = await recipientTokens(recipientUid, actorUid, notice);
  if (tokens.length === 0) return;
  const final = build ? await build() : notice;
  if (final) await send(recipientUid, tokens, final);
}

const windowRef = (uid: string, key: string) => db.doc(`pushState/${uid}/windows/${key}`);

/** Runs a trigger body, logging instead of retrying: a missed notification isn't worth a retry storm. */
async function safely(name: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    console.error(`Push trigger ${name} failed`, error);
  }
}

// --- Follows --------------------------------------------------------------------------------

/** People `recipientUid` follows who also follow `otherUid`. */
async function friendsInCommon(recipientUid: string, otherUid: string) {
  const [mine, theirs] = await Promise.all([
    db.collection('follows').where('followerUid', '==', recipientUid).where('status', '==', 'accepted')
      .limit(COMMON_SCAN_LIMIT).get(),
    db.collection('follows').where('followeeUid', '==', otherUid).where('status', '==', 'accepted')
      .limit(COMMON_SCAN_LIMIT).get(),
  ]);
  const following = new Set(mine.docs.map((d) => d.get('followeeUid')));
  return theirs.docs.filter((d) => following.has(d.get('followerUid'))).length;
}

async function followRequest(followId: string, followerUid: string, followeeUid: string) {
  const name = await displayName(followerUid);
  const base: Notice = {
    type: 'followRequests',
    kind: 'followRequest',
    title: name,
    body: 'wants to follow you.',
    url: URLS.friends,
    level: 'active',
    categoryId: CATEGORY.followRequest,
    threadId: 'follows',
    ids: { followId, followerUid },
    sender: { uid: followerUid, name },
  };
  await notify(followeeUid, followerUid, base, async () => {
    // One per person: a request cancelled and sent again within a day isn't announced again.
    const ref = windowRef(followeeUid, `followRequest_${followerUid}`);
    const fresh = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const at = snap.get('sentAt');
      const now = Date.now();
      if (windowOpen(at, now, FOLLOW_REQUEST_REPEAT_MS)) return false;
      tx.set(ref, { sentAt: now });
      return true;
    });
    if (!fresh) return null;
    const common = await friendsInCommon(followeeUid, followerUid).catch(() => 0);
    return { ...base, body: `wants to follow you.${commonCopy(common)}` };
  });
}

async function newFollower(followId: string, followerUid: string, followeeUid: string) {
  const name = await displayName(followerUid);
  const single: Notice = {
    type: 'newFollowers',
    kind: 'newFollower',
    title: name,
    body: 'started following you. Follow back?',
    url: URLS.user(followerUid),
    level: 'passive',
    categoryId: CATEGORY.newFollower,
    threadId: 'follows',
    collapseId: 'new-followers',
    ids: { followId, followerUid, uid: followerUid, count: 1 },
    sender: { uid: followerUid, name },
  };
  await notify(followeeUid, followerUid, single, async () => {
    // Several within an hour fold into one, replacing the earlier alert in place.
    const ref = windowRef(followeeUid, 'newFollowers');
    const now = Date.now();
    const state = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const uids: string[] = Array.isArray(snap.get('uids')) ? snap.get('uids') : [];
      if (windowOpen(snap.get('since'), now)) {
        if (uids.includes(followerUid)) return null;
        const count = (Number(snap.get('count')) || 1) + 1;
        tx.update(ref, { count, uids: [...uids, followerUid].slice(-MAX_WINDOW_UIDS) });
        return { count, firstName: String(snap.get('firstName') ?? name) };
      }
      tx.set(ref, { since: now, count: 1, uids: [followerUid], firstName: name });
      return { count: 1, firstName: name };
    });
    if (!state) return null;
    if (state.count === 1) return single;
    return {
      ...single,
      // Grouped: follow_back would be ambiguous, so it opens the followers list instead.
      title: 'New followers',
      body: `${andOthers(state.firstName, state.count)} started following you.`,
      url: URLS.followers(followeeUid),
      categoryId: undefined,
      ids: { followId, followerUid, uid: followerUid, count: state.count },
      sender: undefined,
    };
  });
}

/**
 * A pending follow is a request (private accounts, which is everyone today). A follow created
 * already accepted is a new follower (public accounts).
 */
export const notifyFollowRequest = onDocumentCreated(
  { document: 'follows/{followId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyFollowRequest', async () => {
      const follow = event.data?.data();
      if (!follow) return;
      const { followerUid, followeeUid } = follow as { followerUid: string; followeeUid: string };
      if (typeof followerUid !== 'string' || typeof followeeUid !== 'string') return;
      if (follow.status === 'pending') await followRequest(event.params.followId, followerUid, followeeUid);
      else if (follow.status === 'accepted') await newFollower(event.params.followId, followerUid, followeeUid);
    }),
);

export const notifyFollowAccepted = onDocumentUpdated(
  { document: 'follows/{followId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyFollowAccepted', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!before || !after || before.status !== 'pending' || after.status !== 'accepted') return;
      const { followerUid, followeeUid } = after as { followerUid: string; followeeUid: string };
      const name = await displayName(followeeUid);
      await notify(followerUid, followeeUid, {
        type: 'followRequests',
        kind: 'followAccepted',
        title: name,
        body: 'accepted your follow request. You can see their workouts now.',
        url: URLS.user(followeeUid),
        level: 'passive',
        categoryId: CATEGORY.requestAccepted,
        threadId: 'follows',
        ids: { followId: event.params.followId, uid: followeeUid },
        sender: { uid: followeeUid, name },
      });
    }),
);

// --- Comments and kudos ---------------------------------------------------------------------

function postTitle(post: FirebaseFirestore.DocumentSnapshot) {
  const title = post.get('title');
  return typeof title === 'string' && title.trim() ? clip(censorText(title), 60) : null;
}

export const notifyComment = onDocumentCreated(
  { document: 'posts/{postId}/comments/{commentId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyComment', async () => {
      const comment = event.data?.data();
      if (!comment) return;
      const { postId, commentId } = event.params;
      const post = await db.doc(`posts/${postId}`).get();
      const ownerUid = post.get('ownerUid');
      const authorUid = comment.authorUid;
      if (typeof ownerUid !== 'string' || typeof authorUid !== 'string') return;
      const name = typeof comment.authorName === 'string' && comment.authorName.trim()
        ? clip(comment.authorName, 60)
        : await displayName(authorUid);
      const text = typeof comment.text === 'string' ? clip(censorText(comment.text), 160) : '';
      const title = postTitle(post);
      await notify(ownerUid, authorUid, {
        type: 'comments',
        kind: 'comment',
        title: title ? `${name} on ${title}` : name,
        body: text || 'commented on your workout.',
        url: URLS.comment(postId, commentId),
        level: 'active',
        categoryId: CATEGORY.comment,
        threadId: `post-${postId}`,
        ids: { postId, commentId, authorUid },
        sender: { uid: authorUid, name },
      });
    }),
);

export const notifyKudos = onDocumentCreated(
  { document: 'posts/{postId}/kudos/{giverUid}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyKudos', async () => {
      const { postId, giverUid } = event.params;
      const post = await db.doc(`posts/${postId}`).get();
      const ownerUid = post.get('ownerUid');
      if (typeof ownerUid !== 'string') return;
      const name = await displayName(giverUid);
      const title = postTitle(post);
      const first: Notice = {
        type: 'kudos',
        kind: 'kudos',
        title: name,
        body: title ? `gave you kudos on ${title}.` : 'gave you kudos.',
        url: URLS.post(postId),
        level: 'passive',
        threadId: `kudos-${postId}`,
        // Every kudos alert for a post shares this, so the grouped one replaces the first.
        collapseId: `kudos-${postId}`,
        ids: { postId, count: 1 },
        sender: { uid: giverUid, name },
      };
      await notify(ownerUid, giverUid, first, async () => {
        const ref = windowRef(ownerUid, `kudos_${postId}`);
        const now = Date.now();
        const state = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const uids: string[] = Array.isArray(snap.get('uids')) ? snap.get('uids') : [];
          if (windowOpen(snap.get('since'), now)) {
            // Taking kudos back and giving it again doesn't count twice.
            if (uids.includes(giverUid)) return null;
            const count = (Number(snap.get('count')) || 1) + 1;
            tx.update(ref, { count, uids: [...uids, giverUid].slice(-MAX_WINDOW_UIDS) });
            return { count, firstName: String(snap.get('firstName') ?? name) };
          }
          tx.set(ref, { since: now, count: 1, uids: [giverUid], firstName: name });
          return { count: 1, firstName: name };
        });
        if (!state) return null;
        if (state.count === 1) return first;
        return {
          ...first,
          title: title ?? 'Kudos',
          body: `${andOthers(state.firstName, state.count)} gave kudos.`,
          url: URLS.postKudos(postId),
          ids: { postId, count: state.count },
          sender: undefined,
        };
      });
    }),
);

// --- Party Queue ----------------------------------------------------------------------------

function leaderName(party: DocumentData) {
  const names = party.names as Record<string, unknown> | undefined;
  const name = names?.[party.leaderUid];
  return typeof name === 'string' && name.trim() ? clip(name, 60) : null;
}

function routineName(party: DocumentData) {
  const routine = party.routine as { name?: unknown } | null;
  return routine && typeof routine.name === 'string' && routine.name.trim() ? clip(routine.name, 60) : null;
}

async function inviteTo(partyId: string, party: DocumentData, invitees: string[]) {
  if (invitees.length === 0) return;
  const leaderUid = party.leaderUid as string;
  const name = leaderName(party) ?? (await displayName(leaderUid));
  const routine = routineName(party);
  const joined = await db.collection(`parties/${partyId}/members`).where('state', '==', 'joined').get();
  const friendsIn = joined.docs.filter((m) => m.id !== leaderUid).length;
  const inNow = friendsIn === 0 ? '' : friendsIn === 1 ? ' 1 friend is in.' : ` ${friendsIn} friends are in.`;
  await Promise.all(
    invitees.map((uid) =>
      notify(uid, leaderUid, {
        type: 'partyInvites',
        kind: 'partyInvite',
        title: `${name} invited you`,
        body: `Party Queue${routine ? `: ${routine}` : ''}, starting in the lobby now.${inNow}`,
        url: URLS.party(partyId),
        level: 'active',
        categoryId: CATEGORY.partyInvite,
        threadId: `party-${partyId}`,
        ids: { partyId, leaderUid },
        sender: { uid: leaderUid, name },
      }),
    ),
  );
}

export const notifyPartyInvite = onDocumentCreated(
  { document: 'parties/{partyId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyPartyInvite', async () => {
      const party = event.data?.data();
      if (!party || party.status !== 'lobby' || !Array.isArray(party.memberUids)) return;
      const invitees = (party.memberUids as unknown[]).filter(
        (uid): uid is string => typeof uid === 'string' && uid !== party.leaderUid,
      );
      await inviteTo(event.params.partyId, party, invitees);
    }),
);

/** Friends the leader adds from the lobby later get their invite too (one per party each). */
export const notifyPartyInvitesAdded = onDocumentUpdated(
  { document: 'parties/{partyId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyPartyInvitesAdded', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!before || !after || after.status !== 'lobby') return;
      const was = new Set(Array.isArray(before.memberUids) ? before.memberUids : []);
      const added = (Array.isArray(after.memberUids) ? after.memberUids : []).filter(
        (uid: unknown): uid is string => typeof uid === 'string' && !was.has(uid) && uid !== after.leaderUid,
      );
      await inviteTo(event.params.partyId, after, added);
    }),
);

/**
 * The lobby someone joined goes live. Skipped for whoever is already in: ready for the current
 * routine means they're watching the lobby, which takes them into the workout by itself.
 */
export const notifyPartyLive = onDocumentUpdated(
  { document: 'parties/{partyId}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyPartyLive', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!before || !after || before.status !== 'lobby' || after.status !== 'live') return;
      const partyId = event.params.partyId;
      const leaderUid = after.leaderUid as string;
      const version = Number(after.routineVersion) || 0;
      const members = await db.collection(`parties/${partyId}/members`).where('state', '==', 'joined').get();
      const name = leaderName(after) ?? (await displayName(leaderUid));
      const routine = routineName(after) ?? 'the workout';
      await Promise.all(
        members.docs
          .filter((member) => member.id !== leaderUid)
          .filter((member) => !(version > 0 && member.get('readyFor') === version) && !(Number(member.get('setsDone')) > 0))
          .map((member) =>
            notify(member.id, leaderUid, {
              type: 'partyInvites',
              kind: 'partyLive',
              title: 'Party is live',
              body: `${name}’s party started ${routine}. Jump in before the first set ends.`,
              url: URLS.party(partyId),
              level: 'time-sensitive',
              categoryId: CATEGORY.partyLive,
              threadId: `party-${partyId}`,
              ids: { partyId, leaderUid },
              sender: { uid: leaderUid, name },
            }),
          ),
      );
    }),
);

// --- Friend training now --------------------------------------------------------------------

/** Mutual follows of `uid`: they follow `uid` and `uid` follows them back. */
async function mutualFollows(uid: string) {
  const [followers, following] = await Promise.all([
    db.collection('follows').where('followeeUid', '==', uid).where('status', '==', 'accepted')
      .limit(MAX_TRAINING_FANOUT).get(),
    db.collection('follows').where('followerUid', '==', uid).where('status', '==', 'accepted')
      .limit(MAX_TRAINING_FANOUT).get(),
  ]);
  const back = new Set(following.docs.map((d) => d.get('followeeUid')));
  return followers.docs.map((d) => d.get('followerUid') as string).filter((other) => back.has(other));
}

/** A lobby `uid` leads right now, if any. */
async function ledLobby(uid: string) {
  const lobbies = await db.collection('parties').where('leaderUid', '==', uid).where('status', '==', 'lobby')
    .limit(5).get();
  return lobbies.docs[0] ?? null;
}

/**
 * Someone starts a workout (their presence turns active): their mutual follows who want it hear
 * about it. Max 2 a day per recipient and once per friend per day; never while the recipient
 * is training (the social rule in recipientTokens), nor from a friend they muted for today.
 */
export const notifyFriendTraining = onDocumentWritten(
  { document: 'presence/{uid}', region: REGION, secrets: [avatarSecret] },
  (event) =>
    safely('notifyFriendTraining', async () => {
      const before = event.data?.before.data();
      const after = event.data?.after.data();
      if (!after || after.active !== true || before?.active === true) return;
      const trainerUid = event.params.uid;
      const [mutuals, lobby] = await Promise.all([mutualFollows(trainerUid), ledLobby(trainerUid)]);
      if (mutuals.length === 0) return;
      const name = typeof after.name === 'string' && after.name.trim() ? clip(after.name, 60) : await displayName(trainerUid);
      const doing = typeof after.doing === 'string' && after.doing.trim() ? clip(censorText(after.doing), 40) : 'A workout';
      const partyId = lobby?.id;
      const notice: Notice = {
        type: 'friendTraining',
        kind: 'friendTraining',
        title: `${name} is training`,
        body: partyId ? `${doing}, started just now. Join the party?` : `${doing}, started just now.`,
        url: partyId ? URLS.party(partyId) : URLS.user(trainerUid),
        level: 'active',
        categoryId: CATEGORY.friendTraining,
        threadId: 'friends-training',
        ids: { friendUid: trainerUid, ...(partyId ? { partyId } : {}) },
        sender: { uid: trainerUid, name },
      };
      await Promise.all(
        mutuals.map((recipientUid) =>
          notify(recipientUid, trainerUid, notice, async () => {
            const user = await db.doc(`users/${recipientUid}`).get();
            const day = localDayKey(Date.now(), user.get('timezone'));
            const ref = windowRef(recipientUid, 'friendTraining');
            const ok = await db.runTransaction(async (tx) => {
              const snap = await tx.get(ref);
              const sameDay = snap.get('day') === day;
              const count = sameDay ? Number(snap.get('count')) || 0 : 0;
              const friends: string[] = sameDay && Array.isArray(snap.get('friends')) ? snap.get('friends') : [];
              if (count >= FRIEND_TRAINING_PER_DAY || friends.includes(trainerUid)) return false;
              tx.set(ref, { day, count: count + 1, friends: [...friends, trainerUid] });
              return true;
            });
            return ok ? notice : null;
          }),
        ),
      );
    }),
);

/**
 * "Mute {friend} for today" from a friend-training push. Input `{ friendUid, until? }`, where
 * `until` (epoch ms) is the end of the caller's local day as the app sees it; without it, the end
 * of today in the account's timezone. Clamped to the next 36 hours. Returns
 * `{ friendUid, mutedUntil }`. Stored in `pushSettings/{uid}.mutedUntil`, which clients can't write.
 */
export const muteFriendToday = onCall({ region: REGION }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  const data = (request.data ?? {}) as { friendUid?: unknown; until?: unknown };
  const friendUid = data.friendUid;
  if (typeof friendUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(friendUid) || friendUid === uid) {
    throw new HttpsError('invalid-argument', 'That member could not be found.');
  }
  if (data.until !== undefined && (typeof data.until !== 'number' || !Number.isFinite(data.until))) {
    throw new HttpsError('invalid-argument', 'Mute until must be a time.');
  }
  try {
    const now = Date.now();
    const user = await db.doc(`users/${uid}`).get();
    const asked = typeof data.until === 'number' ? data.until : endOfLocalDay(now, user.get('timezone'));
    const mutedUntil = Math.round(Math.min(Math.max(asked, now + 60_000), now + 36 * HOUR_MS));
    const ref = db.doc(`pushSettings/${uid}`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const stored = snap.get('mutedUntil');
      const kept: Record<string, number> = {};
      if (stored && typeof stored === 'object') {
        for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
          if (typeof value === 'number' && value > now) kept[key] = value;
        }
      }
      kept[friendUid] = mutedUntil;
      // update() replaces the whole map, so expired mutes drop off.
      if (snap.exists) tx.update(ref, { mutedUntil: kept });
      else tx.set(ref, { mutedUntil: kept });
    });
    return { friendUid, mutedUntil };
  } catch (error) {
    console.error('Callable muteFriendToday failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});

// --- Level up (called from xp.ts) -----------------------------------------------------------

/** Weeks since the member's first workout on the server, or null if unknown. */
async function weeksTraining(uid: string) {
  const first = await db.collection(`users/${uid}/xpWorkouts`).orderBy('startedAt', 'asc').limit(1).get();
  const at = millis(first.docs[0]?.get('startedAt'));
  return at === null ? null : Math.floor((Date.now() - at) / (7 * DAY_MS));
}

/** XP from `workoutId` took `uid` up to `level`. Sent once per workout. */
export async function notifyLevelUp(uid: string, level: number, workoutId: string) {
  await safely('notifyLevelUp', async () => {
    const base: Notice = {
      type: 'achievements',
      kind: 'levelUp',
      ...levelUpCopy(level, null),
      url: URLS.profileLevel,
      level: 'active',
      threadId: 'progress',
      ids: { level, workoutId },
    };
    await notify(uid, null, base, async () => {
      try {
        await windowRef(uid, `levelUp_${workoutId}`).create({ level, at: Date.now() });
      } catch {
        return null; // Already announced for this workout.
      }
      const weeks = await weeksTraining(uid).catch(() => null);
      return { ...base, ...levelUpCopy(level, weeks) };
    });
  });
}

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

/** Deleting an account takes its devices and its rate-limit state with it. */
export const deletePushSettingsOnAccountDeletion = onDocumentCreated(
  { document: 'deletingAccounts/{uid}', region: REGION },
  (event) =>
    safely('deletePushSettingsOnAccountDeletion', async () => {
      await db.doc(`pushSettings/${event.params.uid}`).delete();
      await db.recursiveDelete(db.doc(`pushState/${event.params.uid}`));
    }),
);
