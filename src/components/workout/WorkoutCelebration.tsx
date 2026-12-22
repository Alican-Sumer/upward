import { BlurView } from 'expo-blur';
import { type ComponentRef, type RefObject, useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../providers/ThemeProvider';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

/** Short, upbeat lines shown after each completed set. */
export const CHEERS = [
  'Nice!',
  'Keep going!',
  'Strong!',
  "Let's go!",
  'Crushed it!',
  'Easy work!',
  'One more down!',
  'Looking good!',
  'Solid set!',
  'Locked in!',
];

/** Picks a cheer different from the last one, so two sets in a row never say the same thing. */
export function nextCheer(previous: string | null) {
  const options = CHEERS.filter((cheer) => cheer !== previous);
  return options[Math.floor(Math.random() * options.length)];
}

/** Special cheers shown when a set beats its progressive overload target. */
export const LEVEL_UP_CHEERS = [
  'Level up!',
  'New weight unlocked!',
  'Stronger than last time!',
  'New peak!',
  'Target crushed!',
];

export function nextLevelUpCheer(previous: string | null) {
  const options = LEVEL_UP_CHEERS.filter((cheer) => cheer !== previous);
  return options[Math.floor(Math.random() * options.length)];
}

export type CheerMessage = { id: number; text: string };

const CHEER_IN_MS = 150;
const CHEER_HOLD_MS = 560;
const CHEER_OUT_MS = 200;

/**
 * White display text on a small frosted pill, popped in the middle of the screen. Quick in,
 * a short hold, then it drifts up as it fades. Each new message restarts it.
 */
export function Cheer({
  message,
  blurTarget,
}: {
  message: CheerMessage | null;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
}) {
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  const [shown] = useState(() => new Animated.Value(0));
  const id = message?.id;

  useEffect(() => {
    if (id === undefined) return;
    shown.setValue(0);
    const animation = Animated.sequence([
      Animated.timing(shown, {
        toValue: 1,
        duration: CHEER_IN_MS,
        easing: Easing.out(Easing.back(1.8)),
        useNativeDriver: true,
      }),
      Animated.delay(CHEER_HOLD_MS),
      Animated.timing(shown, {
        toValue: 2,
        duration: CHEER_OUT_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [id, shown]);

  if (!message) return null;

  const style = {
    opacity: shown.interpolate({ inputRange: [0, 0.6, 1, 2], outputRange: [0, 1, 1, 0] }),
    transform: reduced
      ? []
      : [
          {
            translateY: shown.interpolate({ inputRange: [0, 1, 2], outputRange: [10, 0, -14] }),
          },
          { scale: shown.interpolate({ inputRange: [0, 1, 2], outputRange: [0.7, 1, 1.03] }) },
        ],
  };

  return (
    <View style={styles.center} pointerEvents="none">
      <Animated.View
        key={message.id}
        style={[styles.pill, { boxShadow: colors.cheerShadow }, style]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={message.text}
      >
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurView"
          intensity={30}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.pillTint, { backgroundColor: colors.cheerTint }]} />
        <Text style={styles.cheerText} maxFontSizeMultiplier={1.1}>
          {message.text}
        </Text>
      </Animated.View>
    </View>
  );
}

const CONFETTI_COUNT = 30;
const CONFETTI_MS = 1600;
// Sample points along each piece's arc; enough for a smooth curve on the native thread.
const STEPS = 12;
const COLORS = ['#FFFFFF', '#FFFFFF', 'rgba(255, 255, 255, 0.75)', '#BFE7FF', '#8FD6FF'];

type Piece = {
  xs: number[];
  ys: number[];
  spin: string;
  color: string;
  round: boolean;
  size: number;
};

/** Thrown up and out from the center, then pulled down by gravity. */
function makePieces(palette: readonly string[]): Piece[] {
  const inputs = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
  const seconds = CONFETTI_MS / 1000;
  return Array.from({ length: CONFETTI_COUNT }, (_, i) => {
    // Spread across an upward fan, a little wider than straight up.
    const angle = (-155 + (130 * i) / (CONFETTI_COUNT - 1) + (Math.random() - 0.5) * 14) *
      (Math.PI / 180);
    const speed = 340 + Math.random() * 260;
    const vx = Math.cos(angle) * speed * 0.62;
    const vy = Math.sin(angle) * speed;
    const gravity = 980;
    return {
      xs: inputs.map((t) => vx * seconds * t),
      ys: inputs.map((t) => vy * seconds * t + 0.5 * gravity * (seconds * t) ** 2),
      spin: `${(Math.random() < 0.5 ? -1 : 1) * (240 + Math.random() * 420)}deg`,
      color: palette[i % palette.length],
      round: i % 3 === 0,
      size: 5 + Math.random() * 3,
    };
  });
}

/** One clean burst of confetti from the middle of the screen. Fires each time `burst` changes. */
export function Confetti({
  burst,
  palette = COLORS,
}: {
  burst: number;
  /** The piece colors; white and pale blue by default. */
  palette?: readonly string[];
}) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [shownBurst, setShownBurst] = useState(0);
  // A fresh, slightly different burst each time.
  if (burst !== shownBurst) {
    setShownBurst(burst);
    setPieces(burst > 0 && !reduced ? makePieces(palette) : []);
  }

  useEffect(() => {
    if (pieces.length === 0) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: CONFETTI_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setPieces([]);
    });
    return () => animation.stop();
  }, [pieces, progress]);

  if (pieces.length === 0) return null;

  const inputs = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
  return (
    <View style={styles.center} pointerEvents="none" accessibilityElementsHidden>
      {pieces.map((piece, i) => (
        <Animated.View
          key={i}
          style={[
            styles.piece,
            {
              width: piece.round ? piece.size + 1 : piece.size,
              height: piece.round ? piece.size + 1 : piece.size * 2,
              borderRadius: piece.round ? piece.size : 1.5,
              backgroundColor: piece.color,
              opacity: progress.interpolate({
                inputRange: [0, 0.04, 0.7, 1],
                outputRange: [0, 1, 1, 0],
              }),
              transform: [
                { translateX: progress.interpolate({ inputRange: inputs, outputRange: piece.xs }) },
                { translateY: progress.interpolate({ inputRange: inputs, outputRange: piece.ys }) },
                {
                  rotate: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0deg', piece.spin],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    boxShadow: '0 12px 32px rgba(0, 40, 140, 0.3)',
    paddingHorizontal: 26,
    paddingVertical: 12,
    borderRadius: 26,
    borderCurve: 'continuous',
  },
  pillTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Brand-blue glass, so it reads the same over the white card and the blue background.
    backgroundColor: 'rgba(0, 72, 235, 0.55)',
  },
  cheerText: {
    // The black italic leans past its own box; padding keeps the last letter from clipping.
    paddingHorizontal: 4,
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 42,
    letterSpacing: -0.8,
    color: '#FFFFFF',
  },
  piece: { position: 'absolute' },
});
