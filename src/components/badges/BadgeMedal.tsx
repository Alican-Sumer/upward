import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

import { type BadgeShape, type BadgeTier } from '../../badges/definitions';
import { useTheme } from '../providers/ThemeProvider';
import { fonts } from '../../theme';

type Tier = {
  /** Top → bottom. */
  stops: [string, string, string];
  ink: string;
  /** The thin lit line just inside the edge. */
  bevel: string;
  bevelOpacity: number;
  shadow: string;
};

/** Four steps up the brand blue: a pale tint, sky, the brand gradient, and deep elite navy. */
const TIERS: Record<BadgeTier, Tier> = {
  1: {
    stops: ['#F2F7FF', '#DCEAFF', '#C2DAFF'],
    ink: '#0045F5',
    bevel: '#FFFFFF',
    bevelOpacity: 0.9,
    shadow: 'rgba(0, 69, 245, 0.12)',
  },
  2: {
    stops: ['#9AD8FF', '#56ACFF', '#2F7FF6'],
    ink: '#FFFFFF',
    bevel: '#FFFFFF',
    bevelOpacity: 0.4,
    shadow: 'rgba(0, 90, 245, 0.18)',
  },
  3: {
    stops: ['#12B5F5', '#007BF5', '#0045F5'],
    ink: '#FFFFFF',
    bevel: '#FFFFFF',
    bevelOpacity: 0.35,
    shadow: 'rgba(0, 69, 245, 0.24)',
  },
  4: {
    stops: ['#2E5BFF', '#0A2CC4', '#06156A'],
    ink: '#FFFFFF',
    bevel: '#7FE3FF',
    bevelOpacity: 0.8,
    shadow: 'rgba(6, 21, 106, 0.3)',
  },
};

export const TIER_NAMES: Record<BadgeTier, string> = {
  1: 'Tier I',
  2: 'Tier II',
  3: 'Tier III',
  4: 'Elite',
};

function star(
  points: number,
  outer: number,
  inner: number,
  rotation = -90,
  cx = 50,
  cy = 50,
  step = 2,
) {
  const count = points * step;
  const corners = Array.from({ length: count }, (_, i) => {
    const radius = step === 2 && i % 2 === 1 ? inner : outer;
    const angle = ((rotation + (360 / count) * i) * Math.PI) / 180;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  });
  return `M${corners.join(' L')} Z`;
}

function polygon(sides: number, radius: number, rotation: number, cx = 50, cy = 50) {
  return star(sides, radius, radius, rotation, cx, cy, 1);
}

type ShapeSpec = {
  /** The outline, in a 100 × 100 box. Corners are softened by a round-joined stroke. */
  path: string;
  /** Where the mark sits, as a fraction of the height. */
  markY: number;
  /** How much room the mark has, as a fraction of a full-width mark. */
  markScale: number;
};

const SHAPES: Record<BadgeShape, ShapeSpec> = {
  hexagon: { path: polygon(6, 43, -90), markY: 0.5, markScale: 1 },
  octagon: { path: polygon(8, 43, 22.5), markY: 0.5, markScale: 1 },
  pentagon: { path: polygon(5, 44, -90, 50, 54), markY: 0.56, markScale: 0.9 },
  diamond: { path: polygon(4, 46, -90), markY: 0.5, markScale: 0.8 },
  circle: { path: 'M50 6 A44 44 0 1 1 49.99 6 Z', markY: 0.5, markScale: 1 },
  seal: { path: star(18, 45, 41.5), markY: 0.5, markScale: 0.96 },
  squircle: {
    path: 'M50 7 C82 7 93 18 93 50 C93 82 82 93 50 93 C18 93 7 82 7 50 C7 18 18 7 50 7 Z',
    markY: 0.5,
    markScale: 1,
  },
  shield: {
    path: 'M50 6 L87 17 V46 C87 71 71 87 50 95 C29 87 13 71 13 46 V17 Z',
    markY: 0.47,
    markScale: 0.95,
  },
};

const INSET = 'translate(50 50) scale(0.86) translate(-50 -50)';

export function BadgeMedal({
  shape,
  tier,
  mark,
  earned,
  size = 64,
}: {
  shape: BadgeShape;
  tier: BadgeTier;
  mark: string;
  earned: boolean;
  size?: number;
}) {
  const { colors } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const spec = SHAPES[shape];
  const look = TIERS[tier];
  const ink = earned ? look.ink : colors.iconFaint;
  const fontSize =
    size * (mark.length >= 4 ? 0.2 : mark.length === 3 ? 0.24 : 0.29) * spec.markScale;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`m${id}`} x1="0.2" y1="0" x2="0.5" y2="1">
            <Stop offset="0" stopColor={look.stops[0]} />
            <Stop offset="0.55" stopColor={look.stops[1]} />
            <Stop offset="1" stopColor={look.stops[2]} />
          </LinearGradient>
        </Defs>
        {earned ? (
          <G>
            {/* A soft shadow that follows the shape, not the box around it. */}
            <Path
              d={spec.path}
              transform="translate(0 3.5)"
              fill={look.shadow}
              stroke={look.shadow}
              strokeWidth={8}
              strokeLinejoin="round"
            />
            <Path
              d={spec.path}
              fill={`url(#m${id})`}
              stroke={`url(#m${id})`}
              strokeWidth={7}
              strokeLinejoin="round"
            />
            <Path
              d={spec.path}
              transform={INSET}
              fill="none"
              stroke={look.bevel}
              strokeOpacity={look.bevelOpacity}
              strokeWidth={1.6}
              strokeLinejoin="round"
            />
          </G>
        ) : (
          <Path
            d={spec.path}
            fill={colors.tile}
            stroke={colors.surfaceBorder}
            strokeWidth={3}
            strokeLinejoin="round"
          />
        )}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        <Text
          style={[
            styles.mark,
            {
              color: ink,
              fontSize,
              lineHeight: fontSize * 1.15,
              // Inter Black Italic leans right; nudge it back to look centred.
              marginLeft: -fontSize * 0.08,
              marginTop: (spec.markY - 0.5) * 2 * size,
            },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={1}
        >
          {mark}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  mark: { fontFamily: fonts.display, letterSpacing: -0.5, textAlign: 'center' },
});
