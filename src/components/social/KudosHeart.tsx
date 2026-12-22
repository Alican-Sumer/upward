import { forwardRef, useImperativeHandle, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** The kudos colour: a warm red-pink, so it never reads as the blue streak flame. */
export const HEART_RED = '#FF2D55';

const HEART_PATH =
  'M12 20.6l-1.3-1.2C6 15.2 3 12.4 3 8.9 3 6.1 5.2 4 7.9 4c1.6 0 3.1.7 4.1 1.9C13 4.7 14.5 4 16.1 4 18.8 4 21 6.1 21 8.9c0 3.5-3 6.3-7.7 10.5L12 20.6z';

const SPARKS = 6;

export type KudosHeartHandle = {
  /** Plays the "given" burst: the heart pops, a ring and sparks fly out. */
  celebrate: () => void;
  /** Plays the small shrink when kudos are taken back. */
  release: () => void;
};

type Props = {
  given: boolean;
  size: number;
  idleColor: string;
  /** Filled colour once given. */
  litColor?: string;
  reducedMotion: boolean;
};

/** The kudos heart: outlined until given, then filled, with a burst when it's given. */
export const KudosHeart = forwardRef<KudosHeartHandle, Props>(function KudosHeart(
  { given, size, idleColor, litColor = HEART_RED, reducedMotion },
  ref,
) {
  const [pop] = useState(() => new Animated.Value(1));
  const [burst] = useState(() => new Animated.Value(1));

  useImperativeHandle(
    ref,
    () => ({
      celebrate: () => {
        if (reducedMotion) return;
        pop.setValue(0.4);
        Animated.spring(pop, { toValue: 1, speed: 16, bounciness: 16, useNativeDriver: true }).start();
        burst.setValue(0);
        Animated.timing(burst, {
          toValue: 1,
          duration: 560,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
      release: () => {
        if (reducedMotion) return;
        pop.setValue(0.78);
        Animated.spring(pop, { toValue: 1, speed: 22, bounciness: 8, useNativeDriver: true }).start();
      },
    }),
    [burst, pop, reducedMotion],
  );

  const ring = size * 1.9;
  const reach = size * 1.05;

  return (
    <View style={{ width: size, height: size }}>
      {/* The ring and sparks sit behind the heart and fade out as they spread. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            width: ring,
            height: ring,
            borderRadius: ring / 2,
            left: (size - ring) / 2,
            top: (size - ring) / 2,
            borderColor: litColor,
            opacity: burst.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.7, 0] }),
            transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          },
        ]}
      />
      {Array.from({ length: SPARKS }, (_, i) => {
        const angle = (i / SPARKS) * Math.PI * 2 - Math.PI / 2;
        const dot = Math.max(3, size * 0.2);
        return (
          <Animated.View
            key={i}
            pointerEvents="none"
            style={[
              styles.spark,
              {
                width: dot,
                height: dot,
                borderRadius: dot / 2,
                left: (size - dot) / 2,
                top: (size - dot) / 2,
                backgroundColor: i % 2 ? litColor : '#FFB020',
                opacity: burst.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
                transform: [
                  {
                    translateX: burst.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, Math.cos(angle) * reach],
                    }),
                  },
                  {
                    translateY: burst.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, Math.sin(angle) * reach],
                    }),
                  },
                  { scale: burst.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.4, 1, 0.2] }) },
                ],
              },
            ]}
          />
        );
      })}
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path
            d={HEART_PATH}
            fill={given ? litColor : 'none'}
            stroke={given ? litColor : idleColor}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 2 },
  spark: { position: 'absolute' },
});
