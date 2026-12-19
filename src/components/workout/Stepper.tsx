import { type Dispatch, type SetStateAction, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { buttonHaptic, HapticPressable } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

// Holding a button repeats the step after this long, then this often.
const HOLD_DELAY_MS = 380;
const REPEAT_MS = 90;

type Props = {
  label: string;
  value: number;
  onChange: Dispatch<SetStateAction<number>>;
  step: number;
  min?: number;
  max?: number;
  /** Small text after the number, e.g. "kg". */
  unit?: string;
  /** Replaces the number entirely, e.g. "BW" for zero weight. */
  format?: (value: number) => string | null;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100));
}

function show(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** A labelled number with − and + buttons. Tap to nudge by one step, hold to keep going. */
export function Stepper({
  label,
  value,
  onChange,
  step,
  min = 0,
  max = 9999,
  unit,
  format,
}: Props) {
  const styles = useStyles();
  const repeat = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (repeat.current) clearInterval(repeat.current);
    repeat.current = null;
  };
  useEffect(() => stop, []);

  const nudge = (direction: 1 | -1) => onChange((v) => clamp(v + direction * step, min, max));
  const hold = (direction: 1 | -1) => {
    stop();
    repeat.current = setInterval(() => {
      buttonHaptic();
      nudge(direction);
    }, REPEAT_MS);
  };

  const custom = format?.(value) ?? null;
  const spoken = custom ?? `${show(value)}${unit ? ` ${unit}` : ''}`;

  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: spoken }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      <Text style={styles.label} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>

      <View style={styles.controls}>
        <StepButton
          direction={-1}
          disabled={value <= min}
          onPress={() => nudge(-1)}
          onHold={() => hold(-1)}
          onRelease={stop}
        />
        <View style={styles.value}>
          <Text style={styles.number} maxFontSizeMultiplier={1.1}>
            {custom ?? show(value)}
          </Text>
          {!custom && unit ? (
            <Text style={styles.unit} maxFontSizeMultiplier={1.1}>
              {unit}
            </Text>
          ) : null}
        </View>
        <StepButton
          direction={1}
          disabled={value >= max}
          onPress={() => nudge(1)}
          onHold={() => hold(1)}
          onRelease={stop}
        />
      </View>
    </View>
  );
}

function StepButton({
  direction,
  disabled,
  onPress,
  onHold,
  onRelease,
}: {
  direction: 1 | -1;
  disabled: boolean;
  onPress: () => void;
  onHold: () => void;
  onRelease: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <HapticPressable
      importantForAccessibility="no"
      accessibilityElementsHidden
      disabled={disabled}
      hitSlop={6}
      delayLongPress={HOLD_DELAY_MS}
      onPress={onPress}
      onLongPress={onHold}
      onPressOut={onRelease}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Path
          d={direction === 1 ? 'M8 2V14M2 8H14' : 'M2 8H14'}
          stroke={colors.brandAccent}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    </HapticPressable>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: colors.tile,
  },
  label: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  value: {
    minWidth: 86,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 3,
  },
  number: {
    fontFamily: fonts.semiBold,
    fontSize: 22,
    letterSpacing: -0.4,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  unit: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  buttonPressed: { transform: [{ scale: 0.92 }], backgroundColor: colors.tilePressed },
  buttonDisabled: { opacity: 0.35 },
  });
}
