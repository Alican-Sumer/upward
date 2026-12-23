// Recomputes every scheduled local notification from the current data: workout reminders,
// week at risk / week done, the weekly recap and coaching. Runs whenever the workout history,
// the schedule or goal, the switches or the reminder time change, and on every app foreground
// (LocalNotificationsSync). Each kind is gated by its own switch; one switched off has its
// pending notifications cancelled here.

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Weekday } from '../../shared/contracts';
import { shouldPromptRirCalibration, weeklyVolumeBand, type ExperienceTier, type TrainingGoal } from '../../shared/progression';
import type { WeeklyGoalPlan } from '../../shared/streak';
import { EXERCISES } from '../exerciseLibrary';
import type { PastWorkout } from '../myWorkoutsData';
import { loadRecentSleepHours } from '../onboarding/health';
import {
  loadDeloadCheck,
  loadExerciseTrends,
  loadWeeklyFractionalVolume,
  recentWorkingSetsOf,
} from '../workoutHistory';
import {
  calibrationCandidate,
  EMPTY_COACHING,
  markSent,
  pickCoaching,
  rechargeCandidate,
  reconcileCoaching,
  sleepShieldOverride,
  weeklyProgressCandidate,
  welcomeBackCandidate,
  importFinishedCandidate,
  type CoachingCandidate,
  type CoachingState,
} from './coaching';
import { localDayKey } from './dates';
import { LOCAL_IDS, THREADS } from './ids';
import { cancelIds, cancelPrefix, replacePrefix, scheduleNote } from './local';
import { localAllowed } from './prefsGate';
import { planWeeklyRecap } from './recap';
import { planWorkoutReminders, upNextFor, type ReminderOverride } from './reminder';
import type { WidgetRoutineInput } from '../widgets/snapshot';
import { planWeekGoal, type WeekGoalState } from './weekGoal';

export type SyncInput = {
  uid: string;
  now: Date;
  history: PastWorkout[];
  /** Saved routines, so the reminder names the same next workout as the widgets. */
  routines?: readonly WidgetRoutineInput[];
  plan: WeeklyGoalPlan;
  trainingDays: Weekday[];
  reminder: { enabled: boolean; hour: number; minute: number };
  tier: ExperienceTier;
  goal: TrainingGoal;
  unit: 'kg' | 'lb';
};

const LEGACY_PREVIEW_PREFIX = 'workout-preview';
const WEEK_KEY = (uid: string) => `upward:notifications:week:${uid}`;
const COACHING_KEY = (uid: string) => `upward:notifications:coaching:${uid}`;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const writeJson = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});

const dayOf = (workout: PastWorkout) => workout.localDayKey ?? localDayKey(new Date(workout.startedAt));

/** Cancels everything this module schedules (signed out, notifications off). */
export async function cancelAllLocal() {
  await Promise.all([
    cancelPrefix(LOCAL_IDS.reminder),
    cancelIds([LOCAL_IDS.reminderSnooze]),
    cancelPrefix(LOCAL_IDS.weekAtRisk),
    cancelPrefix(LOCAL_IDS.recap),
    cancelPrefix(LOCAL_IDS.coaching),
    cancelIds([LOCAL_IDS.restOver]),
  ]);
}

/** Cancels the workout reminders only (the reminder switch turned off). */
export async function cancelReminders() {
  await Promise.all([cancelPrefix(LOCAL_IDS.reminder), cancelIds([LOCAL_IDS.reminderSnooze])]);
}

