// Push notifications: this device's Expo push token and the account's alert preferences, both
// in `pushSettings/{uid}` (owner-only, see firestore.rules). Cloud Functions read it to send
// (functions/src/notifications.ts).

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Linking, Platform } from 'react-native';

import { getFirebaseServices } from './firebase';

/**
 * Every notification switch in Settings → Notifications, in display order. Each key is a boolean
 * in `pushSettings/{uid}.prefs`; a missing key means its default (DEFAULT_PUSH_PREFS).
 *
 * Sent by the server (functions/src/notifications.ts and xp.ts): followRequests, newFollowers,
 * comments, kudos, partyInvites, friendTraining, achievements (level ups only).
 * Scheduled on the device (local notifications): restTimer, achievements (PRs, badges),
 * weeklyGoal, weeklyRecap, coaching.
 */
export const PUSH_TYPES = [
  /** Follow requests, and "request accepted" when yours is accepted. */
  'followRequests',
  /** Someone followed your public account (grouped within an hour). */
  'newFollowers',
  'comments',
  /** Grouped per post. */
  'kudos',
  /** Party Queue invites AND a party you joined going live. */
  'partyInvites',
  /** A mutual follow started training (max 2 a day). Off by default. */
  'friendTraining',
  /** Rest timer over while the phone is locked (local). */
  'restTimer',
  /** PRs, badges (local) and level ups (server). */
  'achievements',
  /** Week at risk / week done (local). */
  'weeklyGoal',
  /** Sunday recap (local). Off by default. */
  'weeklyRecap',
  /** Progression coaching (local). */
  'coaching',
] as const;
export type PushType = (typeof PUSH_TYPES)[number];

/** The switches the server reads before sending. The rest only gate local notifications. */
export const SERVER_PUSH_TYPES = [
  'followRequests',
  'newFollowers',
  'comments',
  'kudos',
  'partyInvites',
  'friendTraining',
  'achievements',
] as const satisfies readonly PushType[];

/** Social types: never delivered while you're mid-workout (your own party is the exception). */
export const SOCIAL_PUSH_TYPES = [
  'followRequests',
  'newFollowers',
  'comments',
  'kudos',
  'friendTraining',
] as const satisfies readonly PushType[];

export type PushPrefs = Record<PushType, boolean> & {
  /** The master switch. Off stops every push for the account. */
  enabled: boolean;
};

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  enabled: true,
  followRequests: true,
  newFollowers: true,
  comments: true,
  kudos: true,
  partyInvites: true,
  friendTraining: false,
  restTimer: true,
  achievements: true,
  weeklyGoal: true,
  weeklyRecap: false,
  coaching: true,
};

/** Settings copy for each switch (from the Notifications design board). */
export const PUSH_LABELS: Record<PushType | 'enabled', { label: string; detail: string }> = {
  enabled: { label: 'Push notifications', detail: 'Master switch for Upward' },
  followRequests: { label: 'Follow requests', detail: 'And accepted requests' },
  newFollowers: { label: 'New followers', detail: 'Grouped within an hour' },
  comments: { label: 'Comments', detail: 'With inline reply' },
  kudos: { label: 'Kudos', detail: 'Grouped per post' },
  partyInvites: { label: 'Party invites and starts', detail: 'Time Sensitive when live' },
  friendTraining: { label: 'Friends training now', detail: 'Mutual follows, max 2 a day' },
  restTimer: { label: 'Rest timer', detail: 'When no Live Activity shows' },
  achievements: { label: 'PRs, badges and levels', detail: 'After a workout' },
  weeklyGoal: { label: 'Streak and weekly goal', detail: 'At most once a week' },
  weeklyRecap: { label: 'Weekly recap', detail: 'Sunday evening, if you trained' },
  coaching: { label: 'Coaching', detail: 'When it is time to add weight or reps' },
};

/**
 * Notification categories (iOS) the client registers with expo-notifications
 * (`setNotificationCategoryAsync`), and the server sets as `categoryId`. Action ids are exact.
 */
export const PUSH_CATEGORIES = {
  follow_request: ['accept', 'decline'],
  request_accepted: ['view_profile'],
  /** `reply` is a text-input action. */
  comment: ['reply', 'kudos_comment'],
  party_invite: ['join', 'not_now'],
  party_live: ['join'],
  friend_training: ['join', 'mute_today'],
  new_follower: ['follow_back'],
} as const;
export type PushCategoryId = keyof typeof PUSH_CATEGORIES;
export type PushActionId = (typeof PUSH_CATEGORIES)[PushCategoryId][number];

/** What the server sends as `data.type` (one per notification kind, not per switch). */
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

