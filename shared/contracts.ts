export const PREMIUM_ENTITLEMENT = 'premium';

export const HEALTH_SCOPES = [
  'workoutSessions',
  'bodyWeight',
  'height',
  'activeEnergy',
  'heartRate',
] as const;

export type HealthScope = (typeof HEALTH_SCOPES)[number];
export type GenderChoice = 'woman' | 'man' | 'nonBinary' | 'selfDescribed' | 'preferNotToSay';
export type WeightUnit = 'kg' | 'lb';
export type HeightUnit = 'cm' | 'in';
export type HealthPermissionStatus =
  | 'notRequested'
  | 'unavailable'
  | 'unknown'
  | 'granted'
  | 'partial'
  | 'denied';
export type HealthIntegrationInput = {
  platform: 'ios' | 'android' | 'web';
  permissionStatus: HealthPermissionStatus;
  consentStatus: 'notRequested' | 'requested';
  grantedScopes: HealthScope[];
};

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type CardioPlacement = 'none' | 'start' | 'end';
export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'] as const;
export const SESSION_MINUTES = [30, 45, 60, 75, 90, 120] as const;
export const MIN_AGE_YEARS = 13;

export type OnboardingAnswers = {
  displayName: string;
  gender: GenderChoice;
  genderSelfDescription?: string;
  /** yyyy-mm-dd. The age is worked out from it, so it never goes stale. */
  birthDate: string;
  heightCm: number;
  heightDisplayUnit: HeightUnit;
  bodyWeightValue: number;
  bodyWeightUnit: WeightUnit;
  goal: 'buildMuscle' | 'loseFat' | 'buildStrength';
  experienceLevel: 'beginner' | 'intermediate' | 'advanced';
  workoutStyle: 'guided' | 'buildYourOwn';
  sessionsPerWeek: number;
  /** The days they plan to train, Monday first; as many as `sessionsPerWeek`. */
  trainingDays?: Weekday[];
  cardio: CardioPlacement;
  /** A balanced program is every group. */
  muscleGroupEmphasis: string[];
  targetSessionMinutes: number;
  trainingLocation: 'commercialGym' | 'smallGym' | 'homeGym' | 'bodyweightOnly';
  equipmentIds?: string[];
  /** How they heard about Upward, if they said. */
  referralSource?: string;
};

/** Whole years between a yyyy-mm-dd birth date and `today`. */
export function ageFromBirthDate(birthDate: string, today = new Date()): number {
  const [year, month, day] = birthDate.split('-').map(Number);
  let age = today.getFullYear() - year;
  const beforeBirthday =
    today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}

function isBirthDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export const WORKOUT_SHARE_FIELDS = [
  'title',
  'session',
  'sharedTime',
  'caption',
  'duration',
  'volume',
  'setCount',
  'muscleSplit',
  'exerciseNames',
  'exerciseDetails',
  'prMarkers',
  'prCount',
  'streak',
  'placeLabel',
] as const;

export type WorkoutShareField = (typeof WORKOUT_SHARE_FIELDS)[number];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateHealthIntegration(value: unknown): HealthIntegrationInput {
  if (!isRecord(value)) throw new Error('Health integration settings are invalid.');
  if (value.platform !== 'ios' && value.platform !== 'android' && value.platform !== 'web') {
    throw new Error('Health platform is invalid.');
  }
  const statuses: HealthPermissionStatus[] = [
    'notRequested',
    'unavailable',
    'unknown',
    'granted',
    'partial',
    'denied',
  ];
  if (!statuses.includes(value.permissionStatus as HealthPermissionStatus)) {
    throw new Error('Health permission status is invalid.');
  }
  if (value.consentStatus !== 'notRequested' && value.consentStatus !== 'requested') {
    throw new Error('Health consent status is invalid.');
  }
  if (
    !Array.isArray(value.grantedScopes) ||
    value.grantedScopes.some((scope) => !HEALTH_SCOPES.includes(scope as HealthScope))
  ) {
    throw new Error('Health data scopes are invalid.');
  }
  return {
    platform: value.platform,
    permissionStatus: value.permissionStatus as HealthPermissionStatus,
    consentStatus: value.consentStatus,
    grantedScopes: [...new Set(value.grantedScopes as HealthScope[])],
  };
}

