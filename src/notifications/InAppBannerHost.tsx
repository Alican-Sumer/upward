// Renders the banner queue (./store) at the top of the app. Mounted once in the root layout,
// above the navigator. One banner at a time; during a workout only rest-over and party alerts
// show, the rest wait until it ends (queue logic in ./foreground).

import { useCallback, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';

import { InAppBanner } from './InAppBanner';
import { runIntent } from './runActions';
import { dismissBanner, getBannerQueue, requestOpen, subscribeBanners } from './store';

export function InAppBannerHost() {
  const { current } = useSyncExternalStore(subscribeBanners, getBannerQueue);
  const currentId = current?.id;
  // Stable per banner, so a banner queued behind it doesn't restart its 4 seconds.
  const dismiss = useCallback(() => dismissBanner(currentId), [currentId]);
  if (!current) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <InAppBanner
        key={current.id}
        banner={current}
        onPress={() => {
          if (current.path) requestOpen(current.path);
        }}
        onAction={() => {
          if (current.action) void runIntent(current.action.intent);
        }}
        onDismiss={dismiss}
      />
    </View>
  );
}
