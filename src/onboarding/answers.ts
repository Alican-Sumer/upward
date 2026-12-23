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
import {
  buildTrainingPlan,
  cleanCardioMinutes,
  defaultTrainingDays as sharedDefaultTrainingDays,
  focusFrom,
  LOCATION_EQUIPMENT as SHARED_LOCATION_EQUIPMENT,
  type PlanRecommendation,
  type TrainingPreferences,
} from '../../shared/trainingPlan';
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
export const LOCATION_EQUIPMENT = SHARED_LOCATION_EQUIPMENT as Record<Location, EquipmentId[]>;

export function defaultTrainingDays(count: number): Weekday[] {
  return sharedDefaultTrainingDays(count);
}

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

/** The answers as the training preferences the plan is built from (shared/trainingPlan.ts). */
export function preferencesFromAnswers(answers: Answers): TrainingPreferences {
  const cardioPlacement = answers.cardio ?? 'none';
  return {
    goal: answers.goal ?? 'buildMuscle',
    experienceLevel: answers.experience ?? 'beginner',
    workoutStyle: answers.workoutStyle ?? 'guided',
    trainingLocation: answers.location ?? 'commercialGym',
    sessionsPerWeek: Math.min(MAX_DAYS, Math.max(MIN_DAYS, answers.daysPerWeek)),
    trainingDays: answers.trainingDays ?? [],
    cardioPlacement,
    cardioMinutes: cleanCardioMinutes(undefined, cardioPlacement),
    // As the backend reads it: every group picked is a balanced program.
    focus: focusFrom(answers.focus),
    targetSessionMinutes: answers.minutes ?? 60,
    equipmentIds: equipmentFor(answers),
  };
}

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
  /** Whether the routines get added, offered, or left out (see planRecommendation). */
  recommendation: PlanRecommendation;
  /** How many routines the plan makes: one per distinct session. */
  routineCount: number;
};

export function buildProgram(answers: Answers): Program {
  const plan = buildTrainingPlan(preferencesFromAnswers(answers));
  const byKind = new Map(plan.sessions.map((session) => [session.kind, session]));
  return {
    name: plan.name,
    split: plan.split,
    scheme: plan.scheme,
    schemeDetail: plan.schemeDetail,
    sets: plan.sets,
    minutes: plan.minutes,
    days: plan.days.map((day) => ({
      day: day.day,
      title: day.title,
      exercises: byKind.get(day.kind)?.exercises.map((exercise) => exercise.name) ?? [],
    })),
    cardio: plan.cardio
      ? plan.cardio.placement === 'start'
        ? `${plan.cardio.minutes} min cardio warm-up`
        : `${plan.cardio.minutes} min cardio finisher`
      : null,
    focus: plan.focus.length
      ? `Extra work for ${plan.focus
          .map((group) => FOCUS.find((item) => item.id === group)?.title.toLowerCase() ?? group)
          .join(', ')}`
      : null,
    recommendation: plan.recommendation,
    routineCount: plan.sessions.length,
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
