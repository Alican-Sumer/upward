// Per-gym equipment increment profiles so load recommendations always snap to weights that
// physically exist on the user's racks, dumbbells, and cable stacks.

export type WeightUnit = 'kg' | 'lb';

export type GymEquipmentKind =
  | 'barbell'
  | 'dumbbell'
  | 'kettlebell'
  | 'cable'
  | 'machine'
  | 'ezBar'
  | 'bodyweight'
  | 'bands'
  | 'other';

export type EquipmentStepProfile = Record<GymEquipmentKind, number>;

export type TrainingLocation = 'commercialGym' | 'smallGym' | 'homeGym' | 'bodyweightOnly';

/** Sensible real-world minimum load jumps by equipment, location, and display unit. */
export function defaultEquipmentSteps(
  unit: WeightUnit,
  location?: TrainingLocation,
): EquipmentStepProfile {
  const isHome = location === 'homeGym';
  if (unit === 'kg') {
    return {
      barbell: isHome ? 2.5 : 2.5,
      dumbbell: isHome ? 2 : 2.5,
      kettlebell: 4,
      cable: 2.5,
      machine: 5,
      ezBar: 2.5,
      bodyweight: 0,
      bands: 0,
      other: 2.5,
    };
  }
  return {
    barbell: 5,
    dumbbell: isHome ? 5 : 5,
    kettlebell: 5,
    cable: 5,
    machine: 10,
    ezBar: 5,
    bodyweight: 0,
    bands: 0,
    other: 5,
  };
}

/** Maps a library EquipmentId string to its increment bucket. */
export function equipmentKindOf(equipment: string | undefined): GymEquipmentKind {
  switch (equipment) {
    case 'barbell':
      return 'barbell';
    case 'dumbbell':
      return 'dumbbell';
    case 'kettlebell':
      return 'kettlebell';
    case 'cable':
      return 'cable';
    case 'machine':
      return 'machine';
    case 'ezBar':
      return 'ezBar';
    case 'bodyweight':
      return 'bodyweight';
    case 'bands':
      return 'bands';
    default:
      return 'other';
  }
}

export function stepForEquipment(
  equipment: string | undefined,
  unit: WeightUnit,
  profile?: Partial<EquipmentStepProfile>,
  location?: TrainingLocation,
): number {
  const kind = equipmentKindOf(equipment);
  const custom = profile?.[kind];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom >= 0) return custom;
  return defaultEquipmentSteps(unit, location)[kind];
}

/** Floors a raw load to the nearest valid equipment increment (used to respect safety caps). */
export function floorToStep(load: number, step: number): number {
  if (step <= 0) return Math.max(0, round1(load));
  return Math.max(0, round1(Math.floor((load + 1e-9) / step) * step));
}

/** Rounds a raw load to the nearest valid equipment increment. */
export function roundToStep(load: number, step: number): number {
  if (step <= 0) return Math.max(0, round1(load));
  return Math.max(0, round1(Math.round(load / step) * step));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
