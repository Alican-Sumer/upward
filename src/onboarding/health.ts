import { Platform } from 'react-native';

import type { HealthProfile } from './healthProfile';

export type { HealthProfile } from './healthProfile';

/** What the platform's health store is called, for button labels and copy. */
export const HEALTH_SOURCE = Platform.OS === 'android' ? 'Health Connect' : 'Apple Health';

/** Whether this platform can read sleep (for the Settings row). Only iOS so far. */
export const SLEEP_SUPPORTED = false;

/**
 * Android and web have no health store wired in yet, so this always gives null. The iOS build
 * uses health.ios.ts, which reads Apple Health.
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

/** No health store here yet, so there's nothing to ask (iOS: health.ios.ts). */
export async function requestSleepAccess(): Promise<boolean> {
  return false;
}

/** No health store here yet. */
export async function sleepAccessAsked(): Promise<boolean | null> {
  return null;
}
