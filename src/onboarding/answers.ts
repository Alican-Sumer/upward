// What the start flow asks, kept on the device until accounts exist. When the backend lands
// these map onto its onboarding contract (goal, experience, sessions per week and so on).

import {
  type GenderChoice,
  MUSCLE_GROUPS,
  type OnboardingAnswers,
  WEEKDAYS,
  type Weekday,
} from '../../shared/contracts';
import type { EquipmentId } from '../equipment';
import type { MuscleGroup } from '../exerciseLibrary';
import { savePreference } from '../workoutHistory';

// The answers use the backend's own values, so sending them is mostly a copy.
export type Goal = OnboardingAnswers['goal'];
export type Experience = OnboardingAnswers['experienceLevel'];
export type WorkoutStyle = OnboardingAnswers['workoutStyle'];
export type Gender = GenderChoice;
export type WeightUnit = 'lb' | 'kg';
export type HeightUnit = 'cm' | 'ftin';
export type Location = OnboardingAnswers['trainingLocation'];
export type Cardio = OnboardingAnswers['cardio'];
export type Minutes = 30 | 45 | 60 | 75 | 90 | 120;
export { WEEKDAYS, type Weekday };
export const MIN_DAYS = 1;
export const MAX_DAYS = 7;

export type Answers = {
  goal?: Goal;
  experience?: Experience;
  workoutStyle?: WorkoutStyle;
  healthConnected: boolean;
  /** The username as typed (no @, capitals kept). It's their display name until they change it. */
  username: string;
  gender?: Gender;
  /** Only for "Self-describe". */
  genderSelfDescription: string;
  /** yyyy-mm-dd */
  birthday?: string;
  /** Always stored in kilograms; `weightUnit` is only how it's shown. */
  weightKg: number;
  weightUnit: WeightUnit;
  /** Always stored in centimetres; `heightUnit` is only how it's shown. */
  heightCm: number;
  heightUnit: HeightUnit;
  location?: Location;
  daysPerWeek: number;
  /** The days they train, Monday first. Always `daysPerWeek` long. */
  trainingDays: Weekday[];
  cardio?: Cardio;
  /** Empty means a balanced program. */
  focus: MuscleGroup[];
  minutes?: Minutes;
  /** Null until the user personalizes it; then the exact kit they have. */
  equipment: EquipmentId[] | null;
  notifications: { enabled: boolean; hour: number; minute: number };
  referral?: string;
};

export const DEFAULT_ANSWERS: Answers = {
  healthConnected: false,
  username: '',
  genderSelfDescription: '',
  weightKg: 75,
  weightUnit: 'lb',
  heightCm: 175,
  heightUnit: 'ftin',
  daysPerWeek: 3,
  trainingDays: ['Mon', 'Wed', 'Fri'],
  focus: [],
  equipment: null,
  notifications: { enabled: false, hour: 7, minute: 0 },
};

export const GOALS: { id: Goal; title: string; detail: string }[] = [
  { id: 'buildMuscle', title: 'Build muscle', detail: 'Add size with focused volume' },
  { id: 'loseFat', title: 'Lose fat', detail: 'Get lean while keeping your muscle' },
  { id: 'buildStrength', title: 'Build strength', detail: 'Lift heavier on the big lifts' },
];

export const WORKOUT_STYLES: { id: WorkoutStyle; title: string; detail: string }[] = [
  {
    id: 'guided',
    title: 'Guided',
    detail: 'Upward plans every session and tells you what to lift next',
  },
  {
    id: 'buildYourOwn',
    title: 'Build my own',
    detail: 'Make your own routines; we’ll suggest exercises and track progress',
  },
];

export const EXPERIENCE: { id: Experience; title: string; detail: string }[] = [
  { id: 'beginner', title: 'Just starting', detail: 'Less than a year of lifting' },
  { id: 'intermediate', title: 'Some experience', detail: '1 to 3 years of consistent training' },
  { id: 'advanced', title: 'Experienced', detail: '3+ years and I know my way around' },
];

