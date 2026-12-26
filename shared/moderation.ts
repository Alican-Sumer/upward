// The word filter for everything members write that others can see: names, usernames,
// comments, captions and routine names (they become post titles). Used on the device for an
// instant "please change it" and on the server, which has the final say.
//
// Built on `obscenity`'s English list (profanity, sexual terms and slurs, with look-alike
// spellings such as "sh1t" or "fvck"), plus a few terms most apps also block.

// Use the CommonJS entry directly. The package's ESM wrapper expects a default export
// that Metro cannot resolve from its CommonJS module in web bundles.
const {
  DataSet,
  RegExpMatcher,
  TextCensor,
  asteriskCensorStrategy,
  englishDataset,
  englishRecommendedTransformers,
  pattern,
} = require('obscenity') as typeof import('obscenity');

export const BLOCKED_TEXT_MESSAGE = 'Please keep it friendly. That has words we don’t allow.';
export const BLOCKED_NAME_MESSAGE = 'That name has words we don’t allow. Please choose another.';
export const BLOCKED_HANDLE_MESSAGE = 'That username isn’t allowed. Please choose another.';

const EXTRA_TERMS: [word: string, patterns: ReturnType<typeof pattern>[]][] = [
  ['fuck', [pattern`phuck`, pattern`|fuq`]],
  ['kys', [pattern`|kys|`]],
  ['kill yourself', [pattern`kill yourself`, pattern`kill urself`, pattern`kill your self`]],
  ['nazi', [pattern`|nazi`]],
  ['hitler', [pattern`hitler`]],
  ['spic', [pattern`|spic|`]],
  ['jizz', [pattern`jizz`]],
  ['horny', [pattern`horny`]],
  ['onlyfans', [pattern`onlyfans`]],
  // Slurs and hate terms the English list leaves out; word-bounded so "Japan" or "raccoon" pass.
  ['paki', [pattern`|paki|`, pattern`|pakis|`]],
  ['gook', [pattern`|gook|`, pattern`|gooks|`]],
  ['beaner', [pattern`|beaner|`, pattern`|beaners|`]],
  ['wetback', [pattern`wetback`]],
  ['raghead', [pattern`raghead`]],
  ['coon', [pattern`|coon|`, pattern`|coons|`]],
  ['jap', [pattern`|jap|`, pattern`|japs|`]],
  ['white power', [pattern`|white power|`]],
  ['heil', [pattern`|heil|`]],
  ['shemale', [pattern`shemale`]],
  ['skank', [pattern`skank`]],
  ['milf', [pattern`|milf|`, pattern`|milfs|`]],
  ['nudes', [pattern`|nudes|`]],
];

/** Codes the matcher can't see (it folds repeated letters and reads digits as letters). */
const EXACT_CODES = /(^|[^a-z0-9])(kkk|1488|88 ?14)(?![a-z0-9])/i;

/** Ordinary words the English list would otherwise flag. */
const ALLOWED_TERMS = ['shiitake', 'penistone', 'cumin', 'cum laude', 'retardant', 'wankel'];

let cached: InstanceType<typeof RegExpMatcher> | null = null;
function matcher() {
  if (cached) return cached;
  const dataset = new DataSet<{ originalWord: string }>().addAll(englishDataset);
  for (const [word, patterns] of EXTRA_TERMS) {
    dataset.addPhrase((phrase) => {
      phrase.setMetadata({ originalWord: word });
      for (const each of patterns) phrase.addPattern(each);
      return phrase;
    });
  }
  const built = dataset.build();
  cached = new RegExpMatcher({
    ...built,
    whitelistedTerms: [...(built.whitelistedTerms ?? []), ...ALLOWED_TERMS],
    ...englishRecommendedTransformers,
  });
  return cached;
}

/** Joins words spelled out letter by letter ("f u c k", "f.u.c.k") so they're caught too. */
function joinSpelledOut(text: string) {
  return text.replace(/\b(?:\p{L}[\s.\-_*]+){2,}\p{L}\b/gu, (run) =>
    run.replace(/[\s.\-_*]+/g, ''),
  );
}

/** Invisible characters people slip inside a word to get it past a filter ("f\u200Buck"). */
const INVISIBLE =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;

function visible(text: string) {
  return text.replace(INVISIBLE, '');
}

/** Whether the text has a word we don't allow. */
export function hasBlockedWords(raw: string): boolean {
  if (!raw) return false;
  const text = visible(raw);
  const words = matcher();
  if (EXACT_CODES.test(text) || words.hasMatch(text)) return true;
  const joined = joinSpelledOut(text);
  return joined !== text && words.hasMatch(joined);
}

/** Why a comment, caption or routine name can't be posted, or null when it's fine. */
export function textProblem(text: string): string | null {
  return hasBlockedWords(text) ? BLOCKED_TEXT_MESSAGE : null;
}

/** Why a display name can't be used for its words, or null when it's fine. */
export function nameProblem(name: string): string | null {
  if (hasBlockedWords(name)) return BLOCKED_NAME_MESSAGE;
  if (/(https?:\/\/|www\.|\.(com|net|org|io|gg|xyz)\b)/i.test(name)) {
    return 'Names can’t include links.';
  }
  return null;
}

/** Usernames that would pass for staff or the app itself. */
const RESERVED_HANDLES = [
  'admin',
  'administrator',
  'mod',
  'moderator',
  'staff',
  'support',
  'help',
  'official',
  'upward',
  'sevel',
  'team',
  'system',
  'root',
  'security',
  'null',
  'undefined',
  'anonymous',
];

/** Why a (normalized, lowercase) username can't be used, or null when it's fine. */
export function handleProblem(handle: string): string | null {
  const plain = handle.toLowerCase();
  // Read the username as words too: "lifter_1488" and "lifter1488" as "lifter 1488".
  const spaced = plain.replace(/_+/g, ' ').replace(/(\d+)/g, ' $1 ').trim();
  if (hasBlockedWords(plain) || hasBlockedWords(spaced)) {
    return BLOCKED_HANDLE_MESSAGE;
  }
  const bare = plain.replace(/[_\d]+/g, '');
  if (
    RESERVED_HANDLES.includes(bare) ||
    /^(upward|sevel)/.test(bare) ||
    /^(admin|mod|staff)_/.test(plain)
  ) {
    return BLOCKED_HANDLE_MESSAGE;
  }
  return null;
}

/** The text with any blocked words replaced by asterisks (for text that slipped past). */
export function censorText(raw: string): string {
  if (!hasBlockedWords(raw)) return raw;
  const text = visible(raw);
  const words = matcher();
  const censor = new TextCensor().setStrategy(asteriskCensorStrategy());
  let result = censor
    .applyTo(text, words.getAllMatches(text))
    .replace(
      new RegExp(EXACT_CODES.source, 'gi'),
      (_, before: string, code: string) => before + code.replace(/\S/g, '*'),
    );
  if (words.hasMatch(joinSpelledOut(result))) {
    // Only the letter-by-letter spelling is left: hide the letters of each such run.
    result = result.replace(/\b(?:\p{L}[\s.\-_*]+){2,}\p{L}\b/gu, (run) =>
      words.hasMatch(run.replace(/[\s.\-_*]+/g, '')) ? run.replace(/\p{L}/gu, '*') : run,
    );
  }
  return result;
}
