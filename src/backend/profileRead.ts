import type { Timestamp } from 'firebase/firestore';

/*
 * A member's public profile, read from its Firestore document. Kept apart from social.ts so
 * profile.ts and memberCache.ts can use it without pulling in workout history (expo-sqlite).
 */

export type PublicProfile = {
  uid: string;
  displayName: string;
  socialEnabled: boolean;
  /** Accepted followers, kept by a Cloud Function. 0 when not counted yet. */
  followerCount: number;
  /** Accepted follows of other people. 0 when not counted yet. */
  followingCount: number;
  /** False on older profiles whose counts haven't been filled in (see recountFollows). */
  hasCounts: boolean;
  /** When they joined Upward (the profile's createdAt); null if unknown. */
  joinedAt: Date | null;
  /** Total XP, kept by the server (functions/src/xp.ts). 0 when not counted yet. */
  xp: number;
  /** False on profiles from before XP that haven't been counted (see recountXp). */
  hasXp: boolean;
};

export function readProfile(uid: string, data: Record<string, unknown>): PublicProfile {
  const count = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.floor(value) : 0);
  return {
    uid,
    displayName: String(data.displayName ?? ''),
    socialEnabled: data.socialEnabled !== false,
    followerCount: count(data.followerCount),
    followingCount: count(data.followingCount),
    hasCounts: typeof data.followerCount === 'number' && typeof data.followingCount === 'number',
    joinedAt:
      data.createdAt && typeof (data.createdAt as Timestamp).toDate === 'function'
        ? (data.createdAt as Timestamp).toDate()
        : null,
    xp: count(data.xp),
    hasXp: typeof data.xp === 'number',
  };
}
