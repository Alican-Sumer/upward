import { describe, expect, it } from 'vitest';

import { buildTimeline, FRIENDS_TTL_MS, TIMELINE_DAYS, type WidgetInput, type WidgetWorkout } from '../../src/widgets/snapshot';

const at = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute);

function workout(day: number): WidgetWorkout {
  return {
    id: `w${day}`,
    routine: 'Upper A',
    startedAt: at(day, 9).getTime(),
    localDayKey: `2026-12-${String(day).padStart(2, '0')}`,
    exercises: [{ name: 'Bench Press', sets: [{ weight: 80, weightUnit: 'kg', reps: 5 }] }],
  };
}

function input(overrides: Partial<WidgetInput> = {}): WidgetInput {
  return {
    account: 'ready',
    workouts: [],
    plan: { initial: 3, changes: [] },
    trainingDays: [],
    routines: [],
    friends: [],
    unit: 'kg',
    images: '',
    ...overrides,
  };
}

describe('widget timeline', () => {
  it('is a single entry when signed out or loading', () => {
    const now = at(22);
    expect(buildTimeline(input({ account: 'signedOut' }), now)).toHaveLength(1);
    expect(buildTimeline(input({ account: 'loading' }), now)[0].date).toBe(now);
  });

  it('schedules every local midnight for the next week, in order', () => {
    const now = at(22, 15, 30);
    const entries = buildTimeline(input({ workouts: [workout(21), workout(22)] }), now);
    expect(entries).toHaveLength(1 + TIMELINE_DAYS);
    expect(entries[0].date).toBe(now);
    const midnights = entries.slice(1).map((entry) => entry.date);
    expect(midnights.map((date) => [date.getDate(), date.getHours(), date.getMinutes()])).toEqual(
      [23, 24, 25, 26, 27, 28, 29].map((day) => [day, 0, 0]),
    );
    for (let i = 1; i < entries.length; i += 1) {
      expect(entries[i].date.getTime()).toBeGreaterThan(entries[i - 1].date.getTime());
    }
  });

  it('grows the streak each day and moves "today" along the strip', () => {
    const entries = buildTimeline(input({ workouts: [workout(14), workout(16), workout(18), workout(21)] }), at(22));
    expect(entries.slice(0, 3).map((entry) => entry.props.streak)).toEqual([9, 10, 11]);
    expect(entries[1].props.week.find((day) => day.today)?.n).toBe(23);
  });

  it('turns at risk on the last day and ends a short week’s streak on Monday', () => {
    // Last week met its target; this week has 1 of 3 by Tuesday and nothing after.
    const entries = buildTimeline(input({ workouts: [workout(14), workout(16), workout(18), workout(21)] }), at(22));
    const byDay = new Map(entries.map((entry) => [entry.date.getDate(), entry.props]));
    expect(byDay.get(25)).toMatchObject({ status: 'onTrack', weekLine: '1 of 3 this week' });
    expect(byDay.get(26)).toMatchObject({ status: 'atRisk', weekLine: '2 to go by Sunday', chip: 'SATURDAY' });
    expect(byDay.get(27)).toMatchObject({ status: 'missed', weekLine: 'Fresh start Monday' });
    expect(byDay.get(28)).toMatchObject({ state: 'empty', streak: 0, count: 0, message: 'Log a workout to start a new streak' });
    // Monday's strip is the new week, with nothing done yet.
    expect(byDay.get(28)?.week.map((day) => day.n)).toEqual([28, 29, 30, 31, 1, 2, 3]);
    expect(byDay.get(28)?.week.some((day) => day.done)).toBe(false);
  });

  it('keeps a met week safe through Sunday into the next week', () => {
    const entries = buildTimeline(input({ workouts: [workout(21), workout(22), workout(23)] }), at(23, 20));
    const byDay = new Map(entries.map((entry) => [entry.date.getDate(), entry.props]));
    expect(byDay.get(27)).toMatchObject({ status: 'done', streak: 7 });
    expect(byDay.get(28)).toMatchObject({ state: 'ready', streak: 8, count: 0, status: 'onTrack' });
  });

  it('drops friends training now once their presence would be stale', () => {
    const friends = [{ uid: 'u1', name: 'Maya', doing: 'Legs' }];
    const now = at(22, 10);
    const entries = buildTimeline(input({ workouts: [workout(22)], friends }), now);
    expect(entries[0].props.friends).toHaveLength(1);
    expect(entries[1].date.getTime()).toBe(now.getTime() + FRIENDS_TTL_MS);
    expect(entries[1].props.friends).toEqual([]);
    expect(entries.slice(1).every((entry) => entry.props.friends.length === 0)).toBe(true);
    // Late in the evening the midnight entry clears them first.
    expect(buildTimeline(input({ workouts: [workout(22)], friends }), at(22, 23, 30))).toHaveLength(1 + TIMELINE_DAYS);
  });
});
