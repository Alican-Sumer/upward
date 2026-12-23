import { describe, expect, it } from 'vitest';

import type { PastExercise, PastWorkout } from '../../src/myWorkoutsData';
import { personalRecords, recordWhen } from '../../src/personalRecords';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 15, 0).getTime();

function workout(daysAgo: number, exercises: PastExercise[]): PastWorkout {
  return {
    id: `w${daysAgo}`,
    routine: 'R',
    session: 'S',
    startedAt: NOW - daysAgo * DAY,
    durationSec: 3600,
    exercises,
  };
}

const kg = (weight: number, reps: number) => ({ weight, weightUnit: 'kg' as const, reps });
const lb = (weight: number, reps: number) => ({ weight, weightUnit: 'lb' as const, reps });

describe('personalRecords', () => {
  it('returns nothing for no history', () => {
    expect(personalRecords([], 'kg', NOW)).toEqual([]);
  });

  it('keeps the heaviest set per lift, heaviest lift first', () => {
    const records = personalRecords(
      [
        workout(10, [
          { name: 'Bench Press', sets: [kg(80, 5), kg(90, 2)] },
          { name: 'Squat', sets: [kg(120, 5)] },
        ]),
        workout(3, [{ name: 'Bench Press', sets: [kg(85, 8)] }]),
      ],
      'kg',
      NOW,
    );
    expect(records.map((r) => [r.lift, r.weight, r.reps, r.daysAgo])).toEqual([
      ['Squat', 120, 5, 10],
      ['Bench Press', 90, 2, 10],
    ]);
  });

  it('breaks a weight tie by reps, then by the earliest date', () => {
    const more = personalRecords(
      [workout(9, [{ name: 'Row', sets: [kg(60, 6)] }]), workout(2, [{ name: 'Row', sets: [kg(60, 8)] }])],
      'kg',
      NOW,
    );
    expect(more[0]).toMatchObject({ reps: 8, daysAgo: 2 });

    const same = personalRecords(
      [workout(2, [{ name: 'Row', sets: [kg(60, 8)] }]), workout(9, [{ name: 'Row', sets: [kg(60, 8)] }])],
      'kg',
      NOW,
    );
    expect(same[0]).toMatchObject({ reps: 8, daysAgo: 9 });
  });

  it('compares across units and shows the chosen unit to one decimal', () => {
    const records = personalRecords(
      [workout(5, [{ name: 'Deadlift', sets: [lb(225, 5), kg(100, 3)] }])],
      'lb',
      NOW,
    );
    // 225 lb ≈ 102.06 kg beats 100 kg.
    expect(records).toEqual([
      expect.objectContaining({ lift: 'Deadlift', weight: 225, unit: 'lb', reps: 5 }),
    ]);
    const inKg = personalRecords([workout(5, [{ name: 'Deadlift', sets: [lb(225, 5)] }])], 'kg', NOW);
    expect(inKg[0].weight).toBe(102.1);
  });

  it('skips timed exercises and sets without weight or reps', () => {
    const records = personalRecords(
      [
        workout(1, [
          { name: 'Plank', timed: true, sets: [kg(20, 60)] },
          { name: 'Pull-up', sets: [kg(0, 10)] },
          { name: 'Curl', sets: [kg(15, 0)] },
          { name: '  ', sets: [kg(50, 5)] },
        ]),
      ],
      'kg',
      NOW,
    );
    expect(records).toEqual([]);
  });

  it('merges names case-insensitively and keeps the newest spelling', () => {
    const records = personalRecords(
      [
        workout(20, [{ name: 'bench press', sets: [kg(100, 1)] }]),
        workout(1, [{ name: 'Bench Press ', sets: [kg(80, 5)] }]),
      ],
      'kg',
      NOW,
    );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ lift: 'Bench Press', weight: 100, daysAgo: 20 });
  });

  it('counts days by calendar day', () => {
    const lateYesterday = new Date(2026, 11, 21, 23, 30).getTime();
    const records = personalRecords(
      [{ ...workout(0, [{ name: 'Squat', sets: [kg(100, 5)] }]), startedAt: lateYesterday }],
      'kg',
      NOW,
    );
    expect(records[0].daysAgo).toBe(1);
  });
});

describe('recordWhen', () => {
  it.each([
    [0, 'Today'],
    [1, 'Yesterday'],
    [5, '5d ago'],
    [13, '13d ago'],
    [14, '2w ago'],
    [69, '10w ago'],
    [70, '2mo ago'],
    [365, '12mo ago'],
  ])('%i days → %s', (days, text) => {
    expect(recordWhen(days)).toBe(text);
  });
});
