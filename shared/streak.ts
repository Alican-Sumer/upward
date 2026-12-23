/**
 * Streaks, counted the way people actually train: not every day, but toward a weekly target.
 *
 * - The streak is the number of calendar days since it started, rest days included, so it
 *   grows every day. It starts on the first day a workout is logged.
 * - It stays alive as long as every week (Monday to Sunday) ends with at least the weekly
 *   target of workout days. It can only break when a week ends short; mid-week it can't.
 * - The week a streak starts is free: one workout is enough to start it.
 * - The target comes from the person's training plan. A change counts from the next week,
 *   except that lowering it counts at once (a week's target is the lowest it was set to).
 *
 * Which weekdays someone plans to train on never matters here: those only time reminders.
 *
 * Days are local calendar days as 'YYYY-MM-DD' keys, the same keys the workout history uses.
 */

/** A weekly target, as set at a moment in time. */
export type WeeklyGoalChange = { goal: number; day: string };

/** Everything the streak needs to know about someone's targets over time. */
export type WeeklyGoalPlan = {
  /** The target before any recorded change (and for weeks before the first one). */
  initial: number;
  /** Later changes, each from the local day it was made. */
  changes: WeeklyGoalChange[];
};

export type ThisWeek = {
  /** Workout days so far this week. */
  count: number;
  /** This week's target. */
  target: number;
  /** Workout days still needed (0 once the target is met). */
  remaining: number;
  /** Days left this week that could still hold a workout, today included if not yet trained. */
  openDays: number;
  /** Whether the target is still reachable this week. */
  reachable: boolean;
};

export type StreakSummary = {
  /** Days in the current streak, today included; 0 when there is none. */
  current: number;
  /** The day the current streak started, or null. */
  startDay: string | null;
  /** The longest streak ever, in days (the current one included). */
  longest: number;
  /** The most weeks in a row that met their target (this week counts once met). */
  longestWeeks: number;
  /** Weeks in a row up to now that met their target (this week counts once met). */
  currentWeeks: number;
  thisWeek: ThisWeek;
};

export const DEFAULT_WEEKLY_GOAL = 3;
const DAY_MS = 86_400_000;

function clampGoal(goal: number) {
  return Math.min(7, Math.max(1, Math.round(goal)));
}

/** Days since 1970-01-01 for a 'YYYY-MM-DD' key (calendar arithmetic, no time zones). */
export function dayNumber(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

/** The 'YYYY-MM-DD' key for a day number. */
export function dayKeyOf(dayNum: number) {
  return new Date(dayNum * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday of the week holding `dayNum` (1970-01-01 was a Thursday). */
export function weekStartOf(dayNum: number) {
  return dayNum - ((dayNum + 3) % 7);
}

/** The target that applies to the week starting `weekStart`. */
export function targetForWeek(plan: WeeklyGoalPlan, weekStart: number) {
  const changes = plan.changes
    .map((change) => ({ goal: clampGoal(change.goal), day: dayNumber(change.day) }))
    .filter((change) => Number.isFinite(change.day))
    .sort((a, b) => a.day - b.day);
  let atStart = clampGoal(plan.initial);
  for (const change of changes) {
    if (change.day < weekStart) atStart = change.goal;
  }
  // Lowering it during the week counts now; raising it waits for the next week.
  let target = atStart;
  for (const change of changes) {
    if (change.day >= weekStart && change.day <= weekStart + 6) target = Math.min(target, change.goal);
  }
  return target;
}

/** The streak, as of `today`, for the given workout days. */
export function summarizeStreak(
  workoutDays: Iterable<string>,
  today: string,
  plan: WeeklyGoalPlan,
): StreakSummary {
  const todayNum = dayNumber(today);
  const todayWeek = weekStartOf(todayNum);
  const days = [...new Set(workoutDays)]
    .map(dayNumber)
    .filter((day) => Number.isFinite(day) && day <= todayNum)
    .sort((a, b) => a - b);

  // Workout days per week, and the first one in each week.
  const perWeek = new Map<number, { count: number; first: number }>();
  for (const day of days) {
    const week = weekStartOf(day);
    const entry = perWeek.get(week);
    if (entry) entry.count += 1;
    else perWeek.set(week, { count: 1, first: day });
  }

  let runStart: number | null = null;
  let longest = 0;
  let weekRun = 0;
  let longestWeeks = 0;
  const firstWeek = days.length > 0 ? weekStartOf(days[0]) : todayWeek;

  for (let week = firstWeek; week <= todayWeek; week += 7) {
    const entry = perWeek.get(week);
    const count = entry?.count ?? 0;
    const target = targetForWeek(plan, week);
    const finished = week < todayWeek;

    if (count >= target) {
      weekRun += 1;
      longestWeeks = Math.max(longestWeeks, weekRun);
    } else if (finished) {
      weekRun = 0;
    }

    if (runStart === null) {
      // Any workout starts a streak, and its first week is free.
      if (entry) runStart = entry.first;
    } else if (finished && count < target) {
      // The week ended short: the streak lasted to its Sunday and ends there.
      longest = Math.max(longest, week + 6 - runStart + 1);
      runStart = null;
    }
  }

  const current = runStart === null ? 0 : todayNum - runStart + 1;
  longest = Math.max(longest, current);

  const thisEntry = perWeek.get(todayWeek);
  const count = thisEntry?.count ?? 0;
  const target = targetForWeek(plan, todayWeek);
  const trainedToday = days.length > 0 && days[days.length - 1] === todayNum;
  const openDays = todayWeek + 6 - todayNum + (trainedToday ? 0 : 1);
  const remaining = Math.max(0, target - count);

  return {
    current,
    startDay: runStart === null ? null : dayKeyOf(runStart),
    longest,
    longestWeeks,
    currentWeeks: weekRun,
    thisWeek: { count, target, remaining, openDays, reachable: remaining <= openDays },
  };
}

/** A stored goal-history entry: the target and when it was set (milliseconds). */
export type StoredGoalChange = { goal: number; at: number };

/**
 * Builds the plan from what the account stores: the current target and its history. Each
 * change's time becomes a local day with `toDayKey`, so weeks follow the person's own calendar.
 */
export function goalPlanFrom(
  current: unknown,
  history: unknown,
  toDayKey: (at: number) => string,
): WeeklyGoalPlan {
  const goal = typeof current === 'number' && Number.isFinite(current) ? clampGoal(current) : DEFAULT_WEEKLY_GOAL;
  const entries = (Array.isArray(history) ? history : [])
    .filter(
      (entry): entry is StoredGoalChange =>
        !!entry &&
        typeof entry === 'object' &&
        typeof (entry as StoredGoalChange).goal === 'number' &&
        typeof (entry as StoredGoalChange).at === 'number' &&
        Number.isFinite((entry as StoredGoalChange).at),
    )
    .sort((a, b) => a.at - b.at);
  if (entries.length === 0) return { initial: goal, changes: [] };
  return {
    initial: clampGoal(entries[0].goal),
    changes: entries.slice(1).map((entry) => ({ goal: clampGoal(entry.goal), day: toDayKey(entry.at) })),
  };
}
