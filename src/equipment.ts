// The kinds of equipment an exercise can need, and the common setups people train with.

export type EquipmentId =
  | 'bodyweight'
  | 'barbell'
  | 'dumbbell'
  | 'kettlebell'
  | 'bands'
  | 'ezBar'
  | 'cable'
  | 'machine'
  | 'medicineBall'
  | 'stabilityBall'
  | 'foamRoller'
  | 'specialty'
  | 'strongman';

export const EQUIPMENT: { id: EquipmentId; name: string }[] = [
  { id: 'bodyweight', name: 'Bodyweight' },
  { id: 'dumbbell', name: 'Dumbbells' },
  { id: 'barbell', name: 'Barbell' },
  { id: 'kettlebell', name: 'Kettlebells' },
  { id: 'bands', name: 'Bands' },
  { id: 'ezBar', name: 'EZ Bar' },
  { id: 'cable', name: 'Cables' },
  { id: 'machine', name: 'Machines' },
  { id: 'medicineBall', name: 'Medicine Ball' },
  { id: 'stabilityBall', name: 'Stability Ball' },
  { id: 'foamRoller', name: 'Foam Roller' },
  { id: 'specialty', name: 'Boxes, Bars & Sleds' },
  { id: 'strongman', name: 'Strongman' },
];

export function equipmentName(id: EquipmentId) {
  return EQUIPMENT.find((item) => item.id === id)?.name ?? id;
}

export type SetupId = 'commercial' | 'home' | 'minimal' | 'bodyweight';

export type Setup = {
  id: SetupId;
  name: string;
  description: string;
  equipment: EquipmentId[];
};

export const SETUPS: Setup[] = [
  {
    id: 'commercial',
    name: 'Commercial Gym',
    description: 'Racks, cables, machines and everything in between.',
    equipment: EQUIPMENT.map((item) => item.id),
  },
  {
    id: 'home',
    name: 'Home / Garage Gym',
    description: 'A barbell and rack, dumbbells, kettlebells and bands.',
    equipment: [
      'bodyweight',
      'barbell',
      'dumbbell',
      'kettlebell',
      'bands',
      'ezBar',
      'medicineBall',
      'stabilityBall',
      'foamRoller',
      'specialty',
    ],
  },
  {
    id: 'minimal',
    name: 'Dumbbells & Bands',
    description: 'A few free weights and bands, for small spaces and travel.',
    equipment: ['bodyweight', 'dumbbell', 'kettlebell', 'bands', 'stabilityBall', 'foamRoller'],
  },
  {
    id: 'bodyweight',
    name: 'Bodyweight Only',
    description: 'No equipment at all. Train anywhere.',
    equipment: ['bodyweight'],
  },
];

/** Whether a stored string names one of the setups. */
export function isSetupId(value: string | null): value is SetupId {
  return SETUPS.some((setup) => setup.id === value);
}
