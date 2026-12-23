// The only place that touches expo-widgets. Everything is required lazily inside try/catch:
// `requireNativeModule('ExpoWidgets')` throws at import time in Expo Go or a build made before
// expo-widgets was added, and the app must keep working there (no Live Activities, that's all).

import { Platform } from 'react-native';

import type { NativeActivityFactory, Subscription } from './controller';
import type { PartyActivityProps, WorkoutActivityProps } from './types';

type ExpoWidgets = typeof import('expo-widgets');

let widgets: ExpoWidgets | null | undefined;

/** expo-widgets, or null where Live Activities can't run (not iOS, or no native module). */
function loadWidgets(): ExpoWidgets | null {
  if (widgets !== undefined) return widgets;
  widgets = null;
  if (Platform.OS !== 'ios') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const module = require('expo-widgets') as ExpoWidgets;
    widgets = typeof module.createLiveActivity === 'function' ? module : null;
  } catch (error) {
    console.warn('[LiveActivity] expo-widgets is not in this build', error);
  }
  return widgets;
}

export function loadWorkoutFactory(): NativeActivityFactory<WorkoutActivityProps> | null {
  if (!loadWidgets()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { WorkoutActivity } = require('./workoutActivity') as typeof import('./workoutActivity');
  return WorkoutActivity as unknown as NativeActivityFactory<WorkoutActivityProps>;
}

export function loadPartyFactory(): NativeActivityFactory<PartyActivityProps> | null {
  if (!loadWidgets()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PartyActivity } = require('./partyActivity') as typeof import('./partyActivity');
  return PartyActivity as unknown as NativeActivityFactory<PartyActivityProps>;
}

/** Button taps in any Live Activity: `source` is the tapped activity's id. No-op without the module. */
export function addActivityInteractionListener(
  listener: (event: { source: string; target: string }) => void,
): Subscription {
  const module = loadWidgets();
  if (!module) return { remove() {} };
  try {
    return module.addUserInteractionListener((event) => listener(event));
  } catch (error) {
    console.warn('[LiveActivity] interactions unavailable', error);
    return { remove() {} };
  }
}

let imageDir = '';
let imageDirLoading = false;

/**
 * The folder holding umark.png (file:// URL ending in '/'), shared with the Home Screen widgets,
 * which write it (src/widgets/sync.ts). '' until it's ready: the layouts then draw a text U.
 */
export function widgetsImageDirectory(): string {
  if (!imageDir && !imageDirLoading && loadWidgets()) {
    imageDirLoading = true;
    import('../widgets/sync')
      .then((sync) => sync.widgetImagesUrl())
      .then((url) => {
        imageDir = url;
      })
      .catch((error) => console.warn('[LiveActivity] no widget images', error))
      .finally(() => {
        imageDirLoading = false;
      });
  }
  return imageDir;
}