export const GENDERS: { id: Gender; title: string }[] = [
  { id: 'woman', title: 'Woman' },
  { id: 'man', title: 'Man' },
  { id: 'nonBinary', title: 'Non-binary' },
  { id: 'selfDescribed', title: 'Self-describe' },
  { id: 'preferNotToSay', title: 'Prefer not to say' },
];

export const LOCATIONS: { id: Location; title: string; detail: string }[] = [
  {
    id: 'commercialGym',
    title: 'Commercial gym',
    detail: 'A full gym: racks, barbells, cables, machines and free weights',
  },
  { id: 'smallGym', title: 'Small gym', detail: 'A public gym with limited equipment' },
  {
    id: 'homeGym',
    title: 'Home gym',
    detail: 'Your own setup, from a few dumbbells to a garage rack',
  },
  { id: 'bodyweightOnly', title: 'Bodyweight only', detail: 'No equipment. Train anywhere' },
];

/** What each place usually has, before the user fine-tunes it. */
export const LOCATION_EQUIPMENT: Record<Location, EquipmentId[]> = {
  commercialGym: [
    'bodyweight',
    'barbell',
    'dumbbell',
    'kettlebell',
    'bands',
    'ezBar',
    'cable',
    'machine',
    'medicineBall',
    'stabilityBall',
    'foamRoller',
    'specialty',
  ],
  smallGym: ['bodyweight', 'barbell', 'dumbbell', 'ezBar', 'cable', 'machine', 'bands'],
  homeGym: ['bodyweight', 'barbell', 'dumbbell', 'kettlebell', 'bands', 'ezBar', 'foamRoller'],
  bodyweightOnly: ['bodyweight'],
};

export const CARDIO: { id: Cardio; title: string; detail: string }[] = [
  { id: 'none', title: 'No cardio', detail: 'Just lifting' },
  { id: 'start', title: 'Yes, at the beginning', detail: 'A 10 minute warm-up to get going' },
  { id: 'end', title: 'Yes, at the end', detail: 'A 10–15 minute finisher' },
];

export const FOCUS: { id: MuscleGroup; title: string }[] = [
  { id: 'chest', title: 'Chest' },
  { id: 'back', title: 'Back' },
  { id: 'shoulders', title: 'Shoulders' },
  { id: 'arms', title: 'Arms' },
  { id: 'legs', title: 'Legs & glutes' },
  { id: 'core', title: 'Core' },
];

export const DURATIONS: { id: Minutes; title: string; detail: string }[] = [
  { id: 30, title: '30 minutes', detail: 'Quick and focused' },
  { id: 45, title: '45 minutes', detail: 'A solid session' },
  { id: 60, title: '1 hour', detail: 'Room for every lift' },
  { id: 75, title: '1 hour 15 minutes', detail: 'Extra volume' },
  { id: 90, title: '1 hour 30 minutes', detail: 'Long, thorough sessions' },
  { id: 120, title: '2 hours', detail: 'The full grind' },
];

export const REFERRALS = [
  'TikTok',
  'Instagram',
  'YouTube',
  'A friend',
  'App Store',
  'Reddit',
  'Google',
  'Other',
];

export function equipmentFor(answers: Answers): EquipmentId[] {
  return answers.equipment ?? LOCATION_EQUIPMENT[answers.location ?? 'commercialGym'];
}

// --- Unit helpers --------------------------------------------------------------------------

export const LB_PER_KG = 2.20462;
export const CM_PER_IN = 2.54;

export function formatHeightFtIn(inches: number) {
  const whole = Math.round(inches);
  return `${Math.floor(whole / 12)}′${whole % 12}″`;
}

// --- Suggested program ---------------------------------------------------------------------

type Pick = [EquipmentId[], string];

/** The first exercise whose equipment the user has. The last option should be bodyweight. */
function choose(kit: EquipmentId[], options: Pick[]) {
  return (options.find(([needs]) => needs.every((id) => kit.includes(id))) ?? options.at(-1)!)[1];
}

