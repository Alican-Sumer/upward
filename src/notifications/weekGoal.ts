// Streak and weekly goal notifications (Settings → "Streak and weekly goal"). Pure.
//
// - Week at risk: 6 PM on the day when the days left this week (that day included) equal the
//   workouts still needed, so it only ever goes out while the week can still be won. Never once
//   the target is met, never once it can't be reached, at most once a week.
// - Week done: the moment this week's workout days reach the target, once a week.
//
// The rules from the board: "Never more than one streak or goal nudge a week, and none once it
// can't be won" and "No guilt copy: rest days are part of the plan." Workouts are counted per
// day, the same way the streak counts them (shared/streak.ts).

import { summarizeStreak, type WeeklyGoalPlan } from '../../shared/streak';
import { addDays, atLocal, daysBetween, localDayKey, weekOf } from './dates';
import { LEVELS, LOCAL_IDS, THREADS, type LocalNote } from './ids';

export const WEEK_AT_RISK_HOUR = 18;

/** What's been sent this week, kept in AsyncStorage between runs. */
export type WeekGoalState = {
  /** The Monday ('YYYY-MM-DD') of the week this state is about. */
  week: string;
  /** When the scheduled week-at-risk nudge fires (ms), if one is scheduled. */
  atRiskAt: number | null;
  /** The week-at-risk nudge has gone out this week. */
  atRiskSent: boolean;
  /** The week-done note has gone out this week. */
  doneSent: boolean;
};

export function emptyWeekState(week: string): WeekGoalState {
  return { week, atRiskAt: null, atRiskSent: false, doneSent: false };
}

/**
 * This week's state, as of `now`: a new week starts fresh, and a nudge whose time has passed
 * counts as sent (iOS delivered it, whether or not the app was open).
 */
export function reconcileWeekState(state: WeekGoalState | null, now: Date): WeekGoalState {
  const week = weekOf(localDayKey(now)).monday;
  if (!state || state.week !== week) return emptyWeekState(week);
  if (state.atRiskAt !== null && state.atRiskAt <= now.getTime()) {
    return { ...state, atRiskAt: null, atRiskSent: true };
  }
  return state;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const SHORT_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type WeekGoalPlan = {
  /** The state to store once the plan is applied. */
  state: WeekGoalState;
  /** The week-at-risk nudge to (re)schedule, or null to cancel any. */
  atRisk: LocalNote | null;
  /** A week-done note to show now, or null. */
  done: LocalNote | null;
};

/**
 * Works out this week's goal notifications. Call it whenever the workout days, the goal plan
 * or the date change (and on app foreground); apply the result by cancelling any scheduled
 * week-at-risk nudge and scheduling `atRisk`, showing `done`, then storing `state`.
 */
export function planWeekGoal(input: {
  days: Iterable<string>;
  now: Date;
  plan: WeeklyGoalPlan;
  state: WeekGoalState | null;
}): WeekGoalPlan {
  const { now, plan } = input;
  const today = localDayKey(now);
  let state = reconcileWeekState(input.state, now);
  const days = [...input.days];
  const summary = summarizeStreak(days, today, plan);
  const { count, target, remaining, reachable } = summary.thisWeek;
  const { monday, sunday } = weekOf(today);
  // The streak is only on the line once it has a finished week behind it: its first week is free.
  const streakAtStake = summary.current > 0 && summary.startDay !== null && summary.startDay < monday;

  let done: LocalNote | null = null;
  if (remaining === 0) {
    // Only celebrated on the day the target is reached (a workout today): a week met earlier,
    // seen for the first time (a fresh install, switching this on), is marked done quietly.
    const metToday = days.includes(today);
    if (!state.doneSent && !metToday) state = { ...state, doneSent: true };
    if (!state.doneSent) {
      done = {
        id: `${LOCAL_IDS.weekDone}${monday}`,
        kind: 'weekDone',
        title: 'Week done',
        body: `${count} of ${target}. ${summary.current > 0 ? 'Streak safe until next week.' : 'Anything more this week is a bonus.'}`,
        path: '/profile?focus=week',
        fireAt: null,
        threadId: THREADS.week,
        level: LEVELS.weekDone,
        actionLabel: 'See week',
      };
      state = { ...state, doneSent: true };
    }
    // Goal met: no nudge this week.
    return { state: { ...state, atRiskAt: null }, atRisk: null, done };
  }

  if (state.atRiskSent || !reachable) {
    return { state: { ...state, atRiskAt: null }, atRisk: null, done: null };
  }

  // The day whose evening leaves exactly as many days (that day included) as workouts needed.
  const riskDay = addDays(sunday, -(remaining - 1));
  const fireAt = atLocal(riskDay, WEEK_AT_RISK_HOUR).getTime();
  if (daysBetween(today, riskDay) < 0 || fireAt <= now.getTime()) {
    // Too late for this week's nudge (it's past 6 PM on that day): nothing more this week.
    return { state: { ...state, atRiskAt: null }, atRisk: null, done: null };
  }

  const daysToGo = daysBetween(riskDay, sunday) + 1;
  const openDays = Array.from({ length: daysToGo }, (_, i) => SHORT_DAY[atLocal(addDays(riskDay, i), 12).getDay()]);
  const atRisk: LocalNote = {
    id: `${LOCAL_IDS.weekAtRisk}${monday}`,
    kind: 'weekAtRisk',
    title: `${plural(remaining, 'workout', 'workouts')} left this week`,
    body: streakAtStake
      ? `${plural(daysToGo, 'day', 'days')} to go. Your ${summary.current + daysBetween(today, riskDay)}-day streak is safe if you train by Sunday.`
      : `${plural(daysToGo, 'day', 'days')} to go: ${openDays.join(' and ')} ${daysToGo === 1 ? 'is' : 'are'} still open.`,
    path: '/workout',
    fireAt,
    threadId: THREADS.week,
    level: LEVELS.weekAtRisk,
    actionLabel: 'Start',
    extra: { count, target },
  };
  return { state: { ...state, atRiskAt: fireAt }, atRisk, done: null };
}
