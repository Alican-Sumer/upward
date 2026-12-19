import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** Flame badge size; the number sits in its round lower body. */
export const FLAME_BADGE_WIDTH = 40;
export const FLAME_BADGE_HEIGHT = 50;
/** Badge pixels per unit of the 16 × 20 icon box. */
const BADGE_SCALE = FLAME_BADGE_WIDTH / 16;

/** Vertical centre of the flame's round base, where the date number goes. */
export const FLAME_BADGE_BODY_Y = Math.round(14.2 * BADGE_SCALE);

// The streak counter's flame: an outer flame with the inner flame cut out, in a 16 × 20 box.
const OUTLINE_PATH =
  'M8 0.8C8.6 3.6 10.6 5.2 12.3 7.1C14 9 15.2 10.9 15.2 13.3C15.2 17.2 12 19.6 8 19.6C4 19.6 0.8 17.2 0.8 13.3C0.8 10.6 2.2 8.6 3.9 7.1C4.1 8.9 4.9 10 6 10.6C5.7 7.2 6.4 3.6 8 0.8Z';
const ICON_PATH =
  OUTLINE_PATH +
  'M8 10.6C8.4 12 9.4 12.8 10.1 13.7C10.7 14.5 10.9 15.1 10.9 15.7C10.9 17 9.6 17.6 8 17.6C6.4 17.6 5.1 17 5.1 15.7C5.1 14.6 5.8 13.8 6.6 13.2C6.8 13.9 7.1 14.3 7.5 14.6C7.3 13.3 7.5 11.9 8 10.6Z';

/** A still white flame, for the streak counter. */
export function FlameIcon({ size }: { size: number }) {
  return (
    <Svg width={size} height={size * 1.25} viewBox="0 0 16 20">
      <Path fill="#FFFFFF" fillRule="evenodd" d={ICON_PATH} />
    </Svg>
  );
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => subscription.remove();
  }, []);
  return reduced;
}

/**
 * A value that glides 0 → 1 → 0 forever with sine easing, on the native
 * thread: slow, continuous motion with no sharp turns.
 */
function useGlide(halfPeriod: number, delay: number, running: boolean) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!running) return;
    const to = (toValue: number) =>
      Animated.timing(value, {
        toValue,
        duration: halfPeriod,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const loop = Animated.loop(Animated.sequence([to(1), to(0)]));
    const timer = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
  }, [value, halfPeriod, delay, running]);
  return value;
}

function range(value: Animated.Value, from: number, to: number) {
  return value.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
}

function angle(value: Animated.Value, from: number, to: number) {
  return value.interpolate({ inputRange: [0, 1], outputRange: [`${from}deg`, `${to}deg`] });
}

type BadgeProps = {
  /** Solid white (today) instead of a translucent outline. */
  filled: boolean;
  /** Offsets the flicker so neighbouring flames don't move in lockstep. */
  delay?: number;
};

/**
 * A softly burning flame that wraps a calendar date: the tip sways slowly
 * side to side over a planted base, with a gentle breath and glow. Render it
 * behind the number, which stays still.
 */
export function FlameBadge({ filled, delay = 0 }: BadgeProps) {
  const running = !useReducedMotion();
  // Three slow rhythms that never line up, so the flame feels alive but calm.
  const sway = useGlide(2000, delay, running);
  const breathe = useGlide(1500, delay + 400, running);
  const glow = useGlide(2600, delay + 900, running);

  return (
    <View style={styles.badge} pointerEvents="none">
      {/* Soft glow that trails the flame's sway and slowly brightens and fades. */}
      <Animated.View
        style={[
          styles.layer,
          {
            opacity: range(glow, filled ? 0.18 : 0.14, filled ? 0.32 : 0.26),
            transform: [
              { skewX: angle(sway, -2.5, 2.5) },
              { scaleX: range(glow, 1.12, 1.18) },
              { scaleY: range(glow, 1.08, 1.13) },
            ],
          },
        ]}
      >
        <Svg width={FLAME_BADGE_WIDTH} height={FLAME_BADGE_HEIGHT} viewBox="0 0 16 20">
          <Path d={OUTLINE_PATH} fill="#FFFFFF" />
        </Svg>
      </Animated.View>

      {/* The flame: its base stays planted while the tip drifts side to side. */}
      <Animated.View
        style={[
          styles.layer,
          {
            transform: [{ skewX: angle(sway, -5, 5) }, { scaleY: range(breathe, 0.98, 1.025) }],
          },
        ]}
      >
        <Svg width={FLAME_BADGE_WIDTH} height={FLAME_BADGE_HEIGHT} viewBox="0 0 16 20">
          <Path
            d={OUTLINE_PATH}
            fill={filled ? '#FFFFFF' : 'rgba(255, 255, 255, 0.18)'}
            stroke={filled ? 'none' : 'rgba(255, 255, 255, 0.9)'}
            strokeWidth={1.6 / BADGE_SCALE}
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: FLAME_BADGE_WIDTH,
    height: FLAME_BADGE_HEIGHT,
  },
  layer: { position: 'absolute', top: 0, left: 0, transformOrigin: 'bottom' },
});
