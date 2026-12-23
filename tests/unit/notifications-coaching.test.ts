import { describe, expect, it } from 'vitest';

import {
  bestMonthlyGain,
  calibrationCandidate,
  EMPTY_COACHING,
  GRADUATION_ENABLED,
  graduatedCandidate,
  importFinishedCandidate,
  pickCoaching,
  rechargeCandidate,
  reconcileCoaching,
  sleepShieldOverride,
  weeklyProgressCandidate,
  welcomeBackCandidate,
  type CoachingCandidate,
  type CoachingKind,
} from '../../src/notifications/coaching';
import { atLocal } from '../../src/notifications/dates';
import type { Weekday } from '../../shared/contracts';

// December 2026: Mon 21, Tue 22, Wed 23, Thu 24, Fri 25, Sat 26, Sun 27.
const at = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute);
const MWF: Weekday[] = ['Mon', 'Wed', 'Fri'];
const candidate = (coaching: CoachingKind, day: string): CoachingCandidate => ({
  coaching,
  day,
  note: {
    id: `coaching-${coaching}-${day}`,
    kind: 'coaching',
    title: coaching,
    body: '',
    path: '/workout',
    fireAt: atLocal(day, 7).getTime(),
    threadId: 'upward.coaching',
    level: 'passive',
  },
});

describe('one coaching notification a day', () => {
  it('keeps the highest-priority note on a day', () => {
    const picked = pickCoaching(
      [candidate('calibration', '2026-12-23'), candidate('recharge', '2026-12-23'), candidate('welcomeBack', '2026-12-25')],
      { trainingDays: MWF, sentDays: [] },
    );
    expect(picked.map((c) => c.coaching)).toEqual(['recharge', 'welcomeBack']);
  });

  it('never goes out on a rest day unless the board allows it', () => {
    const picked = pickCoaching(
      [candidate('calibration', '2026-12-24'), candidate('weeklyProgress', '2026-12-27')],
      { trainingDays: MWF, sentDays: [] },
    );
    // Thursday is a rest day; weekly progress is timed for Sunday regardless.
    expect(picked.map((c) => c.coaching)).toEqual(['weeklyProgress']);
  });

  it('skips days that already had one', () => {
    const picked = pickCoaching([candidate('recharge', '2026-12-23')], { trainingDays: MWF, sentDays: ['2026-12-23'] });
    expect(picked).toEqual([]);
  });

  it('never caps an import finishing (it answers what they just did)', () => {
    const picked = pickCoaching([candidate('importFinished', '2026-12-24')], { trainingDays: MWF, sentDays: ['2026-12-24'] });
    expect(picked).toHaveLength(1);
  });

  it('turns delivered notes into sent days and limits', () => {
    const state = reconcileCoaching(
      {
        ...EMPTY_COACHING,
        scheduled: [
          { id: 'x', coaching: 'recharge', day: '2026-12-23', fireAt: atLocal('2026-12-23', 7, 30).getTime() },
          { id: 'y', coaching: 'welcomeBack', day: '2026-12-25', fireAt: atLocal('2026-12-25', 18, 45).getTime(), key: '2026-12-01' },
        ],
      },
      at(24),
    );
    expect(state.sentDays).toEqual(['2026-12-23']);
    expect(state.lastRechargeAt).toBe(atLocal('2026-12-23', 7, 30).getTime());
    expect(state.scheduled.map((s) => s.id)).toEqual(['y']);
    expect(state.welcomedAfter).toBeNull();
  });
});

describe('recharge week', () => {
  const deload = {
    recommended: true as const,
    decliningLifts: ['Bench', 'Squat'],
    setReductionPct: 50,
    loadReductionPct: 10,
    headline: 'Time for a recharge week?',
    reason: 'Bench & Squat dipped ≥4% over your last couple sessions.',
    protocol: 'Keep your lifts & schedule · −50% sets · −10% weight · keep it smooth.',
  };

  it('goes out the next training-day morning at 7:30', () => {
    const c = rechargeCandidate({ deload, now: at(23, 19), trainingDays: MWF, state: EMPTY_COACHING });
    expect(c?.day).toBe('2026-12-25');
    expect(c?.note.fireAt).toBe(atLocal('2026-12-25', 7, 30).getTime());
    expect(c?.note.title).toBe('Time for a recharge week?');
    expect(c?.note.body).toBe(
      'Bench & Squat dipped ≥4% over your last couple sessions. Keep your lifts & schedule · −50% sets · −10% weight.',
    );
    expect(c?.note.level).toBe('active');
  });

  it('at most once per 3 weeks, and never without a signal', () => {
    const recent = { ...EMPTY_COACHING, lastRechargeAt: at(10).getTime() };
    expect(rechargeCandidate({ deload, now: at(23), trainingDays: MWF, state: recent })).toBeNull();
    expect(rechargeCandidate({ deload: null, now: at(23), trainingDays: MWF, state: EMPTY_COACHING })).toBeNull();
  });
});

describe('sleep shield morning', () => {
  it('on a training day after two short nights', () => {
    expect(sleepShieldOverride({ sleepHours: [5, 7.5, 5.5], now: at(23, 6), trainingDays: MWF })).toMatchObject({
      day: '2026-12-23',
      title: 'Two short nights',
    });
  });

  it('not on rest days, nor after enough sleep', () => {
    expect(sleepShieldOverride({ sleepHours: [5, 5, 5], now: at(24, 6), trainingDays: MWF })).toBeNull();
    expect(sleepShieldOverride({ sleepHours: [7, 5, 8], now: at(23, 6), trainingDays: MWF })).toBeNull();
    expect(sleepShieldOverride({ sleepHours: null, now: at(23, 6), trainingDays: MWF })).toBeNull();
  });
});

