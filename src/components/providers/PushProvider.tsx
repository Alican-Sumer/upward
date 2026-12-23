import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Href, router, usePathname } from 'expo-router';
import type { NotificationResponse } from 'expo-notifications';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { SPARK_PREVIEW } from '../../backend/firebase';
import { scheduleFrom } from '../../backend/trainingPlan';
import type { Weekday } from '../../../shared/contracts';
import {
  DEFAULT_PUSH_PREFS,
  getPushPermission,
  openNotificationSettings,
  registerPushToken,
  requestPushPermission,
  savePushPrefs,
  subscribePushPrefs,
  type PushPermission,
  type PushPrefs,
  type PushType,
} from '../../backend/push';
import {
  disableWorkoutPreviews,
  enableWorkoutPreviews,
  getScheduledWorkoutPreview,
  showNotificationsInForeground,
} from '../../onboarding/notifications';
import { LocalNotificationsSync } from '../../notifications/LocalNotificationsSync';
import { handleResponse as handleNotificationResponse } from '../../notifications/runActions';
import { subscribeOpen } from '../../notifications/store';
import { useAuth } from './AuthProvider';

/** The daily workout preview: a local notification on this device, so its setting is local too. */
export type WorkoutReminder = { enabled: boolean; hour: number; minute: number };

const REMINDER_KEY = 'upward:workoutReminder';
const DEFAULT_REMINDER: WorkoutReminder = { enabled: false, hour: 7, minute: 0 };
// Screens a notification tap shouldn't land on top of; it waits until the app is past them.
const NOT_YET = new Set(['/', '/start', '/paywall']);

type PushContextValue = {
  /** Undefined until first read. */
  permission: PushPermission | undefined;
  /** The account's preferences; undefined while loading or signed out. */
  prefs: PushPrefs | undefined;
  reminder: WorkoutReminder | undefined;
  /** Notifications are allowed by the OS and switched on in Settings. */
  active: boolean;
  busy: boolean;
  error: string | null;
  /** The master switch. Turning it on is the only place the OS permission prompt appears. */
  setEnabled: (enabled: boolean) => Promise<void>;
  setPref: (type: PushType, enabled: boolean) => Promise<void>;
  setReminderEnabled: (enabled: boolean) => Promise<void>;
  setReminderTime: (hour: number, minute: number) => Promise<void>;
  openSystemSettings: () => void;
};

const PushContext = createContext<PushContextValue | null>(null);

const SAVE_ERROR = 'That didn’t save. Check your connection and try again.';

async function loadReminder(): Promise<WorkoutReminder> {
  try {
    const raw = await AsyncStorage.getItem(REMINDER_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<WorkoutReminder>;
      return {
        enabled: stored.enabled === true,
        hour: typeof stored.hour === 'number' ? stored.hour : DEFAULT_REMINDER.hour,
        minute: typeof stored.minute === 'number' ? stored.minute : DEFAULT_REMINDER.minute,
      };
    }
    // First run since this setting existed: pick up the preview onboarding scheduled.
    const scheduled = await getScheduledWorkoutPreview().catch(() => null);
    return scheduled ? { enabled: true, ...scheduled } : DEFAULT_REMINDER;
  } catch {
    return DEFAULT_REMINDER;
  }
}

function saveReminder(reminder: WorkoutReminder) {
  return AsyncStorage.setItem(REMINDER_KEY, JSON.stringify(reminder)).catch(() => {});
}

/**
 * Push notifications for the signed-in account: registers this device's token (only once the
 * OS allows notifications; it never prompts on launch), keeps the alert preferences live for
 * Settings, shows banners in the foreground, and opens the screen a tapped notification
 * points to.
 */
