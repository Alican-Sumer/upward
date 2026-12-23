import { describe, expect, it } from 'vitest';

import {
  evaluateSleepReadiness,
  type HistoricalSession,
  recommendNextSet,
} from '../../shared/progression';
import { nightlySleepHours, sleepWindowStart } from '../../src/onboarding/sleepNights';

// Apple Health sleep values.
const IN_BED = 0;
const AWAKE = 2;
const CORE = 3;
const DEEP = 4;

/** A local time `daysAgo` days before 2026-12-22 at hh:mm. */
const at = (daysAgo: number, hh: number, mm = 0) => new Date(2026, 11, 22 - daysAgo, hh, mm);
const NOW = at(0, 9); // Tuesday 09:00, just after last night.
const asleep = (from: Date, to: Date, value = CORE) => ({ start: from, end: to, value });

describe('nightlySleepHours', () => {
  it('splits sleep into nights that end at 18:00, oldest first', () => {
    const hours = nightlySleepHours(
      [
        asleep(at(3, 23), at(2, 7)), // 8h
        asleep(at(2, 23), at(1, 6)), // 7h
        asleep(at(1, 23), at(0, 4)), // 5h, last night
      ],
      NOW,
    );
    expect(hours).toEqual([8, 7, 5]);
  });

  it('counts sleep recorded by both iPhone and Watch only once', () => {
    const hours = nightlySleepHours(
      [
        asleep(at(1, 23), at(0, 5)), // iPhone: 6h
        asleep(at(1, 23, 30), at(0, 6), DEEP), // Watch overlaps, ends later
      ],
      NOW,
    );
    expect(hours).toEqual([7]);
  });

  it('ignores in-bed and awake time', () => {
    const hours = nightlySleepHours(
      [
        { start: at(1, 22), end: at(0, 7), value: IN_BED },
        asleep(at(1, 23), at(0, 3)),
        { start: at(0, 3), end: at(0, 4), value: AWAKE },
        asleep(at(0, 4), at(0, 6)),
      ],
      NOW,
    );
    expect(hours).toEqual([6]);
  });

  it('leaves out nights with nothing recorded instead of counting 0 hours', () => {
    const hours = nightlySleepHours([asleep(at(3, 23), at(2, 7)), asleep(at(1, 23), at(0, 6))], NOW);
    expect(hours).toEqual([8, 7]);
  });

  it('is null with no sleep at all (no access, or nothing recorded)', () => {
    expect(nightlySleepHours([], NOW)).toBeNull();
    expect(nightlySleepHours([{ start: at(1, 22), end: at(0, 7), value: IN_BED }], NOW)).toBeNull();
  });

  it('ignores sleep older than the 3 nights', () => {
    const hours = nightlySleepHours([asleep(at(5, 23), at(4, 7)), asleep(at(1, 23), at(0, 7))], NOW);
    expect(hours).toEqual([8]);
  });

  it('leaves afternoon naps out, so a nap can’t pass for a short night', () => {
    const evening = at(0, 19);
    const hours = nightlySleepHours(
      [
        asleep(at(3, 23), at(2, 4)), // 5h, the oldest night
        asleep(at(2, 14), at(2, 15)), // a nap; no watch that night
        asleep(at(1, 23), at(0, 7)), // 8h, last night
      ],
      evening,
    );
    expect(hours).toEqual([5, 8]);
    expect(evaluateSleepReadiness(hours).lowReadiness).toBe(false);
  });

  it('queries from 18:00 three days back', () => {
    expect(sleepWindowStart(NOW)).toEqual(at(3, 18));
  });

  it('feeds the readiness check: two short nights out of three trip it', () => {
    const short = nightlySleepHours(
      [asleep(at(3, 23), at(2, 7)), asleep(at(1, 1), at(1, 6)), asleep(at(0, 1), at(0, 6, 30))],
      NOW,
    );
    expect(short).toEqual([8, 5, 5.5]);
    expect(evaluateSleepReadiness(short).lowReadiness).toBe(true);

    const fine = nightlySleepHours([asleep(at(1, 1), at(1, 6)), asleep(at(1, 23), at(0, 7))], NOW);
    expect(fine).toEqual([5, 8]); // one short night isn't enough
    expect(evaluateSleepReadiness(fine).lowReadiness).toBe(false);
    expect(evaluateSleepReadiness(null).lowReadiness).toBe(false);
  });
});

describe('recommendNextSet with the sleep shield', () => {
  // A clean session that would normally earn more weight.
  const sessions = (weight: number): HistoricalSession[] => [
    {
      workoutId: 1,
      completedAt: 1000,
      sets: [
        { setNumber: 1, weight, reps: 10, rir: 2.5, weightUnit: 'kg' },
        { setNumber: 2, weight, reps: 10, rir: 2, weightUnit: 'kg' },
      ],
    },
  ];
  const bench = (lowReadiness?: boolean) =>
    recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions: sessions(60),
      tier: 'beginner',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
      lowReadiness,
    });

  it('holds a compound lift at last time’s weight and reps after short sleep', () => {
    expect(bench().action).toBe('increaseLoad'); // the normal day
    const rec = bench(true);
    expect(rec.action).toBe('hold');
    expect(rec.weight).toBe(60);
    expect(rec.reps).toBe(10);
    expect(rec.celebrate).toBe(false);
    expect(rec.headline).toBe('Hold 60 kg');
    expect(rec.reason).toMatch(/short sleep/i);
  });

  it('holds a bodyweight compound at last time’s reps', () => {
    const pullUps = (lowReadiness: boolean) =>
      recommendNextSet({
        exerciseName: 'Pull-Up',
        equipment: 'body only',
        repRange: { min: 6, max: 10 },
        setNumber: 1,
        sessions: sessions(0),
        tier: 'beginner',
        goal: 'buildMuscle',
        unit: 'kg',
        defaultWeight: 0,
        lowReadiness,
      });
    expect(pullUps(false).reps).toBe(11);
    expect(pullUps(true)).toMatchObject({ action: 'hold', reps: 10, headline: 'Match 10 reps' });
  });

  it('lets isolation lifts progress as normal', () => {
    const raise = (lowReadiness: boolean) =>
      recommendNextSet({
        exerciseName: 'Side Lateral Raise',
        equipment: 'dumbbell',
        repRange: { min: 8, max: 10 },
        setNumber: 1,
        sessions: sessions(10),
        tier: 'beginner',
        goal: 'buildMuscle',
        unit: 'kg',
        defaultWeight: 5,
        lowReadiness,
      });
    expect(raise(true)).toEqual(raise(false));
    expect(raise(true).action).not.toBe('hold');
  });

  it('holds instead of resetting after two missed sessions (sleep explains the misses)', () => {
    const missed: HistoricalSession[] = [
      { workoutId: 2, completedAt: 2000, sets: [{ setNumber: 1, weight: 60, reps: 5, weightUnit: 'kg' }] },
      { workoutId: 1, completedAt: 1000, sets: [{ setNumber: 1, weight: 60, reps: 5, weightUnit: 'kg' }] },
    ];
    const rec = recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions: missed,
      tier: 'beginner',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
      lowReadiness: true,
    });
    expect(rec.action).toBe('hold');
    expect(rec.weight).toBe(60);
  });

  it('changes nothing on a first-ever set', () => {
    const rec = recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions: [],
      tier: 'beginner',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
      lowReadiness: true,
    });
    expect(rec.action).toBe('firstTime');
  });
});