describe('welcome back', () => {
  it('on the first training day more than 14 days after the last workout, at 6:45 PM', () => {
    const c = welcomeBackCandidate({ lastWorkoutDay: '2026-12-04', now: at(21, 9), trainingDays: MWF, state: EMPTY_COACHING, routine: 'Upper A' });
    expect(c?.day).toBe('2026-12-21');
    expect(c?.note.fireAt).toBe(atLocal('2026-12-21', 18, 45).getTime());
    expect(c?.note.body).toBe('It’s been 17 days. Your lifts are eased 5% today so your return feels smooth, then progress picks up again.');
    expect(c?.note.actionLabel).toBe('Start Upper A');
  });

  it('waits until the layoff is long enough, and once per layoff', () => {
    const early = welcomeBackCandidate({ lastWorkoutDay: '2026-12-15', now: at(21), trainingDays: MWF, state: EMPTY_COACHING });
    expect(early?.day).toBe('2026-12-30');
    const welcomed = { ...EMPTY_COACHING, welcomedAfter: '2026-12-04' };
    expect(welcomeBackCandidate({ lastWorkoutDay: '2026-12-04', now: at(21), trainingDays: MWF, state: welcomed })).toBeNull();
  });
});

describe('calibration set', () => {
  it('a minute after the reminder on the next training day, every 28+ days', () => {
    const c = calibrationCandidate({ lift: 'Leg Press', now: at(22), hour: 7, minute: 0, trainingDays: MWF, state: EMPTY_COACHING });
    expect(c?.day).toBe('2026-12-23');
    expect(c?.note.fireAt).toBe(atLocal('2026-12-23', 7, 1).getTime());
    expect(c?.note.body).toContain('Leg Press');
    const recent = { ...EMPTY_COACHING, lastCalibrationAt: at(1).getTime() };
    expect(calibrationCandidate({ lift: 'Leg Press', now: at(22), hour: 7, minute: 0, trainingDays: MWF, state: recent })).toBeNull();
    expect(calibrationCandidate({ lift: null, now: at(22), hour: 7, minute: 0, trainingDays: MWF, state: EMPTY_COACHING })).toBeNull();
  });
});

describe('weekly progress', () => {
  const day = 86_400_000;
  const now = at(23).getTime();
  const trends = [
    { exerciseName: 'Bench', points: [{ workoutId: 1, completedAt: now - 35 * day, rawE1rm: 97, ewma: 97 }, { workoutId: 2, completedAt: now - day, rawE1rm: 101, ewma: 99 }] },
    { exerciseName: 'Squat', points: [{ workoutId: 3, completedAt: now - 20 * day, rawE1rm: 140, ewma: 140 }, { workoutId: 4, completedAt: now - day, rawE1rm: 140.5, ewma: 140 }] },
  ];

  it('summarises the lift that moved most, Sunday 6 PM', () => {
    expect(bestMonthlyGain(trends, now)?.exerciseName).toBe('Bench');
    const c = weeklyProgressCandidate({
      trends,
      volume: { chest: 12, back: 8, legs: 2 },
      band: { min: 10, max: 18 },
      unit: 'kg',
      now: at(23),
      state: EMPTY_COACHING,
    });
    expect(c?.day).toBe('2026-12-27');
    expect(c?.note.fireAt).toBe(atLocal('2026-12-27', 18).getTime());
    expect(c?.note.title).toBe('Bench up 4 kg this month');
    expect(c?.note.body).toBe('e1RM 97 → 101 kg. Chest got 12 sets this week, right in your sweet spot (10–18).');
  });

  it('is skipped if nothing moved, or already sent this week', () => {
    const flat = [{ exerciseName: 'Squat', points: trends[1].points }];
    expect(weeklyProgressCandidate({ trends: flat, volume: null, band: null, unit: 'kg', now: at(23), state: EMPTY_COACHING })).toBeNull();
    const sent = { ...EMPTY_COACHING, progressWeeks: ['2026-12-21'] };
    expect(weeklyProgressCandidate({ trends, volume: null, band: null, unit: 'kg', now: at(23), state: sent })).toBeNull();
  });
});

describe('graduated and import finished', () => {
  it('keeps graduation off until a graduated tier is stored and used', () => {
    expect(GRADUATION_ENABLED).toBe(false);
    expect(graduatedCandidate({ currentTier: 'beginner', graduatedTo: 'intermediate', now: at(22), state: EMPTY_COACHING })).toBeNull();
  });

  it('says how much came in, once per import', () => {
    const c = importFinishedCandidate({ workouts: 214, sets: 3870, source: 'Strong', now: at(22) });
    expect(c?.note).toMatchObject({
      kind: 'importFinished',
      title: 'Your history is in',
      body: '214 workouts and 3,870 sets imported from Strong. Trends and weekly volume are ready.',
      fireAt: null,
      level: 'active',
    });
    expect(importFinishedCandidate({ workouts: 0, sets: 0, now: at(22) })).toBeNull();
  });
});
