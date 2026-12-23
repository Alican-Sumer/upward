/**
 * Sends widget timelines to iOS (expo-widgets) and keeps the widget images in the shared app
 * group directory. iOS only: elsewhere, and in builds without the native module, it does nothing.
 */
import { Platform } from 'react-native';

import { WIDGET_IMAGES } from './images.generated';
import { withoutNulls } from './snapshot';
import type { UpwardWidgetProps, WidgetTimelineEntry } from './types';

type Loaded = {
  widgets: typeof import('./UpwardWidgets');
  /** file:// URL of the images folder inside the shared widgets directory, ending in '/'. */
  images: string;
};

/** Bump when a PNG in src/widgets/assets changes, so installed copies are replaced. */
const IMAGES_VERSION = 1;

let loading: Promise<Loaded | null> | null = null;
let lastSignature = '';

async function writeImages(widgetsDirectory: string) {
  const { Directory, File } = await import('expo-file-system');
  const root = widgetsDirectory.endsWith('/') ? widgetsDirectory : `${widgetsDirectory}/`;
  const folder = new Directory(`${root}upward-v${IMAGES_VERSION}/`);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  for (const [name, base64] of Object.entries(WIDGET_IMAGES)) {
    const file = new File(folder, `${name}.png`);
    if (!file.exists) file.write(base64, { encoding: 'base64' });
  }
  return folder.uri.endsWith('/') ? folder.uri : `${folder.uri}/`;
}

/** The widgets and the images folder, or null where widgets aren't available. */
export function loadWidgets(): Promise<Loaded | null> {
  if (Platform.OS !== 'ios') return Promise.resolve(null);
  loading ??= (async () => {
    try {
      const [widgets, { widgetsDirectory }] = await Promise.all([import('./UpwardWidgets'), import('expo-widgets')]);
      let images = '';
      if (widgetsDirectory) {
        try {
          images = await writeImages(widgetsDirectory);
        } catch (error) {
          console.warn('Could not copy the widget images', error);
        }
      }
      return { widgets, images };
    } catch (error) {
      // A development build made before expo-widgets was added has no native module.
      console.warn('Widgets are unavailable in this build', error);
      return null;
    }
  })();
  return loading;
}

/** The folder the widgets read images from ('' until loaded or when unavailable). */
export async function widgetImagesUrl() {
  return (await loadWidgets())?.images ?? '';
}

function withKind(entries: WidgetTimelineEntry[], kind: UpwardWidgetProps['kind']) {
  return entries.map((entry) => ({ date: entry.date, props: withoutNulls({ ...entry.props, kind }) }));
}

/**
 * Replaces every widget's timeline. Skipped when nothing but the first entry's time changed, so
 * the app doesn't reload widgets for no reason.
 */
export async function pushWidgetTimeline(entries: WidgetTimelineEntry[]) {
  if (entries.length === 0) return;
  const loaded = await loadWidgets();
  if (!loaded) return;
  const signature = JSON.stringify(entries.map((entry, index) => [index === 0 ? 0 : entry.date.getTime(), entry.props]));
  if (signature === lastSignature) return;
  lastSignature = signature;
  try {
    const { upwardWidget, upwardWeekRingWidget, upwardLockWidget } = loaded.widgets;
    upwardWidget.updateTimeline(withKind(entries, 'main'));
    upwardWeekRingWidget.updateTimeline(withKind(entries, 'ring'));
    upwardLockWidget.updateTimeline(withKind(entries, 'lock'));
  } catch (error) {
    lastSignature = '';
    console.warn('Could not update the widgets', error);
  }
}
