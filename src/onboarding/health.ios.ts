import {
  getBiologicalSexAsync,
  getDateOfBirthAsync,
  getMostRecentQuantitySample,
  getRequestStatusForAuthorization,
  isHealthDataAvailableAsync,
  queryCategorySamples,
  requestAuthorization,
} from '@kingstinct/react-native-healthkit';

import { toHealthProfile, type HealthProfile } from './healthProfile';
import { nightlySleepHours, sleepWindowStart } from './sleepNights';

export type { HealthProfile } from './healthProfile';

export const HEALTH_SOURCE = 'Apple Health';

/** Whether this platform can read sleep (for the Settings row). */
export const SLEEP_SUPPORTED = true;

const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';

/** Reads one value, treating any failure (no data, no access) as missing. */
async function read<T>(get: () => Promise<T>): Promise<T | null> {
  try {
    return (await get()) ?? null;
  } catch {
    return null;
  }
}

/**
 * Asks for read access to sex, date of birth, weight and height, then returns whatever Apple
 * Health has. Null means Health isn't available (e.g. some iPads), or nothing was shared:
 * HealthKit never says whether read access was denied, it just returns no data.
 */
export async function requestHealthProfile(): Promise<HealthProfile | null> {
  if (!(await read(isHealthDataAvailableAsync))) return null;

  await requestAuthorization({
    toRead: [
      'HKCharacteristicTypeIdentifierBiologicalSex',
      'HKCharacteristicTypeIdentifierDateOfBirth',
      'HKQuantityTypeIdentifierBodyMass',
      'HKQuantityTypeIdentifierHeight',
      // Sleep feeds the progression shield: short nights hold compound lifts steady.
      SLEEP,
    ],
  });

  const [biologicalSex, dateOfBirth, weight, height] = await Promise.all([
    read(getBiologicalSexAsync),
    read(getDateOfBirthAsync),
    read(() => getMostRecentQuantitySample('HKQuantityTypeIdentifierBodyMass', 'kg')),
    read(() => getMostRecentQuantitySample('HKQuantityTypeIdentifierHeight', 'cm')),
  ]);

  return toHealthProfile({
    biologicalSex,
    dateOfBirth,
    weightKg: weight?.quantity,
    heightCm: height?.quantity,
  });
}

/**
 * Asks for sleep access on its own, for people who connected Apple Health before sleep was
 * part of it. True means the question was asked (or already answered), not that it was
 * granted: HealthKit never says whether read access was denied.
 */
export async function requestSleepAccess(): Promise<boolean> {
  if (!(await read(isHealthDataAvailableAsync))) return false;
  try {
    await requestAuthorization({ toRead: [SLEEP] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether Upward has already asked for sleep access (HealthKit's answer itself stays
 * private). Null when Health isn't available on this device.
 */
export async function sleepAccessAsked(): Promise<boolean | null> {
  if (!(await read(isHealthDataAvailableAsync))) return null;
  const status = await read(() => getRequestStatusForAuthorization({ toRead: [SLEEP] }));
  // 2 = unnecessary: already asked. 1 = should request. 0 = unknown.
  // A failed check counts as not asked, so the Settings row stays reachable.
  return status !== null && Number(status) === 2;
}

/**
 * Hours asleep for the last 3 nights (oldest → newest), for the progression "Bad Day"
 * shield. Never asks for access itself. Null when Health is unavailable, access wasn't
 * granted, or nothing was recorded: all of these look the same to HealthKit.
 */
export async function loadRecentSleepHours(): Promise<number[] | null> {
  if (!(await read(isHealthDataAvailableAsync))) return null;
  const now = new Date();
  const samples = await read(() =>
    queryCategorySamples(SLEEP, {
      limit: 0,
      ascending: true,
      filter: { date: { startDate: sleepWindowStart(now), endDate: now } },
    }),
  );
  if (!samples) return null;
  return nightlySleepHours(
    samples.map((sample) => ({
      start: sample.startDate,
      end: sample.endDate,
      value: Number(sample.value),
    })),
    now,
  );
}
