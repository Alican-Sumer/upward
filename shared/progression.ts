// HEAP-Engine: Hybrid Equipment-Aware Autoregulated Progression.
// Pure TypeScript math with zero React Native or Firebase dependencies, matching shared/xp.ts.

import {
  equipmentKindOf,
  floorToStep,
  type EquipmentStepProfile,
  stepForEquipment,
  type TrainingLocation,
  type WeightUnit,
} from './equipmentSteps';
import { bodyRegionOf, isCompoundExercise } from './exerciseMeta';

export type ExperienceTier = 'beginner' | 'intermediate' | 'advanced';
export type TrainingGoal = 'buildMuscle' | 'loseFat' | 'buildStrength';
export type ProgressionMode = 'linear' | 'dynamicDouble' | 'rirAutoregulated';

export type TierConfig = {
  rirTrust: number;
  ewmaAlpha: number;
  maxJumpPct: number;
  plateauSessions: number;
  defaultHypertrophyRir: number;
  defaultStrengthRir: number;
};

export const TIER_CONFIG: Record<ExperienceTier, TierConfig> = {
  beginner: {
    rirTrust: 0.2,
    ewmaAlpha: 0.45,
    maxJumpPct: 0.075,
    plateauSessions: 3,
    defaultHypertrophyRir: 2.5,
    defaultStrengthRir: 2.5,
  },
  intermediate: {
    rirTrust: 0.6,
    ewmaAlpha: 0.3,
    maxJumpPct: 0.05,
    plateauSessions: 4,
    defaultHypertrophyRir: 1.5,
    defaultStrengthRir: 2.0,
  },
  advanced: {
    rirTrust: 0.85,
    ewmaAlpha: 0.2,
    maxJumpPct: 0.035,
    plateauSessions: 5,
    defaultHypertrophyRir: 1.0,
    defaultStrengthRir: 2.0,
  },
};

export type RepRange = { min: number; max: number };

/** Parses targets like "8–12", "6-8", "10", or "AMRAP". Returns null for timed holds. */
export function parseRepRange(reps: string): RepRange | null {
  const trimmed = reps.trim();
  if (/\d\s*(s|sec|min|m)\b/i.test(trimmed)) return null;
  if (/amrap/i.test(trimmed)) return null;
  const nums = trimmed.match(/\d+/g);
  if (!nums || nums.length === 0) return null;
  const first = Number(nums[0]);
  const second = nums.length >= 2 ? Number(nums[1]) : first;
  if (!Number.isFinite(first) || !Number.isFinite(second) || first <= 0) return null;
  return { min: Math.min(first, second), max: Math.max(first, second) };
}

/**
 * Automatically selects the best progression strategy from the user's goal, experience tier,
 * and exercise mechanics — no manual configuration needed.
 */
export function selectProgressionMode(params: {
  tier: ExperienceTier;
  goal: TrainingGoal;
  exerciseName: string;
  equipment?: string;
  repRange: RepRange | null;
}): ProgressionMode {
  const compound = isCompoundExercise(params.exerciseName);
  const kind = equipmentKindOf(params.equipment);
  const lowRep = params.repRange !== null && params.repRange.max <= 6;

  if (params.tier === 'beginner' && compound && kind === 'barbell') {
    return 'linear';
  }
  if (params.goal === 'buildStrength' && compound && lowRep) {
    return 'rirAutoregulated';
  }
  return 'dynamicDouble';
}

/** Clamps RIR into the reliable prediction band [0, 5]. */
export function clampRir(rir: number): number {
  return Math.min(5, Math.max(0, rir));
}

/**
 * Hybrid RIR-adjusted ensemble e1RM:
 * - effectiveReps <= 10: mean of Epley, Brzycki, Lander
 * - 11..25: mean of Epley, Mayhew, Wathen (avoids linear denominator blow-up)
 * - > 25: null (track raw load x reps instead)
 */
