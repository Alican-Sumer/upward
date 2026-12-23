import { Platform } from 'react-native';

import type { Weekday } from '../../shared/contracts';
import { LOCAL_IDS } from '../notifications/ids';
import { cancelIds, installHandler, replacePrefix, setUpNotifications } from '../notifications/local';
import { planWorkoutReminders } from '../notifications/reminder';

// The workout reminder is scheduled per date (src/notifications/reminder.ts explains why), as
// `workout-reminder-YYYY-MM-DD`. Older builds scheduled repeating previews as workout-preview
// (daily) or workout-preview-<Weekday> (weekly); those are cleared whenever reminders change.
const LEGACY_PREVIEW_ID = 'workout-preview';
const isLegacyPreview = (identifier: string) =>
  identifier === LEGACY_PREVIEW_ID || identifier.startsWith(`${LEGACY_PREVIEW_ID}-`);
const isReminder = (identifier: string) => identifier.startsWith(LOCAL_IDS.reminder) || isLegacyPreview(identifier);
const CHANNEL_ID = 'workout-previews';

// Loaded on demand: in Expo Go the module logs a warning as soon as it's imported, and the
// start flow's route is loaded on every launch.
const load = () => import('expo-notifications');

/**
 * Sets up notifications for the open app: the action categories, and the handler that shows
 * Upward's in-app banner instead of the system one while the app is on screen.
 */
export async function showNotificationsInForeground() {
  await installHandler();
  await setUpNotifications();
}

/** Cancels the repeating previews older builds scheduled. */
async function cancelLegacyPreviews(Notifications: typeof import('expo-notifications')) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await cancelIds(scheduled.map((request) => request.identifier).filter(isLegacyPreview));
}

/**
 * Asks for notification permission and, if granted, schedules the workout reminder at
 * `hour:minute` on each of `days` (their training days), or every day when they have none.
 * Returns whether reminders are on. The copy starts generic; once the app has the workout
 * history, LocalNotificationsSync reschedules them naming the routine up next and skipping
 * days already trained.
 */
export async function enableWorkoutPreviews(hour: number, minute: number, days?: readonly Weekday[]) {
  const Notifications = await load();
  const { AndroidImportance, IosAuthorizationStatus } = Notifications;
  // Android 13+ only shows the permission prompt once a channel exists.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Workout previews',
      importance: AndroidImportance.DEFAULT,
    });
  }

  const permission = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: false, allowSound: true },
  });
  const granted =
    permission.granted ||
    permission.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  if (!granted) return false;

  await showNotificationsInForeground();
  await cancelLegacyPreviews(Notifications);
  await replacePrefix(
    LOCAL_IDS.reminder,
    planWorkoutReminders({
      now: new Date(),
      hour,
      minute,
      trainingDays: days ?? [],
      workoutDays: new Set(),
      upNext: null,
    }),
  );
  return true;
}

/** Cancels the workout reminders (and a snoozed one), if any are scheduled. */
export async function disableWorkoutPreviews() {
  const Notifications = await load();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await cancelIds([
    ...scheduled.map((request) => request.identifier).filter(isReminder),
    LOCAL_IDS.reminderSnooze,
  ]);
}

/**
 * The time of the scheduled reminder, or null when none is scheduled. Current reminders carry
 * it in their data; legacy previews in their trigger, whose shape differs by platform.
 */
export async function getScheduledWorkoutPreview(): Promise<{ hour: number; minute: number } | null> {
  const Notifications = await load();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const preview = scheduled.find((request) => isReminder(request.identifier));
  if (!preview) return null;
  const data = (preview.content.data ?? {}) as Record<string, unknown>;
  if (typeof data.hour === 'number' && typeof data.minute === 'number') {
    return { hour: data.hour, minute: data.minute };
  }
  const trigger = (preview.trigger ?? {}) as Record<string, unknown>;
  const parts = (trigger.dateComponents ?? trigger) as Record<string, unknown>;
  const hour = typeof parts.hour === 'number' ? parts.hour : 7;
  const minute = typeof parts.minute === 'number' ? parts.minute : 0;
  return { hour, minute };
}