export function PushProvider({ children }: { children: ReactNode }) {
  const { user, profile, hasAccess } = useAuth();
  const uid = user?.uid ?? null;
  const onboarded = !SPARK_PREVIEW && !!uid && profile?.onboarding?.status === 'complete';
  const pathname = usePathname();

  const [permission, setPermission] = useState<PushPermission | undefined>();
  // Kept with the account they belong to, so a sign-in never shows the last account's.
  const [prefsState, setPrefsState] = useState<{ uid: string; prefs: PushPrefs } | null>(null);
  const prefs = uid && onboarded && prefsState?.uid === uid ? prefsState.prefs : undefined;
  const setPrefs = useCallback(
    (next: PushPrefs) => {
      if (uid) setPrefsState({ uid, prefs: next });
    },
    [uid],
  );
  const [reminder, setReminder] = useState<WorkoutReminder | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The screen a tapped notification opens; `tapCount` re-runs the navigation effect.
  const pendingPath = useRef<string | null>(null);
  const [tapCount, setTapCount] = useState(0);
  const handled = useRef(new Set<string>());
  // Reminders go out on their training days only (Profile → This week → Schedule).
  const trainingDaysKey = scheduleFrom(profile).trainingDays.join(',');
  const trainingDays = useMemo(
    () => (trainingDaysKey ? (trainingDaysKey.split(',') as Weekday[]) : []),
    [trainingDaysKey],
  );

  const refreshPermission = useCallback(async () => {
    const next = await getPushPermission();
    setPermission(next);
    return next;
  }, []);

  // Foreground banners, taps, and the tap that launched the app.
  useEffect(() => {
    let active = true;
    let subscription: { remove: () => void } | undefined;
    // A tap opens its screen; an action button runs (src/notifications/runActions.ts), and any
    // screen it needs comes back through subscribeOpen below.
    const handle = (response: NotificationResponse, Notifications: typeof import('expo-notifications')) => {
      const id = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      void handleNotificationResponse(response).catch((actionError) =>
        console.warn('Could not handle the notification', actionError),
      );
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
    };
    const unsubscribeOpen = subscribeOpen((path) => {
      pendingPath.current = path;
      setTapCount((count) => count + 1);
    });
    void getPushPermission().then((next) => {
      if (active) setPermission(next);
    });
    void import('expo-notifications')
      .then(async (Notifications) => {
        if (!active) return;
        await showNotificationsInForeground();
        subscription = Notifications.addNotificationResponseReceivedListener((response) =>
          handle(response, Notifications),
        );
        const last = await Notifications.getLastNotificationResponseAsync();
        if (active && last) handle(last, Notifications);
      })
      .catch((loadError) => console.warn('Notifications are unavailable', loadError));
    // Coming back from the system Settings may have changed the permission.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPermission();
    });
    return () => {
      active = false;
      subscription?.remove();
      unsubscribeOpen();
      appState.remove();
    };
  }, [refreshPermission]);

  useEffect(() => {
    let active = true;
    void loadReminder().then((loaded) => {
      if (active) setReminder(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  // Register this device whenever notifications are allowed for a set-up account.
  useEffect(() => {
    if (!uid || !onboarded || permission !== 'granted') return;
    registerPushToken(uid).catch((registerError) =>
      console.warn('Could not register for push notifications', registerError),
    );
  }, [onboarded, permission, uid]);

  useEffect(() => {
    if (!uid || !onboarded) return;
    return subscribePushPrefs(
      uid,
      (next) => setPrefsState({ uid, prefs: next }),
      (prefsError) => {
        console.warn('Could not load notification preferences', prefsError);
        setPrefsState((current) => (current?.uid === uid ? current : { uid, prefs: DEFAULT_PUSH_PREFS }));
      },
    );
  }, [onboarded, uid]);

  // Open a tapped notification's screen once the app is past start-up and the paywall.
  useEffect(() => {
    const path = pendingPath.current;
    if (!path || !onboarded || !hasAccess || NOT_YET.has(pathname)) return;
    pendingPath.current = null;
    if (path.startsWith('/workout')) router.navigate(path as Href);
    else router.push(path as Href);
  }, [hasAccess, onboarded, pathname, tapCount]);

  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (taskError) {
      console.warn('Could not change notification settings', taskError);
      setError(SAVE_ERROR);
    } finally {
      setBusy(false);
    }
  }, []);

  const setEnabled = useCallback(
    (enabled: boolean) =>
      run(async () => {
        if (!uid) return;
        const current = prefs ?? DEFAULT_PUSH_PREFS;
        if (!enabled) {
          await savePushPrefs(uid, { ...current, enabled: false });
          await disableWorkoutPreviews().catch(() => {});
          return;
        }
        let allowed = permission ?? (await refreshPermission());
        if (allowed === 'undetermined') {
          allowed = await requestPushPermission();
          setPermission(allowed);
        }
        if (allowed !== 'granted') return;
        await savePushPrefs(uid, { ...current, enabled: true });
        await registerPushToken(uid).catch((registerError) =>
          console.warn('Could not register for push notifications', registerError),
        );
        if (reminder?.enabled) await enableWorkoutPreviews(reminder.hour, reminder.minute, trainingDays);
      }),
    [permission, prefs, refreshPermission, reminder, run, trainingDays, uid],
  );

  const setPref = useCallback(
    (type: PushType, enabled: boolean) =>
      run(async () => {
        if (!uid) return;
        const next = { ...(prefs ?? DEFAULT_PUSH_PREFS), [type]: enabled };
        setPrefs(next);
        await savePushPrefs(uid, next);
      }),
    [prefs, run, setPrefs, uid],
  );

  const setReminderEnabled = useCallback(
    (enabled: boolean) =>
      run(async () => {
        const current = reminder ?? DEFAULT_REMINDER;
        if (!enabled) {
          await disableWorkoutPreviews();
          const next = { ...current, enabled: false };
          setReminder(next);
          await saveReminder(next);
          return;
        }
        // Permission is already granted here (the switch only shows when it is), so no prompt.
        const scheduled = await enableWorkoutPreviews(current.hour, current.minute, trainingDays);
        const next = { ...current, enabled: scheduled };
        setReminder(next);
        await saveReminder(next);
        if (!scheduled) void refreshPermission();
      }),
    [refreshPermission, reminder, run, trainingDays],
  );

  const setReminderTime = useCallback(
    async (hour: number, minute: number) => {
      const next = { ...(reminder ?? DEFAULT_REMINDER), hour, minute };
      setReminder(next);
      await saveReminder(next);
      if (next.enabled && permission === 'granted' && prefs?.enabled !== false) {
        await enableWorkoutPreviews(hour, minute, trainingDays).catch((scheduleError) =>
          console.warn('Could not reschedule the workout preview', scheduleError),
        );
      }
    },
    [permission, prefs, reminder, trainingDays],
  );

  // A schedule edit moves the reminders to the new days: LocalNotificationsSync reschedules
  // every local notification when the training days, goal, switches or reminder change.

  const openSystemSettings = useCallback(() => {
    openNotificationSettings().catch((openError) => console.warn('Could not open Settings', openError));
  }, []);

  const value = useMemo<PushContextValue>(
    () => ({
      permission,
      prefs,
      reminder,
      active: permission === 'granted' && prefs?.enabled === true,
      busy,
      error,
      setEnabled,
      setPref,
      setReminderEnabled,
      setReminderTime,
      openSystemSettings,
    }),
    [busy, error, openSystemSettings, permission, prefs, reminder, setEnabled, setPref, setReminderEnabled, setReminderTime],
  );

  return (
    <PushContext.Provider value={value}>
      {children}
      <LocalNotificationsSync
        uid={uid}
        onboarded={onboarded}
        granted={permission === 'granted'}
        prefs={prefs}
        reminder={reminder}
      />
    </PushContext.Provider>
  );
}

export function usePush() {
  const context = useContext(PushContext);
  if (!context) throw new Error('usePush must be used within PushProvider');
  return context;
}