export function computeE1rm(weight: number, reps: number, rir: number = 0): number | null {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(reps) || reps <= 0) {
    return null;
  }
  const effectiveReps = reps + clampRir(rir);
  if (effectiveReps <= 1) return round2(weight);
  if (effectiveReps > 25) return null;

  const epley = weight * (1 + effectiveReps / 30);

  if (effectiveReps <= 10) {
    const brzycki = weight * (36 / (37 - effectiveReps));
    const lander = (100 * weight) / (101.3 - 2.67123 * effectiveReps);
    return round2((epley + brzycki + lander) / 3);
  }

  const mayhew = (100 * weight) / (52.2 + 41.9 * Math.exp(-0.055 * effectiveReps));
  const wathen = (100 * weight) / (48.8 + 53.8 * Math.exp(-0.075 * effectiveReps));
  return round2((epley + mayhew + wathen) / 3);
}

/** Solves for the largest integer rep count (<= 25) whose ensemble e1RM stays <= targetE1rm. */
export function projectRepsForLoad(targetE1rm: number, load: number, rir: number): number {
  if (load <= 0 || targetE1rm <= 0) return 1;
  let best = 1;
  for (let r = 1; r <= 25; r += 1) {
    const est = computeE1rm(load, r, rir);
    if (est !== null && est <= targetE1rm + 0.05) {
      best = r;
    } else if (est !== null && est > targetE1rm + 0.05) {
      break;
    }
  }
  return best;
}

/** Updates an exponentially weighted moving average, skipping acute outlier sessions. */
export function updateEwma(
  previousEwma: number | null,
  currentValue: number,
  tier: ExperienceTier,
  isOutlier = false,
): number {
  if (previousEwma === null || !Number.isFinite(previousEwma)) return round2(currentValue);
  if (isOutlier) return previousEwma;
  const alpha = TIER_CONFIG[tier].ewmaAlpha;
  return round2(alpha * currentValue + (1 - alpha) * previousEwma);
}

export function targetRirFor(params: {
  tier: ExperienceTier;
  goal: TrainingGoal;
  exerciseName: string;
}): number {
  const cfg = TIER_CONFIG[params.tier];
  const compound = isCompoundExercise(params.exerciseName);
  if (params.goal === 'buildStrength' && compound) return cfg.defaultStrengthRir;
  if (!compound) return Math.max(0.5, cfg.defaultHypertrophyRir - 0.5);
  return cfg.defaultHypertrophyRir;
}

export type HistoricalSet = {
  setNumber: number;
  weight: number;
  reps: number;
  rir?: number | null;
  weightUnit: WeightUnit;
};

export type HistoricalSession = {
  workoutId: number;
  completedAt: number;
  sets: HistoricalSet[];
};

export type ProgressionAction =
  | 'increaseLoad'
  | 'addReps'
  | 'addRepsCoarseBuffer'
  | 'hold'
  | 'microReset'
  | 'backOff'
  | 'firstTime';

export type ProgressionRecommendation = {
  action: ProgressionAction;
  mode: ProgressionMode;
  weight: number;
  reps: number;
  targetRir: number;
  /** Short, fun pill headline (e.g. "Level up! +5 lb"). */
  headline: string;
  /** Transparent 1-line rationale shown when the user taps "Why?". */
  reason: string;
  /** True when clearing this target represents a meaningful step up. */
  celebrate: boolean;
  /** Estimated 1RM from the matching reference set, if computable. */
  referenceE1rm: number | null;
};

function convertWeight(weight: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return weight;
  const factor = to === 'kg' ? 0.45359237 : 2.20462262;
  return Math.round(weight * factor * 10) / 10;
}

function fmtWeight(weight: number, unit: WeightUnit): string {
  if (weight === 0) return 'BW';
  return `${Number.isInteger(weight) ? weight : weight.toFixed(1)} ${unit}`;
}

function fmtDelta(delta: number, unit: WeightUnit): string {
  return `+${Number.isInteger(delta) ? delta : delta.toFixed(1)} ${unit}`;
}

/**
 * Generates the next-set recommendation for a given exercise & set number using
 * Dynamic Double Progression, Linear Progression, or RIR-Autoregulated Strength Loading.
 */
