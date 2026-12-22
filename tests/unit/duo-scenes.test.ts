import { describe, expect, it } from 'vitest';

import { DEFAULT_AVATARS, defaultAvatarFor } from '../../shared/defaultAvatars';
import {
  ALL_DUO_SCENES,
  duoSceneOptions,
  isCardScene,
  readScene,
  sceneName,
} from '../../shared/duoScenes';

describe('duoSceneOptions', () => {
  it('offers only their pair when both have different avatars, in either order', () => {
    expect(duoSceneOptions('jade', 'hooded')).toEqual([
      'hooded-jade-dap',
      'hooded-jade-closeup',
      'hooded-jade-seated',
    ]);
    expect(duoSceneOptions('hooded', 'jade')).toEqual(duoSceneOptions('jade', 'hooded'));
    expect(duoSceneOptions('rose', 'jade')).toEqual(['jade-rose-dap', 'jade-rose-closeup', 'jade-rose-seated']);
  });

  it('offers every pair with the one avatar when only one person has one', () => {
    const options = duoSceneOptions('rose', null);
    expect(options).toHaveLength(9);
    expect(options.every((scene) => scene.split('-').slice(0, 2).includes('rose'))).toBe(true);
    expect(duoSceneOptions(null, 'runner')).toHaveLength(9);
  });

  it('treats two of the same avatar like one, since there is no art of a character with itself', () => {
    expect(duoSceneOptions('runner', 'runner')).toEqual(duoSceneOptions('runner', null));
  });

  it('offers all 18 scenes when neither has an avatar', () => {
    expect(duoSceneOptions(null, null)).toEqual(ALL_DUO_SCENES);
    expect(ALL_DUO_SCENES).toHaveLength(18);
  });
});

describe('scene names', () => {
  it('maps older names and refuses unknown ones', () => {
    expect(readScene('dap')).toBe('hooded-runner-dap');
    expect(readScene('side')).toBe('hooded-runner-closeup');
    expect(readScene('toString')).toBe('shards');
    expect(readScene(undefined)).toBe('shards');
    expect(isCardScene('jade-runner-seated')).toBe(true);
    expect(isCardScene('runner-jade-seated')).toBe(false);
    expect(sceneName('hooded-rose-closeup')).toBe('Hooded & Rose, Side by side');
  });
});

describe('defaultAvatarFor', () => {
  const uids = Array.from({ length: 200 }, (_, i) => `uid-${i}-${(i * 7919).toString(36)}`);

  it('gives men one of the two men and women one of the two women, both used', () => {
    const men = new Set(uids.map((uid) => defaultAvatarFor(uid, 'man').id));
    const women = new Set(uids.map((uid) => defaultAvatarFor(uid, 'woman').id));
    expect([...men].sort()).toEqual(['hooded', 'runner']);
    expect([...women].sort()).toEqual(['jade', 'rose']);
  });

  it('gives anyone else any of the four, the same one every time', () => {
    const any = new Set(uids.map((uid) => defaultAvatarFor(uid, 'nonBinary').id));
    expect(any.size).toBe(4);
    expect(defaultAvatarFor('abc', 'preferNotToSay')).toBe(defaultAvatarFor('abc'));
    expect(defaultAvatarFor('abc', 'woman')).toBe(defaultAvatarFor('abc', 'woman'));
  });

  it('keeps every avatar a small square JPEG', () => {
    expect(DEFAULT_AVATARS.map((avatar) => avatar.id)).toEqual(['runner', 'hooded', 'jade', 'rose']);
    for (const avatar of DEFAULT_AVATARS) {
      expect(avatar.photo.startsWith('data:image/jpeg;base64,')).toBe(true);
      expect(avatar.photo.length).toBeLessThan(60 * 1024);
    }
  });
});