/**
 * The `data` every server push carries: `url` (an upward:// link, see pushUrlToPath), `kind`,
 * `type` (the switch that allowed it) and the ids its actions need:
 * - followRequest: followId, followerUid · followAccepted: followId, uid (who accepted)
 * - newFollower: followId, followerUid, uid (= followerUid, for follow-back), count. When
 *   count > 1 it's the grouped one: no category, url is your Followers list
 * - comment: postId, commentId, authorUid · kudos: postId, count (count > 1: grouped)
 * - partyInvite / partyLive: partyId, leaderUid
 * - friendTraining: friendUid, partyId (only when they lead a party)
 * - levelUp: level, workoutId
 */
export type PushData = {
  url: string;
  kind: PushKind;
  type: PushType;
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

/** What the OS lets the app do. `unavailable`: web, or the module couldn't load. */
export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

const MAX_TOKENS = 10;
const TOKEN_KEY = 'upward:pushToken';
const PUSH_CHANNEL_ID = 'default';
const UNREGISTER_TIMEOUT_MS = 4_000;

const db = () => getFirebaseServices().db;
const settingsRef = (uid: string) => doc(db(), 'pushSettings', uid);

// Loaded on demand, like src/onboarding/notifications.ts: importing it in Expo Go logs a
// warning, and this file is loaded on every launch.
const load = () => import('expo-notifications');

/** Stored prefs with defaults filled in. Exported for tests. */
export function readPrefs(value: unknown): PushPrefs {
  const prefs = { ...DEFAULT_PUSH_PREFS };
  if (value && typeof value === 'object') {
    const stored = value as Record<string, unknown>;
    for (const key of Object.keys(prefs) as (keyof PushPrefs)[]) {
      if (typeof stored[key] === 'boolean') prefs[key] = stored[key];
    }
  }
  return prefs;
}

// --- Permission ---------------------------------------------------------------------------

function toPermission(status: {
  granted: boolean;
  canAskAgain?: boolean;
  status?: string;
  ios?: { status?: number };
}, provisional: number): PushPermission {
  if (status.granted || status.ios?.status === provisional) return 'granted';
  if (status.status === 'denied' || status.canAskAgain === false) return 'denied';
  return 'undetermined';
}

/** The current permission, without ever prompting. */
export async function getPushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const Notifications = await load();
    return toPermission(
      await Notifications.getPermissionsAsync(),
      Notifications.IosAuthorizationStatus.PROVISIONAL,
    );
  } catch (error) {
    console.warn('Could not read notification permission', error);
    return 'unavailable';
  }
}

/** Shows the OS prompt (only if it hasn't been answered). Call only from a user action. */
export async function requestPushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unavailable';
  const Notifications = await load();
  // Android 13+ only shows the permission prompt once a channel exists.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
      name: 'Friends and parties',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  return toPermission(
    await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: false, allowSound: true },
    }),
    Notifications.IosAuthorizationStatus.PROVISIONAL,
  );
}

/** The app's page in the system Settings, where a denied permission can be turned back on. */
export function openNotificationSettings() {
  return Linking.openSettings();
}

// --- Device token -------------------------------------------------------------------------

function easProjectId(): string | null {
  const fromExtra = (Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined)?.eas?.projectId;
  const id = Constants.easConfig?.projectId ?? fromExtra;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/**
 * Adds this device's Expo push token to the account, if notifications are allowed. Never
 * prompts. Returns the token, or null when there isn't one (no permission, no EAS project id,
 * offline). Safe to call on every launch.
 */
export async function registerPushToken(uid: string): Promise<string | null> {
  if ((await getPushPermission()) !== 'granted') return null;
  const projectId = easProjectId();
  if (!projectId) {
    console.warn(
      'Push notifications: no EAS project id (set UPWARD_EAS_PROJECT_ID), so this device is not registered for push.',
    );
    return null;
  }
  const Notifications = await load();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
      name: 'Friends and parties',
      importance: Notifications.AndroidImportance.DEFAULT,
    }).catch(() => {});
  }
  let token: string;
  try {
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (error) {
    console.warn('Could not get an Expo push token', error);
    return null;
  }
  if (getFirebaseServices().auth.currentUser?.uid !== uid) return null;

  const snapshot = await getDoc(settingsRef(uid)).catch(() => null);
  const stored = snapshot?.data()?.tokens;
  const existing = Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : [];
  if (existing.includes(token)) {
    await AsyncStorage.setItem(TOKEN_KEY, JSON.stringify({ uid, token })).catch(() => {});
    return token;
  }
  // Newest last; the oldest devices drop off past the limit.
  const tokens = [...existing, token].slice(-MAX_TOKENS);
  await setDoc(settingsRef(uid), { tokens, updatedAt: serverTimestamp() }, { merge: true });
  await AsyncStorage.setItem(TOKEN_KEY, JSON.stringify({ uid, token })).catch(() => {});
  return token;
}

