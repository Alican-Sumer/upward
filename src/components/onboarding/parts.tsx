import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon, ChevronLeftIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

export const MAX_FONT_SCALE = 1.2;

/** A question's heading, in the live workout screen's big black italic. */
export function StepTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.titleBlock}>
      <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

/** A glass answer row on the blue background. Turns white with a check when picked. */
export function OptionCard({
  title,
  detail,
  selected,
  onPress,
  multi,
  compact,
}: {
  title: string;
  detail?: string;
  selected: boolean;
  onPress: () => void;
  /** Square check boxes for questions that take more than one answer. */
  multi?: boolean;
  compact?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!selected || reduced) return;
    pop.setValue(0.96);
    Animated.spring(pop, { toValue: 1, speed: 26, bounciness: 12, useNativeDriver: true }).start();
  }, [selected, pop, reduced]);

  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <HapticPressable
        accessibilityRole={multi ? 'checkbox' : 'radio'}
        accessibilityState={{ checked: selected }}
        accessibilityLabel={detail ? `${title}, ${detail}` : title}
        onPress={onPress}
        style={({ pressed }) => [
          styles.option,
          compact && styles.optionCompact,
          selected && styles.optionOn,
          pressed && !selected && styles.optionPressed,
        ]}
      >
        <View style={styles.optionCopy}>
          <Text
            style={[styles.optionTitle, selected && styles.optionTitleOn]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {title}
          </Text>
          {detail ? (
            <Text
              style={[styles.optionDetail, selected && styles.optionDetailOn]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {detail}
            </Text>
          ) : null}
        </View>
        <View
          style={[
            styles.check,
            multi && styles.checkSquare,
            selected && styles.checkOn,
          ]}
        >
          {selected && <CheckIcon color={colors.onPrimary} size={12} />}
        </View>
      </HapticPressable>
    </Animated.View>
  );
}

/**
 * The flow's main call to action. White on the blue screens; `brand` is the gradient pill
 * from the live workout's Complete Set, for the white screens.
 */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  busy,
  variant = 'white',
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows a spinner in place of the label and ignores taps. */
  busy?: boolean;
  variant?: 'white' | 'brand';
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        variant === 'brand' && styles.primaryBrand,
        disabled && styles.primaryDisabled,
        pressed && styles.primaryPressed,
        style,
      ]}
    >
      {variant === 'brand' && <BrandFill style={StyleSheet.absoluteFill} />}
      {busy ? (
        <ActivityIndicator color={variant === 'brand' ? '#FFFFFF' : '#0045F5'} />
      ) : (
        <Text
          style={[styles.primaryText, variant === 'brand' && styles.primaryTextBrand]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {label}
        </Text>
      )}
    </HapticPressable>
  );
}

/** A text field on the blue background, with its label above. */
export function GlassInput({ label, ...input }: TextInputProps & { label: string }) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.inputBlock}>
      <Text style={styles.inputLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor="rgba(255, 255, 255, 0.5)"
        selectionColor="#FFFFFF"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        {...input}
        onFocus={(event) => {
          setFocused(true);
          input.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          input.onBlur?.(event);
        }}
        style={[styles.input, focused && styles.inputFocused, input.style]}
      />
    </View>
  );
}

/** A quiet text-only button, for "Not now" and "Skip". */
export function TextButton({
  label,
  onPress,
  dark,
}: {
  label: string;
  onPress: () => void;
  dark?: boolean;
}) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.textButtonPressed]}
    >
      <Text
        style={[styles.textButtonText, dark && styles.textButtonTextDark]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {label}
      </Text>
    </HapticPressable>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
    >
      <ChevronLeftIcon color={colors.onPrimary} />
    </HapticPressable>
  );
}

/**
 * "Almost done" bars, like the live workout's set track: one rectangle per remaining
 * question, filled as you go.
 */
