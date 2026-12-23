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

/** How far the backdrop reaches above the screen, so a pull never shows a gap over it. */
const OVERPULL = 1000;

/**
 * The profile hero picture on the brand gradient. It sits behind the scroll view (so the iOS
 * refresh spinner stays on top of it) and follows the hero: it scrolls up with it, and when
 * pulled down its frame slides down with the hero, rounded corners and all, while the picture
 * inside grows from the bottom to fill the space above, with no seam. Scaling the whole frame
 * would also widen it, pushing the rounded corners off the sides of the screen.
 */
export function HeroBackdrop({ scrollY, height }: { scrollY: Animated.Value; height: number }) {
  const { colors } = useTheme();
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.backdrop,
        {
          top: -OVERPULL,
          height: height + OVERPULL,
          // Its bottom edge stays on the hero's, whichever way the page moves.
          transform: [{ translateY: Animated.multiply(scrollY, -1) }],
        },
      ]}
    >
      <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
      <Animated.View
        style={[
          styles.picture,
          {
            height,
            transform: [
              {
                // Pulled down by d, it grows to height + d, its bottom edge staying put.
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
        <Image
          source={require('../../../assets/backgrounds/profile-hero.jpg')}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition="top"
          accessible={false}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderBottomLeftRadius: HERO_RADIUS,
    borderBottomRightRadius: HERO_RADIUS,
    borderCurve: 'continuous',
  },
  picture: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    transformOrigin: 'bottom center',
  },
});