export function recommendNextSet(params: {
  exerciseName: string;
  equipment?: string;
  repRange: RepRange | null;
  setNumber: number; // 1-indexed
  sessions: HistoricalSession[]; // most recent first
  tier: ExperienceTier;
  goal: TrainingGoal;
  unit: WeightUnit;
  location?: TrainingLocation;
  equipmentProfile?: Partial<EquipmentStepProfile>;
  defaultWeight: number;
}): ProgressionRecommendation {
  const {
    exerciseName,
    equipment,
    repRange,
    setNumber,
    sessions,
    tier,
    goal,
    unit,
    location,
    equipmentProfile,
    defaultWeight,
  } = params;

  const cfg = TIER_CONFIG[tier];
  const mode = selectProgressionMode({ tier, goal, exerciseName, equipment, repRange });
  const targetRir = targetRirFor({ tier, goal, exerciseName });
  const step = stepForEquipment(equipment, unit, equipmentProfile, location);
  const effectiveRange: RepRange = repRange ?? { min: 8, max: 12 };

  const lastSession = sessions[0];
  const prevSession = sessions[1];
  const lastSetRaw =
    lastSession?.sets.find((s) => s.setNumber === setNumber) ??
    lastSession?.sets[lastSession.sets.length - 1];

  if (!lastSession || !lastSetRaw) {
    const startReps = effectiveRange.min;
    return {
      action: 'firstTime',
      mode,
      weight: defaultWeight,
      reps: startReps,
      targetRir,
      headline: defaultWeight > 0 ? `Start at ${fmtWeight(defaultWeight, unit)}` : `Start with ${startReps} reps`,
      reason: 'Log your first working set and we’ll dial in your next target automatically.',
      celebrate: false,
      referenceE1rm: null,
    };
  }

  const lastWeight = convertWeight(lastSetRaw.weight, lastSetRaw.weightUnit, unit);
  const lastReps = lastSetRaw.reps;
  const hasRir = typeof lastSetRaw.rir === 'number' && Number.isFinite(lastSetRaw.rir);
  const usedRir = hasRir ? clampRir(lastSetRaw.rir as number) : targetRir;
  const refE1rm = computeE1rm(lastWeight, lastReps, usedRir);

  // Bodyweight / bands / zero-step equipment always progresses by reps.
  if (step <= 0 || lastWeight <= 0) {
    const nextReps = lastReps + 1;
    const hitFloor = lastReps >= effectiveRange.min;
    return {
      action: hitFloor ? 'addReps' : 'hold',
      mode: 'dynamicDouble',
      weight: lastWeight,
      reps: hitFloor ? nextReps : lastReps,
      targetRir,
      headline: hitFloor ? `Aim for ${nextReps} reps` : `Match ${lastReps} reps`,
      reason: hitFloor
        ? `Solid ${lastReps} reps last time. Adding 1 rep keeps tension climbing.`
        : `Let’s lock in ${lastReps} clean reps before pushing higher.`,
      celebrate: hitFloor,
      referenceE1rm: null,
    };
  }

  // Check if the lifter missed the rep floor (or vastly overshot effort) on this set.
  const missedFloor = lastReps < effectiveRange.min;
  const effortTooHigh = hasRir && usedRir <= targetRir - 1.5;

  if (missedFloor || effortTooHigh) {
    const prevSetRaw = prevSession?.sets.find((s) => s.setNumber === setNumber);
    const prevMissed =
      prevSetRaw !== undefined &&
      (prevSetRaw.reps < effectiveRange.min ||
        (typeof prevSetRaw.rir === 'number' && prevSetRaw.rir <= targetRir - 1.5));

    // Two consecutive misses → gentle 5–10% local micro-reset.
    if (prevMissed) {
      const resetWeight = floorToStep(lastWeight * 0.925, step);
      const safeReset = resetWeight > 0 && resetWeight < lastWeight ? resetWeight : lastWeight;
      return {
        action: 'microReset',
        mode,
        weight: safeReset,
        reps: effectiveRange.min,
        targetRir,
        headline: `Reset to ${fmtWeight(safeReset, unit)}`,
        reason: 'Two tough sessions in a row — a small reset helps you rebuild cleanly.',
        celebrate: false,
        referenceE1rm: refE1rm,
      };
    }

    // One tough session → HOLD (never panic off a single bad day).
    return {
      action: 'hold',
      mode,
      weight: lastWeight,
      reps: effectiveRange.min,
      targetRir,
      headline: `Hold ${fmtWeight(lastWeight, unit)}`,
      reason:
        goal === 'loseFat'
          ? 'Holding steady protects your strength — one tougher day is totally normal.'
          : 'One tougher set happens to everyone. Repeat this weight and crush it today.',
      celebrate: false,
      referenceE1rm: refE1rm,
    };
  }

  // Goal = loseFat with slightly tougher effort: celebrate load retention.
  if (goal === 'loseFat' && lastReps < effectiveRange.max) {
    const nextReps = lastReps + 1;
    return {
      action: 'addReps',
      mode,
      weight: lastWeight,
      reps: nextReps,
      targetRir,
      headline: `Push for ${nextReps} reps`,
      reason: 'Keeping your strength up on a cut is a huge win — grab 1 more clean rep if it’s there.',
      celebrate: false,
      referenceE1rm: refE1rm,
    };
  }

  const clearedCeiling = lastReps >= effectiveRange.max;
  const rirAcceptable = !hasRir || usedRir >= targetRir - 0.5;

  // Branch A: RIR-autoregulated strength progression (heavy low-rep compounds).
  if (mode === 'rirAutoregulated' && clearedCeiling && hasRir && usedRir >= targetRir) {
    const rirDelta = usedRir - targetRir;
    const rawPct = Math.min(cfg.maxJumpPct, 0.015 + 0.04 * rirDelta * cfg.rirTrust);
    const maxAllowed = lastWeight * (1 + cfg.maxJumpPct);
    const snapped = floorToStep(Math.min(lastWeight * (1 + rawPct), maxAllowed), step);
    const nextWeight = snapped > lastWeight ? snapped : lastWeight + step;
    const jumpPct = (nextWeight - lastWeight) / lastWeight;

    if (jumpPct <= cfg.maxJumpPct + 1e-6 && nextWeight > lastWeight) {
      const delta = nextWeight - lastWeight;
      return {
        action: 'increaseLoad',
        mode,
        weight: nextWeight,
        reps: effectiveRange.min,
        targetRir,
        headline: `Level up! ${fmtDelta(delta, unit)}`,
        reason: `You hit ${lastReps} reps with ${usedRir.toFixed(1)} left in the tank. Jumping +${(jumpPct * 100).toFixed(1)}%.`,
        celebrate: true,
        referenceE1rm: refE1rm,
      };
    }
  }

  // Branch B: Cleared the top of the rep range (Linear or Dynamic Double Progression).
  if (clearedCeiling && rirAcceptable) {
    const nextWeight = floorToStep(lastWeight + step, step);
    const jumpPct = (nextWeight - lastWeight) / lastWeight;
    const isDumbbell = equipmentKindOf(equipment) === 'dumbbell';
    const maxJump = isDumbbell ? 0.15 : Math.max(cfg.maxJumpPct, 0.08);
    const projectedReps =
      refE1rm !== null ? projectRepsForLoad(refE1rm, nextWeight, targetRir) : effectiveRange.min;

    // Coarse-jump solver: if the smallest physical jump is too steep, add reps first.
    if (jumpPct > maxJump || projectedReps < effectiveRange.min - 1) {
      const bufferReps = lastReps + 1;
      return {
        action: 'addRepsCoarseBuffer',
        mode,
        weight: lastWeight,
        reps: bufferReps,
        targetRir,
        headline: `Add a rep first → ${bufferReps}`,
        reason: `Jumping to ${fmtWeight(nextWeight, unit)} is +${(jumpPct * 100).toFixed(0)}%, so build 1 extra rep at ${fmtWeight(lastWeight, unit)} first.`,
        celebrate: false,
        referenceE1rm: refE1rm,
      };
    }

    const delta = nextWeight - lastWeight;
    const startReps =
      mode === 'linear' ? effectiveRange.min : Math.max(effectiveRange.min - 1, Math.min(effectiveRange.max, projectedReps));
    return {
      action: 'increaseLoad',
      mode,
      weight: nextWeight,
      reps: Math.max(1, startReps),
      targetRir,
      headline: `Level up! ${fmtDelta(delta, unit)}`,
      reason:
        setNumber === 1
          ? `You topped out at ${lastReps} reps last time. Ready for ${fmtWeight(nextWeight, unit)}!`
          : `Set ${setNumber} cleared ${lastReps} reps last time. Ready to bump this set!`,
      celebrate: true,
      referenceE1rm: refE1rm,
    };
  }

  // Branch C: Still climbing inside the rep range → add 1 rep.
  const nextReps = Math.min(effectiveRange.max, lastReps + 1);
  if (nextReps > lastReps) {
    return {
      action: 'addReps',
      mode,
      weight: lastWeight,
      reps: nextReps,
      targetRir,
      headline: `Aim for ${nextReps} reps`,
      reason: `Last time was ${fmtWeight(lastWeight, unit)} × ${lastReps}. One more clean rep moves you closer to a weight jump.`,
      celebrate: false,
      referenceE1rm: refE1rm,
    };
  }

  return {
    action: 'hold',
    mode,
    weight: lastWeight,
    reps: lastReps,
    targetRir,
    headline: `Match ${lastReps} reps`,
    reason: 'Last set was a grind — nail the same reps with smoother control today.',
    celebrate: false,
    referenceE1rm: refE1rm,
  };
}

