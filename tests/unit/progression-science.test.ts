// Checks the progression engine against the rules in "Progressive Overload Science and
// Algorithm" (the HEAP-Engine blueprint) beyond its six worked scenarios, which
// progression.test.ts already covers: off-grid weights, coarse jumps, effort trust by tier,
// back-off and reset sizing, sleep, bodyweight caps and the deload window.

import { describe, expect, it } from 'vitest';

import {
  evaluateIntraSessionBackOff,
  evaluateLayoffEasing,
  evaluateSystemicFatigue,
  recommendNextSet,
  selectProgressionMode,
  type HistoricalSession,
  type HistoricalSet,
} from '../../shared/progression';

const DAY = 24 * 60 * 60 * 1000;

function session(id: number, daysAgo: number, sets: Omit<HistoricalSet, 'setNumber' | 'weightUnit'>[], unit: 'kg' | 'lb' = 'kg'): HistoricalSession {
  return {
    workoutId: id,
    completedAt: 1_000 * DAY - daysAgo * DAY,
    sets: sets.map((s, i) => ({ setNumber: i + 1, weightUnit: unit, ...s })),
  };
}

type RecParams = Parameters<typeof recommendNextSet>[0];
function rec(overrides: Partial<RecParams> & Pick<RecParams, 'exerciseName' | 'sessions'>) {
  return recommendNextSet({
    repRange: { min: 8, max: 12 },
    setNumber: 1,
    tier: 'intermediate',
    goal: 'buildMuscle',
    unit: 'kg',
    defaultWeight: 20,
    ...overrides,
  });
}

describe('load increments (blueprint: candidate = weight + smallest available step)', () => {
  it('a 12 kg dumbbell in a 2 kg-step gym climbs by 2 kg, never by 0.5 kg', () => {
    const r = rec({
      exerciseName: 'Dumbbell Bicep Curl',
      equipment: 'dumbbell',
      sessions: [session(1, 2, [{ weight: 12, reps: 12, rir: 1 }])],
    });
    // +2 kg is +16.7%: past the 15% dumbbell cap, so reps come first (never a 0.5 kg "jump").
    expect(r.action).toBe('addRepsCoarseBuffer');
    expect(r.weight).toBe(12);
  });

  it('an off-grid 22 kg dumbbell press moves to the next real dumbbell (24 kg)', () => {
    const r = rec({
      exerciseName: 'Incline Dumbbell Press',
      equipment: 'dumbbell',
      sessions: [session(1, 2, [{ weight: 22, reps: 12, rir: 1.5 }])],
    });
    expect(r.action).toBe('increaseLoad');
    expect(r.weight).toBe(24);
  });

  it('an empty 20 kg bar (+12.5% to 22.5 kg) builds reps first, then jumps at the buffer cap', () => {
    const at = (reps: number) =>
      rec({
        exerciseName: 'Barbell Bench Press',
        equipment: 'barbell',
        tier: 'beginner',
        repRange: { min: 8, max: 10 },
        sessions: [session(1, 2, [{ weight: 20, reps, rir: 2.5 }])],
      });
    // At 10 reps the projection at 22.5 kg is ~5 reps, below the 7-rep floor: add a rep.
    expect(at(10).action).toBe('addRepsCoarseBuffer');
    expect(at(10).reps).toBe(11);
    // At range max + 3 (13) it takes the jump rather than buffering forever.
    expect(at(13).action).toBe('increaseLoad');
    expect(at(13).weight).toBe(22.5);
  });
});

describe('coarse-jump buffer (blueprint: extend 8–12 to ~13–15 reps, then take the jump)', () => {
  it('stops adding reps after range max + 3 and takes the jump if the projection holds', () => {
    const r = rec({
      exerciseName: 'Side Lateral Raise',
      equipment: 'dumbbell',
      sessions: [session(1, 2, [{ weight: 10, reps: 15, rir: 1 }])],
    });
    expect(r.action).toBe('increaseLoad');
    expect(r.weight).toBe(12.5);
  });

  it('never prescribes more than range max + 3 reps as a buffer', () => {
    const r = rec({
      exerciseName: 'Side Lateral Raise',
      equipment: 'dumbbell',
      sessions: [session(1, 2, [{ weight: 4, reps: 15, rir: 1 }])],
    });
    expect(r.reps).toBeLessThanOrEqual(15);
  });
});