type SessionKind = 'push' | 'pull' | 'legs' | 'upper' | 'lower' | 'full';

const SESSION_TITLES: Record<SessionKind, string> = {
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  upper: 'Upper Body',
  lower: 'Lower Body',
  full: 'Full Body',
};

function movesFor(kind: SessionKind, kit: EquipmentId[]): { group: MuscleGroup; name: string }[] {
  const squat = choose(kit, [
    [['barbell'], 'Barbell Squat'],
    [['dumbbell'], 'Goblet Squat'],
    [['bodyweight'], 'Bodyweight Squat'],
  ]);
  const hinge = choose(kit, [
    [['barbell'], 'Romanian Deadlift'],
    [['dumbbell'], 'Dumbbell Romanian Deadlift'],
    [['kettlebell'], 'Kettlebell Swing'],
    [['bodyweight'], 'Glute Bridge'],
  ]);
  const press = choose(kit, [
    [['barbell'], 'Barbell Bench Press'],
    [['dumbbell'], 'Dumbbell Bench Press'],
    [['bodyweight'], 'Push-Up'],
  ]);
  const incline = choose(kit, [
    [['dumbbell'], 'Incline Dumbbell Press'],
    [['machine'], 'Machine Chest Press'],
    [['bodyweight'], 'Decline Push-Up'],
  ]);
  const overhead = choose(kit, [
    [['barbell'], 'Overhead Press'],
    [['dumbbell'], 'Seated Dumbbell Press'],
    [['bodyweight'], 'Pike Push-Up'],
  ]);
  const row = choose(kit, [
    [['barbell'], 'Barbell Row'],
    [['dumbbell'], 'One Arm Dumbbell Row'],
    [['bands'], 'Band Row'],
    [['bodyweight'], 'Inverted Row'],
  ]);
  const vertical = choose(kit, [
    [['cable'], 'Lat Pulldown'],
    [['bands'], 'Band Pulldown'],
    [['bodyweight'], 'Pull-Up'],
  ]);
  const lateral = choose(kit, [
    [['cable'], 'Cable Lateral Raise'],
    [['dumbbell'], 'Dumbbell Lateral Raise'],
    [['bands'], 'Band Lateral Raise'],
    [['bodyweight'], 'Plank Shoulder Tap'],
  ]);
  const curl = choose(kit, [
    [['ezBar'], 'EZ Bar Curl'],
    [['dumbbell'], 'Hammer Curl'],
    [['bands'], 'Band Curl'],
    [['bodyweight'], 'Towel Curl'],
  ]);
  const triceps = choose(kit, [
    [['cable'], 'Triceps Pushdown'],
    [['dumbbell'], 'Overhead Triceps Extension'],
    [['bodyweight'], 'Bench Dip'],
  ]);
  const lunge = choose(kit, [
    [['dumbbell'], 'Walking Lunge'],
    [['bodyweight'], 'Reverse Lunge'],
  ]);
  const legAccessory = choose(kit, [
    [['machine'], 'Leg Press'],
    [['dumbbell'], 'Bulgarian Split Squat'],
    [['bodyweight'], 'Step-Up'],
  ]);
  const core = choose(kit, [
    [['cable'], 'Cable Crunch'],
    [['bodyweight'], 'Hanging Leg Raise'],
  ]);
  const plank = 'Plank';

  const list: Record<SessionKind, [MuscleGroup, string][]> = {
    push: [
      ['chest', press],
      ['shoulders', overhead],
      ['chest', incline],
      ['shoulders', lateral],
      ['arms', triceps],
      ['core', plank],
    ],
    pull: [
      ['back', vertical],
      ['back', row],
      ['shoulders', lateral],
      ['arms', curl],
      ['back', choose(kit, [[['cable'], 'Face Pull'], [['bands'], 'Band Pull-Apart'], [['bodyweight'], 'Superman']])],
      ['core', core],
    ],
    legs: [
      ['legs', squat],
      ['legs', hinge],
      ['legs', legAccessory],
      ['legs', lunge],
      ['legs', choose(kit, [[['machine'], 'Standing Calf Raise'], [['bodyweight'], 'Single Leg Calf Raise']])],
      ['core', core],
    ],
    upper: [
      ['chest', press],
      ['back', row],
      ['shoulders', overhead],
      ['back', vertical],
      ['arms', curl],
      ['arms', triceps],
    ],
    lower: [
      ['legs', hinge],
      ['legs', squat],
      ['legs', lunge],
      ['legs', legAccessory],
      ['core', core],
      ['core', plank],
    ],
    full: [
      ['legs', squat],
      ['chest', press],
      ['back', row],
      ['legs', hinge],
      ['shoulders', lateral],
      ['core', plank],
    ],
  };
  return list[kind].map(([group, name]) => ({ group, name }));
}

