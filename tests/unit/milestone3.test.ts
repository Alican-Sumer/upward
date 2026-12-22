import { describe, expect, it } from 'vitest';

import { parseWorkoutCsv } from '../../shared/csvImport';
import {
  evaluateLayoffEasing,
  evaluateSleepReadiness,
  evaluateTierGraduation,
  shouldPromptRirCalibration,
} from '../../shared/progression';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Milestone 3 — layoff easing, sleep shield, graduation & calibration', () => {
  it('does not ease weight within 14 days and scales 5–15% for longer gaps', () => {
    const now = 1_800_000_000_000;
    expect(
      evaluateLayoffEasing({
        lastCompletedAt: now - 10 * DAY_MS,
        nowMs: now,
        weight: 100,
        equipment: 'barbell',
        unit: 'kg',
      }),
    ).toBeNull();

    const short = evaluateLayoffEasing({
      lastCompletedAt: now - 18 * DAY_MS,
      nowMs: now,
      weight: 100,
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(short?.adjustedWeight).toBe(95);

    const mid = evaluateLayoffEasing({
      lastCompletedAt: now - 25 * DAY_MS,
      nowMs: now,
      weight: 100,
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(mid?.adjustedWeight).toBe(90);

    const long = evaluateLayoffEasing({
      lastCompletedAt: now - 45 * DAY_MS,
      nowMs: now,
      weight: 100,
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(long?.adjustedWeight).toBe(85);
  });

  it('Scenario 4: triggers passive sleep "Bad Day" shield after consecutive <6h nights', () => {
    expect(evaluateSleepReadiness(null).lowReadiness).toBe(false);
    expect(evaluateSleepReadiness([7.5, 5.2, 7.8]).lowReadiness).toBe(false);
    const low = evaluateSleepReadiness([7.0, 5.0, 5.1]);
    expect(low.lowReadiness).toBe(true);
    expect(low.shortNights).toBe(2);
    expect(low.note).toBeTruthy();
  });

  it('graduates tiers behaviorally from stalls and 12-week velocity', () => {
    expect(
      evaluateTierGraduation({
        currentTier: 'beginner',
        recentStallsIn4Weeks: 2,
        monthlyGrowthPct12W: 3,
        adherenceRatio: 0.9,
      }),
    ).toBe('intermediate');

    expect(
      evaluateTierGraduation({
        currentTier: 'intermediate',
        recentStallsIn4Weeks: 1,
        monthlyGrowthPct12W: 1.0,
        adherenceRatio: 0.85,
      }),
    ).toBe('advanced');

    expect(
      evaluateTierGraduation({
        currentTier: 'intermediate',
        recentStallsIn4Weeks: 1,
        monthlyGrowthPct12W: 1.0,
        adherenceRatio: 0.5,
      }),
    ).toBe('intermediate');
  });

  it('prompts optional AMRAP RIR calibration every 4+ weeks on safe lifts only', () => {
    const now = 1_800_000_000_000;
    expect(
      shouldPromptRirCalibration({
        exerciseName: 'Barbell Squat',
        equipment: 'barbell',
        lastCalibrationAt: null,
        nowMs: now,
        sessionsWithRir: 8,
      }),
    ).toBe(false);

    expect(
      shouldPromptRirCalibration({
        exerciseName: 'Leg Extensions',
        equipment: 'machine',
        lastCalibrationAt: null,
        nowMs: now,
        sessionsWithRir: 4,
      }),
    ).toBe(true);

    expect(
      shouldPromptRirCalibration({
        exerciseName: 'Leg Extensions',
        equipment: 'machine',
        lastCalibrationAt: now - 10 * DAY_MS,
        nowMs: now,
        sessionsWithRir: 6,
      }),
    ).toBe(false);

    expect(
      shouldPromptRirCalibration({
        exerciseName: 'Leg Extensions',
        equipment: 'machine',
        lastCalibrationAt: now - 30 * DAY_MS,
        nowMs: now,
        sessionsWithRir: 6,
      }),
    ).toBe(true);
  });
});

describe('Strong & Hevy CSV import parser', () => {
  it('parses Strong CSV exports including warm-ups and RPE→RIR conversion', () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
      '2026-12-01 08:00:00,"Push Day",45m,"Bench Press",W,95,8,0,0,,,',
      '2026-12-01 08:00:00,"Push Day",45m,"Bench Press",1,135,10,0,0,,,8',
      '2026-12-01 08:00:00,"Push Day",45m,"Bench Press",2,135,9,0,0,,,9',
    ].join('\n');

    const workouts = parseWorkoutCsv(csv, 'lb');
    expect(workouts).toHaveLength(1);
    expect(workouts[0].source).toBe('strong');
    expect(workouts[0].durationMs).toBe(45 * 60 * 1000);
    expect(workouts[0].sets).toHaveLength(3);
    expect(workouts[0].sets[0].isWarmup).toBe(true);
    expect(workouts[0].sets[1].rir).toBe(2);
    expect(workouts[0].sets[2].rir).toBe(1);
  });

  it('parses Hevy CSV exports including warm-ups and unit detection', () => {
    const csv = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
      'Upper A,2026-12-02 09:00:00,2026-12-02 09:50:00,,Incline Dumbbell Press,,,0,warmup,12.5,10,,,',
      'Upper A,2026-12-02 09:00:00,2026-12-02 09:50:00,,Incline Dumbbell Press,,,1,normal,22.5,10,,,8.5',
    ].join('\n');

    const workouts = parseWorkoutCsv(csv, 'lb');
    expect(workouts).toHaveLength(1);
    expect(workouts[0].source).toBe('hevy');
    expect(workouts[0].sets[0].isWarmup).toBe(true);
    expect(workouts[0].sets[1].weightUnit).toBe('kg');
    expect(workouts[0].sets[1].weight).toBe(22.5);
    expect(workouts[0].sets[1].rir).toBe(1.5);
  });
});
