import { describe, expect, it } from 'vitest';

import { defaultEquipmentSteps, floorToStep, stepForEquipment } from '../../shared/equipmentSteps';
import { bodyRegionOf, fractionalMuscleWeights, isCompoundExercise } from '../../shared/exerciseMeta';
import {
  beatTarget,
  buildExerciseTrend,
  computeE1rm,
  evaluateIntraSessionBackOff,
  evaluateSystemicFatigue,
  parseRepRange,
  recommendNextSet,
  selectProgressionMode,
  updateEwma,
  weeklyVolumeBand,
  type HistoricalSession,
} from '../../shared/progression';

describe('exerciseMeta', () => {
  it('classifies compound vs isolation lifts', () => {
    expect(isCompoundExercise('Barbell Squat')).toBe(true);
    expect(isCompoundExercise('Barbell Bench Press - Medium Grip')).toBe(true);
    expect(isCompoundExercise('Side Lateral Raise')).toBe(false);
    expect(isCompoundExercise('Triceps Pushdown')).toBe(false);
  });

  it('classifies body region', () => {
    expect(bodyRegionOf('Barbell Squat')).toBe('lower');
    expect(bodyRegionOf('Barbell Bench Press')).toBe('upper');
    expect(bodyRegionOf('Plank')).toBe('core');
  });

  it('assigns fractional muscle weights (1.0 primary, 0.5 synergist)', () => {
    expect(fractionalMuscleWeights('Barbell Bench Press', 'chest')).toEqual({
      chest: 1,
      shoulders: 0.5,
      arms: 0.5,
    });
    expect(fractionalMuscleWeights('Barbell Curl', 'arms')).toEqual({ arms: 1 });
  });
});

describe('equipmentSteps', () => {
  it('returns unit-aware default increments and supports custom overrides', () => {
    expect(defaultEquipmentSteps('kg', 'commercialGym').barbell).toBe(2.5);
    expect(defaultEquipmentSteps('lb', 'commercialGym').barbell).toBe(5);
    expect(stepForEquipment('barbell', 'kg', { barbell: 1.25 })).toBe(1.25);
    expect(floorToStep(146.6, 2.5)).toBe(145);
  });
});

