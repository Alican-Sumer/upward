// Mock profile until accounts exist.

export const PROFILE = {
  name: 'Alican',
  handle: '@alican',
  joined: 'Joined Nov 2026',
  level: 1,
  xp: 90,
  xpToNext: 1000,
};

/** Personal bests shown on the profile. Weight in kg; 0 means bodyweight. */
export const PERSONAL_RECORDS: { lift: string; weight: number; reps: number; daysAgo: number }[] = [
  { lift: 'Deadlift', weight: 140, reps: 3, daysAgo: 10 },
  { lift: 'Squat', weight: 110, reps: 5, daysAgo: 2 },
  { lift: 'Bench Press', weight: 80, reps: 8, daysAgo: 0 },
  { lift: 'Overhead Press', weight: 50, reps: 6, daysAgo: 8 },
];

export type Badge = {
  id: string;
  name: string;
  detail: string;
  /** Short text drawn inside the badge. */
  mark: string;
  earned: boolean;
};

export const BADGES: Badge[] = [
  { id: 'first', name: 'First Rep', detail: 'Logged a workout', mark: '1', earned: true },
  { id: 'streak3', name: 'On Fire', detail: '3-day streak', mark: '3', earned: true },
  { id: 'pr', name: 'Record Breaker', detail: 'Set a PR', mark: 'PR', earned: true },
  { id: 'early', name: 'Early Bird', detail: 'Before 8 AM', mark: 'AM', earned: true },
  { id: 'ton', name: 'Ten Tonne', detail: '10k kg session', mark: '10k', earned: false },
  { id: 'streak30', name: 'Unstoppable', detail: '30-day streak', mark: '30', earned: false },
];
