// Opening a training day from a calendar (Home's header, Profile's week): one workout opens
// its page, several open the day's list at /my-workouts/day/[key].

import { router } from 'expo-router';

import type { PastWorkout } from './myWorkoutsData';
import { localDayKey } from './workoutDays';
import { getWorkoutDataUser, loadWorkoutHistory } from './workoutHistory';

/** The local day a workout counts toward, 'YYYY-MM-DD' (the same keys as useWorkoutDays). */
export function workoutDayKey(workout: Pick<PastWorkout, 'localDayKey' | 'startedAt'>) {
  return workout.localDayKey ?? localDayKey(new Date(workout.startedAt));
}

export function workoutsOnDay<T extends Pick<PastWorkout, 'localDayKey' | 'startedAt'>>(
  workouts: readonly T[],
  dayKey: string,
): T[] {
  return workouts.filter((workout) => workoutDayKey(workout) === dayKey);
}

/** The Date for a day key, at local noon so it never slips a day. */
export function dayKeyDate(dayKey: string) {
  return new Date(`${dayKey}T12:00:00`);
}

/** "Tue, Dec 22". */
export function shortDayLabel(dayKey: string) {
  return dayKeyDate(dayKey).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Opens a day's workouts: exactly one opens `/my-workouts/[id]`, several open
 * `/my-workouts/day/[key]`. With none, nothing opens unless `openEmpty` is set (the day page
 * then shows its empty state). Pass the workouts if they're already loaded; otherwise the
 * signed-in user's history is read from the device. Resolves to how many workouts that day has.
 */
export async function openWorkoutDay(
  dayKey: string,
  workouts?: readonly PastWorkout[],
  { openEmpty = false }: { openEmpty?: boolean } = {},
) {
  let all = workouts;
  if (!all) {
    const userId = getWorkoutDataUser();
    all = userId ? await loadWorkoutHistory(userId) : [];
  }
  const day = workoutsOnDay(all, dayKey);
  if (day.length === 1) {
    router.push({ pathname: '/my-workouts/[id]', params: { id: day[0].id } });
  } else if (day.length > 1 || openEmpty) {
    router.push({ pathname: '/my-workouts/day/[key]', params: { key: dayKey } });
  }
  return day.length;
}
