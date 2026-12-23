import { summarizeStreak, type WeeklyGoalPlan } from '../shared/streak';

export function localDayKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The streak, in days, as of `today`: rest days count, and it holds as long as each week meets
 * its target (shared/streak.ts).
 */
export function workoutStreak(days: ReadonlySet<string>, today: Date, plan: WeeklyGoalPlan) {
  return summarizeStreak(days, localDayKey(today), plan).current;
}
