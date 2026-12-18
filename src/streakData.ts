// Mock streak until workouts are logged for real.

/** Days in a row, ending today, that the user has worked out. */
export const CURRENT_STREAK = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whether `date` is one of the streak days, counting back from `today`. */
export function isStreakDay(date: Date, today: Date) {
  const daysAgo = Math.round((startOfDay(today) - startOfDay(date)) / DAY_MS);
  return daysAgo >= 0 && daysAgo < CURRENT_STREAK;
}
