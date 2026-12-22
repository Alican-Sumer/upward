import type { Gender } from './answers';

export type HealthProfile = {
  gender?: Gender;
  /** yyyy-mm-dd */
  birthday?: string;
  weightKg?: number;
  heightCm?: number;
};

/** What the health store gave back, before any checks. */
export type RawHealthReadings = {
  /** HealthKit's HKBiologicalSex: 0 not set, 1 female, 2 male, 3 other. */
  biologicalSex?: number | null;
  dateOfBirth?: Date | null;
  weightKg?: number | null;
  heightCm?: number | null;
};

/** Same limits as the onboarding pickers, so a prefilled value is always one the picker can show. */
const WEIGHT_KG = { min: 30, max: 200 };
const HEIGHT_CM = { min: 120, max: 230 };
const AGE = { min: 13, max: 100 };

function inRange(value: number | null | undefined, { min, max }: { min: number; max: number }) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

/**
 * Turns raw readings into onboarding answers, dropping anything missing or outside what the
 * pickers allow. "Other" and "not set" sex leave gender for the person to answer.
 */
export function toHealthProfile(raw: RawHealthReadings, today = new Date()): HealthProfile | null {
  const profile: HealthProfile = {};

  if (raw.biologicalSex === 1) profile.gender = 'woman';
  else if (raw.biologicalSex === 2) profile.gender = 'man';

  const born = raw.dateOfBirth;
  if (born instanceof Date && !Number.isNaN(born.getTime())) {
    // The date arrives as midnight, in the phone's zone or in UTC. Reading it at midday local
    // time lands on the right calendar day either way.
    const noon = new Date(born.getTime() + 12 * 60 * 60 * 1000);
    const year = noon.getFullYear();
    const month = noon.getMonth() + 1;
    const day = noon.getDate();
    const hadBirthday =
      today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
    const age = today.getFullYear() - year - (hadBirthday ? 0 : 1);
    if (inRange(age, AGE)) profile.birthday = `${year}-${pad(month)}-${pad(day)}`;
  }

  if (inRange(raw.weightKg, WEIGHT_KG)) profile.weightKg = Math.round(raw.weightKg! * 10) / 10;
  if (inRange(raw.heightCm, HEIGHT_CM)) profile.heightCm = Math.round(raw.heightCm! * 10) / 10;

  return Object.keys(profile).length ? profile : null;
}
