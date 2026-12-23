/**
 * Members' profile photos as image files in the shared widgets images folder (the app group
 * directory src/widgets/sync.ts writes umark.png to), so the Home Screen widgets and the Live
 * Activities, which run in the widget extension and can't reach Firestore, can draw real faces.
 *
 * Photos are the 256 px JPEG data URIs from profiles/{uid}.photo (src/backend/profile.ts). Each
 * is written once as `av-<uid>-<hash>.jpg`: a new photo gets a new name, so a widget timeline that
 * names it reloads, and files no surface uses any more are deleted.
 *
 * The helpers at the top are pure (unit-tested in tests/unit/avatar-files.test.ts).
 */

export const AVATAR_FILE_PREFIX = 'av-';

export type AvatarMember = { uid: string; photo: string | null | undefined };

/** FNV-1a, 32 bits, as 8 hex digits: enough to tell one photo of a member from the next. */
export function photoHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** A stored photo's bytes (base64) and file extension, or null if it isn't an image data URI. */
export function parsePhotoDataUri(photo: string | null | undefined): { ext: 'jpg' | 'png'; base64: string } | null {
  if (typeof photo !== 'string') return null;
  const match = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(photo.replace(/\s+/g, ''));
  if (!match || !match[2]) return null;
  return { ext: match[1] === 'png' ? 'png' : 'jpg', base64: match[2] };
}

/** The file name for a member's photo, or null when there's no usable photo. */
export function avatarFileName(uid: string, photo: string | null | undefined): string | null {
  const parsed = parsePhotoDataUri(photo);
  const safe = uid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!parsed || !safe) return null;
  return `${AVATAR_FILE_PREFIX}${safe}-${photoHash(photo as string)}.${parsed.ext}`;
}

export type AvatarPlan = {
  /** uid → file name, for members with a photo. */
  files: Record<string, string>;
  /** What has to exist on disk. */
  writes: { name: string; base64: string }[];
};

/** Which files the members' photos need. */
export function planAvatarFiles(members: readonly AvatarMember[]): AvatarPlan {
  const files: Record<string, string> = {};
  const writes: AvatarPlan['writes'] = [];
  for (const member of members) {
    if (!member.uid || files[member.uid]) continue;
    const name = avatarFileName(member.uid, member.photo);
    const parsed = parsePhotoDataUri(member.photo);
    if (!name || !parsed) continue;
    files[member.uid] = name;
    writes.push({ name, base64: parsed.base64 });
  }
  return { files, writes };
}

/** Avatar files in the folder that nothing uses any more (other images are never touched). */
export function staleAvatarFiles(existing: readonly string[], keep: ReadonlySet<string>): string[] {
  return existing.filter((name) => name.startsWith(AVATAR_FILE_PREFIX) && !keep.has(name));
}

export function sameFiles(a: Record<string, string>, b: Record<string, string>) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

// --- Writing (iOS) -----------------------------------------------------------------------------

/** What each surface ('widgets', 'party') shows right now, so one never prunes another's faces. */
const inUse = new Map<string, Set<string>>();
let queue: Promise<unknown> = Promise.resolve();

async function write(consumer: string, members: readonly AvatarMember[]): Promise<Record<string, string>> {
  const plan = planAvatarFiles(members);
  inUse.set(consumer, new Set(Object.values(plan.files)));
  const { widgetImagesUrl } = await import('./sync');
  const folderUrl = await widgetImagesUrl();
  if (!folderUrl) return {};
  const { Directory, File } = await import('expo-file-system');
  const folder = new Directory(folderUrl);
  if (!folder.exists) return {};
  const files: Record<string, string> = {};
  for (const item of plan.writes) {
    try {
      const file = new File(folder, item.name);
      if (!file.exists) file.write(item.base64, { encoding: 'base64' });
      for (const [uid, name] of Object.entries(plan.files)) if (name === item.name) files[uid] = name;
    } catch (error) {
      console.warn('Could not write an avatar for the widgets', error);
    }
  }
  const keep = new Set([...inUse.values()].flatMap((names) => [...names]));
  const existing = folder.list().filter((entry) => entry instanceof File).map((entry) => entry.name);
  for (const name of staleAvatarFiles(existing, keep)) {
    try {
      new File(folder, name).delete();
    } catch {
      // Already gone.
    }
  }
  return files;
}

/**
 * Makes sure `consumer`'s members have their photo files, and deletes avatar files no surface
 * uses any more. Resolves to uid → file name (inside the widgets images folder) for those with a
 * photo; {} where widgets aren't available. Calls run one at a time.
 */
export function syncAvatarFiles(consumer: string, members: readonly AvatarMember[]): Promise<Record<string, string>> {
  const run = queue.then(() => write(consumer, members));
  queue = run.catch(() => undefined);
  return run.catch((error) => {
    console.warn('Could not update the widget avatars', error);
    return {};
  });
}
