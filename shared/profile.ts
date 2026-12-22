// The editable parts of a member's profile, validated the same way on the device and in the
// `updateProfile` Cloud Function.

import { normalizeHandle } from './contracts';
import { nameProblem } from './moderation';

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;

/** A profile photo is a small square JPEG stored inline as a data URI (about 256 px). */
export const PHOTO_PREFIX = 'data:image/jpeg;base64,';
/** The most base64 characters a photo may have: 60 KiB of text, roughly 45 KB of JPEG. */
export const PHOTO_MAX_BASE64 = 60 * 1024;

export type WeightUnit = 'kg' | 'lb';

/** Username rules (shared/contracts.ts normalizeHandle): 3–20 of a–z, 0–9 and _, stored lowercase. */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;
export const HANDLE_TAKEN_MESSAGE = 'That username is taken.';
export const HANDLE_FORMAT_MESSAGE = 'Usernames are 3 to 20 letters, numbers or underscores.';

/** A username normalized for storage (no @, lowercase), or null when it isn't a valid one. */
export function parseHandle(value: unknown): string | null {
  try {
    return normalizeHandle(value);
  } catch {
    return null;
  }
}

export type ProfileUpdate = {
  displayName?: string;
  weightUnit?: WeightUnit;
  /** A JPEG data URI to set, or null to remove the photo. Leave out to keep it. */
  photo?: string | null;
  /** A username to claim (with or without @, any case), or null to release it. */
  handle?: string | null;
};

/** Trims and collapses inner whitespace. */
export function normalizeDisplayName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

/** Why a display name can't be used, or null when it's fine. Pass it normalized. */
export function displayNameProblem(name: string): string | null {
  if (name.length < DISPLAY_NAME_MIN) return `Use at least ${DISPLAY_NAME_MIN} characters for your name.`;
  if (name.length > DISPLAY_NAME_MAX) return `Keep your name to ${DISPLAY_NAME_MAX} characters or fewer.`;
  // Control characters (newlines, tabs) never belong in a name.
  if (/[\u0000-\u001F\u007F]/.test(name)) return 'Your name has characters that can’t be used.';
  return nameProblem(name);
}

/** Why a photo can't be used, or null when it's fine. */
export function photoProblem(photo: string): string | null {
  if (!photo.startsWith(PHOTO_PREFIX)) return 'The photo must be a JPEG image.';
  const data = photo.slice(PHOTO_PREFIX.length);
  if (data.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return 'The photo could not be read.';
  if (data.length > PHOTO_MAX_BASE64) return 'That photo is too large. Try a different one.';
  return null;
}
