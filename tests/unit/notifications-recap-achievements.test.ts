import { describe, expect, it } from 'vitest';

import type { PastWorkout } from '../../src/myWorkoutsData';
import { badgeNote, biggestPr, justSavedWorkouts, prNote } from '../../src/notifications/achievements';
import { atLocal } from '../../src/notifications/dates';
import { groupThousands, planWeeklyRecap, recapBody, weekTotals, workoutsInWeek } from '../../src/notifications/recap';

const at = (day: number, hour = 10) => new Date(2026, 11, day, hour);
type Set = PastWorkout['exercises'][number]['sets'][number];
const w = (id: string, day: string, exercises: { name: string; sets: Set[] }[], durationSec = 3600): PastWorkout => ({
  id,
  routine: 'Upper A',
  session: 'Upper A',
  startedAt: atLocal(day, 9).getTime(),
  localDayKey: day,
  durationSec,
  exercises,
});

describe('weekly recap', () => {
  const history = [
    w('a', '2026-12-21', [{ name: 'Squat', sets: [{ weight: 100, reps: 10, weightUnit: 'kg', pr: true }] }]),
    w('b', '2026-12-23', [{ name: 'Bench', sets: [{ weight: 100, reps: 5, weightUnit: 'lb' }] }]),
    w('old', '2026-12-20', [{ name: 'Squat', sets: [{ weight: 90, reps: 10, weightUnit: 'kg' }] }]),
  ];

  it('counts only this week (Monday to Sunday)', () => {
    expect(workoutsInWeek(history, '2026-12-24').map((x) => x.id)).toEqual(['a', 'b']);
    const totals = weekTotals(workoutsInWeek(history, '2026-12-24'));
    expect(totals.workouts).toBe(2);
    expect(totals.prs).toBe(1);
    expect(Math.round(totals.volumeKg)).toBe(1000 + 227);
  });

  it('goes out Sunday at 7 PM with workouts, kg moved and PRs', () => {
    const recap = planWeeklyRecap({ history, now: at(24) });
    expect(recap).toMatchObject({
      id: 'weekly-recap-2026-12-21',
      title: 'Your week',
      body: '2 workouts, 1,227 kg moved, 1 PR. Share your week?',
      fireAt: atLocal('2026-12-27', 19).getTime(),
      level: 'passive',
      threadId: 'upward.week',
    });
  });

  it('is skipped without a workout this week, and once Sunday 7 PM has passed', () => {
    expect(planWeeklyRecap({ history: history.slice(2), now: at(24) })).toBeNull();
    expect(planWeeklyRecap({ history, now: at(27, 19) })).toBeNull();
  });

  it('formats in pounds for pound users, and leaves out what is zero', () => {
    expect(recapBody({ workouts: 1, volumeKg: 1000, prs: 0 }, 'lb')).toBe('1 workout, 2,205 lb moved. Share your week?');
    expect(groupThousands(31200)).toBe('31,200');
  });
});

describe('new PR', () => {
  const earlier = w('1', '2026-12-14', [
    { name: 'Squat', sets: [{ weight: 135, reps: 5, weightUnit: 'kg' }] },
    { name: 'Curl', sets: [{ weight: 15, reps: 10, weightUnit: 'kg' }] },
  ]);
  const today = w('2', '2026-12-22', [
    { name: 'Squat', sets: [{ weight: 140, reps: 5, weightUnit: 'kg', pr: true }] },
    { name: 'Curl', sets: [{ weight: 17.5, reps: 8, weightUnit: 'kg', pr: true }] },
  ]);

  it('finds workouts that were just saved, not imports or syncs of old ones', () => {
    const now = today.startedAt + 3600_000 + 60_000;
    expect(justSavedWorkouts([today, earlier], new Set(['1']), now).map((x) => x.id)).toEqual(['2']);
    expect(justSavedWorkouts([today, earlier], new Set(['1', '2']), now)).toEqual([]);
    expect(justSavedWorkouts([earlier], new Set(), now)).toEqual([]);
  });

  it('picks the biggest PR, one per workout (relative gain)', () => {
    const pr = biggestPr(today, [today, earlier]);
    // Curl +2.5 on 15 (17%) beats squat +5 on 135 (4%).
    expect(pr).toMatchObject({ exercise: 'Curl', weight: 17.5, reps: 8, gain: 2.5 });
    const note = prNote(today, pr!);
    expect(note).toMatchObject({
      id: 'achievement-pr-2',
      title: 'New personal record',
      body: 'Curl 17.5 kg × 8. That’s 2.5 kg more than your best.',
      path: '/my-workouts/2',
      fireAt: null,
      level: 'active',
    });
  });

  it('is null without a PR', () => {
    expect(biggestPr(earlier, [earlier])).toBeNull();
  });
});

describe('badges', () => {
  const b = (id: string, name: string) => ({ id, name, detail: 'Kept a 7-day streak' });

  it('shows one badge with its detail and the tally', () => {
    expect(badgeNote([b('full-week', 'Full Week')], 5, 65)).toMatchObject({
      title: 'Badge earned: Full Week',
      body: 'Kept a 7-day streak. 5 of 65 badges earned.',
      path: '/badges?badge=full-week',
      level: 'passive',
    });
  });

  it('folds several into one', () => {
    const note = badgeNote([b('a', 'A'), b('b', 'B'), b('c', 'C'), b('d', 'D')], 9, 65);
    expect(note?.title).toBe('4 badges earned');
    expect(note?.body).toBe('A, B, C and more. 9 of 65 badges earned.');
    expect(note?.path).toBe('/badges');
    expect(badgeNote([], 0, 65)).toBeNull();
  });
});
