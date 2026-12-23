// Illustrations for the start flow's intro slides and the free-trial screen: a miniature of the
// live workout's exercise card whose sets fill in on a timeline, and the switch. They are
// pictures, not controls: nothing here responds to touch.

import { LinearGradient } from 'expo-linear-gradient';
import { Animated, type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { CheckIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { Glyph } from '../workout/ProgressionUI';
import { fonts, type ThemeColors } from '../../theme';

// ── Timeline (ms) ──────────────────────────────────────────────────────────────────────────
// One Animated.Value runs once from 0 to DEMO_HOLD and everything is interpolated from it, so
// the whole sequence stays in step and runs on the native driver. It holds its end state.

const ROW_START = 520;
const ROW_GAP = 520;
const ROW_DUR = 280;
export const DEMO_LEVEL_AT = ROW_START + 4 * ROW_GAP + 160;
const LEVEL_DUR = 420;
export const DEMO_BLUR_AT = DEMO_LEVEL_AT + 1500;
export const DEMO_PANEL_AT = DEMO_BLUR_AT + 320;
export const DEMO_TOGGLE_AT = DEMO_PANEL_AT + 900;
/** The end: every set done, the level-up shown, the card blurred and the switch on. */
export const DEMO_HOLD = DEMO_TOGGLE_AT + 600;
/** A still frame with every set done and the level-up shown, before the blur. */
export const DEMO_SETS_DONE = DEMO_LEVEL_AT + LEVEL_DUR + 200;

/** `from` → `to` between `at` and `at + duration`, then held. */
export function demoStep(t: Animated.Value, at: number, duration: number, from = 0, to = 1) {
  return t.interpolate({
    inputRange: [at, at + duration],
    outputRange: [from, to],
    extrapolate: 'clamp',
  });
}

// ── The exercise card ──────────────────────────────────────────────────────────────────────

export type DemoSet = { weight: number; reps: number };

const SETS: DemoSet[] = [
  { weight: 30, reps: 12 },
  { weight: 30, reps: 12 },
  { weight: 30, reps: 11 },
  { weight: 30, reps: 10 },
];

/**
 * The live workout's exercise card in miniature: the name and target, then four logged sets
 * that turn blue with a check one after another, and the top set lights up with the level-up
 * gradient. Drive it with `t` (see the timeline above); a fixed value gives a still frame.
 */
export function WorkoutCardDemo({
  t,
  name = 'Incline Dumbbell Press',
  target = '4 sets · 8–12 reps',
  sets = SETS,
  style,
}: {
  t: Animated.Value;
  name?: string;
  target?: string;
  sets?: DemoSet[];
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.card, style]}>
      <Text style={styles.label} maxFontSizeMultiplier={1}>
        CURRENT EXERCISE
      </Text>
      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1}>
        {name}
      </Text>
      <Text style={styles.target} maxFontSizeMultiplier={1}>
        {target}
      </Text>
      <View style={styles.rows}>
        {sets.map((set, index) => (
          <SetRow key={index} t={t} index={index} set={set} levelUp={index === 0} />
        ))}
      </View>
    </View>
  );
}

type Variant = 'idle' | 'done' | 'levelUp';

