// The username a member gets automatically when they finish signing up, made from their
// display name. It follows the same rules as one they pick (3–20 of a–z, 0–9 and _), and they
// can change it any time in Edit Profile.

const MAX = 20;

/** "Zoë O'Brien" → "zoeobrien"; "Jo" → "jo_fit"; nothing usable → "member". */
export function handleBase(displayName: string): string {
  const cleaned = displayName
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  const base = cleaned.slice(0, MAX - 4);
  if (base.length >= 3) return base;
  return base ? `${base}_fit` : 'member';
}

/**
 * The usernames to try, in order: the plain name first, then the name with a short number
 * worked out from the uid (so two people called Alex don't keep colliding on the same one),
 * and last a uid-based one that's all but certain to be free.
 */
export function handleCandidates(displayName: string, uid: string): string[] {
  const base = handleBase(displayName);
  let hash = 7;
  for (let i = 0; i < uid.length; i += 1) hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  const numbered = [0, 1, 2, 3].map((step) => {
    const number = String(((hash >>> (step * 5)) % 9000) + 100 + step);
    return `${base.slice(0, MAX - number.length)}${number}`;
  });
  const fallback = `user_${uid.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, MAX);
  return [...new Set([base, ...numbered, fallback])];
}