describe('effort trust by tier (blueprint: beginner RIR weight 0.20, objective reps govern)', () => {
  it('a beginner who hits the top of the range progresses even if they log a low RIR', () => {
    const r = rec({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      tier: 'beginner',
      repRange: { min: 8, max: 10 },
      sessions: [session(1, 2, [{ weight: 60, reps: 10, rir: 0.5 }])],
    });
    expect(r.action).toBe('increaseLoad');
    expect(r.weight).toBe(62.5);
  });

  it('an intermediate who hits the top at far too high an effort does not jump', () => {
    const r = rec({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      sessions: [session(1, 2, [{ weight: 60, reps: 12, rir: 0 }])],
    });
    expect(r.action).not.toBe('increaseLoad');
    expect(r.weight).toBe(60);
  });

  it('RIR-autoregulated strength loading is for trained lifters only', () => {
    expect(
      selectProgressionMode({
        tier: 'beginner',
        goal: 'buildStrength',
        exerciseName: 'Dumbbell Bench Press',
        equipment: 'dumbbell',
        repRange: { min: 3, max: 5 },
      }),
    ).not.toBe('rirAutoregulated');
  });

  it('strength autoregulation progresses once the top of the rep target is met at or under target effort', () => {
    // Range 4–6 @ 2 RIR, logged 6 reps @ 3 RIR: top of the target met with effort to spare.
    const r = rec({
      exerciseName: 'Barbell Squat',
      equipment: 'barbell',
      goal: 'buildStrength',
      repRange: { min: 4, max: 6 },
      sessions: [session(1, 2, [{ weight: 140, reps: 6, rir: 3 }])],
    });
    expect(r.action).toBe('increaseLoad');
    expect(r.weight).toBeGreaterThan(140);
    expect((r.weight - 140) / 140).toBeLessThanOrEqual(0.05 + 1e-9);
  });
});