/** One logged set. Its three looks are stacked and cross-faded, so only opacity animates. */
function SetRow({ t, index, set, levelUp }: { t: Animated.Value; index: number; set: DemoSet; levelUp: boolean }) {
  const styles = useThemedStyles(createStyles);
  const at = ROW_START + index * ROW_GAP;
  const done = demoStep(t, at, ROW_DUR);
  const lit = levelUp ? demoStep(t, DEMO_LEVEL_AT, LEVEL_DUR) : null;
  const pop = t.interpolate({
    inputRange: [at, at + ROW_DUR * 0.6, at + ROW_DUR],
    outputRange: [0.5, 1.16, 1],
    extrapolate: 'clamp',
  });
  const doneOpacity = lit ? Animated.multiply(done, Animated.subtract(1, lit)) : done;
  return (
    <View style={styles.row}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: Animated.subtract(1, done) }]}>
        <RowFace variant="idle" index={index} set={set} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: doneOpacity }]}>
        <RowFace variant="done" index={index} set={set} pop={pop} />
      </Animated.View>
      {lit ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: lit }]}>
          <RowFace variant="levelUp" index={index} set={set} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function RowFace({
  variant,
  index,
  set,
  pop,
}: {
  variant: Variant;
  index: number;
  set: DemoSet;
  pop?: Animated.AnimatedInterpolation<number>;
}) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const idle = variant === 'idle';
  const lit = variant === 'levelUp';
  const valueStyle = [styles.value, variant === 'done' && styles.valueDone, lit && styles.valueLit];
  const unitStyle = [styles.unit, lit && styles.unitLit];
  return (
    <View style={[styles.face, variant === 'done' && styles.faceDone]}>
      {lit ? (
        <LinearGradient
          colors={colors.brandGradient}
          start={{ x: 0, y: 0.3 }}
          end={{ x: 1, y: 0.7 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View style={[styles.badge, idle && styles.badgeIdle, lit && styles.badgeLit]}>
        {variant === 'done' ? <BrandDisc /> : null}
        <Text style={[styles.badgeText, idle && styles.badgeTextIdle]} maxFontSizeMultiplier={1}>
          {index + 1}
        </Text>
      </View>
      <View style={styles.values}>
        <Text style={valueStyle} maxFontSizeMultiplier={1}>
          {set.weight}
          <Text style={unitStyle}> kg</Text>
        </Text>
        <Text style={[styles.times, lit && styles.unitLit]} maxFontSizeMultiplier={1}>
          ×
        </Text>
        <Text style={valueStyle} maxFontSizeMultiplier={1}>
          {set.reps}
          <Text style={unitStyle}> reps</Text>
        </Text>
      </View>
      <Animated.View
        style={[
          styles.check,
          idle && styles.checkIdle,
          lit && styles.checkLit,
          pop ? { transform: [{ scale: pop }] } : null,
        ]}
      >
        {variant === 'done' ? <BrandDisc /> : null}
        {lit ? (
          <Glyph name="plus" color={colors.brandGradient[0]} size={13} />
        ) : idle ? null : (
          <CheckIcon color="#FFFFFF" size={13} />
        )}
      </Animated.View>
    </View>
  );
}

/** Fills its (round) parent with the brand gradient. */
function BrandDisc() {
  const { colors } = useTheme();
  return (
    <LinearGradient
      colors={colors.brandGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
  );
}

// ── Small pieces ───────────────────────────────────────────────────────────────────────────

/** An iOS-style switch drawn in the brand gradient; `progress` 0 is off, 1 is on. */
export function DemoSwitch({ progress }: { progress: Animated.AnimatedInterpolation<number> }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  return (
    <View style={styles.switch}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <LinearGradient
          colors={colors.brandGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.knob,
          { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] },
        ]}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      paddingTop: 18,
      paddingHorizontal: 16,
      paddingBottom: 16,
      borderRadius: 28,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: '0 18px 44px rgba(0, 30, 120, 0.3)',
    },
    label: { fontFamily: fonts.semiBold, fontSize: 11, letterSpacing: 1.2, color: colors.icon },
    name: {
      marginTop: 8,
      fontFamily: fonts.semiBold,
      fontSize: 21,
      letterSpacing: -0.5,
      color: colors.text,
    },
    target: { marginTop: 2, fontFamily: fonts.medium, fontSize: 14, color: colors.icon },
    rows: { marginTop: 14, gap: 6 },
    row: { height: 46 },
    face: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 10,
      overflow: 'hidden',
      borderRadius: 15,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    faceDone: { backgroundColor: 'rgba(0, 123, 245, 0.1)' },
    badge: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 13,
    },
    badgeIdle: { backgroundColor: colors.surface },
    badgeLit: { backgroundColor: 'rgba(255, 255, 255, 0.26)' },
    badgeText: { fontFamily: fonts.semiBold, fontSize: 13, color: '#FFFFFF' },
    badgeTextIdle: { color: colors.icon },
    values: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 14 },
    value: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text, fontVariant: ['tabular-nums'] },
    valueDone: { color: colors.brandAccent },
    valueLit: { color: '#FFFFFF' },
    unit: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    unitLit: { color: 'rgba(255, 255, 255, 0.8)' },
    times: { fontFamily: fonts.medium, fontSize: 14, color: colors.iconFaint },
    check: {
      width: 26,
      height: 26,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 13,
    },
    checkIdle: { borderWidth: 1.5, borderColor: colors.iconFaint },
    checkLit: { backgroundColor: '#FFFFFF' },
    switch: {
      width: 48,
      height: 28,
      padding: 2,
      overflow: 'hidden',
      borderRadius: 14,
      backgroundColor: colors.tile,
    },
    knob: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 2px 6px rgba(0, 20, 60, 0.25)',
    },
  });
}
