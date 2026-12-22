import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Animated, type LayoutChangeEvent, StyleSheet } from 'react-native';

import { useTheme } from '../providers/ThemeProvider';

/** The radius of the hero's bottom corners, for the sheet laid over it. */
export const HERO_RADIUS = 32;

/**
 * The scroll position and measured height a hero banner follows. Spread `onScroll` on an
 * Animated.ScrollView and `onLayout` on the hero's (transparent) sheet inside it.
 */
export function useHeroBanner(initialHeight: number) {
  const [scrollY] = useState(() => new Animated.Value(0));
  const [height, setHeight] = useState(initialHeight);
  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
    }),
  );
  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (next > 0 && next !== height) setHeight(next);
  };
  return { scrollY, height, onScroll, onLayout };
}

/**
 * The profile hero picture on the brand gradient. It sits behind the scroll view (so the iOS
 * refresh spinner stays on top of it) and follows the hero: it scrolls up with it, and when
 * pulled down it stretches from the top so the gap above the hero is the same picture, with
 * no seam.
 */
export function HeroBackdrop({ scrollY, height }: { scrollY: Animated.Value; height: number }) {
  const { colors } = useTheme();
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.backdrop,
        {
          height,
          transform: [
            {
              translateY: scrollY.interpolate({
                inputRange: [0, 1],
                outputRange: [0, -1],
                extrapolateLeft: 'clamp',
              }),
            },
            {
              // Pulled down by d, it grows to height + d, its bottom edge staying with the hero's.
              scale: scrollY.interpolate({
                inputRange: [-height, 0],
                outputRange: [2, 1],
                extrapolateRight: 'clamp',
              }),
            },
          ],
        },
      ]}
    >
      <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
      <Image
        source={require('../../../assets/backgrounds/profile-hero.jpg')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition="top"
        accessible={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderBottomLeftRadius: HERO_RADIUS,
    borderBottomRightRadius: HERO_RADIUS,
    borderCurve: 'continuous',
    transformOrigin: 'top center',
  },
});