export async function syncLocalNotifications(input: SyncInput): Promise<void> {
  const { uid, now, history } = input;
  const workoutDays = new Set(history.map(dayOf));
  const today = localDayKey(now);
  const upNext = upNextFor(input.routines ?? [], history);

  // --- Coaching first: a sleep-shield morning replaces that day's reminder. ---------------
  const overrides: Record<string, ReminderOverride> = {};
  if (localAllowed('coaching')) {
    let state = reconcileCoaching(await readJson<CoachingState>(COACHING_KEY(uid)), now);
    const candidates = (await coachingCandidates(input, state, upNext?.name ?? null)).filter(
      (candidate): candidate is CoachingCandidate => candidate !== null,
    );
    // The sleep shield rides on the reminder, so it only counts when a reminder goes out today.
    if (input.reminder.enabled && !workoutDays.has(today)) {
      const sleep = sleepShieldOverride({
        sleepHours: await loadRecentSleepHours().catch(() => null),
        now,
        trainingDays: input.trainingDays,
      });
      const fireAt = new Date(now);
      fireAt.setHours(input.reminder.hour, input.reminder.minute, 0, 0);
      if (sleep && fireAt.getTime() > now.getTime()) {
        candidates.push({
          coaching: 'sleepShield',
          day: sleep.day,
          note: {
            id: `${LOCAL_IDS.reminder}${sleep.day}`,
            kind: 'coaching',
            title: sleep.title,
            body: sleep.body,
            path: '/workout',
            fireAt: fireAt.getTime(),
            threadId: THREADS.coaching,
            level: 'passive',
          },
        });
      }
    }
    const picked = pickCoaching(candidates, { trainingDays: input.trainingDays, sentDays: state.sentDays });
    const scheduled: CoachingState['scheduled'] = [];
    const future = [];
    for (const candidate of picked) {
      if (candidate.coaching === 'sleepShield') {
        overrides[candidate.day] = {
          title: candidate.note.title,
          body: candidate.note.body,
          level: 'passive',
          kind: 'coaching',
          threadId: THREADS.coaching,
          coaching: 'sleepShield',
        };
      } else {
        future.push(candidate.note);
      }
      const key = typeof candidate.note.extra?.key === 'string' ? candidate.note.extra.key : undefined;
      scheduled.push({ id: candidate.note.id, coaching: candidate.coaching, day: candidate.day, fireAt: candidate.note.fireAt ?? now.getTime(), key });
    }
    await replacePrefix(LOCAL_IDS.coaching, future);
    state = { ...state, scheduled };
    await writeJson(COACHING_KEY(uid), state);
  } else {
    await cancelPrefix(LOCAL_IDS.coaching);
  }

  // --- Workout reminders ---------------------------------------------------------------------
  // Repeating previews from older builds (workout-preview, workout-preview-<Weekday>).
  await cancelPrefix(LEGACY_PREVIEW_PREFIX);
  if (input.reminder.enabled) {
    await replacePrefix(
      LOCAL_IDS.reminder,
      planWorkoutReminders({
        now,
        hour: input.reminder.hour,
        minute: input.reminder.minute,
        trainingDays: input.trainingDays,
        workoutDays,
        upNext,
        overrides,
      }),
    );
    if (workoutDays.has(today)) await cancelIds([LOCAL_IDS.reminderSnooze]);
  } else {
    await cancelReminders();
  }

  // --- Streak and weekly goal ----------------------------------------------------------------
  if (localAllowed('weeklyGoal')) {
    const result = planWeekGoal({
      days: workoutDays,
      now,
      plan: input.plan,
      state: await readJson<WeekGoalState>(WEEK_KEY(uid)),
    });
    await replacePrefix(LOCAL_IDS.weekAtRisk, result.atRisk ? [result.atRisk] : []);
    if (result.done) await scheduleNote(result.done).catch(() => {});
    await writeJson(WEEK_KEY(uid), result.state);
  } else {
    await cancelPrefix(LOCAL_IDS.weekAtRisk);
  }

  // --- Weekly recap --------------------------------------------------------------------------
  if (localAllowed('weeklyRecap')) {
    const recap = planWeeklyRecap({ history, now, unit: input.unit });
    await replacePrefix(LOCAL_IDS.recap, recap ? [recap] : []);
  } else {
    await cancelPrefix(LOCAL_IDS.recap);
  }
}

async function coachingCandidates(input: SyncInput, state: CoachingState, routine: string | null) {
  const { uid, now, history, trainingDays, tier, goal, unit } = input;
  const lastWorkoutDay = history.length ? history.map(dayOf).sort().at(-1)! : null;
  const [deload, trends, volume, lift] = await Promise.all([
    loadDeloadCheck(uid, unit, tier).catch(() => null),
    loadExerciseTrends(uid, unit, tier, 6).catch(() => []),
    loadWeeklyFractionalVolume(uid, 7).catch(() => null),
    calibrationLift(input, state, routine),
  ]);
  return [
    rechargeCandidate({ deload, now, trainingDays, state }),
    welcomeBackCandidate({ lastWorkoutDay, now, trainingDays, state, routine }),
    input.reminder.enabled
      ? calibrationCandidate({ lift, now, hour: input.reminder.hour, minute: input.reminder.minute, trainingDays, state })
      : null,
    weeklyProgressCandidate({ trends, volume, band: weeklyVolumeBand(tier, goal), unit, now, state }),
  ];
}

const equipmentOf = new Map(EXERCISES.map((exercise) => [exercise.name.toLowerCase(), exercise.equipment as string]));

/** The first lift in the routine up next that's due an effort calibration set. */
async function calibrationLift(input: SyncInput, state: CoachingState, routine: string | null): Promise<string | null> {
  if (!routine) return null;
  const last = input.history
    .filter((workout) => workout.routine === routine)
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!last) return null;
  for (const exercise of last.exercises) {
    if (exercise.timed) continue;
    const sessions = await recentWorkingSetsOf(exercise.name, input.uid, 8).catch(() => []);
    const sessionsWithRir = sessions.filter((session) => session.sets.some((set) => typeof set.rir === 'number')).length;
    if (
      shouldPromptRirCalibration({
        exerciseName: exercise.name,
        equipment: equipmentOf.get(exercise.name.toLowerCase()),
        lastCalibrationAt: state.lastCalibrationAt,
        nowMs: input.now.getTime(),
        sessionsWithRir,
      })
    ) {
      return exercise.name;
    }
  }
  return null;
}

/**
 * "Your history is in": call when a CSV import (importWorkoutsFromCsv) finishes. Gated by the
 * Coaching switch; shows as the in-app banner while the app is open.
 */
export async function notifyImportFinished(input: { uid: string; workouts: number; sets: number; source?: string | null }) {
  if (!localAllowed('coaching')) return;
  const now = new Date();
  const candidate = importFinishedCandidate({ ...input, now });
  if (!candidate) return;
  await scheduleNote(candidate.note);
  const state = reconcileCoaching(await readJson<CoachingState>(COACHING_KEY(input.uid)), now);
  await writeJson(COACHING_KEY(input.uid), markSent(state ?? EMPTY_COACHING, { coaching: 'importFinished', day: candidate.day, fireAt: now.getTime() }));
}
