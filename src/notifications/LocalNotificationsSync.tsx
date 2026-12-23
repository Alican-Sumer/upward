// Keeps Upward's on-device notifications in step with the app (mounted by PushProvider):
// - recomputes the scheduled ones (sync.ts) when the history, schedule, goal, switches or
//   reminder change, and on every foreground;
// - New PR: when a workout is saved (the workout data store's change feed), the biggest PR in it;
// - Badge earned: newly earned badges, folded into one, when the app isn't on screen (while it
//   is, BadgeWatcher's unlock celebrates them);
// - tells the banner queue whether a workout flow is up.

import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Weekday } from '../../shared/contracts';
import { goalPlanOf, scheduleFrom, trainingPreferencesFrom } from '../backend/trainingPlan';
import type { PushPrefs } from '../backend/push';
import { BADGES } from '../badges/definitions';
import { useWorkoutFlowActive } from '../badges/gate';
import { useBadges } from '../badges/store';
import { useAuth } from '../components/providers/AuthProvider';
import { loadWorkoutHistory, subscribeWorkoutDataChanges } from '../workoutHistory';
import { badgeNote, biggestPr, justSavedWorkouts, prNote } from './achievements';
import { scheduleNote, setUpNotifications } from './local';
import { loadMutes } from './mutes';
import { localAllowed, setNotificationGate } from './prefsGate';
import { setWorkoutActive } from './store';
import { cancelAllLocal, syncLocalNotifications } from './sync';
import { useSavedRoutines } from '../savedRoutines';

const SYNC_DELAY_MS = 1200;
const KNOWN_KEY = (uid: string) => `upward:notifications:knownWorkouts:${uid}`;

type Props = {
  uid: string | null;
  /** The account is set up (onboarding complete). */
  onboarded: boolean;
  granted: boolean;
  prefs: PushPrefs | undefined;
  reminder: { enabled: boolean; hour: number; minute: number } | undefined;
};

export function LocalNotificationsSync({ uid, onboarded, granted, prefs, reminder }: Props) {
  const { profile, workoutSyncRevision } = useAuth();
  const flowActive = useWorkoutFlowActive();
  const badges = useBadges();

  useEffect(() => {
    setWorkoutActive(flowActive);
  }, [flowActive]);

  useEffect(() => {
    setNotificationGate({ granted, prefs: prefs ?? null });
  }, [granted, prefs]);

  useEffect(() => {
    void loadMutes();
    if (granted) void setUpNotifications();
  }, [granted]);

  // Everything the schedule depends on, as stable keys.
  const schedule = scheduleFrom(profile);
  const trainingDaysKey = schedule.trainingDays.join(',');
  const planKey = JSON.stringify(goalPlanOf(profile));
  // Stored under trainingPreferences, not at the top of the account.
  const { experienceLevel: tier, goal } = trainingPreferencesFrom(profile);
  const unit: 'kg' | 'lb' = profile?.weightUnit === 'lb' ? 'lb' : 'kg';
  const prefsKey = prefs ? JSON.stringify(prefs) : '';
  const reminderKey = reminder ? `${reminder.enabled}:${reminder.hour}:${reminder.minute}` : '';
  // Saved routines, so the reminder names the same next workout as the widgets.
  const savedRoutines = useSavedRoutines();
  const routinesKey = JSON.stringify(
    savedRoutines.map((routine) => ({
      id: routine.id,
      name: routine.name,
      exercises: routine.exercises.map((exercise) => ({ name: exercise.name, sets: exercise.sets })),
    })),
  );
  const context = useMemo(
    () => ({
      trainingDays: (trainingDaysKey ? trainingDaysKey.split(',') : []) as Weekday[],
      plan: JSON.parse(planKey) as ReturnType<typeof goalPlanOf>,
      tier,
      goal,
      unit,
      routines: JSON.parse(routinesKey) as { id: string; name: string; exercises: { name: string; sets: number }[] }[],
    }),
    [goal, planKey, routinesKey, tier, trainingDaysKey, unit],
  );

  // --- Scheduled notifications ---------------------------------------------------------------
  const running = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!uid || !onboarded || !prefs || !reminder) return;
    const off = !granted || !prefs.enabled;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let active = true;
    const run = () => {
      running.current = running.current.then(async () => {
        if (!active) return;
        try {
          if (off) {
            await cancelAllLocal();
            return;
          }
          const history = await loadWorkoutHistory(uid);
          if (!active) return;
          await syncLocalNotifications({ uid, now: new Date(), history, reminder, ...context });
        } catch (error) {
          console.warn('Could not schedule notifications', error);
        }
      });
    };
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, SYNC_DELAY_MS);
    };
    soon();
    const unsubscribe = subscribeWorkoutDataChanges(soon);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') soon();
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
    // prefsKey and reminderKey stand in for prefs and reminder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, onboarded, granted, prefsKey, reminderKey, context, workoutSyncRevision]);

  // --- New PR when a workout is saved --------------------------------------------------------
  useEffect(() => {
    if (!uid || !onboarded) return;
    let active = true;
    let known: Set<string> | null = null;
    let chain = Promise.resolve();
    const check = () => {
      chain = chain.then(async () => {
        try {
          const history = await loadWorkoutHistory(uid);
          if (!active) return;
          if (!known) {
            const raw = await AsyncStorage.getItem(KNOWN_KEY(uid)).catch(() => null);
            // First run: everything already there is old news.
            known = new Set(raw ? (JSON.parse(raw) as string[]) : history.map((workout) => workout.id));
          }
          const fresh = justSavedWorkouts(history, known, Date.now());
          for (const workout of history) known.add(workout.id);
          await AsyncStorage.setItem(KNOWN_KEY(uid), JSON.stringify([...known].slice(-500))).catch(() => {});
          if (!localAllowed('achievements')) return;
          for (const workout of fresh) {
            const pr = biggestPr(workout, history);
            if (pr) await scheduleNote(prNote(workout, pr));
          }
        } catch (error) {
          console.warn('Could not check for new records', error);
        }
      });
    };
    check();
    const unsubscribe = subscribeWorkoutDataChanges(check);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [onboarded, uid]);

  // --- Badges earned while the app isn't on screen -------------------------------------------
  const unseenKey = badges.unseen.map((badge) => badge.id).join(',');
  const previousUnseen = useRef<string | null>(null);
  useEffect(() => {
    if (!badges.loaded) return;
    const previous = previousUnseen.current;
    previousUnseen.current = unseenKey;
    if (previous === null) return;
    const before = new Set(previous ? previous.split(',') : []);
    const fresh = badges.unseen.filter((badge) => !before.has(badge.id));
    if (fresh.length === 0 || AppState.currentState === 'active' || !localAllowed('achievements')) return;
    const note = badgeNote(fresh, badges.earnedCount, BADGES.length);
    if (note) void scheduleNote(note).catch(() => {});
    // badges.unseen and earnedCount change together with unseenKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [badges.loaded, unseenKey]);

  return null;
}
