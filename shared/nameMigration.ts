// The one-time switch to "your display name is your username" (functions/scripts/migrate-names.ts).

/**
 * The display name a member gets from their username: the username itself, unless the name
 * they have already is that username in other capitals ("Jnnyfitness" for "jnnyfitness"),
 * which is kept as it is.
 */
export function migratedDisplayName(displayName: unknown, handle: string): string {
  const name = typeof displayName === 'string' ? displayName.trim() : '';
  return name.toLowerCase() === handle.toLowerCase() ? name : handle;
}
