// The duo scenes' art (names and choosing: shared/duoScenes.ts). Full size for the card, and
// small thumbnails for the scene picker.

import type { ImageSourcePropType } from 'react-native';

import type { DuoScene } from '../../../shared/duoScenes';

export * from '../../../shared/duoScenes';

type SceneArt = {
  blue: ImageSourcePropType;
  pink: ImageSourcePropType;
  thumbBlue: ImageSourcePropType;
  thumbPink: ImageSourcePropType;
};

export const DUO_SCENES: Record<DuoScene, SceneArt> = {
  'hooded-runner-dap': {
    blue: require('../../../assets/share/duo/hooded-runner-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-runner-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-runner-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-runner-dap-pink.jpg'),
  },
  'hooded-runner-closeup': {
    blue: require('../../../assets/share/duo/hooded-runner-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-runner-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-runner-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-runner-closeup-pink.jpg'),
  },
  'hooded-runner-seated': {
    blue: require('../../../assets/share/duo/hooded-runner-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-runner-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-runner-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-runner-seated-pink.jpg'),
  },
  'hooded-jade-dap': {
    blue: require('../../../assets/share/duo/hooded-jade-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-jade-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-jade-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-jade-dap-pink.jpg'),
  },
  'hooded-jade-closeup': {
    blue: require('../../../assets/share/duo/hooded-jade-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-jade-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-jade-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-jade-closeup-pink.jpg'),
  },
  'hooded-jade-seated': {
    blue: require('../../../assets/share/duo/hooded-jade-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-jade-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-jade-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-jade-seated-pink.jpg'),
  },
  'hooded-rose-dap': {
    blue: require('../../../assets/share/duo/hooded-rose-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-rose-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-rose-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-rose-dap-pink.jpg'),
  },
  'hooded-rose-closeup': {
    blue: require('../../../assets/share/duo/hooded-rose-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-rose-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-rose-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-rose-closeup-pink.jpg'),
  },
  'hooded-rose-seated': {
    blue: require('../../../assets/share/duo/hooded-rose-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/hooded-rose-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/hooded-rose-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/hooded-rose-seated-pink.jpg'),
  },
  'jade-runner-dap': {
    blue: require('../../../assets/share/duo/jade-runner-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-runner-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-runner-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-runner-dap-pink.jpg'),
  },
  'jade-runner-closeup': {
    blue: require('../../../assets/share/duo/jade-runner-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-runner-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-runner-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-runner-closeup-pink.jpg'),
  },
  'jade-runner-seated': {
    blue: require('../../../assets/share/duo/jade-runner-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-runner-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-runner-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-runner-seated-pink.jpg'),
  },
  'rose-runner-dap': {
    blue: require('../../../assets/share/duo/rose-runner-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/rose-runner-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/rose-runner-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/rose-runner-dap-pink.jpg'),
  },
  'rose-runner-closeup': {
    blue: require('../../../assets/share/duo/rose-runner-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/rose-runner-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/rose-runner-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/rose-runner-closeup-pink.jpg'),
  },
  'rose-runner-seated': {
    blue: require('../../../assets/share/duo/rose-runner-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/rose-runner-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/rose-runner-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/rose-runner-seated-pink.jpg'),
  },
  'jade-rose-dap': {
    blue: require('../../../assets/share/duo/jade-rose-dap-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-rose-dap-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-rose-dap-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-rose-dap-pink.jpg'),
  },
  'jade-rose-closeup': {
    blue: require('../../../assets/share/duo/jade-rose-closeup-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-rose-closeup-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-rose-closeup-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-rose-closeup-pink.jpg'),
  },
  'jade-rose-seated': {
    blue: require('../../../assets/share/duo/jade-rose-seated-blue.jpg'),
    pink: require('../../../assets/share/duo/jade-rose-seated-pink.jpg'),
    thumbBlue: require('../../../assets/share/duo/thumbs/jade-rose-seated-blue.jpg'),
    thumbPink: require('../../../assets/share/duo/thumbs/jade-rose-seated-pink.jpg'),
  },
};
