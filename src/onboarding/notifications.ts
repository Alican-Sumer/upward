import { Platform } from 'react-native';

const PREVIEW_ID = 'workout-preview';
const CHANNEL_ID = 'workout-previews';
/** Where a tap on the daily preview goes. */
const PREVIEW_URL = 'upward://workout';

// Loaded on demand: in Expo Go the module logs a warning as soon as it's imported, and the
// start flow's route is loaded on every launch.
const load = () => import('expo-notifications');

/** Shows notifications as banners (and in the list) while the app is open. */
export async function showNotificationsInForeground() {
  const Notifications = await load();
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Asks for notification permission and, if granted, schedules a daily preview of the day's
 * workout at `hour:minute`. Returns whether previews are on.
 */
export async function enableWorkoutPreviews(hour: number, minute: number) {
  const Notifications = await load();
  const { AndroidImportance, IosAuthorizationStatus } = Notifications;
  await showNotificationsInForeground();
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

  await Notifications.cancelScheduledNotificationAsync(PREVIEW_ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: PREVIEW_ID,
    content: {
      title: "Today's workout is ready",
      body: 'Your personalized session is waiting. Tap to see it.',
      data: { url: PREVIEW_URL },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
    },
  });
  return true;
}

/** Cancels the daily workout preview, if one is scheduled. */
export async function disableWorkoutPreviews() {
  const Notifications = await load();
  await Notifications.cancelScheduledNotificationAsync(PREVIEW_ID).catch(() => {});
}

/**
 * The time of the scheduled daily preview, or null when none is scheduled. The trigger's
 * shape differs by platform, so both the flat and the calendar forms are read.
 */
export async function getScheduledWorkoutPreview(): Promise<{ hour: number; minute: number } | null> {
  const Notifications = await load();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const preview = scheduled.find((request) => request.identifier === PREVIEW_ID);
  if (!preview) return null;
  const trigger = (preview.trigger ?? {}) as Record<string, unknown>;
  const parts = (trigger.dateComponents ?? trigger) as Record<string, unknown>;
  const hour = typeof parts.hour === 'number' ? parts.hour : 7;
  const minute = typeof parts.minute === 'number' ? parts.minute : 0;
  return { hour, minute };
}