/**
 * Takes this device's token off the signed-in account, so it stops getting that account's
 * alerts. Call it BEFORE signing out (afterwards the account's settings can't be written).
 * Never throws, and gives up after a few seconds offline so sign-out isn't held up. If it
 * can't reach the server, the token moves to whoever signs in next on this device anyway.
 */
export async function unregisterPush(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(TOKEN_KEY);
    const saved = raw ? (JSON.parse(raw) as { uid?: string; token?: string }) : null;
    await AsyncStorage.removeItem(TOKEN_KEY);
    const uid = getFirebaseServices().auth.currentUser?.uid;
    if (!saved?.token || !uid || saved.uid !== uid) return;
    const token = saved.token;
    const remove = (async () => {
      const snapshot = await getDoc(settingsRef(uid));
      const stored = snapshot.data()?.tokens;
      if (!Array.isArray(stored) || !stored.includes(token)) return;
      await setDoc(
        settingsRef(uid),
        { tokens: stored.filter((value) => value !== token), updatedAt: serverTimestamp() },
        { merge: true },
      );
    })();
    await Promise.race([
      remove,
      new Promise((resolve) => setTimeout(resolve, UNREGISTER_TIMEOUT_MS)),
    ]);
  } catch (error) {
    console.warn('Could not unregister this device from push notifications', error);
  }
}

// --- Preferences --------------------------------------------------------------------------

/** The account's alert preferences, kept live (defaults until any are saved). */
export function subscribePushPrefs(
  uid: string,
  onChange: (prefs: PushPrefs) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(settingsRef(uid), (snapshot) => onChange(readPrefs(snapshot.data()?.prefs)), onError);
}

export async function savePushPrefs(uid: string, prefs: PushPrefs) {
  // `partyUpdates` was the old "party starting" switch; the server still honours a stored
  // false for party-live pushes, so it's kept in step with partyInvites (which now covers both).
  await setDoc(
    settingsRef(uid),
    { prefs: { ...prefs, partyUpdates: prefs.partyInvites }, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

/**
 * "Mute {friend} for today" (the friend_training `mute_today` action): no friend-training push
 * from them until `until` (epoch ms; default: the end of today in the account's timezone; the
 * server clamps it to the next 36 hours). Kept in `pushSettings/{uid}.mutedUntil`, which only
 * the server writes.
 */
export async function muteFriendToday(friendUid: string, until?: number) {
  const { functions } = getFirebaseServices();
  const response = await httpsCallable<
    { friendUid: string; until?: number },
    { friendUid: string; mutedUntil: number }
  >(functions, 'muteFriendToday')(until === undefined ? { friendUid } : { friendUid, until });
  return response.data;
}

// --- Deep links ---------------------------------------------------------------------------

const ALLOWED_PATHS = [
  /^\/friends(\?tab=requests)?$/,
  /^\/workout(\?party=[^&#\s/]+)?$/,
  /^\/user\/[^/?#\s]+$/,
  // A comment push opens the post scrolled to it; grouped kudos open its kudos list.
  /^\/post\/[^/?#\s]+(\?(comment=[^&#\s/]+|focus=kudos))?$/,
  // Level up opens the profile's level card; week done opens This week.
  /^\/profile(\?focus=(level|week))?$/,
  /^\/badges(\?badge=[^&#\s/]+)?$/,
  // Several new followers at once open your Followers list.
  /^\/follows\/[^/?#\s]+(\?tab=(followers|following))?$/,
];

/** The upward:// links the server sends (pushUrlToPath maps each to an in-app path). */
export const PUSH_URLS = {
  friends: 'upward://friends',
  user: (uid: string) => `upward://user/${encodeURIComponent(uid)}`,
  post: (postId: string) => `upward://post/${encodeURIComponent(postId)}`,
  comment: (postId: string, commentId: string) =>
    `upward://post/${encodeURIComponent(postId)}?comment=${encodeURIComponent(commentId)}`,
  followers: (uid: string) => `upward://follows/${encodeURIComponent(uid)}?tab=followers`,
  postKudos: (postId: string) => `upward://post/${encodeURIComponent(postId)}?focus=kudos`,
  party: (partyId: string) => `upward://workout?party=${encodeURIComponent(partyId)}`,
  workout: 'upward://workout',
  profileLevel: 'upward://profile?focus=level',
  profileWeek: 'upward://profile?focus=week',
  badges: (badgeId?: string) =>
    badgeId ? `upward://badges?badge=${encodeURIComponent(badgeId)}` : 'upward://badges',
} as const;

/**
 * The in-app path for a notification's `data.url` (`upward://post/abc` → `/post/abc`), or null
 * for anything unknown, so a stray payload can't send the user somewhere unexpected.
 */
export function pushUrlToPath(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const match = /^upward:\/\/\/?(.*)$/.exec(url.trim());
  if (!match) return null;
  const path = `/${match[1]}`;
  return ALLOWED_PATHS.some((pattern) => pattern.test(path)) ? path : null;
}
