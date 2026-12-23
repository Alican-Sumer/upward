// While the app is open, iOS banners are replaced by Upward's own white card (InAppBanner).
// This module decides what a notification looks like as a banner and whether it shows now:
// "During a workout only rest-over and party alerts show; the rest wait." Pure.

import type { Intent } from './actions';
import { localPathOf } from './ids';

export type Banner = {
  /** The notification's identifier: the same notification never shows twice. */
  id: string;
  kind: string;
  title: string;
  body: string;
  /**
   * A person's initial on a colour, or null for the Upward tile. `uid` is who it's from, so the
   * banner can show their real profile photo over the initial once it's loaded.
   */
  avatar: { initial: string; color: string; uid: string | null } | null;
  /** Where tapping the card goes. */
  path: string | null;
  /** The card's one action button. */
  action: { label: string; intent: Intent } | null;
};

/** Kinds that show during a workout. Everything else waits until it ends. */
const DURING_WORKOUT = new Set(['restOver', 'partyInvite', 'partyLive']);

export function showsDuringWorkout(kind: string): boolean {
  return DURING_WORKOUT.has(kind);
}

/** From a person: their initial leads the card (communication style). */
const PERSON_KINDS = new Set(['followRequest', 'followAccepted', 'newFollower', 'comment', 'kudos', 'partyInvite', 'friendTraining']);

const AVATAR_COLORS = ['#FF2D55', '#007BF5', '#8A3FFC', '#0B1530', '#00A37A', '#FF8A1F', '#0045F5'];

export function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** The kind of a notification, remote (`data.kind`) or local (`data.kind` from ./ids). */
export function kindOf(data: Record<string, unknown> | null | undefined): string {
  return str(data?.kind) ?? 'unknown';
}

/**
 * The banner for a notification shown while the app is open. `toPath` maps a remote `data.url`
 * (pushUrlToPath). The action is the first one from the board for that kind.
 */
export function bannerFor(
  notification: { id: string; title: string | null; body: string | null; data: Record<string, unknown> | null | undefined },
  toPath: (url: unknown) => string | null,
): Banner | null {
  const data = notification.data ?? {};
  const kind = kindOf(data);
  const title = str(notification.title);
  const body = str(notification.body) ?? '';
  if (!title && !body) return null;
  const path = toPath(data.url) ?? localPathOf(data.path);
  // `senderUid`/`senderName` come with every person-sent push (functions/src/notifications.ts).
  const sender =
    str(data.senderUid) ?? str(data.followerUid) ?? str(data.authorUid) ?? str(data.leaderUid) ?? str(data.friendUid) ?? str(data.uid);
  const senderName = str(data.senderName);
  // A grouped alert (kudos, new followers) is titled by the post or "New followers", not a person.
  // "Party is live" is titled by the party, so it leads with the leader only when the push names them.
  const personal = PERSON_KINDS.has(kind) || (kind === 'partyLive' && !!senderName && !!str(data.senderUid));
  const avatar =
    personal && title && !(Number(data.count) > 1)
      ? {
          initial: (senderName ?? title).charAt(0).toUpperCase(),
          color: avatarColor(sender ?? title),
          uid: sender,
        }
      : null;
  const open = (label: string): Banner['action'] => (path ? { label, intent: { type: 'open', path } } : null);
  const partyId = str(data.partyId);
  const partyPath = partyId ? `/workout?party=${encodeURIComponent(partyId)}` : null;

  let action: Banner['action'] = null;
  switch (kind) {
    case 'followRequest': {
      const uid = str(data.followerUid);
      action = uid ? { label: 'Accept', intent: { type: 'acceptFollow', uid, path: '/friends?tab=requests' } } : open('View');
      break;
    }
    case 'newFollower': {
      const uid = str(data.uid) ?? str(data.followerUid);
      // Several followers folded into one: "Follow back" would be ambiguous (the server drops
      // the category too), so it opens the Followers list instead.
      const grouped = Number(data.count) > 1;
      action = uid && !grouped
        ? { label: 'Follow back', intent: { type: 'followBack', uid, path: `/user/${encodeURIComponent(uid)}` } }
        : open('View');
      break;
    }
    case 'partyInvite':
    case 'partyLive':
    case 'friendTraining':
      action = partyPath ? { label: 'Join', intent: { type: 'open', path: partyPath } } : open('View');
      break;
    case 'comment':
      action = open('Reply');
      break;
    case 'restOver':
      action = { label: 'Start set', intent: { type: 'restStartSet' } };
      break;
    default: {
      const label = str(data.actionLabel);
      action = open(label ?? 'View');
    }
  }
  return { id: notification.id, kind, title: title ?? body, body: title ? body : '', avatar, path, action };
}

/**
 * The banner queue: what shows now and what waits. Banners that can't show during a workout
 * stay queued (in order) until it ends; the same id is never queued twice.
 */
export type BannerQueue = { current: Banner | null; waiting: Banner[]; seen: string[] };

export const EMPTY_QUEUE: BannerQueue = { current: null, waiting: [], seen: [] };

const MAX_WAITING = 10;

export function enqueue(queue: BannerQueue, banner: Banner): BannerQueue {
  if (queue.seen.includes(banner.id)) return queue;
  const seen = [...queue.seen, banner.id].slice(-100);
  return { ...queue, seen, waiting: [...queue.waiting, banner].slice(-MAX_WAITING) };
}

/** Moves the next banner that may show into `current`, if nothing is showing. */
export function advance(queue: BannerQueue, workoutActive: boolean): BannerQueue {
  if (queue.current) return queue;
  const index = queue.waiting.findIndex((banner) => !workoutActive || showsDuringWorkout(banner.kind));
  if (index < 0) return queue;
  const waiting = [...queue.waiting];
  const [current] = waiting.splice(index, 1);
  return { ...queue, current, waiting };
}

export function dismissCurrent(queue: BannerQueue): BannerQueue {
  return { ...queue, current: null };
}