/** A sensible spread of days for each number of days a week. */
export function defaultTrainingDays(count: number): Weekday[] {
  return SPLITS[Math.min(MAX_DAYS, Math.max(MIN_DAYS, count))].days.map(([day]) => day as Weekday);
}

/** Which sessions run on which days, for each number of days a week. */
const SPLITS: Record<number, { name: string; days: [string, SessionKind][] }> = {
  1: { name: 'Full Body', days: [['Wed', 'full']] },
  2: { name: 'Full Body', days: [['Mon', 'full'], ['Thu', 'full']] },
  3: {
    name: 'Push Pull Legs',
    days: [['Mon', 'push'], ['Wed', 'pull'], ['Fri', 'legs']],
  },
  4: {
    name: 'Upper Lower',
    days: [['Mon', 'upper'], ['Tue', 'lower'], ['Thu', 'upper'], ['Fri', 'lower']],
  },
  5: {
    name: 'Push Pull Legs + Upper Lower',
    days: [['Mon', 'push'], ['Tue', 'pull'], ['Wed', 'legs'], ['Fri', 'upper'], ['Sat', 'lower']],
  },
  6: {
    name: 'Push Pull Legs ×2',
    days: [
      ['Mon', 'push'],
      ['Tue', 'pull'],
      ['Wed', 'legs'],
      ['Thu', 'push'],
      ['Fri', 'pull'],
      ['Sat', 'legs'],
    ],
  },
  7: {
    name: 'Push Pull Legs ×2 + Full Body',
    days: [
      ['Mon', 'push'],
      ['Tue', 'pull'],
      ['Wed', 'legs'],
      ['Thu', 'push'],
      ['Fri', 'pull'],
      ['Sat', 'legs'],
      ['Sun', 'full'],
    ],
  },
};

const GOAL_PROGRAM: Record<Goal, { name: string; scheme: string; detail: string }> = {
  buildStrength: {
    name: 'Strength Builder',
    scheme: '4–6 reps',
    detail: 'Heavy compound lifts first, 2–3 minutes rest, and a little more weight each week.',
  },
  buildMuscle: {
    name: 'Muscle Builder',
    scheme: '8–12 reps',
    detail: 'Moderate weights close to failure with 60–90 seconds rest for steady growth.',
  },
  loseFat: {
    name: 'Lean & Defined',
    scheme: '10–15 reps',
    detail: 'Supersets and short rest keep the pace up so you hold your muscle and burn more.',
  },
};

export type ProgramDay = {
  day: string;
  title: string;
  exercises: string[];
};

export type Program = {
  name: string;
  split: string;
  scheme: string;
  schemeDetail: string;
  sets: number;
  minutes: number;
  days: ProgramDay[];
  cardio: string | null;
  focus: string | null;
};

