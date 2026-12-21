export type PastSet = {
  weight: number;
  weightUnit: 'kg' | 'lb';
  reps: number;
  pr?: boolean;
};

export type PastExercise = {
  name: string;
  /** Timed exercises log seconds in `reps`. */
  timed?: boolean;
  sets: PastSet[];
};

export type PastWorkout = {
  id: string;
  routine: string;
  session: string;
  startedAt: number;
  localDayKey?: string;
  durationSec: number;
  exercises: PastExercise[];
  /** Friends it was done with, for a Party Queue workout. */
  party?: string[];
};

export function workoutDate(workout: PastWorkout) {
  return workout.localDayKey ? new Date(`${workout.localDayKey}T12:00:00`) : new Date(workout.startedAt);
}

export function workoutTotals(workout: PastWorkout) {
  let sets = 0;
  let volume = 0;
  let prs = 0;
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      sets += 1;
      if (!exercise.timed) {
        volume += set.weight * set.reps * (set.weightUnit === 'lb' ? 0.45359237 : 1);
      }
      if (set.pr) prs += 1;
    }
  }
  return { sets, volume, prs, exercises: workout.exercises.length };
}
