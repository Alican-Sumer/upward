import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient as SvgGradient,
  Mask,
  Path,
  Pattern,
  Rect,
  Stop,
} from 'react-native-svg';

import { useTheme } from '../providers/ThemeProvider';

const WHITE = '#FFFFFF';

/** A small "+" registration mark, the kind you see on technical drawings. */
function Cross({
  x,
  y,
  size = 10,
  opacity = 0.35,
}: {
  x: number;
  y: number;
  size?: number;
  opacity?: number;
}) {
  const h = size / 2;
  return (
    <Path
      d={`M${x - h} ${y}H${x + h}M${x} ${y - h}V${y + h}`}
      stroke={WHITE}
      strokeOpacity={opacity}
      strokeWidth={1.2}
      strokeLinecap="round"
    />
  );
}

/**
 * The full-screen brand gradient with quiet linework over it: a fading dot grid, rings off
 * one corner, a couple of orbit lines and registration marks. `mirror` flips the composition
 * so two screens using it don't look identical.
 */
export function GradientBackdrop({ mirror = false }: { mirror?: boolean }) {
  const { colors } = useTheme();
  const { width: w, height: h } = useWindowDimensions();
  const cx = mirror ? w * 0.06 : w * 0.94;
  const cy = h * 0.12;
  const flip = (x: number) => (mirror ? w - x : x);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id="dots" width={24} height={24} patternUnits="userSpaceOnUse">
            <Circle cx={2} cy={2} r={1.1} fill={WHITE} />
          </Pattern>
          {/* The grid is strongest at the top and fades out by the middle of the screen. */}
          <SvgGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={WHITE} stopOpacity={1} />
            <Stop offset="0.55" stopColor={WHITE} stopOpacity={0} />
            <Stop offset="0.8" stopColor={WHITE} stopOpacity={0} />
            <Stop offset="1" stopColor={WHITE} stopOpacity={0.6} />
          </SvgGradient>
          <Mask id="fadeMask">
            <Rect width={w} height={h} fill="url(#fade)" />
          </Mask>
        </Defs>

        <Rect width={w} height={h} fill="url(#dots)" opacity={0.14} mask="url(#fadeMask)" />

        {[120, 200, 290, 390, 500].map((r, i) => (
          <Circle
            key={r}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={WHITE}
            strokeOpacity={0.16 - i * 0.025}
            strokeWidth={1}
            strokeDasharray={i === 2 ? '2 6' : undefined}
          />
        ))}

        {/* Two long orbit lines sweeping across the lower half. */}
        <Path
          d={`M${flip(-40)} ${h * 0.78} Q ${flip(w * 0.5)} ${h * 0.6} ${flip(w + 40)} ${h * 0.7}`}
          fill="none"
          stroke={WHITE}
          strokeOpacity={0.14}
          strokeWidth={1}
        />
        <Path
          d={`M${flip(-40)} ${h * 0.86} Q ${flip(w * 0.55)} ${h * 0.7} ${flip(w + 40)} ${h * 0.8}`}
          fill="none"
          stroke={WHITE}
          strokeOpacity={0.09}
          strokeWidth={1}
          strokeDasharray="3 7"
        />

        {/* A faint diagonal and a short measuring tick row. */}
        <Line
          x1={flip(w * 0.08)}
          y1={h * 0.95}
          x2={flip(w * 0.42)}
          y2={h * 0.62}
          stroke={WHITE}
          strokeOpacity={0.08}
          strokeWidth={1}
        />
        {Array.from({ length: 9 }, (_, i) => (
          <Line
            key={i}
            x1={flip(24 + i * 9)}
            y1={h * 0.2}
            x2={flip(24 + i * 9)}
            y2={h * 0.2 + (i % 4 === 0 ? 10 : 5)}
            stroke={WHITE}
            strokeOpacity={0.28}
            strokeWidth={1}
          />
        ))}

        <Cross x={flip(w * 0.84)} y={h * 0.42} />
        <Cross x={flip(w * 0.1)} y={h * 0.74} size={8} opacity={0.28} />
        <Cross x={flip(w * 0.7)} y={h * 0.88} size={8} opacity={0.22} />
        <Circle cx={flip(w * 0.28)} cy={h * 0.34} r={2} fill={WHITE} fillOpacity={0.35} />
        <Circle cx={flip(w * 0.9)} cy={h * 0.66} r={1.6} fill={WHITE} fillOpacity={0.3} />
      </Svg>
    </View>
  );
}
