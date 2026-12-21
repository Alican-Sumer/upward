import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import { useReducedMotion } from '../../useReducedMotion';

export type Twinkle = {
  /** Where the square sits, as fractions across and down the floor. */
  x: number;
  y: number;
  /** When in the twinkle cycle it lights up, from 0 to 1. */
  at: number;
};

type Props = {
  /** A unique id for the SVG pattern. */
  id: string;
  cell: number;
  whiteOpacity: number;
  blackOpacity: number;
  driftMs: number;
  twinkles?: Twinkle[];
  twinkleMs?: number;
  twinkleOpacity?: number;
};

/**
 * Party Queue's disco floor: a checker of faint white and black squares drifting slowly
 * diagonally, with a few squares softly lighting up in turn. It fills its parent and
 * ignores touches. The checker repeats every two cells, so drifting two cells loops
 * seamlessly. It holds still when the system asks for reduced motion.
 */
export function DiscoFloor({
  id,
  cell,
  whiteOpacity,
  blackOpacity,
  driftMs,
  twinkles = [],
  twinkleMs = 4200,
  twinkleOpacity = 0.42,
}: Props) {
  const reduceMotion = useReducedMotion();
  const period = cell * 2;
  const [drift] = useState(() => new Animated.Value(0));
  const [twinkle] = useState(() => new Animated.Value(0));
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (reduceMotion) {
      drift.setValue(0);
      twinkle.setValue(0);
      return;
    }
    const loop = (value: Animated.Value, duration: number) =>
      Animated.loop(
        Animated.timing(value, {
          toValue: 1,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
    const loops = [loop(drift, driftMs), loop(twinkle, twinkleMs)];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [drift, twinkle, reduceMotion, driftMs, twinkleMs]);

  // Built once, so a re-render (like the first layout) never hands the moving layer a fresh
  // transform, which can reset a natively driven animation.
  const layerStyle = useMemo(() => {
    const shift = drift.interpolate({ inputRange: [0, 1], outputRange: [0, period] });
    return [
      {
        position: 'absolute' as const,
        top: -period,
        left: -period,
        right: -period,
        bottom: -period,
      },
      { transform: [{ translateX: shift }, { translateY: shift }] },
    ];
  }, [drift, period]);

  const lights = useMemo(() => {
    const cols = Math.ceil(size.width / cell);
    const rows = Math.ceil(size.height / cell);
    if (cols === 0) return [];
    return twinkles.map((t) => {
      const peak = t.at + 0.12;
      const end = t.at + 0.24;
      // A twinkle that runs past the end of the cycle finishes fading at the start.
      const tail = end > 1 ? (twinkleOpacity * (end - 1)) / (end - peak) : 0;
      const opacity = twinkle.interpolate({
        inputRange: end <= 1 ? [0, t.at, peak, end, 1] : [0, end - 1, t.at, peak, 1],
        outputRange: end <= 1 ? [0, 0, twinkleOpacity, 0, 0] : [tail, 0, 0, twinkleOpacity, tail],
        extrapolate: 'clamp',
      });
      return {
        // Offset by the two cells of overhang, then snap to the grid.
        left: period + Math.round(t.x * cols) * cell,
        top: period + Math.round(t.y * rows) * cell,
        opacity,
      };
    });
  }, [size, cell, period, twinkles, twinkle, twinkleOpacity]);

  return (
    <View
      pointerEvents="none"
      style={styles.fill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize({ width, height });
      }}
    >
      <Animated.View style={layerStyle}>
        <Svg width="100%" height="100%">
          <Defs>
            <Pattern id={id} patternUnits="userSpaceOnUse" width={period} height={period}>
              <Rect x={0} y={0} width={cell} height={cell} fill="#FFFFFF" opacity={whiteOpacity} />
              <Rect
                x={cell}
                y={cell}
                width={cell}
                height={cell}
                fill="#FFFFFF"
                opacity={whiteOpacity}
              />
              <Rect
                x={cell}
                y={0}
                width={cell}
                height={cell}
                fill="#000000"
                opacity={blackOpacity}
              />
              <Rect
                x={0}
                y={cell}
                width={cell}
                height={cell}
                fill="#000000"
                opacity={blackOpacity}
              />
            </Pattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
        {lights.map((light, i) => (
          <Animated.View key={i} style={[styles.twinkle, { width: cell, height: cell }, light]} />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  twinkle: { position: 'absolute', backgroundColor: '#FFFFFF' },
});
