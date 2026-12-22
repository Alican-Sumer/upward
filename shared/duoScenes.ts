// The duo scenes' names and which fit a workout: art of two of the four avatar characters
// together, behind a card from a workout done with one friend. Six pairs, three poses each, in
// the card's blue and pink (the art: src/components/share/duoScenes.ts). Plain data, so the
// backend, the rules' tests and the app share it.

import type { AvatarId } from './defaultAvatars';

export type Pose = 'dap' | 'closeup' | 'seated';
/** The two characters in a scene, in this fixed order (the art's left-to-right order). */
export type PairId =
  'hooded-runner' | 'hooded-jade' | 'hooded-rose' | 'jade-runner' | 'rose-runner' | 'jade-rose';
export type DuoScene = `${PairId}-${Pose}`;
/** The picture behind a card: the shards, or one of the duo scenes. */
export type CardScene = 'shards' | DuoScene;

export const PAIRS: readonly { id: PairId; members: readonly [AvatarId, AvatarId] }[] = [
  { id: 'hooded-runner', members: ['hooded', 'runner'] },
  { id: 'hooded-jade', members: ['hooded', 'jade'] },
  { id: 'hooded-rose', members: ['hooded', 'rose'] },
  { id: 'jade-runner', members: ['jade', 'runner'] },
  { id: 'rose-runner', members: ['rose', 'runner'] },
  { id: 'jade-rose', members: ['jade', 'rose'] },
];

export const POSES: readonly { id: Pose; label: string }[] = [
  { id: 'dap', label: 'Dap-up' },
  { id: 'closeup', label: 'Side by side' },
  { id: 'seated', label: 'Seated' },
];

const NAMES: Record<AvatarId, string> = {
  runner: 'Runner',
  hooded: 'Hooded',
  jade: 'Jade',
  rose: 'Rose',
};

/** Scenes stored on posts before there were four characters. */
const LEGACY: Record<string, DuoScene> = {
  dap: 'hooded-runner-dap',
  side: 'hooded-runner-closeup',
};

/** Every duo scene, in PAIRS then POSES order. */
export const ALL_DUO_SCENES: readonly DuoScene[] = PAIRS.flatMap(({ id }) =>
  POSES.map(({ id: pose }) => `${id}-${pose}` as DuoScene),
);
const KNOWN = new Set<string>(ALL_DUO_SCENES);

/** A stored scene as the card draws it: old names mapped, anything unknown as the shards. */
export function readScene(value: unknown): CardScene {
  if (typeof value !== 'string') return 'shards';
  if (Object.prototype.hasOwnProperty.call(LEGACY, value)) return LEGACY[value];
  return KNOWN.has(value) ? (value as DuoScene) : 'shards';
}

export function isCardScene(value: unknown): value is CardScene {
  return value === 'shards' || (typeof value === 'string' && KNOWN.has(value));
}

export function sceneParts(scene: DuoScene): { pair: PairId; pose: Pose } {
  const pose = scene.slice(scene.lastIndexOf('-') + 1) as Pose;
  return { pair: scene.slice(0, scene.lastIndexOf('-')) as PairId, pose };
}

/** "Hooded & Jade" */
export function pairName(pair: PairId) {
  const members = PAIRS.find((each) => each.id === pair)!.members;
  return `${NAMES[members[0]]} & ${NAMES[members[1]]}`;
}

/** "Hooded & Jade, Dap-up" */
export function sceneName(scene: DuoScene) {
  const { pair, pose } = sceneParts(scene);
  return `${pairName(pair)}, ${POSES.find((each) => each.id === pose)!.label}`;
}

/**
 * The duo scenes that fit a workout's two people, from their avatars (null when one uses their
 * own photo): just their pair when both have different avatars; every pair with that character
 * when only one does (or both have the same one); every scene when neither does. In PAIRS
 * then POSES order, so the first is the default.
 */
export function duoSceneOptions(mine: AvatarId | null, theirs: AvatarId | null): DuoScene[] {
  const known = [mine, theirs].filter((id): id is AvatarId => id !== null);
  const pairs = PAIRS.filter(({ members }) => {
    if (known.length === 2 && known[0] !== known[1])
      return known.every((id) => members.includes(id));
    if (known.length > 0) return members.includes(known[0]);
    return true;
  });
  return pairs.flatMap(({ id }) => POSES.map(({ id: pose }) => `${id}-${pose}` as DuoScene));
}