export type IntraSessionBackOff = {
  suggestedWeight: number;
  dropPct: number;
  suggestedRestBumpSeconds: number;
  headline: string;
  reason: string;
};

/**
 * Triggers mid-workout when fatigue collapses sharply (>30% rep drop vs Set 1, or missing the
 * rep floor by >= 2 reps). Recommends a 1-tap 5–10% load reduction snapped to equipment.
 */
export function evaluateIntraSessionBackOff(params: {
  firstSetReps: number;
  lastSetReps: number;
  lastSetWeight: number;
  repRange: RepRange | null;
  equipment?: string;
  unit: WeightUnit;
  location?: TrainingLocation;
  equipmentProfile?: Partial<EquipmentStepProfile>;
}): IntraSessionBackOff | null {
  const {
    firstSetReps,
    lastSetReps,
    lastSetWeight,
    repRange,
    equipment,
    unit,
    location,
    equipmentProfile,
  } = params;

  if (lastSetWeight <= 0 || firstSetReps <= 0) return null;
  const repDropPct = (firstSetReps - lastSetReps) / firstSetReps;
  const missedByTwo = repRange !== null && lastSetReps <= repRange.min - 2;

  if (repDropPct <= 0.3 && !missedByTwo) return null;

  const step = stepForEquipment(equipment, unit, equipmentProfile, location);
  const rawTarget = lastSetWeight * 0.9;
  const snapped = step > 0 ? floorToStep(rawTarget, step) : Math.round(rawTarget * 10) / 10;
  const suggestedWeight = snapped > 0 && snapped < lastSetWeight ? snapped : lastSetWeight;
  if (suggestedWeight >= lastSetWeight) return null;

  const actualDropPct = Math.round(((lastSetWeight - suggestedWeight) / lastSetWeight) * 100);
  const isLower = bodyRegionOf(equipment ?? '') === 'lower';
  return {
    suggestedWeight,
    dropPct: actualDropPct,
    suggestedRestBumpSeconds: isLower ? 60 : 30,
    headline: `Lighten to ${fmtWeight(suggestedWeight, unit)}?`,
    reason:
      repDropPct > 0.3
        ? `Reps dropped ${Math.round(repDropPct * 100)}% — a −${actualDropPct}% drop keeps the next set sharp.`
        : `That set was tough — dropping −${actualDropPct}% gets you back in your target zone.`,
  };
}

