// Push notifications: this device's Expo push token and the account's alert preferences, both
// in `pushSettings/{uid}` (owner-only, see firestore.rules). Cloud Functions read it to send
// (functions/src/notifications.ts).

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Linking, Platform } from 'react-native';

import { getFirebaseServices } from './firebase';

/** The kinds of push the server sends, each with its own switch in Settings. */
export const PUSH_TYPES = [
  'followRequests',
  'newFollowers',
  'comments',
  'kudos',
  'partyInvites',
  'partyUpdates',
] as const;
export type PushType = (typeof PUSH_TYPES)[number];

export type PushPrefs = Record<PushType, boolean> & {
  /** The master switch. Off stops every push for the account. */
  enabled: boolean;
};

/** Everything's on until the user turns it off. */
export const DEFAULT_PUSH_PREFS: PushPrefs = {
  enabled: true,
  followRequests: true,
  newFollowers: true,
  comments: true,
  kudos: true,
  partyInvites: true,
  partyUpdates: true,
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

function readPrefs(value: unknown): PushPrefs {
  const prefs = { ...DEFAULT_PUSH_PREFS };
  if (value && typeof value === 'object') {
    for (const key of Object.keys(prefs) as (keyof PushPrefs)[]) {
      const stored = (value as Record<string, unknown>)[key];
      if (typeof stored === 'boolean') prefs[key] = stored;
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
  await setDoc(settingsRef(uid), { prefs: { ...prefs }, updatedAt: serverTimestamp() }, { merge: true });
}

// --- Deep links ---------------------------------------------------------------------------

const ALLOWED_PATHS = [
  /^\/friends$/,
  /^\/workout(\?party=[^&#\s/]+)?$/,
  /^\/user\/[^/?#\s]+$/,
  /^\/post\/[^/?#\s]+$/,
];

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
