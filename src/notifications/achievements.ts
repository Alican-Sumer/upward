// PRs and badges (Settings → "PRs, badges and levels"; level ups come from the server). Pure.
//
// - New PR: one per finished workout, the biggest. Detected from the workout history: a
//   workout that just finished (it wasn't there before and ended in the last few minutes)
//   with a set marked as a PR (markPersonalRecords in src/workoutHistory.ts).
// - Badge earned: several at once fold into one.

import type { PastWorkout } from '../myWorkoutsData';
import { LEVELS, LOCAL_IDS, THREADS, type LocalNote } from './ids';

/** A workout ended this recently counts as "just saved" (imports and syncs are older). */
export const JUST_SAVED_MS = 15 * 60 * 1000;
const KG_PER_LB = 0.45359237;

const endOf = (workout: PastWorkout) => workout.startedAt + workout.durationSec * 1000;
const kg = (weight: number, unit: 'kg' | 'lb' | undefined) => (unit === 'lb' ? weight * KG_PER_LB : weight);

/** Workouts in `history` that weren't in `knownIds` and ended within JUST_SAVED_MS of `now`. */
export function justSavedWorkouts(
  history: readonly PastWorkout[],
  knownIds: ReadonlySet<string>,
  now: number,
): PastWorkout[] {
  return history.filter(
    (workout) => !knownIds.has(workout.id) && endOf(workout) <= now + 60_000 && now - endOf(workout) <= JUST_SAVED_MS,
  );
}

export type PrHighlight = {
  exercise: string;
  weight: number;
  reps: number;
  unit: 'kg' | 'lb';
  /** How much heavier than the best before it, in its own unit (null for a bodyweight PR). */
  gain: number | null;
};

/**
 * The biggest PR in `workout`: the PR set with the largest gain over that lift's best before
 * this workout (relative gain, so a 5 kg jump on a curl beats 5 kg on a squat). Null when the
 * workout set no PR.
 */
export function biggestPr(workout: PastWorkout, history: readonly PastWorkout[]): PrHighlight | null {
  const earlier = history.filter((other) => other.id !== workout.id && other.startedAt < workout.startedAt);
  let best: { highlight: PrHighlight; score: number } | null = null;
  for (const exercise of workout.exercises) {
    if (exercise.timed) continue;
    const pr = exercise.sets.find((set) => set.pr);
    if (!pr) continue;
    let previous = 0;
    for (const other of earlier) {
      for (const past of other.exercises) {
        if (past.name !== exercise.name || past.timed) continue;
        for (const set of past.sets) previous = Math.max(previous, kg(set.weight, set.weightUnit));
      }
    }
    const now = kg(pr.weight, pr.weightUnit);
    const unit = pr.weightUnit ?? 'kg';
    const gainKg = previous > 0 && now > previous ? now - previous : null;
    const score = gainKg !== null ? gainKg / previous : 0;
    const highlight: PrHighlight = {
      exercise: exercise.name,
      weight: pr.weight,
      reps: pr.reps,
      unit,
      gain: gainKg === null ? null : unit === 'lb' ? gainKg / KG_PER_LB : gainKg,
    };
    if (!best || score > best.score) best = { highlight, score };
  }
  return best?.highlight ?? null;
}

const fmt = (value: number) => (Number.isInteger(value) ? `${value}` : value.toFixed(1).replace(/\.0$/, ''));

export function prNote(workout: PastWorkout, pr: PrHighlight): LocalNote {
  const gain =
    pr.gain !== null && pr.gain >= 0.5 ? ` That’s ${fmt(Math.round(pr.gain * 2) / 2)} ${pr.unit} more than your best.` : '';
  return {
    id: `${LOCAL_IDS.achievement}pr-${workout.id}`,
    kind: 'newPr',
    title: 'New personal record',
    body: pr.weight > 0 ? `${pr.exercise} ${fmt(pr.weight)} ${pr.unit} × ${pr.reps}.${gain}` : `${pr.exercise}: ${pr.reps} reps.`,
    path: `/my-workouts/${encodeURIComponent(workout.id)}`,
    fireAt: null,
    threadId: THREADS.achievements,
    level: LEVELS.newPr,
    actionLabel: 'See it',
  };
}

/** One note for every badge earned at once ("Badge earned: Full Week" or "3 badges earned"). */
export function badgeNote(
  badges: readonly { id: string; name: string; detail: string }[],
  earnedCount: number,
  total: number,
): LocalNote | null {
  if (badges.length === 0) return null;
  const first = badges[0];
  const tally = `${earnedCount} of ${total} badges earned.`;
  return {
    id: `${LOCAL_IDS.achievement}badges-${badges.map((badge) => badge.id).join('+')}`,
    kind: 'badgeEarned',
    title: badges.length === 1 ? `Badge earned: ${first.name}` : `${badges.length} badges earned`,
    body:
      badges.length === 1
        ? `${first.detail}. ${tally}`
        : `${badges.map((badge) => badge.name).slice(0, 3).join(', ')}${badges.length > 3 ? ' and more' : ''}. ${tally}`,
    path: badges.length === 1 ? `/badges?badge=${encodeURIComponent(first.id)}` : '/badges',
    fireAt: null,
    threadId: THREADS.achievements,
    level: LEVELS.badgeEarned,
    actionLabel: 'See badges',
  };
}