export function buildProgram(answers: Answers): Program {
  const goal = GOAL_PROGRAM[answers.goal ?? 'buildMuscle'];
  const days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, answers.daysPerWeek));
  // Three-day fat-loss plans work better as full-body sessions.
  const split =
    days === 3 && answers.goal === 'loseFat'
      ? { name: 'Full Body', days: [['Mon', 'full'], ['Wed', 'full'], ['Fri', 'full']] as [string, SessionKind][] }
      : SPLITS[days];
  const minutes = answers.minutes ?? 60;
  const perSession = minutes <= 45 ? 4 : minutes <= 60 ? 5 : minutes <= 90 ? 6 : 7;
  const kit = equipmentFor(answers);
  const focus = answers.focus;
  const chosenDays =
    answers.trainingDays?.length === days
      ? WEEKDAYS.filter((day) => answers.trainingDays.includes(day))
      : [];

  return {
    name: goal.name,
    split: split.name,
    scheme: goal.scheme,
    schemeDetail: goal.detail,
    sets: answers.experience === 'beginner' ? 3 : answers.experience === 'advanced' ? 4 : 3,
    minutes,
    // The split's sessions, in order, on the days they picked.
    days: split.days.map(([fallbackDay, kind], i) => {
      const day = chosenDays[i] ?? fallbackDay;
      const moves = movesFor(kind, kit);
      // Focus groups get moved up so they make the cut on shorter sessions.
      const ordered = focus.length
        ? [...moves].sort(
            (a, b) => Number(focus.includes(b.group)) - Number(focus.includes(a.group)),
          )
        : moves;
      const names = [...new Set(ordered.map((move) => move.name))].slice(0, perSession);
      return {
        day,
        title: SESSION_TITLES[kind],
        exercises: names,
      };
    }),
    cardio:
      answers.cardio === 'start'
        ? '10 min cardio warm-up'
        : answers.cardio === 'end'
          ? '10–15 min cardio finisher'
          : null,
    focus: focus.length
      ? `Extra work for ${focus
          .map((group) => FOCUS.find((item) => item.id === group)?.title.toLowerCase() ?? group)
          .join(', ')}`
      : null,
  };
}

// --- Saving --------------------------------------------------------------------------------

const ANSWERS_KEY = 'onboardingAnswers';

/** The username field's text as it's sent: no spaces, no leading @, capitals kept. */
export function typedUsername(text: string) {
  return text.replace(/\s/g, '').replace(/^@+/, '');
}

/**
 * The answers in the shape the backend's `completeOnboarding` takes. The username goes
 * alongside them as `handle`; the display name starts out as the username as typed.
 */
export function toBackendAnswers(answers: Answers): OnboardingAnswers {
  const lb = answers.weightUnit === 'lb';
  return {
    displayName: typedUsername(answers.username),
    gender: answers.gender ?? 'preferNotToSay',
    ...(answers.gender === 'selfDescribed'
      ? { genderSelfDescription: answers.genderSelfDescription.trim() }
      : {}),
    birthDate: answers.birthday ?? '',
    heightCm: Math.round(answers.heightCm * 10) / 10,
    heightDisplayUnit: answers.heightUnit === 'cm' ? 'cm' : 'in',
    bodyWeightValue: lb
      ? Math.round(answers.weightKg * LB_PER_KG)
      : Math.round(answers.weightKg * 2) / 2,
    bodyWeightUnit: answers.weightUnit,
    goal: answers.goal ?? 'buildMuscle',
    experienceLevel: answers.experience ?? 'beginner',
    workoutStyle: answers.workoutStyle ?? 'guided',
    sessionsPerWeek: answers.daysPerWeek,
    trainingDays: answers.trainingDays,
    cardio: answers.cardio ?? 'none',
    // No groups picked means a balanced program, which is every group.
    muscleGroupEmphasis: answers.focus.length ? answers.focus : [...MUSCLE_GROUPS],
    targetSessionMinutes: answers.minutes ?? 60,
    trainingLocation: answers.location ?? 'commercialGym',
    equipmentIds: equipmentFor(answers),
    ...(answers.referral ? { referralSource: answers.referral } : {}),
  };
}

/** Keeps the answers on this device too, for building the suggested program offline. */
export async function saveAnswersLocally(answers: Answers) {
  await savePreference(ANSWERS_KEY, JSON.stringify(answers));
}
