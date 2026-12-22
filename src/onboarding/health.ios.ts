import {
  getBiologicalSexAsync,
  getDateOfBirthAsync,
  getMostRecentQuantitySample,
  isHealthDataAvailableAsync,
  requestAuthorization,
} from '@kingstinct/react-native-healthkit';

import { toHealthProfile, type HealthProfile } from './healthProfile';

export type { HealthProfile } from './healthProfile';

export const HEALTH_SOURCE = 'Apple Health';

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
 * Sleep for the last 3 nights (oldest → newest), for the progression "Bad Day" shield.
 * Not read from Apple Health yet (onboarding doesn't ask for sleep access), so it returns
 * null like the other platforms; it must exist here because iOS loads this file instead.
 */
export async function loadRecentSleepHours(): Promise<number[] | null> {
  return null;
}
