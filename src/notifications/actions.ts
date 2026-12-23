// What every notification action does, as data: a tap or button press resolves to an intent,
// which runActions.ts carries out with the app's own social, party and workout functions.
// Pure, so the mapping is unit-tested. The remote category and action ids come from the push
// contract (PUSH_CATEGORIES in src/backend/push.ts); the local ones from ./ids.

import type { PUSH_CATEGORIES } from '../backend/push';
import { LOCAL_ACTIONS, LOCAL_CATEGORIES, localPathOf } from './ids';

export const DEFAULT_ACTION = 'expo.modules.notifications.actions.DEFAULT';

export type Intent =
  | { type: 'open'; path: string }
  | { type: 'acceptFollow'; uid: string; path: string }
  | { type: 'declineFollow'; uid: string }
  | { type: 'followBack'; uid: string; path: string }
  | { type: 'reply'; postId: string; text: string; path: string }
  | { type: 'muteFriend'; uid: string }
  | { type: 'snooze' }
  | { type: 'restStartSet' }
  | { type: 'restAdd30' }
  | { type: 'none' };

/** Button titles and options for every category, remote and local. */
export type ActionSpec = {
  title: string;
  /** False: the action runs without bringing the app forward (only while it's in memory). */
  foreground: boolean;
  destructive?: boolean;
  /** A text-input action; `{name}` is filled from the sender when known. */
  input?: { placeholder: string; submit: string };
};

type RemoteSpecs = {
  [C in keyof typeof PUSH_CATEGORIES]: Record<(typeof PUSH_CATEGORIES)[C][number], ActionSpec>;
};
type LocalSpecs = Record<(typeof LOCAL_CATEGORIES)[keyof typeof LOCAL_CATEGORIES], Record<string, ActionSpec>>;

/** Every contract category is here with exactly its actions (the compiler checks the keys). */
export const ACTION_SPECS: RemoteSpecs & LocalSpecs = {
  follow_request: {
    accept: { title: 'Accept', foreground: false },
    decline: { title: 'Decline', foreground: false, destructive: true },
  },
  request_accepted: {
    view_profile: { title: 'View profile', foreground: true },
  },
  comment: {
    reply: { title: 'Reply', foreground: false, input: { placeholder: 'Reply…', submit: 'Send' } },
    // Comments have no kudos of their own yet (only posts do): this opens the comment.
    kudos_comment: { title: 'Give kudos to comment', foreground: true },
  },
  party_invite: {
    join: { title: 'Join', foreground: true },
    not_now: { title: 'Not now', foreground: false },
  },
  party_live: {
    join: { title: 'Join now', foreground: true },
  },
  friend_training: {
    join: { title: 'Join party', foreground: true },
    mute_today: { title: 'Mute for today', foreground: false, destructive: true },
  },
  new_follower: {
    follow_back: { title: 'Follow back', foreground: false },
  },
  [LOCAL_CATEGORIES.workoutReminder]: {
    [LOCAL_ACTIONS.start]: { title: 'Start workout', foreground: true },
    [LOCAL_ACTIONS.snooze]: { title: 'Remind me in 1 hour', foreground: false },
  },
  [LOCAL_CATEGORIES.restOver]: {
    [LOCAL_ACTIONS.startSet]: { title: 'Start set', foreground: true },
    [LOCAL_ACTIONS.add30]: { title: '+30 s rest', foreground: false },
  },
};

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

export type ResponseLike = {
  actionIdentifier: string;
  userText?: string | null;
  categoryIdentifier?: string | null;
  data: Record<string, unknown> | null | undefined;
};

/**
 * The intent for a notification response. `toPath` maps a remote `data.url` to an in-app path
 * (pushUrlToPath); local notifications carry `data.path` (localPathOf).
 */
export function resolveResponse(response: ResponseLike, toPath: (url: unknown) => string | null): Intent {
  const data = response.data ?? {};
  const path = toPath(data.url) ?? localPathOf(data.path);
  const action = response.actionIdentifier;
  const open = (target: string | null): Intent => (target ? { type: 'open', path: target } : { type: 'none' });
  if (action === DEFAULT_ACTION) return open(path);

  const userPath = (uid: string) => `/user/${encodeURIComponent(uid)}`;

  switch (action) {
    case 'accept': {
      const uid = str(data.followerUid);
      return uid ? { type: 'acceptFollow', uid, path: '/friends?tab=requests' } : open(path);
    }
    case 'decline': {
      const uid = str(data.followerUid);
      return uid ? { type: 'declineFollow', uid } : open(path);
    }
    case 'view_profile': {
      const uid = str(data.uid);
      return open(uid ? userPath(uid) : path);
    }
    case 'follow_back': {
      const uid = str(data.uid) ?? str(data.followerUid);
      return uid ? { type: 'followBack', uid, path: userPath(uid) } : open(path);
    }
    case 'reply': {
      const postId = str(data.postId);
      const text = str(response.userText);
      if (!postId) return open(path);
      const commentPath = path ?? `/post/${encodeURIComponent(postId)}`;
      // No text (Android, or an empty reply): open the post to reply there.
      return text ? { type: 'reply', postId, text, path: commentPath } : open(commentPath);
    }
    case 'kudos_comment':
      return open(path);
    case 'join': {
      const partyId = str(data.partyId);
      if (partyId) return open(`/workout?party=${encodeURIComponent(partyId)}`);
      // A friend training without a party: their profile.
      const friend = str(data.friendUid);
      return open(friend ? userPath(friend) : path);
    }
    case 'not_now':
      return { type: 'none' };
    case 'mute_today': {
      const uid = str(data.friendUid);
      return uid ? { type: 'muteFriend', uid } : { type: 'none' };
    }
    case LOCAL_ACTIONS.start: {
      const routineId = str(data.routineId);
      return open(routineId ? `/workout?start=${encodeURIComponent(routineId)}` : '/workout');
    }
    case LOCAL_ACTIONS.snooze:
      // A snoozed reminder snoozes once: pressing it again just opens the workout.
      return data.snoozed === 1 ? open('/workout') : { type: 'snooze' };
    case LOCAL_ACTIONS.startSet:
      return { type: 'restStartSet' };
    case LOCAL_ACTIONS.add30:
      return { type: 'restAdd30' };
    default:
      return open(path);
  }
}

/** The placeholder for a comment's reply field ("Reply to Diego…"). */
export function replyPlaceholder(name: string | null | undefined): string {
  const clean = name?.trim();
  return clean ? `Reply to ${clean}…` : 'Reply…';
}
