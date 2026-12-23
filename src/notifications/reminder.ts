// The workout reminder ("Today: Upper A"), worked out on the device. Pure.
//
// Approach: instead of one repeating WEEKLY trigger per training day (which can't skip a single
// day), each upcoming occurrence is scheduled on its own date for the next REMINDER_HORIZON_DAYS
// days, with an identifier per date (workout-reminder-YYYY-MM-DD). The whole set is recomputed
// whenever the workout history, the schedule, the reminder time or the date changes, and on
// every app foreground. That way:
// - a workout logged today cancels today's occurrence (skipped if you already trained);
// - only training days get one (every day when none are chosen);
// - the body names the routine that's likely up next, from the workout history.
// If the app isn't opened for REMINDER_HORIZON_DAYS days, the reminders run out until it is.

import type { Weekday } from '../../shared/contracts';
import type { PastWorkout } from '../myWorkoutsData';
import { nextRoutine, type WidgetRoutineInput } from '../widgets/snapshot';
import { addDays, atLocal, isTrainingDay, localDayKey } from './dates';
import { LEVELS, LOCAL_ACTIONS, LOCAL_CATEGORIES, LOCAL_IDS, THREADS, type LocalNote } from './ids';

/** How far ahead reminders are scheduled (iOS keeps at most 64 pending local notifications). */
export const REMINDER_HORIZON_DAYS = 21;
export const SNOOZE_MS = 60 * 60 * 1000;

/** The routine a reminder names: the one most likely up next. */
export type UpNext = {
  name: string;
  exercises: number;
  /** About how long it takes, in minutes, from the last time. */
  minutes: number | null;
  first: { name: string; weight: number; unit: 'kg' | 'lb' } | null;
  /** The saved routine's id, so Start can begin it straight away. */
  routineId?: string;
};

const isFreestyle = (workout: PastWorkout) => workout.session === 'Freestyle' || workout.routine === 'Empty Workout';

/**
 * Guesses the routine up next from the history (newest first or in any order): of the routines
 * done in the last few workouts, the one done longest ago, so an A/B split alternates. Null with
 * no routine history.
 */
export function guessUpNext(history: readonly PastWorkout[]): UpNext | null {
  const recent = [...history]
    .filter((workout) => !isFreestyle(workout) && workout.exercises.length > 0)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 6);
  if (recent.length === 0) return null;
  // Most recent workout of each routine, in recency order: the last entry is the stalest.
  const latest = new Map<string, PastWorkout>();
  for (const workout of recent) if (!latest.has(workout.routine)) latest.set(workout.routine, workout);
  const pick = [...latest.values()].at(-1)!;
  const firstExercise = pick.exercises.find((exercise) => !exercise.timed && exercise.sets.length > 0);
  const top = firstExercise?.sets.reduce((a, b) => (b.weight > a.weight ? b : a));
  return {
    name: pick.routine,
    exercises: pick.exercises.length,
    minutes: pick.durationSec >= 600 ? Math.round(pick.durationSec / 300) * 5 : null,
    first:
      firstExercise && top && top.weight > 0
        ? { name: firstExercise.name, weight: top.weight, unit: top.weightUnit ?? 'kg' }
        : null,
  };
}

/**
 * The routine up next, picked the same way the widgets pick it (src/widgets/snapshot.ts
 * nextRoutine: the saved routine done least recently), so the reminder and the widget always
 * name the same workout. Falls back to guessing from history when there are no saved routines.
 */
export function upNextFor(routines: readonly WidgetRoutineInput[], history: readonly PastWorkout[]): UpNext | null {
  const next = routines.length > 0 ? nextRoutine(routines, history) : null;
  if (!next || !next.startable) return guessUpNext(history);
  const { routine } = next;
  const sets = routine.exercises.reduce((sum, exercise) => sum + Math.max(0, exercise.sets), 0);
  const firstName = routine.exercises[0]?.name.trim().toLowerCase();
  let first: UpNext['first'] = null;
  if (firstName) {
    const newestFirst = [...history].sort((a, b) => b.startedAt - a.startedAt);
    for (const workout of newestFirst) {
      const exercise = workout.exercises.find((item) => item.name.trim().toLowerCase() === firstName);
      if (!exercise || exercise.timed || exercise.sets.length === 0) continue;
      const top = exercise.sets.reduce((a, b) => (b.weight > a.weight ? b : a));
      if (top.weight > 0) first = { name: exercise.name, weight: top.weight, unit: top.weightUnit ?? 'kg' };
      break;
    }
  }
  return {
    name: routine.name,
    exercises: routine.exercises.length,
    minutes: sets > 0 ? Math.max(10, Math.round((sets * 2.5 + 5) / 5) * 5) : null,
    first,
    routineId: routine.id || undefined,
  };
}

