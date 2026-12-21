import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useReducedMotion } from '../../useReducedMotion';

const SOLO = require('../../../assets/backgrounds/workout-solo.jpg');

type Art = {
  source: number;
  /** The picture's top edge color, shown above it when it's moved down. */
  top: string;
  /** How far down the picture sits, as a share of the screen height. */
  shift: number;
};

const BACKDROPS = {
  /**
   * A solo workout in progress. Moved down so its brightest shards sit behind the stats and
   * card rather than across the title and timer.
   */
  workout: { source: SOLO, top: '#0035FA', shift: 0.22 },
  /** A finished workout's page: the same picture, laid out the same way. */
  summary: { source: SOLO, top: '#0035FA', shift: 0.22 },
  /** The Party Queue lobby, waiting for everyone to ready up. */
  partyLobby: {
    source: require('../../../assets/backgrounds/party-lobby.jpg'),
    top: '#D30565',
    shift: 0,
  },
  /** A Party Queue workout in progress. */
  partyWorkout: {
    source: require('../../../assets/backgrounds/party-live.jpg'),
    top: '#C80360',
    shift: 0,
  },
} satisfies Record<string, Art>;

export type Backdrop = keyof typeof BACKDROPS;

/**
 * A full-screen background picture. `style` places it, for example pinned to the screen inside
 * a growing wash circle, so the wash and the screen it opens show exactly the same picture.
 */
export function ScreenBackdrop({
  kind,
  style = StyleSheet.absoluteFill,
}: {
  kind: Backdrop;
  style?: StyleProp<ViewStyle>;
}) {
  const art: Art = BACKDROPS[kind];
  return (
    <View style={[style, { overflow: 'hidden', backgroundColor: art.top }]} pointerEvents="none">
      <Image
        source={art.source}
        style={[StyleSheet.absoluteFill, { top: `${art.shift * 100}%`, bottom: `${-art.shift * 100}%` }]}
        contentFit="cover"
        contentPosition="top"
        transition={0}
        cachePolicy="memory"
        accessible={false}
      />
    </View>
  );
}

/**
 * Opens on `from` (the screen this one replaced) and fades into `to`, so moving between two
 * different pictures, like the Party Queue lobby and its workout, never cuts.
 */
export function CrossfadeBackdrop({ from, to }: { from: Backdrop; to: Backdrop }) {
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) return;
    Animated.timing(fade, {
      toValue: 1,
      duration: 700,
      delay: 150,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [fade, reduced]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <ScreenBackdrop kind={from} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        <ScreenBackdrop kind={to} />
      </Animated.View>
    </View>
  );
}
