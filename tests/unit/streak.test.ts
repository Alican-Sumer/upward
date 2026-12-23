import { describe, expect, it } from 'vitest';

import { goalPlanFrom, summarizeStreak, targetForWeek, weekStartOf, dayNumber } from '../../shared/streak';

const plan3 = { initial: 3, changes: [] };

// December 2026: Mon 7, Mon 14, Mon 21, Mon 28.
describe('summarizeStreak', () => {
  it('is 0 with no workouts', () => {
    const s = summarizeStreak([], '2026-12-22', plan3);
    expect(s.current).toBe(0);
    expect(s.startDay).toBeNull();
    expect(s.thisWeek).toMatchObject({ count: 0, target: 3, remaining: 3 });
  });

  it('starts on the first workout and counts rest days', () => {
    const s = summarizeStreak(['2026-12-15'], '2026-12-17', plan3);
    expect(s.current).toBe(3);
    expect(s.startDay).toBe('2026-12-15');
  });

  it('gives the first week free, then needs the target each week', () => {
    // Week of the 7th: one workout (free). Week of the 14th: three. Today the 22nd.
    const days = ['2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18'];
    const s = summarizeStreak(days, '2026-12-22', plan3);
    expect(s.startDay).toBe('2026-12-11');
    expect(s.current).toBe(12);
  });

  it('can’t break mid-week, only when a week ends short', () => {
    const days = ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14'];
    // Mid-week with 1 of 3: still alive.
    expect(summarizeStreak(days, '2026-12-19', plan3).current).toBe(13);
    // The week of the 14th ended with 1 of 3: broken by Monday the 21st.
    const after = summarizeStreak(days, '2026-12-21', plan3);
    expect(after.current).toBe(0);
    expect(after.longest).toBe(14);
  });

  it('restarts at the next workout after a broken week', () => {
    const days = ['2026-12-07', '2026-12-14', '2026-12-23'];
    const s = summarizeStreak(days, '2026-12-24', plan3);
    expect(s.startDay).toBe('2026-12-23');
    expect(s.current).toBe(2);
  });

  it('breaks after a week with no workouts', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
    expect(summarizeStreak(days, '2026-12-16', plan3).current).toBe(0);
  });

  it('counts distinct days, not sessions', () => {
    const days = ['2026-12-07', '2026-12-14', '2026-12-14', '2026-12-15'];
    const s = summarizeStreak(days, '2026-12-16', plan3);
    expect(s.thisWeek.count).toBe(2);
  });

  it('reports what this week still needs', () => {
    const days = ['2026-12-21'];
    const monday = summarizeStreak(days, '2026-12-21', plan3).thisWeek;
    expect(monday).toMatchObject({ count: 1, remaining: 2, openDays: 6, reachable: true });
    const sunday = summarizeStreak(days, '2026-12-27', plan3).thisWeek;
    expect(sunday).toMatchObject({ remaining: 2, openDays: 1, reachable: false });
  });

  it('counts weeks in a row that met the target', () => {
    const days = [
      '2026-12-07', '2026-12-08', '2026-12-09',
      '2026-12-14', '2026-12-15', '2026-12-16',
      '2026-12-21',
    ];
    const s = summarizeStreak(days, '2026-12-22', plan3);
    expect(s.currentWeeks).toBe(2);
    expect(s.longestWeeks).toBe(2);
  });
});

describe('targetForWeek', () => {
  const week = (key: string) => weekStartOf(dayNumber(key));

  it('applies a raise from the next week', () => {
    const plan = { initial: 2, changes: [{ goal: 4, day: '2026-12-16' }] };
    expect(targetForWeek(plan, week('2026-12-16'))).toBe(2);
    expect(targetForWeek(plan, week('2026-12-21'))).toBe(4);
  });

  it('applies a cut straight away', () => {
    const plan = { initial: 4, changes: [{ goal: 2, day: '2026-12-16' }] };
    expect(targetForWeek(plan, week('2026-12-14'))).toBe(2);
    expect(targetForWeek(plan, week('2026-12-07'))).toBe(4);
  });

  it('keeps a streak alive through a mid-week cut', () => {
    const plan = { initial: 4, changes: [{ goal: 2, day: '2026-12-19' }] };
    const days = ['2026-12-07', '2026-12-14', '2026-12-16'];
    expect(summarizeStreak(days, '2026-12-21', plan).current).toBe(15);
  });
});

describe('goalPlanFrom', () => {
  const toKey = (at: number) => new Date(at).toISOString().slice(0, 10);

  it('uses the current goal when there is no history', () => {
    expect(goalPlanFrom(4, undefined, toKey)).toEqual({ initial: 4, changes: [] });
    expect(goalPlanFrom(undefined, [], toKey)).toEqual({ initial: 3, changes: [] });
  });

  it('turns history into an initial goal and dated changes', () => {
    const plan = goalPlanFrom(5, [
      { goal: 5, at: Date.UTC(2026, 11, 16) },
      { goal: 3, at: Date.UTC(2026, 10, 1) },
      { bad: true },
    ], toKey);
    expect(plan).toEqual({ initial: 3, changes: [{ goal: 5, day: '2026-12-16' }] });
  });

  it('clamps goals to 1–7', () => {
    expect(goalPlanFrom(12, undefined, toKey).initial).toBe(7);
    expect(goalPlanFrom(0, undefined, toKey).initial).toBe(1);
  });
});