export function validateOnboardingAnswers(value: unknown): OnboardingAnswers {
  if (!isRecord(value)) throw new Error('Complete every required onboarding answer.');

  const gender = value.gender;
  const heightDisplayUnit = value.heightDisplayUnit;
  const bodyWeightUnit = value.bodyWeightUnit;
  const goal = value.goal;
  const experienceLevel = value.experienceLevel;
  const workoutStyle = value.workoutStyle;
  const trainingLocation = value.trainingLocation;
  const displayName = value.displayName;
  const genderSelfDescription = value.genderSelfDescription;
  const birthDate = value.birthDate;
  const trainingDays = value.trainingDays;
  const referralSource = value.referralSource;
  const heightCm = value.heightCm;
  const bodyWeightValue = value.bodyWeightValue;
  const sessionsPerWeek = value.sessionsPerWeek;
  const cardio = value.cardio;
  const muscleGroupEmphasis = value.muscleGroupEmphasis;
  const targetSessionMinutes = value.targetSessionMinutes;
  const equipmentIds = value.equipmentIds;

  if (typeof displayName !== 'string' || displayName.trim().length === 0 || displayName.length > 80) {
    throw new Error('Enter a display name of 1 to 80 characters.');
  }
  if (
    gender !== 'woman' &&
    gender !== 'man' &&
    gender !== 'nonBinary' &&
    gender !== 'selfDescribed' &&
    gender !== 'preferNotToSay'
  ) {
    throw new Error('Choose a gender option or select “prefer not to say”.');
  }
  if (
    gender === 'selfDescribed' &&
    (typeof genderSelfDescription !== 'string' ||
      genderSelfDescription.trim().length === 0 ||
      genderSelfDescription.length > 80)
  ) {
    throw new Error('Enter a self-description of 1 to 80 characters.');
  }
  if (!isBirthDate(birthDate)) throw new Error('Enter your birthday.');
  const age = ageFromBirthDate(birthDate);
  if (age < MIN_AGE_YEARS || age > 120) {
    throw new Error(`You need to be at least ${MIN_AGE_YEARS} to use Upward.`);
  }
  if (!isPositiveNumber(heightCm) || heightCm > 300) {
    throw new Error('Enter your height.');
  }
  if (heightDisplayUnit !== 'cm' && heightDisplayUnit !== 'in') {
    throw new Error('Choose a height display unit.');
  }
  if (!isPositiveNumber(bodyWeightValue) || bodyWeightValue > 1000) {
    throw new Error('Enter your current body weight.');
  }
  if (bodyWeightUnit !== 'kg' && bodyWeightUnit !== 'lb') {
    throw new Error('Choose a body-weight unit.');
  }
  if (goal !== 'buildMuscle' && goal !== 'loseFat' && goal !== 'buildStrength') {
    throw new Error('Choose a training goal.');
  }
  if (
    experienceLevel !== 'beginner' &&
    experienceLevel !== 'intermediate' &&
    experienceLevel !== 'advanced'
  ) {
    throw new Error('Choose your training experience.');
  }
  if (workoutStyle !== 'guided' && workoutStyle !== 'buildYourOwn') {
    throw new Error('Choose a workout style.');
  }
  if (
    typeof sessionsPerWeek !== 'number' ||
    !Number.isInteger(sessionsPerWeek) ||
    sessionsPerWeek < 1 ||
    sessionsPerWeek > 7
  ) {
    throw new Error('Choose 1 to 7 training days per week.');
  }
  let validTrainingDays: Weekday[] | undefined;
  if (trainingDays !== undefined) {
    if (
      !Array.isArray(trainingDays) ||
      trainingDays.some((day) => !WEEKDAYS.includes(day as Weekday)) ||
      new Set(trainingDays).size !== sessionsPerWeek
    ) {
      throw new Error('Choose one training day for each session in your week.');
    }
    validTrainingDays = WEEKDAYS.filter((day) => trainingDays.includes(day));
  }
  if (cardio !== 'none' && cardio !== 'start' && cardio !== 'end') {
    throw new Error('Choose a cardio preference.');
  }
  if (!Array.isArray(muscleGroupEmphasis) || muscleGroupEmphasis.length === 0) {
    throw new Error('Choose at least one muscle group to emphasize.');
  }
  const muscleGroups = muscleGroupEmphasis.filter(
    (group): group is string => typeof group === 'string',
  );
  if (
    muscleGroups.length !== muscleGroupEmphasis.length ||
    muscleGroups.some((group) => group.trim().length === 0)
  ) {
    throw new Error('Choose at least one muscle group to emphasize.');
  }
  if (
    typeof targetSessionMinutes !== 'number' ||
    !Number.isInteger(targetSessionMinutes) ||
    targetSessionMinutes < 10 ||
    targetSessionMinutes > 240
  ) {
    throw new Error('Choose a session length between 10 and 240 minutes.');
  }
  if (
    trainingLocation !== 'commercialGym' &&
    trainingLocation !== 'smallGym' &&
    trainingLocation !== 'homeGym' &&
    trainingLocation !== 'bodyweightOnly'
  ) {
    throw new Error('Choose where you train.');
  }
  let validEquipmentIds: string[] | undefined;
  if (equipmentIds !== undefined) {
    if (!Array.isArray(equipmentIds)) throw new Error('Equipment selection is invalid.');
    validEquipmentIds = equipmentIds.filter((id): id is string => typeof id === 'string');
    if (validEquipmentIds.length !== equipmentIds.length) {
      throw new Error('Equipment selection is invalid.');
    }
  }

  let validReferral: string | undefined;
  if (referralSource !== undefined) {
    if (typeof referralSource !== 'string' || referralSource.trim().length === 0 || referralSource.length > 40) {
      throw new Error('How you heard about Upward is invalid.');
    }
    validReferral = referralSource.trim();
  }

  return {
    displayName: displayName.trim(),
    gender,
    ...(gender === 'selfDescribed' && typeof genderSelfDescription === 'string'
      ? { genderSelfDescription: genderSelfDescription.trim() }
      : {}),
    birthDate,
    heightCm,
    heightDisplayUnit,
    bodyWeightValue,
    bodyWeightUnit,
    goal,
    experienceLevel,
    workoutStyle,
    sessionsPerWeek,
    ...(validTrainingDays ? { trainingDays: validTrainingDays } : {}),
    cardio,
    muscleGroupEmphasis: [...new Set(muscleGroups.map((group) => group.trim()))],
    targetSessionMinutes,
    trainingLocation,
    ...(validEquipmentIds ? { equipmentIds: [...new Set(validEquipmentIds)] } : {}),
    ...(validReferral ? { referralSource: validReferral } : {}),
  };
}

export function isWorkoutShareField(value: unknown): value is WorkoutShareField {
  return typeof value === 'string' && WORKOUT_SHARE_FIELDS.includes(value as WorkoutShareField);
}

export function normalizeHandle(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Enter a social handle.');
  const handle = value.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) {
    throw new Error('Handles must be 3 to 20 letters, numbers, or underscores.');
  }
  return handle;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
