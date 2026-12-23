import type { PastWorkout } from './myWorkoutsData';

export type WeightUnit = 'kg' | 'lb';

/** Your best set on one exercise: the heaviest weight, then the most reps at it. */
export type PersonalRecord = {
  /** The exercise, as you last logged its name. */
  lift: string;
  /** In the unit you show weights in, to one decimal. */
  weight: number;
  unit: WeightUnit;
  reps: number;
  /** When you first lifted it (the workout's start). */
  at: number;
  /** Whole local days between that workout and `now`. */
  daysAgo: number;
};

const KG_PER_LB = 0.45359237;

function toUnit(weight: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return weight;
  return to === 'kg' ? weight * KG_PER_LB : weight / KG_PER_LB;
}

function startOfDay(ms: number): number {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

/**
 * Every exercise's personal record from your workout history, heaviest first. Timed and
 * bodyweight-only work have no weight to beat, so they're left out. A tie on weight goes to
 * more reps; a tie on both keeps the first time you did it.
 */
export function personalRecords(
  workouts: readonly PastWorkout[],
  unit: WeightUnit,
  now: number = Date.now(),
): PersonalRecord[] {
  const best = new Map<string, { kg: number; reps: number; at: number; lift: string; liftAt: number }>();
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      const lift = exercise.name.trim();
      if (exercise.timed || !lift) continue;
      const key = lift.toLowerCase();
      for (const set of exercise.sets) {
        if (!(set.weight > 0) || !(set.reps > 0)) continue;
        const kg = toUnit(set.weight, set.weightUnit, 'kg');
        const current = best.get(key);
        // Keep the newest spelling of the name, whichever workout holds the record.
        const name =
          current && current.liftAt > workout.startedAt
            ? { lift: current.lift, liftAt: current.liftAt }
            : { lift, liftAt: workout.startedAt };
        const better =
          !current ||
          kg > current.kg + 1e-9 ||
          (Math.abs(kg - current.kg) <= 1e-9 &&
            (set.reps > current.reps || (set.reps === current.reps && workout.startedAt < current.at)));
        if (better) best.set(key, { kg, reps: set.reps, at: workout.startedAt, ...name });
        else if (current) best.set(key, { ...current, ...name });
      }
    }
  }
  const today = startOfDay(now);
  return [...best.values()]
    .sort((a, b) => b.kg - a.kg || a.lift.localeCompare(b.lift))
    .map((record) => ({
      lift: record.lift,
      weight: Math.round(toUnit(record.kg, 'kg', unit) * 10) / 10,
      unit,
      reps: record.reps,
      at: record.at,
      daysAgo: Math.max(0, Math.round((today - startOfDay(record.at)) / 86_400_000)),
    }));
}

/** "Today", "Yesterday", "3d ago", "5w ago", "4mo ago". */
export function recordWhen(daysAgo: number): string {
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo < 14) return `${daysAgo}d ago`;
  if (daysAgo < 70) return `${Math.round(daysAgo / 7)}w ago`;
  return `${Math.round(daysAgo / 30)}mo ago`;
}
