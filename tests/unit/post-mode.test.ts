import { beforeEach, describe, expect, it, vi } from 'vitest';

const prefs = vi.hoisted(() => new Map<string, string>());

vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async (key: string) => prefs.get(key) ?? null,
  savePreference: async (key: string, value: string) => void prefs.set(key, value),
  loadWorkoutHistory: async () => [],
}));
vi.mock('../../src/backend/firebase', () => ({
  getFirebaseServices: () => {
    throw new Error('No Firebase in unit tests');
  },
}));

const social = await import('../../src/backend/social');

beforeEach(() => prefs.clear());

describe('posting mode', () => {
  it('defaults to automatic, seen by followers', async () => {
    expect(await social.loadPostMode()).toBe('auto');
    expect(await social.loadPostVisibility()).toBe('followers');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'followers' });
    expect(await social.loadShareSetting()).toBe('followers');
  });

  it('reads the older single setting', async () => {
    prefs.set('shareWorkouts', 'off');
    expect(await social.loadPostSettings()).toEqual({ mode: 'off', visibility: 'followers' });
    expect(await social.loadShareSetting()).toBe('off');

    prefs.set('shareWorkouts', 'public');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'public' });
    prefs.set('shareWorkouts', 'followers');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'followers' });
    prefs.set('shareWorkouts', 'nonsense');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'followers' });
  });

  it('prefers a saved mode over the older setting', async () => {
    prefs.set('shareWorkouts', 'off');
    prefs.set('postMode', 'manual');
    expect(await social.loadPostMode()).toBe('manual');
    // Manual posting still shows followers a live workout.
    expect(await social.loadShareSetting()).toBe('followers');
    prefs.set('postMode', 'garbage');
    expect(await social.loadPostMode()).toBe('off');
  });

  it('moves the older off into the mode when a mode is saved', async () => {
    prefs.set('shareWorkouts', 'off');
    await social.savePostMode('auto');
    expect(prefs.get('postMode')).toBe('auto');
    expect(prefs.get('shareWorkouts')).toBe('followers');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'followers' });

    prefs.set('shareWorkouts', 'public');
    await social.savePostMode('off');
    // Who sees posts is kept for when posting comes back on.
    expect(prefs.get('shareWorkouts')).toBe('public');
    expect(await social.loadPostSettings()).toEqual({ mode: 'off', visibility: 'public' });
    expect(await social.loadShareSetting()).toBe('off');
  });

  it('keeps visibility separate from the mode', async () => {
    await social.savePostMode('manual');
    await social.savePostVisibility('public');
    expect(await social.loadPostSettings()).toEqual({ mode: 'manual', visibility: 'public' });
  });

  it('keeps the older save working', async () => {
    await social.saveShareSetting('off');
    expect(await social.loadPostMode()).toBe('off');
    await social.saveShareSetting('public');
    expect(await social.loadPostSettings()).toEqual({ mode: 'auto', visibility: 'public' });
  });

  it('new members post manually; installs with nothing saved stay automatic', async () => {
    expect(await social.loadPostMode()).toBe('auto');
    await social.saveNewMemberPostMode();
    expect(social.NEW_MEMBER_POST_MODE).toBe('manual');
    expect(prefs.get('postMode')).toBe('manual');
    expect(await social.loadPostSettings()).toEqual({ mode: 'manual', visibility: 'followers' });
    // Manual still shows followers a live workout.
    expect(await social.loadShareSetting()).toBe('followers');
  });

  it('works out modes without storage', () => {
    expect(social.postModeFrom(null, null)).toBe('auto');
    expect(social.postModeFrom(null, 'off')).toBe('off');
    expect(social.postModeFrom('manual', 'off')).toBe('manual');
    expect(social.postVisibilityFrom('public')).toBe('public');
    expect(social.postVisibilityFrom('off')).toBe('followers');
  });
});

describe('posted cards', () => {
  const card = {
    routine: 'Push Day',
    duration: '45 min',
    party: null,
    lift: { name: 'Bench Press', sets: 4, weight: '80 kg', volume: '2,560 kg', pr: true },
    theme: 'blue' as const,
    volumeMode: 'rep' as const,
    scene: 'shards' as const,
    handle: 'alice',
  };

  it('cuts a card to the sizes the rules accept', () => {
    const clean = social.cleanCard({
      ...card,
      routine: 'x'.repeat(200),
      party: 'y'.repeat(300),
      lift: { ...card.lift, name: 'z'.repeat(100), sets: 4000 },
    });
    expect(clean.routine).toHaveLength(120);
    expect(clean.party).toHaveLength(200);
    expect(clean.lift?.name).toHaveLength(80);
    expect(clean.lift?.sets).toBe(1000);
    expect(social.cleanCard({ ...card, lift: { ...card.lift, name: '  ' } }).lift).toBeNull();
  });

  it('reads a stored card back, and ignores what isn’t one', () => {
    expect(social.readCard(card)).toEqual(card);
    expect(social.readCard({ ...card, theme: 'green', scene: undefined })).toMatchObject({
      theme: 'blue',
      scene: 'shards',
    });
    expect(social.readCard({ ...card, scene: 'dap' })?.scene).toBe('hooded-runner-dap');
    expect(social.readCard({ ...card, scene: 'side' })?.scene).toBe('hooded-runner-closeup');
    expect(social.readCard({ ...card, scene: 'jade-rose-seated' })?.scene).toBe('jade-rose-seated');
    expect(social.readCard({ ...card, scene: 'beach' })?.scene).toBe('shards');
    expect(social.cleanCard({ ...card, scene: 'nope' as never }).scene).toBe('shards');
    expect(social.readCard(undefined)).toBeUndefined();
    expect(social.readCard('card')).toBeUndefined();
  });
});