/**
 * Returns true if the just-completed set beat the recommended target (e.g., lifted heavier
 * or hit the same/higher weight for more reps). Used for fun celebratory cheers.
 */
export function beatTarget(
  logged: { weight: number; reps: number },
  target: ProgressionRecommendation,
): boolean {
  if (target.action === 'firstTime' || target.action === 'microReset') return false;
  if (target.action === 'increaseLoad' && logged.weight >= target.weight && logged.reps >= target.reps) {
    return true;
  }
  if (logged.weight > target.weight && logged.reps >= target.reps) return true;
  if (logged.weight === target.weight && logged.reps > target.reps) return true;
  return false;
}

// ── Milestone 2: Weekly Volume, e1RM/EWMA Trends, and Active Deload Detection ────────────────

export type VolumeBand = {
  /** Minimum effective weekly fractional sets for this experience tier. */
  min: number;
  /** Upper end of the productive weekly sweet spot (MAV). */
  max: number;
};

/** Experience-adjusted weekly fractional set sweet spots (Pelland et al., 2026). */
export function weeklyVolumeBand(tier: ExperienceTier, goal: TrainingGoal): VolumeBand {
  if (goal === 'loseFat') {
    // On a cut, prioritize maintaining strength with slightly lower volume ceilings.
    if (tier === 'beginner') return { min: 4, max: 8 };
    if (tier === 'intermediate') return { min: 8, max: 14 };
    return { min: 10, max: 16 };
  }
  if (tier === 'beginner') return { min: 6, max: 10 };
  if (tier === 'intermediate') return { min: 10, max: 18 };
  return { min: 14, max: 22 };
}

