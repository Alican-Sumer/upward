import { Platform } from 'react-native';

const PREVIEW_ID = 'workout-preview';
const CHANNEL_ID = 'workout-previews';

/**
 * Asks for notification permission and, if granted, schedules a daily preview of the day's
 * workout at `hour:minute`. Returns whether previews are on.
 */
export async function enableWorkoutPreviews(hour: number, minute: number) {
  // Loaded on demand: in Expo Go the module logs a warning as soon as it's imported, and the
  // start flow's route is loaded on every launch.
  const Notifications = await import('expo-notifications');
  const { AndroidImportance, IosAuthorizationStatus } = Notifications;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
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
