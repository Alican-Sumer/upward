// Presentational pieces for the progressive overload UI: the recommendation chip on the workout
// card (with its "why" note), the suggestion-plus-action nudge (back-off, recharge week) and the
// brand button they share. No data loading here: everything comes in through props.
//
// The look is deliberately flat and quiet, in the manner of iOS system UI: solid fills, no
// sheen, rims, glints or icons. Three tones only: the brand blue, a faint blue tint and the
// neutral tile grey, with ink and grey type.

import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { LayoffAdjustment, ProgressionRecommendation } from '../../../shared/progression';
import { HapticPressable } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.15;

/** `#RRGGBB` → `rgba(r, g, b, alpha)`. Non-hex colours are returned unchanged. */
export function withAlpha(hex: string, alpha: number): string {
  if (!hex.startsWith('#')) return hex;
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.replace(/./g, (c) => c + c) : clean.slice(0, 6);
  const value = parseInt(full, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

// ── Glyphs ─────────────────────────────────────────────────────────────────────────────────

export type GlyphName =
  | 'up'
  | 'down'
  | 'plus'
  | 'pause'
  | 'moon'
  | 'levelUp'
  | 'lighten'
  | 'recharge'
  | 'spark'
  | 'chevronDown';

const STROKE_GLYPHS: Partial<Record<GlyphName, string>> = {
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  pause: 'M9 6.5v11M15 6.5v11',
  levelUp: 'M6 12.5l6-6 6 6M6 18.5l6-6 6 6',
  lighten: 'M12 4v10.5M7.5 10l4.5 4.5 4.5-4.5M5.5 19.5h13',
  chevronDown: 'M7 10l5 5 5-5',
};
const FILL_GLYPHS: Partial<Record<GlyphName, string>> = {
  moon: 'M19.5 14.6A8 8 0 1 1 9.4 4.5a6.4 6.4 0 0 0 10.1 10.1z',
  recharge: 'M13.4 2.8 5.6 13.4h5.6l-1 7.8 8.2-10.9h-5.7z',
  spark: 'M12 3.2l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z',
};

export function Glyph({ name, color, size = 14 }: { name: GlyphName; color: string; size?: number }) {
  const stroke = STROKE_GLYPHS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {stroke ? (
        <Path
          d={stroke}
          stroke={color}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : (
        <Path d={FILL_GLYPHS[name] ?? ''} fill={color} />
      )}
    </Svg>
  );
}

/** Fades and lifts its children in when they mount. */
function Reveal({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The brand gradient as a flat fill: no sheen or highlight over it. */
function BrandFill({ style, children }: { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <LinearGradient colors={colors.brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={style}>
      {children}
    </LinearGradient>
  );
}

// ── SuggestionChip ─────────────────────────────────────────────────────────────────────────

/** What the recommendation chip is saying; picks its finish. */
export type SuggestionKind =
  | 'increase'
  | 'reps'
  | 'hold'
  | 'reset'
  | 'welcomeBack'
  | 'sleep'
  | 'levelUp';

/**
 * Maps the engine's output to a chip kind, exactly as the workout card decides it:
 * a layoff note wins (never gold/level-up), then the sleep hold, then `celebrate`.
 * The sleep hold is recognised by its reason copy ("Short sleep lately…"), since the engine
 * reports it as a plain `hold`.
 */
export function suggestionKindFor(
  recommendation: Pick<ProgressionRecommendation, 'action' | 'celebrate' | 'reason'>,
  layoff?: LayoffAdjustment | null,
): SuggestionKind {
  if (layoff) return 'welcomeBack';
  if (recommendation.action === 'hold' && /^short sleep/i.test(recommendation.reason)) return 'sleep';
  if (recommendation.celebrate) return 'levelUp';
  switch (recommendation.action) {
    case 'increaseLoad':
      return 'increase';
    case 'addReps':
    case 'addRepsCoarseBuffer':
      return 'reps';
    case 'microReset':
    case 'backOff':
      return 'reset';
    default:
      return 'hold';
  }
}

export type SuggestionChipProps = {
  /** The chip's finish. Use `suggestionKindFor(recommendation, layoffNote)`. */
  kind: SuggestionKind;
  /** The short line on the chip, e.g. "Level up! +2.5 kg". */
  headline: string;
  /** The rationale shown in the note under the chip when `open`. */
  reason?: string;
  /** Whether the "why" note is showing. The chip itself is controlled. */
  open: boolean;
  /** Called when the chip is tapped (toggle `open` here). */
  onToggle: () => void;
  /** Outer container style, e.g. the top margin on the workout card. */
  style?: StyleProp<ViewStyle>;
};

/**
 * The recommendation chip on the workout card: a flat rounded rectangle with the headline and,
 * when there's a reason, a small "Why" and chevron. Level-up is solid brand blue with white
 * type; going up (weight or reps) is a faint blue tint with blue type; holding, easing off and
 * coming back are neutral grey. Tapping opens a plain note underneath with the reason.
 */
export function SuggestionChip({ kind, headline, reason, open, onToggle, style }: SuggestionChipProps) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const levelUp = kind === 'levelUp';
  const rising = kind === 'increase' || kind === 'reps';
  const ink = levelUp ? '#FFFFFF' : rising ? colors.brandAccent : colors.text;
  const quiet = levelUp ? 'rgba(255, 255, 255, 0.78)' : rising ? colors.brandAccent : colors.icon;

  const content = (
    <View style={styles.chipRow}>
      <Text style={[styles.chipText, { color: ink }]} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>
        {headline}
      </Text>
      {reason ? (
        <View style={styles.why}>
          <Text style={[styles.whyText, { color: quiet }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Why
          </Text>
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
            <Glyph name="chevronDown" color={quiet} size={11} />
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.chipWrap, style]}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={reason ? `${headline}. Tap for why.` : headline}
        accessibilityHint={reason ? (open ? 'Hides the reason' : 'Shows why this is suggested') : undefined}
        hitSlop={4}
        onPress={onToggle}
        style={({ pressed }) => [styles.chip, !levelUp && (rising ? styles.chipRising : styles.chipNeutral), pressed && styles.pressed]}
      >
        {levelUp ? <BrandFill style={StyleSheet.absoluteFill} /> : null}
        {content}
      </HapticPressable>

      {open && reason ? (
        <Reveal style={styles.note}>
          <Text style={styles.noteLabel} maxFontSizeMultiplier={1}>
            Why this target
          </Text>
          <Text style={styles.noteText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {reason}
          </Text>
        </Reveal>
      ) : null}
    </View>
  );
}

// ── GradientButton ─────────────────────────────────────────────────────────────────────────

export type GradientButtonProps = {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  /** `compact` sits inline beside text; `regular` is a little taller. Default `compact`. */
  size?: 'compact' | 'regular';
  style?: StyleProp<ViewStyle>;
};

/** The primary action: a flat brand-blue rounded rectangle with white type. */
export function GradientButton({ label, onPress, accessibilityLabel, size = 'compact', style }: GradientButtonProps) {
  const styles = useThemedStyles(createStyles);
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.button, size === 'regular' && styles.buttonRegular, pressed && styles.pressed, style]}
    >
      <BrandFill style={StyleSheet.absoluteFill} />
      <Text style={styles.buttonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </HapticPressable>
  );
}

/** The quiet partner to GradientButton: grey text only, for "Skip" or "Not now". */
function TextButton({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  const styles = useThemedStyles(createStyles);
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressedText]}
    >
      <Text style={styles.textButtonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </HapticPressable>
  );
}

// ── ProgressionNudge ───────────────────────────────────────────────────────────────────────

export type ProgressionNudgeProps = {
  /** The suggestion itself, e.g. "Lighten to 72.5 kg?". */
  title: string;
  /** One or two lines of rationale under the title. */
  subtitle?: string;
  /** An optional extra line (e.g. the deload protocol), set under the subtitle. */
  detail?: string;
  /** Primary action label. Default "Apply". Shown only with `onAction`. */
  actionLabel?: string;
  onAction?: () => void;
  actionAccessibilityLabel?: string;
  /** Secondary dismiss label, e.g. "Skip". Shown only with `onDismiss`. */
  dismissLabel?: string;
  onDismiss?: () => void;
  dismissAccessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * A suggestion with an action: a flat grey card with the title, a line or two of rationale and
 * a brand-blue "Apply" (plus an optional grey text dismiss). A lone Apply sits on the right;
 * with a dismiss as well, the actions take their own row along the bottom.
 */
export function ProgressionNudge({
  title,
  subtitle,
  detail,
  actionLabel = 'Apply',
  onAction,
  actionAccessibilityLabel,
  dismissLabel = 'Dismiss',
  onDismiss,
  dismissAccessibilityLabel,
  style,
}: ProgressionNudgeProps) {
  const styles = useThemedStyles(createStyles);
  const hasActions = Boolean(onAction || onDismiss);
  // A lone Apply sits on the right; with a dismiss as well, both take a row along the bottom.
  const inline = !onDismiss;
  const actions = hasActions ? (
    <View style={styles.nudgeActions}>
      {onDismiss ? (
        <TextButton label={dismissLabel} onPress={onDismiss} accessibilityLabel={dismissAccessibilityLabel} />
      ) : null}
      {onAction ? (
        <GradientButton label={actionLabel} onPress={onAction} accessibilityLabel={actionAccessibilityLabel} />
      ) : null}
    </View>
  ) : null;

  return (
    <View style={[styles.nudge, style]}>
      <View style={styles.nudgeRow}>
        <View style={styles.nudgeCopy} accessible accessibilityRole="summary">
          <Text style={styles.nudgeTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.nudgeBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {subtitle}
            </Text>
          ) : null}
          {detail ? (
            <Text style={styles.nudgeBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {detail}
            </Text>
          ) : null}
        </View>
        {inline ? actions : null}
      </View>
      {!inline && actions ? <View style={styles.nudgeFooter}>{actions}</View> : null}
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  const tint = withAlpha(colors.brandGradient[1], 0.09);
  return StyleSheet.create({
    pressed: { opacity: 0.85 },
    pressedText: { opacity: 0.5 },

    chipWrap: { gap: 8, alignItems: 'flex-start' },
    chip: {
      maxWidth: '100%',
      overflow: 'hidden',
      borderRadius: 10,
      borderCurve: 'continuous',
    },
    chipRising: { backgroundColor: tint },
    chipNeutral: { backgroundColor: colors.tile },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 12 },
    chipText: { flexShrink: 1, fontFamily: fonts.semiBold, fontSize: 14.5, letterSpacing: -0.2 },
    why: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    whyText: { fontFamily: fonts.medium, fontSize: 12.5 },

    note: {
      alignSelf: 'stretch',
      gap: 3,
      paddingVertical: 11,
      paddingHorizontal: 13,
      borderRadius: 12,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    noteLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },
    noteText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.text },

    button: {
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 34,
      paddingHorizontal: 16,
      borderRadius: 10,
      borderCurve: 'continuous',
    },
    buttonRegular: { minHeight: 42, paddingHorizontal: 20, borderRadius: 12 },
    buttonText: { fontFamily: fonts.semiBold, fontSize: 14, letterSpacing: -0.1, color: '#FFFFFF' },
    textButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 8 },
    textButtonText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.icon },

    nudge: {
      gap: 12,
      padding: 14,
      borderRadius: 14,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    nudgeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    nudgeCopy: { flex: 1, gap: 3 },
    nudgeTitle: { fontFamily: fonts.semiBold, fontSize: 15, letterSpacing: -0.2, color: colors.text },
    nudgeBody: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.icon },
    nudgeActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    nudgeFooter: { flexDirection: 'row', justifyContent: 'flex-end' },
  });
}