describe('HEAP-Engine progression math', () => {
  it('parses rep ranges and ignores timed/AMRAP targets', () => {
    expect(parseRepRange('8–12')).toEqual({ min: 8, max: 12 });
    expect(parseRepRange('6-8')).toEqual({ min: 6, max: 8 });
    expect(parseRepRange('10')).toEqual({ min: 10, max: 10 });
    expect(parseRepRange('45 s')).toBeNull();
    expect(parseRepRange('AMRAP')).toBeNull();
  });

  it('auto-selects progression mode from experience, goal, and exercise', () => {
    expect(
      selectProgressionMode({
        tier: 'beginner',
        goal: 'buildMuscle',
        exerciseName: 'Barbell Bench Press',
        equipment: 'barbell',
        repRange: { min: 8, max: 10 },
      }),
    ).toBe('linear');

    expect(
      selectProgressionMode({
        tier: 'intermediate',
        goal: 'buildStrength',
        exerciseName: 'Barbell Squat',
        equipment: 'barbell',
        repRange: { min: 3, max: 5 },
      }),
    ).toBe('rirAutoregulated');

    expect(
      selectProgressionMode({
        tier: 'intermediate',
        goal: 'buildMuscle',
        exerciseName: 'Incline Dumbbell Press',
        equipment: 'dumbbell',
        repRange: { min: 8, max: 12 },
      }),
    ).toBe('dynamicDouble');
  });

  it('computes hybrid ensemble e1RM and suppresses > 25 effective reps', () => {
    // Blueprint Scenario 1: 60 kg × 10 @ 2.0 RIR → ~83.4 kg
    expect(computeE1rm(60, 10, 2)).toBeCloseTo(83.4, 0);
    // Blueprint Scenario 3: 140 kg × 5 @ 3.17 RIR → ~176.4 kg
    expect(computeE1rm(140, 5, 3.17)).toBeCloseTo(176.4, 0);
    // Linear blow-up avoided beyond 10 reps; suppressed above 25 effective reps
    expect(computeE1rm(100, 20, 0)).toBeLessThan(180);
    expect(computeE1rm(50, 26, 0)).toBeNull();
  });

  it('skips acute outlier sessions when updating EWMA', () => {
    expect(updateEwma(129.3, 117.8, 'intermediate', true)).toBe(129.3);
    expect(updateEwma(100, 110, 'beginner', false)).toBe(104.5);
  });

  it('Scenario 1: Novice barbell bench press clean load progression (+2.5 kg)', () => {
    const sessions: HistoricalSession[] = [
      {
        workoutId: 1,
        completedAt: 1000,
        sets: [
          { setNumber: 1, weight: 60, reps: 10, rir: 2.5, weightUnit: 'kg' },
          { setNumber: 2, weight: 60, reps: 10, rir: 2.0, weightUnit: 'kg' },
          { setNumber: 3, weight: 60, reps: 10, rir: 2.0, weightUnit: 'kg' },
        ],
      },
    ];
    const rec = recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions,
      tier: 'beginner',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
    });
    expect(rec.action).toBe('increaseLoad');
    expect(rec.weight).toBe(62.5);
    expect(rec.celebrate).toBe(true);
  });

  it('Scenario 2: Intermediate DB incline press advances Set 1 only; lateral raise adds rep buffer', () => {
    const inclineSessions: HistoricalSession[] = [
      {
        workoutId: 1,
        completedAt: 1000,
        sets: [
          { setNumber: 1, weight: 20, reps: 12, rir: 1.5, weightUnit: 'kg' },
          { setNumber: 2, weight: 20, reps: 11, rir: 1.0, weightUnit: 'kg' },
        ],
      },
    ];
    const set1 = recommendNextSet({
      exerciseName: 'Incline Dumbbell Press',
      equipment: 'dumbbell',
      repRange: { min: 8, max: 12 },
      setNumber: 1,
      sessions: inclineSessions,
      tier: 'intermediate',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 10,
    });
    const set2 = recommendNextSet({
      exerciseName: 'Incline Dumbbell Press',
      equipment: 'dumbbell',
      repRange: { min: 8, max: 12 },
      setNumber: 2,
      sessions: inclineSessions,
      tier: 'intermediate',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 10,
    });
    expect(set1.action).toBe('increaseLoad');
    expect(set1.weight).toBe(22.5);
    expect(set2.action).toBe('addReps');
    expect(set2.weight).toBe(20);
    expect(set2.reps).toBe(12);

    // 10 kg → 12.5 kg (+25%) lateral raise triggers coarse-jump buffer
    const lateral = recommendNextSet({
      exerciseName: 'Side Lateral Raise',
      equipment: 'dumbbell',
      repRange: { min: 8, max: 12 },
      setNumber: 1,
      sessions: [
        {
          workoutId: 2,
          completedAt: 2000,
          sets: [{ setNumber: 1, weight: 10, reps: 12, rir: 1.0, weightUnit: 'kg' }],
        },
      ],
      tier: 'intermediate',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 5,
    });
    expect(lateral.action).toBe('addRepsCoarseBuffer');
    expect(lateral.weight).toBe(10);
    expect(lateral.reps).toBe(13);
  });

  it('Scenario 3: Intermediate strength squat floor-snaps under 5% cap', () => {
    const rec = recommendNextSet({
      exerciseName: 'Barbell Squat',
      equipment: 'barbell',
      repRange: { min: 5, max: 5 },
      setNumber: 1,
      sessions: [
        {
          workoutId: 1,
          completedAt: 1000,
          sets: [{ setNumber: 1, weight: 140, reps: 5, rir: 3.17, weightUnit: 'kg' }],
        },
      ],
      tier: 'intermediate',
      goal: 'buildStrength',
      unit: 'kg',
      defaultWeight: 20,
    });
    expect(rec.mode).toBe('rirAutoregulated');
    expect(rec.action).toBe('increaseLoad');
    expect(rec.weight).toBe(145);
  });

  it('holds on one missed session and micro-resets after two consecutive misses', () => {
    const oneMiss: HistoricalSession[] = [
      {
        workoutId: 2,
        completedAt: 2000,
        sets: [{ setNumber: 1, weight: 100, reps: 6, rir: 0, weightUnit: 'kg' }],
      },
    ];
    expect(
      recommendNextSet({
        exerciseName: 'Barbell Bench Press',
        equipment: 'barbell',
        repRange: { min: 8, max: 10 },
        setNumber: 1,
        sessions: oneMiss,
        tier: 'intermediate',
        goal: 'buildMuscle',
        unit: 'kg',
        defaultWeight: 20,
      }).action,
    ).toBe('hold');

    const twoMisses: HistoricalSession[] = [
      ...oneMiss,
      {
        workoutId: 1,
        completedAt: 1000,
        sets: [{ setNumber: 1, weight: 100, reps: 6, rir: 0, weightUnit: 'kg' }],
      },
    ];
    const reset = recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions: twoMisses,
      tier: 'intermediate',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
    });
    expect(reset.action).toBe('microReset');
    expect(reset.weight).toBe(92.5);
  });

  it('Scenario 5: Intra-session fatigue collapse triggers ~10% back-off', () => {
    const drop = evaluateIntraSessionBackOff({
      firstSetReps: 10,
      lastSetReps: 6,
      lastSetWeight: 100,
      repRange: { min: 8, max: 10 },
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(drop).not.toBeNull();
    expect(drop?.suggestedWeight).toBe(90);
  });

  it('works gracefully when RIR is omitted', () => {
    const rec = recommendNextSet({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      repRange: { min: 8, max: 10 },
      setNumber: 1,
      sessions: [
        {
          workoutId: 1,
          completedAt: 1000,
          sets: [{ setNumber: 1, weight: 60, reps: 10, rir: null, weightUnit: 'kg' }],
        },
      ],
      tier: 'beginner',
      goal: 'buildMuscle',
      unit: 'kg',
      defaultWeight: 20,
    });
    expect(rec.action).toBe('increaseLoad');
    expect(rec.weight).toBe(62.5);
    expect(beatTarget({ weight: 62.5, reps: 8 }, rec)).toBe(true);
  });

  it('returns experience- and goal-aware weekly volume bands', () => {
    expect(weeklyVolumeBand('beginner', 'buildMuscle')).toEqual({ min: 6, max: 10 });
    expect(weeklyVolumeBand('intermediate', 'buildMuscle')).toEqual({ min: 10, max: 18 });
    expect(weeklyVolumeBand('advanced', 'buildMuscle')).toEqual({ min: 14, max: 22 });
    expect(weeklyVolumeBand('intermediate', 'loseFat')).toEqual({ min: 8, max: 14 });
  });

  it('builds chronological e1RM + EWMA trend series', () => {
    const sessions: HistoricalSession[] = [
      {
        workoutId: 2,
        completedAt: 2000,
        sets: [{ setNumber: 1, weight: 105, reps: 5, rir: 2, weightUnit: 'kg' }],
      },
      {
        workoutId: 1,
        completedAt: 1000,
        sets: [{ setNumber: 1, weight: 100, reps: 5, rir: 2, weightUnit: 'kg' }],
      },
    ];
    const trend = buildExerciseTrend(sessions, 'kg', 'intermediate');
    expect(trend).toHaveLength(2);
    expect(trend[0].workoutId).toBe(1);
    expect(trend[1].ewma).toBeGreaterThan(trend[0].ewma);
  });

  it('Scenario 6: detects systemic fatigue across >=2 compound lifts and recommends Active Deload', () => {
    const makeDecline = (weights: number[]): HistoricalSession[] =>
      weights.map((w, i) => ({
        workoutId: i + 1,
        completedAt: (i + 1) * 1000,
        sets: [{ setNumber: 1, weight: w, reps: 5, rir: 1, weightUnit: 'kg' }],
      }));

    const deload = evaluateSystemicFatigue({
      compoundHistories: [
        { exerciseName: 'Barbell Squat', sessions: makeDecline([142, 143.5, 136, 134]) },
        { exerciseName: 'Barbell Bench Press', sessions: makeDecline([100, 102, 96, 95]) },
      ],
      unit: 'kg',
      tier: 'advanced',
    });
    expect(deload).not.toBeNull();
    expect(deload?.recommended).toBe(true);
    expect(deload?.setReductionPct).toBe(50);
    expect(deload?.loadReductionPct).toBe(10);
    expect(deload?.decliningLifts).toEqual(['Barbell Squat', 'Barbell Bench Press']);
  });
});
