// What counts as an unsafe image, shared by the `checkImage` callable, updateProfile and the
// app's messages. The verdict comes from Google Cloud Vision SafeSearch.

export type Likelihood =
  'UNKNOWN' | 'VERY_UNLIKELY' | 'UNLIKELY' | 'POSSIBLE' | 'LIKELY' | 'VERY_LIKELY';

export type SafeSearch = Partial<
  Record<'adult' | 'spoof' | 'medical' | 'violence' | 'racy', Likelihood>
>;

const RANK: Record<Likelihood, number> = {
  UNKNOWN: 0,
  VERY_UNLIKELY: 1,
  UNLIKELY: 2,
  POSSIBLE: 3,
  LIKELY: 4,
  VERY_LIKELY: 5,
};

/**
 * Refused: likely nudity or sexual content, likely gore or violence, or images that are very
 * likely racy. "Racy" alone only at VERY_LIKELY, because gym photos (shirtless, sports bras,
 * physique shots) often score LIKELY. Spoof and medical are ignored.
 */
export function safeSearchVerdict(result: SafeSearch): 'allowed' | 'blocked' {
  const at = (key: keyof SafeSearch) => RANK[result[key] ?? 'UNKNOWN'] ?? 0;
  if (at('adult') >= RANK.LIKELY) return 'blocked';
  if (at('violence') >= RANK.LIKELY) return 'blocked';
  if (at('racy') >= RANK.VERY_LIKELY) return 'blocked';
  return 'allowed';
}

/** Checks a member may run in an hour (each costs a Vision call). */
export const IMAGE_CHECK_LIMIT = 60;
/** The largest image the check takes: about 1.5 MB of JPEG as base64. */
export const IMAGE_MAX_BASE64 = 2 * 1024 * 1024;

export const IMAGE_BLOCKED_MESSAGE =
  'That photo can’t be used. It looks like it breaks our community guidelines.';
export const IMAGE_UNCHECKED_MESSAGE = 'We couldn’t check that photo right now. Please try again.';
export const IMAGE_LIMIT_MESSAGE =
  'You’ve tried a lot of photos. Please wait a while and try again.';
