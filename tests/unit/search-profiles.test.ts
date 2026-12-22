import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async () => null,
  savePreference: async () => {},
  loadWorkoutHistory: async () => [],
}));
vi.mock('../../src/backend/firebase', () => ({
  getFirebaseServices: () => {
    throw new Error('No Firebase in unit tests');
  },
}));

const { mergeSearchResults, normalizeSearchText, searchProfiles } = await import('../../src/backend/social');
type SearchProfile = Parameters<typeof mergeSearchResults>[1][number];

function person(uid: string, displayName: string, handle: string | null, socialEnabled = true): SearchProfile {
  return {
    uid,
    displayName,
    handle,
    socialEnabled,
    followerCount: 0,
    followingCount: 0,
    hasCounts: true,
    joinedAt: null,
    xp: 0,
    hasXp: true,
  } as SearchProfile;
}

describe('normalizeSearchText', () => {
  it('trims, lowercases and strips a leading @', () => {
    expect(normalizeSearchText('alican')).toBe('alican');
    expect(normalizeSearchText('@alican')).toBe('alican');
    expect(normalizeSearchText('  @AliCan  ')).toBe('alican');
    expect(normalizeSearchText('@ alican')).toBe('alican');
    expect(normalizeSearchText('Ana Lee')).toBe('ana lee');
  });

  it('keeps digits and underscores', () => {
    expect(normalizeSearchText('@lift_king_99')).toBe('lift_king_99');
    expect(normalizeSearchText('_9')).toBe('_9');
  });

  it('needs two characters after the @ is gone', () => {
    expect(normalizeSearchText('')).toBeNull();
    expect(normalizeSearchText('   ')).toBeNull();
    expect(normalizeSearchText('a')).toBeNull();
    expect(normalizeSearchText('@')).toBeNull();
    expect(normalizeSearchText('@a')).toBeNull();
    expect(normalizeSearchText(' @a ')).toBeNull();
    expect(normalizeSearchText('@al')).toBe('al');
    expect(normalizeSearchText('al')).toBe('al');
  });

  it('only strips the @ at the start', () => {
    expect(normalizeSearchText('a@b')).toBe('a@b');
  });

  it('makes searchProfiles skip the query when too short', async () => {
    // Would throw from the mocked Firebase if it queried.
    await expect(searchProfiles('@a', 'me')).resolves.toEqual([]);
  });
});

describe('mergeSearchResults', () => {
  const ids = (people: SearchProfile[]) => people.map((p) => p.uid);

  it('merges both lists and drops duplicates', () => {
    const a = person('a', 'Alice', 'alice');
    const b = person('b', 'Alfred', 'alf');
    const c = person('c', 'Zed', 'alz');
    // Alternates username hits (b, c, a) with name hits (a, b): b, a, then c.
    expect(ids(mergeSearchResults('al', [a, b], [b, c, a], 'me'))).toEqual(['b', 'a', 'c']);
  });

  it("doesn't let many username hits crowd out name hits", () => {
    const handles = Array.from({ length: 25 }, (_, i) => person(`h${i}`, `Zz ${i}`, `al${i}`));
    const names = Array.from({ length: 5 }, (_, i) => person(`n${i}`, `Al ${i}`, `x${i}`));
    const merged = ids(mergeSearchResults('al', names, handles, 'me'));
    expect(merged).toHaveLength(20);
    for (const name of names) expect(merged).toContain(name.uid);
  });

  it('drops yourself, nameless members and members with social off', () => {
    const me = person('me', 'Alex', 'alex');
    const nameless = person('n', '', 'alnoname');
    const off = person('off', 'Alma', 'alma', false);
    const ok = person('ok', 'Alba', 'alba');
    expect(ids(mergeSearchResults('al', [me, nameless, off, ok], [me, off], 'me'))).toEqual(['ok']);
  });

  it('puts exact handle and name matches first', () => {
    const prefixA = person('p1', 'Alicante', 'alicante');
    const prefixB = person('p2', 'Alicandra', 'ali_c');
    const exactHandle = person('h', 'A*', 'alican');
    const exactName = person('n', 'Alican', 'someone_else');
    const result = mergeSearchResults('alican', [prefixB, exactName, prefixA], [prefixA, exactHandle], 'me');
    expect(ids(result).slice(0, 2).sort()).toEqual(['h', 'n']);
    expect(ids(result).slice(2).sort()).toEqual(['p1', 'p2']);
  });

  it('matches exact names ignoring case and spaces around them', () => {
    const exact = person('x', ' Ana Lee ', 'ana_l');
    const prefix = person('y', 'Ana Leeds', 'analeeds');
    expect(ids(mergeSearchResults('ana lee', [prefix, exact], [], 'me'))).toEqual(['x', 'y']);
  });

  it('finds a username match whose name does not match', () => {
    const alican = person('k6', 'A*', 'alican');
    expect(ids(mergeSearchResults('ali', [], [alican], 'me'))).toEqual(['k6']);
    expect(ids(mergeSearchResults('alican', [], [alican], 'me'))).toEqual(['k6']);
  });

  it('caps the list at 20, keeping exact matches', () => {
    const names = Array.from({ length: 20 }, (_, i) => person(`n${i}`, `Bo ${i}`, `bo_${i}`));
    const handles = Array.from({ length: 20 }, (_, i) => person(`h${i}`, `X ${i}`, `bo${i}x`));
    const exact = person('exact', 'Bob', 'bo');
    const result = mergeSearchResults('bo', names, [...handles.slice(0, 19), exact], 'me');
    expect(result).toHaveLength(20);
    expect(result[0].uid).toBe('exact');
    expect(mergeSearchResults('bo', names, [], 'me', 5)).toHaveLength(5);
  });
});