const formatWeight = (weight: number) => (Number.isInteger(weight) ? `${weight}` : weight.toFixed(1));

/** The reminder's title and body (the board's "Today: Upper A" / "6 exercises, about 55 min..."). */
export function reminderCopy(upNext: UpNext | null): { title: string; body: string } {
  if (!upNext) {
    return { title: 'Today’s workout is ready', body: 'Your session is waiting. Tap to start when you’re ready.' };
  }
  const parts = [`${upNext.exercises} ${upNext.exercises === 1 ? 'exercise' : 'exercises'}`];
  if (upNext.minutes) parts.push(`about ${upNext.minutes} min`);
  let body = `${parts.join(', ')}.`;
  if (upNext.first) {
    body += ` ${upNext.first.name} is up first at ${formatWeight(upNext.first.weight)} ${upNext.first.unit}.`;
  }
  return { title: `Today: ${upNext.name}`, body };
}

export type ReminderOverride = Partial<Pick<LocalNote, 'title' | 'body' | 'level' | 'kind' | 'threadId'>> & {
  /** Marks a coaching note that replaces the reminder (Sleep shield morning). */
  coaching?: string;
};

/**
 * Every reminder to schedule from `now`, one per training day, skipping today if already
 * trained or if today's time has passed. `overrides` replaces one day's copy (Sleep shield).
 */
export function planWorkoutReminders(input: {
  now: Date;
  hour: number;
  minute: number;
  trainingDays: readonly Weekday[];
  /** Local day keys with a logged workout. */
  workoutDays: ReadonlySet<string>;
  upNext: UpNext | null;
  overrides?: Record<string, ReminderOverride>;
  horizonDays?: number;
}): LocalNote[] {
  const { now, hour, minute, trainingDays, workoutDays, upNext } = input;
  const today = localDayKey(now);
  const copy = reminderCopy(upNext);
  const notes: LocalNote[] = [];
  for (let i = 0; i < (input.horizonDays ?? REMINDER_HORIZON_DAYS); i += 1) {
    const day = addDays(today, i);
    if (!isTrainingDay(day, trainingDays)) continue;
    if (workoutDays.has(day)) continue;
    const fireAt = atLocal(day, hour, minute).getTime();
    if (fireAt <= now.getTime()) continue;
    const override = input.overrides?.[day];
    notes.push({
      id: `${LOCAL_IDS.reminder}${day}`,
      kind: override?.kind ?? 'workoutReminder',
      title: override?.title ?? copy.title,
      body: override?.body ?? copy.body,
      path: '/workout',
      fireAt,
      threadId: override?.threadId ?? THREADS.reminders,
      level: override?.level ?? LEVELS.workoutReminder,
      categoryId: LOCAL_CATEGORIES.workoutReminder,
      actionLabel: 'Start',
      extra: {
        day,
        hour,
        minute,
        ...(override?.coaching ? { coaching: override.coaching } : {}),
        // Start begins this routine; a plain tap just opens the Workout tab.
        ...(upNext?.routineId && !override?.coaching ? { routineId: upNext.routineId } : {}),
      },
    });
  }
  return notes;
}

/**
 * The one-hour snooze of a reminder (the "Remind me in 1 hour" action). Snoozing works once:
 * the snoozed copy keeps the category (so Start still works), and its `snoozed` flag makes a
 * second snooze open the app instead.
 */
export function snoozeOf(note: Pick<LocalNote, 'title' | 'body'>, now: number): LocalNote {
  return {
    id: LOCAL_IDS.reminderSnooze,
    kind: 'workoutReminder',
    title: note.title,
    body: note.body,
    path: '/workout',
    fireAt: now + SNOOZE_MS,
    threadId: THREADS.reminders,
    level: LEVELS.workoutReminder,
    categoryId: LOCAL_CATEGORIES.workoutReminder,
    actionLabel: 'Start',
    extra: { snoozed: 1 },
  };
}

/** Whether a reminder action is a snooze that should be honoured (only the first one). */
export function canSnooze(actionId: string, data: Record<string, unknown> | undefined): boolean {
  return actionId === LOCAL_ACTIONS.snooze && data?.snoozed !== 1;
}