export type TrendPoint = {
  workoutId: number;
  completedAt: number;
  rawE1rm: number;
  ewma: number;
};

/**
 * Builds a chronological e1RM + EWMA trend series from a lift's recent working sessions
 * (takes each session's highest valid RIR-adjusted ensemble e1RM).
 */
export function buildExerciseTrend(
  sessions: HistoricalSession[],
  unit: WeightUnit,
  tier: ExperienceTier,
): TrendPoint[] {
  const chronological = [...sessions].sort((a, b) => a.completedAt - b.completedAt);
  const points: TrendPoint[] = [];
  let ewma: number | null = null;
  const fallbackRir = TIER_CONFIG[tier].defaultHypertrophyRir;

  for (const session of chronological) {
    let best: number | null = null;
    for (const s of session.sets) {
      const w = convertWeight(s.weight, s.weightUnit, unit);
      const rir = typeof s.rir === 'number' && Number.isFinite(s.rir) ? s.rir : fallbackRir;
      const e = computeE1rm(w, s.reps, rir);
      if (e !== null && (best === null || e > best)) best = e;
    }
    if (best === null) continue;
    ewma = updateEwma(ewma, best, tier, false);
    points.push({
      workoutId: session.workoutId,
      completedAt: session.completedAt,
      rawE1rm: best,
      ewma,
    });
  }
  return points;
}

export type ActiveDeloadRecommendation = {
  recommended: true;
  decliningLifts: string[];
  setReductionPct: number;
  loadReductionPct: number;
  headline: string;
  reason: string;
  protocol: string;
};

/**
 * Detects systemic fatigue / non-functional overreaching when >= 2 compound lifts drop >= 4%
 * below their recent rolling peak across consecutive sessions.
 * Prescribes a 1-week Active Deload (-50% sets, -10% load, keep exercises & frequency).
 */
export function evaluateSystemicFatigue(params: {
  compoundHistories: { exerciseName: string; sessions: HistoricalSession[] }[];
  unit: WeightUnit;
  tier: ExperienceTier;
}): ActiveDeloadRecommendation | null {
  const { compoundHistories, unit, tier } = params;
  const decliningLifts: string[] = [];

  for (const { exerciseName, sessions } of compoundHistories) {
    if (!isCompoundExercise(exerciseName)) continue;
    const trend = buildExerciseTrend(sessions, unit, tier);
    if (trend.length < 3) continue;

    const peak = Math.max(...trend.map((p) => p.rawE1rm));
    if (peak <= 0) continue;
    const recent = trend.slice(-2);
    const allBelowThreshold = recent.every((p) => (peak - p.rawE1rm) / peak >= 0.04);
    const trendingDown = recent[1].rawE1rm <= recent[0].rawE1rm;

    if (allBelowThreshold && trendingDown) {
      decliningLifts.push(exerciseName);
    }
  }

  if (decliningLifts.length < 2) return null;

  return {
    recommended: true,
    decliningLifts,
    setReductionPct: 50,
    loadReductionPct: 10,
    headline: 'Time for a recharge week?',
    reason: `${decliningLifts.slice(0, 2).join(' & ')} dipped ≥4% over your last couple sessions.`,
    protocol: 'Keep your lifts & schedule · −50% sets · −10% weight · keep it smooth.',
  };
}

// ── Milestone 3: Layoff Easing, Sleep Shield, Tier Graduation & RIR Calibration ─────────────

export type LayoffAdjustment = {
  daysSinceLast: number;
  reductionPct: number;
  adjustedWeight: number;
  headline: string;
  reason: string;
};

/**
 * Return-from-layoff load easing: after >14 days away from a lift, gently eases working
 * weight by 5–15% snapped to equipment so lifters come back smooth and injury-free.
 */
