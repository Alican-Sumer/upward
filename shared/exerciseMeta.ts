// Lightweight biomechanical metadata kept separate from the generated src/exerciseLibrary.ts
// so the library can be regenerated cleanly without losing progression or volume-counting tags.

export type MovementClass = 'compound' | 'isolation';
export type BodyRegion = 'upper' | 'lower' | 'core';

export type MuscleGroupKey = 'chest' | 'back' | 'shoulders' | 'arms' | 'legs' | 'core';

// Unified patterns also used by src/restTimer.ts.
export const ACCESSORY_PATTERN =
  /curl|raise|fly|flye|crossover|butterfly|extension|pushdown|kickback|shrug|crunch|calf|face pull|pullover|wrist|lateral|reverse fly|sit-up|plank|twist|abductor|adductor/i;

export const COMPOUND_PATTERN =
  /squat|deadlift|bench|press|row|pull-?up|chin-?up|pulldown|\bdip|clean|snatch|jerk|lunge|thrust|good morning|push-?up|carry|yoke/i;

const LOWER_PATTERN =
  /squat|deadlift|lunge|leg press|leg curl|leg extension|hamstring|quad|glute|calf|hip thrust|good morning|step.?up|rdl|split squat|hack squat/i;

const CORE_PATTERN =
  /plank|crunch|sit-?up|leg raise|twist|ab roller|ab rollout|air bike|heel toucher|side bend|woodchop/i;

/** Whether an exercise is a multi-joint compound lift or a single-joint isolation. */
export function movementClassOf(name: string): MovementClass {
  return COMPOUND_PATTERN.test(name) && !ACCESSORY_PATTERN.test(name) ? 'compound' : 'isolation';
}

export function isCompoundExercise(name: string): boolean {
  return movementClassOf(name) === 'compound';
}

export function bodyRegionOf(name: string): BodyRegion {
  if (CORE_PATTERN.test(name)) return 'core';
  if (LOWER_PATTERN.test(name)) return 'lower';
  return 'upper';
}

/**
 * Fractional weekly set weights per muscle group (Pelland et al., 2026):
 * primary target = 1.0, synergist = 0.5. Used by weekly volume analytics.
 */
export function fractionalMuscleWeights(
  name: string,
  primaryMuscle: MuscleGroupKey,
): Partial<Record<MuscleGroupKey, number>> {
  const weights: Partial<Record<MuscleGroupKey, number>> = { [primaryMuscle]: 1 };
  const lower = name.toLowerCase();

  // Common multi-joint synergists.
  if (/(bench|chest press|push-?up|dip)/.test(lower) && primaryMuscle === 'chest') {
    weights.shoulders = 0.5;
    weights.arms = 0.5;
  } else if (/(overhead press|military press|shoulder press|arnold)/.test(lower)) {
    weights.arms = 0.5;
  } else if (/(row|pull-?up|chin-?up|pulldown)/.test(lower) && primaryMuscle === 'back') {
    weights.arms = 0.5;
  } else if (/deadlift|good morning|hip thrust/.test(lower) && primaryMuscle === 'legs') {
    weights.back = 0.5;
  } else if (/squat/.test(lower) && primaryMuscle === 'legs') {
    weights.core = 0.5;
  }

  return weights;
}
