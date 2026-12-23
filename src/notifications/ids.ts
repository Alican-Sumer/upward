// Identifiers shared by every notification Upward schedules on the device: categories (the
// action buttons iOS shows), action ids, thread ids (iOS stacks a thread into one group) and
// the identifier prefixes local notifications are scheduled under. Pure: no React Native.
//
// Category and action ids use underscores, not hyphens: expo-notifications warns that `-` and
// `:` in a category identifier "might not work as expected". The remote (server) categories are
// PUSH_CATEGORIES in src/backend/push.ts, which this file never redefines.

export const LOCAL_CATEGORIES = {
  workoutReminder: 'workout_reminder',
  restOver: 'rest_over',
} as const;

export const LOCAL_ACTIONS = {
  /** Workout reminder: open today's workout. */
  start: 'start',
  /** Workout reminder: ask again in an hour (once). */
  snooze: 'snooze',
  /** Rest over: start the next set. */
  startSet: 'start_set',
  /** Rest over: 30 more seconds of rest. */
  add30: 'add_30',
} as const;

/** iOS thread ids: related alerts fold into one stack. */
export const THREADS = {
  reminders: 'upward.reminders',
  rest: 'upward.rest',
  week: 'upward.week',
  achievements: 'upward.achievements',
  coaching: 'upward.coaching',
} as const;

/** Identifier prefixes for scheduled local notifications, so each kind can be cancelled alone. */
export const LOCAL_IDS = {
  reminder: 'workout-reminder-',
  reminderSnooze: 'snoozed-workout-reminder',
  restOver: 'rest-over',
  weekAtRisk: 'week-at-risk-',
  weekDone: 'week-done-',
  recap: 'weekly-recap-',
  coaching: 'coaching-',
  achievement: 'achievement-',
} as const;

/** What a local notification carries in `data.kind`, alongside `data.path`. */
export type LocalKind =
  | 'workoutReminder'
  | 'restOver'
  | 'weekAtRisk'
  | 'weekDone'
  | 'weeklyRecap'
  | 'newPr'
  | 'badgeEarned'
  | 'coaching'
  | 'importFinished';

/** Interruption levels from the design board (Passive, Active, Time Sensitive). */
export type Level = 'passive' | 'active' | 'timeSensitive';

export const LEVELS: Record<LocalKind, Level> = {
  workoutReminder: 'active',
  restOver: 'timeSensitive',
  weekAtRisk: 'passive',
  weekDone: 'passive',
  weeklyRecap: 'passive',
  newPr: 'active',
  badgeEarned: 'passive',
  // Coaching varies per note (Recharge week, Welcome back, Graduated: active; the rest passive).
  coaching: 'passive',
  importFinished: 'active',
};

/** In-app paths a local notification may open (its `data.path`). Anything else is ignored. */
const LOCAL_PATHS = [
  /^\/workout$/,
  /^\/workout\?start=[^&#\s/]+$/,
  /^\/profile(\?focus=(level|week))?$/,
  /^\/badges(\?badge=[^&#\s/]+)?$/,
  /^\/my-workouts$/,
  /^\/my-workouts\/[^/?#\s]+$/,
];

export function localPathOf(path: unknown): string | null {
  if (typeof path !== 'string') return null;
  return LOCAL_PATHS.some((pattern) => pattern.test(path)) ? path : null;
}

/**
 * A local notification, worked out by the pure planners and handed to the scheduler.
 * `fireAt` null means "now" (shown as the in-app banner while the app is open).
 */
export type LocalNote = {
  /** The scheduled identifier (unique per occurrence, prefixed with a LOCAL_IDS entry). */
  id: string;
  kind: LocalKind;
  title: string;
  body: string;
  /** The in-app path a tap opens (see localPathOf). */
  path: string;
  fireAt: number | null;
  threadId: string;
  level: Level;
  categoryId?: string;
  /** The in-app banner's one action button. */
  actionLabel?: string;
  /** Extra data for actions. */
  extra?: Record<string, string | number>;
};
