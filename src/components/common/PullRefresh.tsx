import { useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../providers/ThemeProvider';

/**
 * Brand blue behind the top half of a screen with a gradient header. When the user pulls
 * the page down, this is what shows around the refresh spinner instead of a blank white gap.
 * Render it just before the ScrollView, and give the scroll content an opaque background
 * (see `useBrandRefresh`'s `contentStyle`) so it only shows above the content. It has to sit
 * behind the ScrollView rather than inside it, or it covers the iOS spinner.
 */
export function OverscrollBackdrop() {
  const { colors } = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[styles.backdrop, { backgroundColor: colors.brandGradient[0] }]}
    />
  );
}

/**
 * Pull-to-refresh with a white spinner that reads on the brand header. There's no backend
 * yet, so a refresh just plays for a moment, then calls `onRefreshed` so the screen can
 * replay its content.
 */
export function useBrandRefresh(onRefreshed?: () => void) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onRefresh = () => {
    setRefreshing(true);
    timer.current = setTimeout(() => {
      setRefreshing(false);
      onRefreshed?.();
    }, 900);
  };

  return {
    refreshControl: (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        tintColor={colors.onPrimary}
        // The headers run under the status bar, so the spinner would otherwise sit behind
        // the Dynamic Island. Drop it just below the safe area.
        progressViewOffset={insets.top}
        colors={[colors.brandGradient[0]]}
      />
    ),
    /** The scroll content's own background, so the blue shows only when pulled past the top. */
    contentStyle: { backgroundColor: colors.background },
  };
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, height: '50%' },
});
