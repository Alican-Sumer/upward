import { useMemberProfile } from './profile';

/**
 * A member's username from profiles/{uid}.handle (lowercase), kept live through the shared
 * member cache. Undefined while it loads, null when they don't have one.
 */
export function useMemberHandle(uid: string | null | undefined): string | null | undefined {
  const entry = useMemberProfile(uid);
  if (!uid) return null;
  return entry?.handle;
}
