import { describe, expect, it } from 'vitest';

import { workoutTotals, type PastWorkout } from '../../src/myWorkoutsData';

describe('workoutTotals', () => {
  it('converts pounds to kilograms for total volume without changing displayed set units', () => {
    const workout: PastWorkout = {
      id: 'workout-1',
      routine: 'Strength',
      session: 'Upper',
      startedAt: 0,
      durationSec: 1800,
      exercises: [
        {
          name: 'Bench Press',
          sets: [
            { weight: 100, weightUnit: 'lb', reps: 5 },
            { weight: 20, weightUnit: 'kg', reps: 5 },
          ],
        },
      ],
    };

    expect(workoutTotals(workout)).toEqual({
      sets: 2,
      volume: 100 + 100 * 5 * 0.45359237,
      prs: 0,
      exercises: 1,
    });
    expect(workout.exercises[0].sets[0].weightUnit).toBe('lb');
  });

  it('excludes timed sets from weight volume', () => {
    const workout: PastWorkout = {
      id: 'workout-2',
      routine: 'Conditioning',
      session: 'Core',
      startedAt: 0,
      durationSec: 900,
      exercises: [
        {
          name: 'Plank',
          timed: true,
          sets: [{ weight: 0, weightUnit: 'kg', reps: 45 }],
        },
      ],
    };

    expect(workoutTotals(workout)).toMatchObject({ sets: 1, volume: 0, exercises: 1 });
  });
});
