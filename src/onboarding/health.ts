import { Platform } from 'react-native';

import type { Gender } from './answers';

/** What the platform's health store is called, for button labels and copy. */
export const HEALTH_SOURCE = Platform.OS === 'android' ? 'Health Connect' : 'Apple Health';

export type HealthProfile = {
  gender?: Gender;
  /** yyyy-mm-dd */
  birthday?: string;
  weightKg?: number;
  heightCm?: number;
};

/**
 * Asks for read access to sex, date of birth, weight and height, and returns whatever the
 * user shared. Null means it's unavailable or the user declined.
 *
 * Expo has no first-party module for Apple Health or Health Connect, and the third-party ones
 * (e.g. @kingstinct/react-native-healthkit, react-native-health-connect) need a development
 * build, so Expo Go always gets null for now. Wire the real request in here; the start flow
 * already prefills gender, birthday, weight and height from the result.
 */
export async function requestHealthProfile(): Promise<HealthProfile | null> {
  return null;
}

/**
 * Returns the user's sleep duration in hours for the last 3 nights (oldest → newest),
 * powering the passive "Bad Day" readiness shield for compound lifts.
 * Returns null in Expo Go or when sleep permission isn't granted.
 */
export async function loadRecentSleepHours(): Promise<number[] | null> {
  return null;
}
