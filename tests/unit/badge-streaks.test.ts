import { describe, expect, it } from 'vitest';

import { evaluateBadges } from '../../src/badges/evaluate';
import type { PastWorkout } from '../../src/myWorkoutsData';

function workout(day: string): PastWorkout {
  const [y, m, d] = day.split('-').map(Number);
  return {
    id: day,
    localDayKey: day,
    startedAt: new Date(y, m - 1, d, 18).getTime(),
    durationSec: 3000,
    exercises: [],
  } as unknown as PastWorkout;
}

const plan = { initial: 3, changes: [] };
const noon = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

describe('streak badges', () => {
  it('count rest days while each week meets its target', () => {
    // Mon/Wed/Fri for two weeks, then the first Monday of a third.
    const days = ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18', '2026-12-21'];
    const { stats, earned } = evaluateBadges(days.map(workout), noon('2026-12-21'), plan);
    expect(stats.dayStreak).toBe(15);
    expect(stats.weekStreak).toBe(2);
    expect(earned.has('streak-14')).toBe(true);
    expect(earned.has('streak-30')).toBe(false);
  });

  it('keep growing on rest days after the last workout', () => {
    const days = ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18'];
    const { stats } = evaluateBadges(days.map(workout), noon('2026-12-20'), plan);
    expect(stats.dayStreak).toBe(14);
  });

  it('stop when a week ends short', () => {
    const days = ['2026-12-07', '2026-12-14', '2026-12-28'];
    const { stats } = evaluateBadges(days.map(workout), noon('2026-12-28'), plan);
    // 7th–20th held (first week free, the 14th's week ended 1 of 3 on the 20th).
    expect(stats.dayStreak).toBe(14);
  });
});