export function evaluateLayoffEasing(params: {
  lastCompletedAt: number | null;
  nowMs: number;
  weight: number;
  equipment?: string;
  unit: WeightUnit;
  location?: TrainingLocation;
  equipmentProfile?: Partial<EquipmentStepProfile>;
}): LayoffAdjustment | null {
  const { lastCompletedAt, nowMs, weight, equipment, unit, location, equipmentProfile } = params;
  if (!lastCompletedAt || weight <= 0) return null;
  const daysSinceLast = Math.floor((nowMs - lastCompletedAt) / (24 * 60 * 60 * 1000));
  if (daysSinceLast <= 14) return null;

  const pct = daysSinceLast <= 21 ? 0.05 : daysSinceLast <= 35 ? 0.1 : 0.15;
  const step = stepForEquipment(equipment, unit, equipmentProfile, location);
  const raw = weight * (1 - pct);
  const adjustedWeight = step > 0 ? floorToStep(raw, step) : Math.round(raw * 10) / 10;
  if (adjustedWeight <= 0 || adjustedWeight >= weight) return null;

  const actualPct = Math.round(((weight - adjustedWeight) / weight) * 100);
  return {
    daysSinceLast,
    reductionPct: actualPct,
    adjustedWeight,
    headline: `Welcome back · ${fmtWeight(adjustedWeight, unit)}`,
    reason: `It’s been ${daysSinceLast} days — easing −${actualPct}% keeps your return smooth.`,
  };
}

export type SleepReadiness = {
  lowReadiness: boolean;
  shortNights: number;
  note: string | null;
};

/**
 * Passive sleep "Bad Day" shield (Knowles et al., 2018): consecutive nights <6h sleep
 * temporarily depress multi-joint compound force output, so we protect the EWMA baseline
 * and hold load steady rather than cutting weight.
 */
export function evaluateSleepReadiness(recentSleepHours: number[] | null): SleepReadiness {
  if (!recentSleepHours || recentSleepHours.length === 0) {
    return { lowReadiness: false, shortNights: 0, note: null };
  }
  const shortNights = recentSleepHours.slice(-3).filter((h) => Number.isFinite(h) && h < 6).length;
  if (shortNights >= 2) {
    return {
      lowReadiness: true,
      shortNights,
      note: 'Short sleep lately — holding steady today protects your progress.',
    };
  }
  return { lowReadiness: false, shortNights, note: null };
}

/**
 * Behavioral tier graduation: upgrades a lifter's effective progression tier based on
 * real stalling/velocity data rather than relying solely on self-reported experience.
 */
export function evaluateTierGraduation(params: {
  currentTier: ExperienceTier;
  /** Number of load-jump stalls recorded in the last 4 weeks. */
  recentStallsIn4Weeks: number;
  /** Rolling 12-week EWMA growth rate expressed as % per month. */
  monthlyGrowthPct12W: number | null;
  /** Completed / planned session adherence in [0, 1]. */
  adherenceRatio: number;
}): ExperienceTier {
  const { currentTier, recentStallsIn4Weeks, monthlyGrowthPct12W, adherenceRatio } = params;
  if (currentTier === 'beginner' && recentStallsIn4Weeks >= 2) {
    return 'intermediate';
  }
  if (
    currentTier === 'intermediate' &&
    adherenceRatio >= 0.8 &&
    monthlyGrowthPct12W !== null &&
    monthlyGrowthPct12W < 1.5
  ) {
    return 'advanced';
  }
  return currentTier;
}

/**
 * Suggests an optional single AMRAP effort calibration set every 4–6 weeks on safe
 * isolation/machine movements to offset average ~1-rep RIR underprediction.
 */
export function shouldPromptRirCalibration(params: {
  exerciseName: string;
  equipment?: string;
  lastCalibrationAt: number | null;
  nowMs: number;
  sessionsWithRir: number;
}): boolean {
  const { exerciseName, equipment, lastCalibrationAt, nowMs, sessionsWithRir } = params;
  if (sessionsWithRir < 4) return false;
  const isSafe = !isCompoundExercise(exerciseName) || equipment === 'machine' || equipment === 'cable';
  if (!isSafe) return false;
  if (!lastCalibrationAt) return true;
  const days = (nowMs - lastCalibrationAt) / (24 * 60 * 60 * 1000);
  return days >= 28;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