export function SegmentedProgress({ total, done }: { total: number; done: number }) {
  const styles = useStyles();
  return (
    <View
      style={styles.segments}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Almost done, step ${done} of ${total}`}
    >
      {Array.from({ length: total }, (_, i) => (
        <Segment key={i} filled={i < done} current={i === done - 1} />
      ))}
    </View>
  );
}

function Segment({ filled, current }: { filled: boolean; current: boolean }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [fill] = useState(() => new Animated.Value(filled && !current ? 1 : 0));
  useEffect(() => {
    Animated.spring(fill, {
      toValue: filled ? 1 : 0,
      speed: reduced ? 100 : 18,
      bounciness: reduced ? 0 : 8,
      useNativeDriver: true,
    }).start();
  }, [filled, fill, reduced]);
  return (
    <View style={styles.segment}>
      <Animated.View
        style={[
          styles.segmentFill,
          {
            opacity: fill,
            transformOrigin: 'left center',
            transform: [{ scaleX: fill.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          },
        ]}
      />
    </View>
  );
}

/** A two-way unit switch, e.g. lbs / kg. */
export function UnitToggle<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.toggle} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <HapticPressable
            key={option.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.id)}
            style={[styles.toggleOption, selected && styles.toggleOptionOn]}
          >
            <Text
              style={[styles.toggleText, selected && styles.toggleTextOn]}
              maxFontSizeMultiplier={1.1}
            >
              {option.label}
            </Text>
          </HapticPressable>
        );
      })}
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    titleBlock: { marginTop: 8, marginBottom: 22 },
    title: {
      // The black italic leans past its own box; padding keeps the last letter from clipping.
      paddingRight: 8,
      fontFamily: fonts.display,
      fontSize: 34,
      lineHeight: 40,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    subtitle: {
      marginTop: 8,
      fontFamily: fonts.medium,
      fontSize: 16,
      lineHeight: 22,
      color: colors.onPrimaryMuted,
    },

    option: {
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 14,
      paddingLeft: 20,
      paddingRight: 16,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    optionCompact: { minHeight: 58 },
    optionOn: {
      borderColor: colors.onPrimary,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 10px 26px rgba(0, 30, 120, 0.28)',
    },
    optionPressed: { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
    optionCopy: { flex: 1, gap: 3 },
    optionTitle: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
    optionTitleOn: { color: '#0045F5' },
    optionDetail: {
      fontFamily: fonts.medium,
      fontSize: 13.5,
      lineHeight: 18,
      color: colors.onPrimaryMuted,
    },
    optionDetailOn: { color: '#5B6577' },
    check: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: 'rgba(255, 255, 255, 0.5)',
    },
    checkSquare: { borderRadius: 7 },
    checkOn: { borderColor: '#0045F5', backgroundColor: '#0045F5' },

    primary: {
      height: 58,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 29,
      borderCurve: 'continuous',
      backgroundColor: '#FFFFFF',
      boxShadow: '0 12px 30px rgba(0, 30, 120, 0.3)',
    },
    primaryBrand: { backgroundColor: 'transparent', boxShadow: shadows.brand },
    primaryDisabled: { opacity: 0.45, boxShadow: 'none' },
    primaryPressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
    primaryText: { fontFamily: fonts.semiBold, fontSize: 17, color: '#0045F5' },
    inputBlock: { gap: 8 },
    inputLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      letterSpacing: 1.1,
      textTransform: 'uppercase',
      color: 'rgba(255, 255, 255, 0.78)',
    },
    input: {
      height: 58,
      paddingHorizontal: 18,
      borderRadius: 20,
      borderCurve: 'continuous',
      borderWidth: 1.5,
      borderColor: 'rgba(255, 255, 255, 0.28)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      fontFamily: fonts.semiBold,
      fontSize: 18,
      color: '#FFFFFF',
    },
    inputFocused: { borderColor: '#FFFFFF', backgroundColor: 'rgba(255, 255, 255, 0.18)' },
    primaryTextBrand: { color: '#FFFFFF' },

    textButton: {
      height: 46,
      alignSelf: 'center',
      justifyContent: 'center',
      paddingHorizontal: 22,
      borderRadius: 23,
    },
    textButtonPressed: { backgroundColor: 'rgba(255, 255, 255, 0.12)' },
    textButtonText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },
    textButtonTextDark: { color: '#0045F5' },

    back: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.28)',
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    backPressed: { transform: [{ scale: 0.94 }], backgroundColor: 'rgba(255, 255, 255, 0.28)' },

    segments: { flex: 1, flexDirection: 'row', gap: 6 },
    segment: {
      flex: 1,
      height: 8,
      overflow: 'hidden',
      borderRadius: 4,
      backgroundColor: 'rgba(255, 255, 255, 0.24)',
    },
    segmentFill: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: 4,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 0 8px rgba(255, 255, 255, 0.8)',
    },

    toggle: {
      flexDirection: 'row',
      alignSelf: 'center',
      padding: 3,
      borderRadius: 20,
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    toggleOption: {
      height: 34,
      minWidth: 72,
      paddingHorizontal: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
    },
    toggleOptionOn: { backgroundColor: '#FFFFFF' },
    toggleText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
    toggleTextOn: { color: '#0045F5' },
  });
}
