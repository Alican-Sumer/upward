import { describe, expect, it } from 'vitest';

import type { PastWorkout } from '../../src/myWorkoutsData';
import { atLocal, isTrainingDay, weekOf, weekdayOf } from '../../src/notifications/dates';
import {
  canSnooze,
  guessUpNext,
  planWorkoutReminders,
  reminderCopy,
  SNOOZE_MS,
  snoozeOf,
  upNextFor,
} from '../../src/notifications/reminder';

// December 2026: Tue 22, Wed 23, Fri 25, Mon 28.
const at = (day: number, hour = 8, minute = 0) => new Date(2026, 11, day, hour, minute);
const workout = (id: string, routine: string, day: string, extra: Partial<PastWorkout> = {}): PastWorkout => ({
  id,
  routine,
  session: routine,
  startedAt: atLocal(day, 9).getTime(),
  localDayKey: day,
  durationSec: 55 * 60,
  exercises: [
    { name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg' }, { weight: 82.5, reps: 6, weightUnit: 'kg' }] },
    { name: 'Row', sets: [{ weight: 60, reps: 10, weightUnit: 'kg' }] },
  ],
  ...extra,
});

describe('dates', () => {
  it('knows weekdays and Monday-to-Sunday weeks', () => {
    expect(weekdayOf(at(22))).toBe('Tue');
    expect(weekdayOf(at(27))).toBe('Sun');
    expect(weekOf('2026-12-27')).toEqual({ monday: '2026-12-21', sunday: '2026-12-27' });
    expect(isTrainingDay('2026-12-23', ['Mon', 'Wed'])).toBe(true);
    expect(isTrainingDay('2026-12-22', ['Mon', 'Wed'])).toBe(false);
    expect(isTrainingDay('2026-12-22', [])).toBe(true);
  });
});

describe('workout reminders', () => {
  const base = { hour: 7, minute: 30, trainingDays: ['Mon', 'Wed', 'Fri'] as const, upNext: null, horizonDays: 7 };

  it('is scheduled per date, on training days only', () => {
    const notes = planWorkoutReminders({ ...base, trainingDays: [...base.trainingDays], now: at(22), workoutDays: new Set() });
    expect(notes.map((note) => note.id)).toEqual([
      'workout-reminder-2026-12-23',
      'workout-reminder-2026-12-25',
      'workout-reminder-2026-12-28',
    ]);
    expect(notes[0]).toMatchObject({
      fireAt: atLocal('2026-12-23', 7, 30).getTime(),
      categoryId: 'workout_reminder',
      threadId: 'upward.reminders',
      level: 'active',
      path: '/workout',
      extra: { day: '2026-12-23', hour: 7, minute: 30 },
    });
  });

  it('skips today once trained (and days already trained)', () => {
    const notes = planWorkoutReminders({
      ...base,
      trainingDays: [...base.trainingDays],
      now: at(23, 6),
      workoutDays: new Set(['2026-12-23']),
    });
    expect(notes.map((note) => note.extra?.day)).toEqual(['2026-12-25', '2026-12-28']);
  });

  it('skips today once its time has passed', () => {
    const notes = planWorkoutReminders({ ...base, trainingDays: [...base.trainingDays], now: at(23, 9), workoutDays: new Set() });
    expect(notes[0].extra?.day).toBe('2026-12-25');
  });

  it('goes out every day when no training days are chosen', () => {
    const notes = planWorkoutReminders({ ...base, trainingDays: [], now: at(22, 6), workoutDays: new Set() });
    expect(notes).toHaveLength(7);
    expect(notes[0].extra?.day).toBe('2026-12-22');
  });

  it('can replace one day with a coaching note (sleep shield)', () => {
    const notes = planWorkoutReminders({
      ...base,
      trainingDays: [...base.trainingDays],
      now: at(23, 6),
      workoutDays: new Set(),
      overrides: { '2026-12-23': { title: 'Two short nights', body: 'Holding steady.', level: 'passive', kind: 'coaching' } },
    });
    expect(notes[0]).toMatchObject({ title: 'Two short nights', level: 'passive', kind: 'coaching' });
    expect(notes[1].title).toBe('Today’s workout is ready');
  });

  it('stays within the horizon (iOS keeps at most 64 pending)', () => {
    const notes = planWorkoutReminders({ hour: 7, minute: 0, trainingDays: [], upNext: null, now: at(22, 6), workoutDays: new Set() });
    expect(notes.length).toBeLessThanOrEqual(21);
  });
});

describe('reminder copy', () => {
  it('names the routine up next, alternating a split', () => {
    const history = [
      workout('3', 'Upper A', '2026-12-21'),
      workout('2', 'Lower B', '2026-12-18'),
      workout('1', 'Upper A', '2026-12-16'),
    ];
    const upNext = guessUpNext(history);
    expect(upNext?.name).toBe('Lower B');
    expect(reminderCopy(upNext)).toEqual({
      title: 'Today: Lower B',
      body: '2 exercises, about 55 min. Bench Press is up first at 82.5 kg.',
    });
  });

  it('falls back to a generic reminder without history, ignoring empty workouts', () => {
    expect(guessUpNext([])).toBeNull();
    expect(guessUpNext([workout('1', 'Empty Workout', '2026-12-21', { session: 'Freestyle' })])).toBeNull();
    expect(reminderCopy(null).title).toBe('Today’s workout is ready');
  });
});

describe('snooze', () => {
  it('reminds once more in an hour, and only once', () => {
    const now = at(23, 7).getTime();
    const snoozed = snoozeOf({ title: 'Today: Upper A', body: '6 exercises.' }, now);
    expect(snoozed).toMatchObject({ fireAt: now + SNOOZE_MS, title: 'Today: Upper A', extra: { snoozed: 1 } });
    expect(SNOOZE_MS).toBe(3_600_000);
    expect(canSnooze('snooze', {})).toBe(true);
    expect(canSnooze('snooze', snoozed.extra)).toBe(false);
    expect(canSnooze('start', {})).toBe(false);
  });
});

describe('upNextFor', () => {
  const routines = [
    { id: 'push', name: 'Push', exercises: [{ name: 'Bench Press', sets: 3 }, { name: 'Dips', sets: 3 }] },
    { id: 'legs', name: 'Leg Day', exercises: [{ name: 'Squat', sets: 4 }] },
  ];

  it('names the saved routine done least recently, like the widget', () => {
    const history = [workout('w1', 'Push', '2026-12-21'), workout('w2', 'Avatar test 5', '2026-12-22')];
    const next = upNextFor(routines, history);
    expect(next?.name).toBe('Leg Day');
    expect(next?.routineId).toBe('legs');
    expect(next?.exercises).toBe(1);
  });

  it('carries the first exercise as last logged', () => {
    const history = [workout('w1', 'Leg Day', '2026-12-21')];
    const next = upNextFor(routines, history);
    expect(next?.name).toBe('Push');
    expect(next?.first).toEqual({ name: 'Bench Press', weight: 82.5, unit: 'kg' });
  });

  it('falls back to the history guess without saved routines', () => {
    const history = [workout('w1', 'Upper A', '2026-12-21'), workout('w2', 'Lower B', '2026-12-22')];
    expect(upNextFor([], history)).toEqual(guessUpNext(history));
  });

  it('puts the routine id on reminders so Start can begin it', () => {
    const notes = planWorkoutReminders({
      now: at(22, 6),
      hour: 7,
      minute: 0,
      trainingDays: ['Tue'],
      workoutDays: new Set(),
      upNext: upNextFor(routines, []),
    });
    expect(notes[0].path).toBe('/workout');
    expect(notes[0].extra).toMatchObject({ routineId: 'push' });
    expect(notes[0].title).toBe('Today: Push');
  });
});
