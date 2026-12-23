// Weekly recap (Settings → "Weekly recap", off by default): Sunday 7 PM local, only if they
// trained this week. Counts come from the local workout history. Pure.

import { workoutTotals, type PastWorkout } from '../myWorkoutsData';
import { atLocal, localDayKey, weekOf } from './dates';
import { LEVELS, LOCAL_IDS, THREADS, type LocalNote } from './ids';

export const RECAP_HOUR = 19;
const LB_PER_KG = 2.2046226218;

export function groupThousands(value: number): string {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const dayOf = (workout: PastWorkout) => workout.localDayKey ?? localDayKey(new Date(workout.startedAt));

/** This week's workouts (Monday to Sunday holding `today`). */
export function workoutsInWeek(history: readonly PastWorkout[], today: string): PastWorkout[] {
  const { monday, sunday } = weekOf(today);
  return history.filter((workout) => {
    const day = dayOf(workout);
    return day >= monday && day <= sunday;
  });
}

export type WeekTotals = { workouts: number; volumeKg: number; prs: number };

export function weekTotals(workouts: readonly PastWorkout[]): WeekTotals {
  let volumeKg = 0;
  let prs = 0;
  for (const workout of workouts) {
    const totals = workoutTotals(workout);
    volumeKg += totals.volume;
    prs += totals.prs;
  }
  return { workouts: workouts.length, volumeKg, prs };
}

export function recapBody(totals: WeekTotals, unit: 'kg' | 'lb' = 'kg'): string {
  const moved = unit === 'lb' ? totals.volumeKg * LB_PER_KG : totals.volumeKg;
  const parts = [`${totals.workouts} ${totals.workouts === 1 ? 'workout' : 'workouts'}`];
  if (moved > 0) parts.push(`${groupThousands(moved)} ${unit} moved`);
  if (totals.prs > 0) parts.push(`${totals.prs} ${totals.prs === 1 ? 'PR' : 'PRs'}`);
  return `${parts.join(', ')}. Share your week?`;
}

/** This week's recap, or null when there's nothing to recap or Sunday 7 PM has passed. */
export function planWeeklyRecap(input: {
  history: readonly PastWorkout[];
  now: Date;
  unit?: 'kg' | 'lb';
}): LocalNote | null {
  const today = localDayKey(input.now);
  const { monday, sunday } = weekOf(today);
  const fireAt = atLocal(sunday, RECAP_HOUR).getTime();
  if (fireAt <= input.now.getTime()) return null;
  const week = workoutsInWeek(input.history, today);
  if (week.length === 0) return null;
  return {
    id: `${LOCAL_IDS.recap}${monday}`,
    kind: 'weeklyRecap',
    title: 'Your week',
    body: recapBody(weekTotals(week), input.unit),
    path: '/my-workouts',
    fireAt,
    threadId: THREADS.week,
    level: LEVELS.weeklyRecap,
    actionLabel: 'See week',
  };
}