describe('intra-session back-off (blueprint: >=30% drop or floor missed by 2 → ~10% lighter)', () => {
  it('fires at exactly a 30% drop', () => {
    const b = evaluateIntraSessionBackOff({
      firstSetReps: 10,
      lastSetReps: 7,
      lastSetWeight: 80,
      repRange: { min: 6, max: 10 },
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(b).not.toBeNull();
  });

  it('snaps the ~10% cut to the nearest plate (80 kg → 72.5 kg, not 70 kg)', () => {
    const b = evaluateIntraSessionBackOff({
      firstSetReps: 10,
      lastSetReps: 6,
      lastSetWeight: 80,
      repRange: { min: 8, max: 12 },
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(b?.suggestedWeight).toBe(72.5);
    expect(b?.dropPct).toBeGreaterThanOrEqual(5);
    expect(b?.dropPct).toBeLessThanOrEqual(10);
  });

  it('suggests the longer rest bump for lower-body lifts', () => {
    const b = evaluateIntraSessionBackOff({
      exerciseName: 'Romanian Deadlift',
      firstSetReps: 10,
      lastSetReps: 6,
      lastSetWeight: 100,
      repRange: { min: 8, max: 10 },
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(b?.suggestedWeight).toBe(90);
    expect(b?.suggestedRestBumpSeconds).toBe(60);
  });
});

describe('unsuccessful sessions (blueprint: one miss → hold; two → 5–10% micro-reset)', () => {
  const missTwice = [
    session(2, 2, [{ weight: 80, reps: 6, rir: 1 }]),
    session(1, 5, [{ weight: 80, reps: 6, rir: 1 }]),
  ];

  it('two consecutive misses reset by 5–10%, snapped to the nearest plate', () => {
    const r = rec({ exerciseName: 'Barbell Bench Press', equipment: 'barbell', sessions: missTwice });
    expect(r.action).toBe('microReset');
    // 80 × 0.925 = 74 → nearest 2.5 kg plate is 75 kg (−6.25%).
    expect(r.weight).toBe(75);
  });

  it('short sleep turns the second miss into a hold, not a reset', () => {
    const r = rec({
      exerciseName: 'Barbell Bench Press',
      equipment: 'barbell',
      sessions: missTwice,
      lowReadiness: true,
    });
    expect(r.action).toBe('hold');
    expect(r.weight).toBe(80);
  });
});

describe('bodyweight rep progression (blueprint: reps work from ~5 to ~30)', () => {
  it('adds a rep without the level-up celebration', () => {
    const r = rec({
      exerciseName: 'Pullups',
      equipment: 'bodyweight',
      sessions: [session(1, 2, [{ weight: 0, reps: 9 }])],
    });
    expect(r.action).toBe('addReps');
    expect(r.reps).toBe(10);
    expect(r.celebrate).toBe(false);
  });

  it('stops adding reps at 30 and suggests a harder variation', () => {
    const r = rec({
      exerciseName: 'Pushups',
      equipment: 'bodyweight',
      sessions: [session(1, 2, [{ weight: 0, reps: 30 }])],
    });
    expect(r.reps).toBe(30);
    expect(r.action).toBe('hold');
  });
});

describe('return from a layoff', () => {
  it('eases by the stated percentage, rounded to the nearest plate', () => {
    // 25 days away → 10%: 80 × 0.9 = 72 → 72.5 kg.
    const l = evaluateLayoffEasing({
      lastCompletedAt: 100 * DAY,
      nowMs: 125 * DAY,
      weight: 80,
      equipment: 'barbell',
      unit: 'kg',
    });
    expect(l?.adjustedWeight).toBe(72.5);
  });
});

describe('active deload (blueprint: >=4% under the 4-week peak with 2 straight drops, on 2+ lifts)', () => {
  // reps 1 @ 0 RIR makes each session's e1RM equal its weight.
  const series = (weights: number[], spacingDays: number) =>
    weights.map((w, i) => session(i + 1, (weights.length - i) * spacingDays, [{ weight: w, reps: 1, rir: 0 }]));

  it('fires for the blueprint scenario 6 trajectories', () => {
    const d = evaluateSystemicFatigue({
      compoundHistories: [
        { exerciseName: 'Barbell Squat', sessions: series([142, 143.5, 141, 138, 136.5], 7) },
        { exerciseName: 'Barbell Bench Press', sessions: series([100, 100, 98, 95.6], 7) },
      ],
      unit: 'kg',
      tier: 'advanced',
    });
    expect(d).not.toBeNull();
  });

  it('ignores a peak from months ago (only the last 4 weeks count)', () => {
    // Old peaks 2–3 months back, then a flat-to-slightly-down recent month.
    const old = (w: number[]) => [
      session(10, 90, [{ weight: w[0], reps: 1, rir: 0 }]),
      session(11, 83, [{ weight: w[0], reps: 1, rir: 0 }]),
      ...[w[1], w[2], w[3]].map((x, i) => session(12 + i, 21 - i * 7, [{ weight: x, reps: 1, rir: 0 }])),
    ];
    const d = evaluateSystemicFatigue({
      compoundHistories: [
        { exerciseName: 'Barbell Squat', sessions: old([160, 140, 139.5, 139]) },
        { exerciseName: 'Barbell Bench Press', sessions: old([110, 95, 94.5, 94]) },
      ],
      unit: 'kg',
      tier: 'intermediate',
    });
    expect(d).toBeNull();
  });
});

describe('after a big jump (rebuilding is not failing)', () => {
  it('lands under the floor right after a jump → add a rep, no hold or reset', () => {
    const r = rec({
      exerciseName: 'Dumbbell Bicep Curl',
      equipment: 'dumbbell',
      sessions: [session(2, 2, [{ weight: 12.5, reps: 6, rir: 1 }]), session(1, 5, [{ weight: 10, reps: 15, rir: 1 }])],
    });
    expect(r.action).toBe('addReps');
    expect(r.weight).toBe(12.5);
    expect(r.reps).toBe(7);
  });

  it('still under the floor but gaining reps → keep climbing', () => {
    const r = rec({
      exerciseName: 'Dumbbell Bicep Curl',
      equipment: 'dumbbell',
      sessions: [session(3, 2, [{ weight: 12.5, reps: 7, rir: 1 }]), session(2, 5, [{ weight: 12.5, reps: 6, rir: 1 }])],
    });
    expect(r.action).toBe('addReps');
    expect(r.reps).toBe(8);
  });

  it('stuck under the floor at the same weight twice → micro-reset as usual', () => {
    const r = rec({
      exerciseName: 'Dumbbell Bicep Curl',
      equipment: 'dumbbell',
      sessions: [session(3, 2, [{ weight: 12.5, reps: 6, rir: 1 }]), session(2, 5, [{ weight: 12.5, reps: 6, rir: 1 }])],
    });
    expect(r.action).toBe('microReset');
  });
});
