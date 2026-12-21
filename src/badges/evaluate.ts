import { BADGES, type BadgeMetric } from './definitions';
import type { PastWorkout } from '../myWorkoutsData';
import { localDayKey } from '../workoutDays';

const LB_TO_KG = 0.45359237;
const DAY_MS = 86_400_000;
const LONG_SESSION_SEC = 90 * 60;
const COMEBACK_DAYS = 30;
const BIG_WEEK = 5;
const BIG_MONTH = 12;

export type BadgeEvaluation = {
  /** Each badge the history has earned, with when it was earned (ms). */
  earned: Map<string, number>;
  /** Every stat's value now, for progress on locked badges. */
  stats: Record<BadgeMetric, number>;
};

/** "2026-03-04" → whole days since the epoch, so neighbouring days differ by exactly 1. */
function dayIndex(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

/**
 * Replays the history oldest first and notes the workout at which each badge's threshold was
 * first crossed. Every stat only grows, so a badge never comes undone mid-replay.
 */
export function evaluateBadges(history: readonly PastWorkout[], now = Date.now()): BadgeEvaluation {
  const stats: Record<BadgeMetric, number> = {
    workouts: 0,
    dayStreak: 0,
    weekStreak: 0,
    volumeKg: 0,
    reps: 0,
    prs: 0,
    partyWorkouts: 0,
    partyFriends: 0,
    earlyWorkouts: 0,
    lateWorkouts: 0,
    hoursTrained: 0,
    longSessions: 0,
    heaviestKg: 0,
    exercises: 0,
    bigMonths: 0,
    daysSinceFirst: 0,
    comebacks: 0,
    weekendWorkouts: 0,
    bigWeeks: 0,
  };
  const earned = new Map<string, number>();
  const pending = BADGES.filter((badge) => badge.metric !== 'daysSinceFirst');

  const workouts = [...history].sort((a, b) => a.startedAt - b.startedAt);
  let lastDay: number | null = null;
  let dayRun = 0;
  let lastWeek: number | null = null;
  let weekRun = 0;
  let seconds = 0;
  const perWeek = new Map<number, number>();
  const perMonth = new Map<string, number>();
  const friends = new Set<string>();
  const exercises = new Set<string>();
  const weekendDays = new Set<number>();

  for (const workout of workouts) {
    const dayKey = workout.localDayKey ?? localDayKey(new Date(workout.startedAt));
    const day = dayIndex(dayKey);
    // Day 0 (1 Jan 1970) was a Thursday; +3 makes weeks start on Monday.
    const week = Math.floor((day + 3) / 7);
    const weekday = (day + 4) % 7; // 0 = Sunday
    const started = new Date(workout.startedAt);
    const hour = started.getHours();

    stats.workouts += 1;

    if (lastDay !== null && day - lastDay >= COMEBACK_DAYS) stats.comebacks += 1;
    if (day !== lastDay) {
      dayRun = lastDay !== null && day - lastDay === 1 ? dayRun + 1 : 1;
      lastDay = day;
      stats.dayStreak = Math.max(stats.dayStreak, dayRun);
    }
    if (week !== lastWeek) {
      weekRun = lastWeek !== null && week - lastWeek === 1 ? weekRun + 1 : 1;
      lastWeek = week;
      stats.weekStreak = Math.max(stats.weekStreak, weekRun);
    }

    const inWeek = (perWeek.get(week) ?? 0) + 1;
    perWeek.set(week, inWeek);
    if (inWeek === BIG_WEEK) stats.bigWeeks += 1;
    const month = dayKey.slice(0, 7);
    const inMonth = (perMonth.get(month) ?? 0) + 1;
    perMonth.set(month, inMonth);
    if (inMonth === BIG_MONTH) stats.bigMonths += 1;

    if (weekday === 0 || weekday === 6) weekendDays.add(day);
    stats.weekendWorkouts = weekendDays.size;

    if (hour >= 4 && hour < 7) stats.earlyWorkouts += 1;
    if (hour >= 21 || hour < 2) stats.lateWorkouts += 1;

    seconds += workout.durationSec;
    stats.hoursTrained = Math.floor(seconds / 3600);
    if (workout.durationSec >= LONG_SESSION_SEC) stats.longSessions += 1;

    if (workout.party && workout.party.length > 0) {
      stats.partyWorkouts += 1;
      for (const name of workout.party) friends.add(name.trim().toLowerCase());
      stats.partyFriends = friends.size;
    }

    for (const exercise of workout.exercises) {
      exercises.add(exercise.name.trim().toLowerCase());
      for (const set of exercise.sets) {
        if (set.pr) stats.prs += 1;
        if (exercise.timed) continue;
        const kg = set.weight * (set.weightUnit === 'lb' ? LB_TO_KG : 1);
        stats.reps += set.reps;
        stats.volumeKg += kg * set.reps;
        // A rounded 135 lb is 61.2 kg, so plate badges in pounds land too.
        if (set.reps > 0) stats.heaviestKg = Math.max(stats.heaviestKg, Math.round(kg));
      }
    }
    stats.exercises = exercises.size;

    const at = workout.startedAt + workout.durationSec * 1000;
    for (const badge of pending) {
      if (!earned.has(badge.id) && stats[badge.metric] >= badge.threshold) {
        earned.set(badge.id, at);
      }
    }
  }

  stats.volumeKg = Math.round(stats.volumeKg);

  const first = workouts[0];
  if (first) {
    stats.daysSinceFirst = Math.max(0, Math.floor((now - first.startedAt) / DAY_MS));
    for (const badge of BADGES) {
      if (badge.metric === 'daysSinceFirst' && stats.daysSinceFirst >= badge.threshold) {
        earned.set(badge.id, first.startedAt + badge.threshold * DAY_MS);
      }
    }
  }

  return { earned, stats };
}
