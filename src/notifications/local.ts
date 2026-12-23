// expo-notifications, for everything Upward schedules on the device: categories (action
// buttons), the foreground handler that swaps iOS banners for the in-app card, and scheduling
// or cancelling local notifications by identifier prefix.

import { AppState, Platform } from 'react-native';

import { PUSH_CATEGORIES, pushUrlToPath } from '../backend/push';
import { ACTION_SPECS } from './actions';
import { bannerFor, kindOf } from './foreground';
import type { LocalNote } from './ids';
import { isFriendMuted } from './mutes';
import { pushBanner } from './store';

// Loaded on demand: importing expo-notifications in Expo Go logs a warning.
export const loadNotifications = () => import('expo-notifications');
type NotificationsModule = typeof import('expo-notifications');

const CHANNELS = {
  reminders: 'upward-reminders',
  rest: 'upward-rest',
} as const;

let setUp: Promise<void> | null = null;

/** Registers every category and Android channel once per launch. Safe to call often. */
export function setUpNotifications(): Promise<void> {
  setUp ??= (async () => {
    if (Platform.OS === 'web') return;
    const Notifications = await loadNotifications();
    installForegroundHandler(Notifications);
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNELS.reminders, {
        name: 'Workouts and progress',
        importance: Notifications.AndroidImportance.DEFAULT,
      }).catch(() => {});
      await Notifications.setNotificationChannelAsync(CHANNELS.rest, {
        name: 'Rest timer',
        importance: Notifications.AndroidImportance.HIGH,
      }).catch(() => {});
    }
    const remote = new Set<string>(Object.keys(PUSH_CATEGORIES));
    await Promise.all(
      Object.entries(ACTION_SPECS).map(([categoryId, actions]) => {
        // Remote categories register only the actions the push contract lists.
        const allowed = remote.has(categoryId)
          ? new Set<string>(PUSH_CATEGORIES[categoryId as keyof typeof PUSH_CATEGORIES])
          : null;
        return Notifications.setNotificationCategoryAsync(
          categoryId,
          Object.entries(actions)
            .filter(([actionId]) => !allowed || allowed.has(actionId))
            .map(([identifier, spec]) => ({
              identifier,
              buttonTitle: spec.title,
              ...(spec.input
                ? { textInput: { placeholder: spec.input.placeholder, submitButtonTitle: spec.input.submit } }
                : {}),
              options: {
                opensAppToForeground: spec.foreground,
                isDestructive: spec.destructive === true,
                isAuthenticationRequired: false,
              },
            })),
        ).catch((error) => console.warn(`Could not register notification category ${categoryId}`, error));
      }),
    );
  })().catch((error) => {
    setUp = null;
    console.warn('Could not set up notifications', error);
  });
  return setUp;
}

/**
 * While the app is open, the system banner is replaced by the in-app card (the notification
 * still lands in Notification Center). In the background, the system shows it as usual.
 */
function installForegroundHandler(Notifications: NotificationsModule) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const { content, identifier } = notification.request;
      const data = (content.data ?? {}) as Record<string, unknown>;
      const muted = kindOf(data) === 'friendTraining' && isFriendMuted(data.friendUid);
      if (muted) return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
      if (AppState.currentState === 'active') {
        const banner = bannerFor({ id: identifier, title: content.title, body: content.body, data }, pushUrlToPath);
        if (banner) {
          pushBanner(banner);
          return { shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false };
        }
      }
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false };
    },
  });
}

/** Re-installs the handler (onboarding's preview flow calls this; it used to set its own). */
export async function installHandler() {
  if (Platform.OS === 'web') return;
  installForegroundHandler(await loadNotifications());
}

function contentOf(note: LocalNote) {
  return {
    title: note.title,
    body: note.body,
    data: { kind: note.kind, path: note.path, actionLabel: note.actionLabel ?? null, ...(note.extra ?? {}) },
    ...(note.categoryId ? { categoryIdentifier: note.categoryId } : {}),
    threadIdentifier: note.threadId,
    interruptionLevel: note.level,
    sound: note.level === 'passive' ? false : ('default' as const),
  };
}

/** Schedules `note` (replacing one with the same id). Past or null times show right away. */
export async function scheduleNote(note: LocalNote): Promise<void> {
  if (Platform.OS === 'web') return;
  await setUpNotifications();
  const Notifications = await loadNotifications();
  const channelId = Platform.OS === 'android' ? (note.kind === 'restOver' ? CHANNELS.rest : CHANNELS.reminders) : undefined;
  const immediate = note.fireAt === null || note.fireAt <= Date.now() + 1000;
  await Notifications.scheduleNotificationAsync({
    identifier: note.id,
    content: contentOf(note),
    trigger: immediate
      ? channelId
        ? { channelId }
        : null
      : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: note.fireAt!, channelId },
  });
}

export async function scheduledIds(prefix: string): Promise<string[]> {
  if (Platform.OS === 'web') return [];
  const Notifications = await loadNotifications();
  const all = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  return all.map((request) => request.identifier).filter((id) => id.startsWith(prefix));
}

export async function cancelIds(ids: readonly string[]) {
  if (Platform.OS === 'web' || ids.length === 0) return;
  const Notifications = await loadNotifications();
  await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
}

/** Cancels every scheduled notification whose identifier starts with `prefix`. */
export async function cancelPrefix(prefix: string) {
  await cancelIds(await scheduledIds(prefix));
}

/**
 * Replaces everything scheduled under `prefix` with `notes`: cancels what's no longer wanted
 * and (re)schedules the rest, so a recompute never leaves stale occurrences behind.
 */
export async function replacePrefix(prefix: string, notes: readonly LocalNote[]) {
  const existing = await scheduledIds(prefix);
  const keep = new Set(notes.map((note) => note.id));
  await cancelIds(existing.filter((id) => !keep.has(id)));
  for (const note of notes) {
    await scheduleNote(note).catch((error) => console.warn(`Could not schedule ${note.id}`, error));
  }
}

/** Takes a delivered notification out of Notification Center. */
export async function dismissPresented(identifier: string) {
  if (Platform.OS === 'web') return;
  const Notifications = await loadNotifications();
  await Notifications.dismissNotificationAsync(identifier).catch(() => {});
}
