// The two intro slides right after Start: how Upward adapts as you train, and the science it's
// built on. Each is a short animation over the brand blue, a centred title and a Next button.

import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TrendChart, type TrendChartPoint } from '../charts/TrendChart';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { Glyph, SuggestionChip } from '../workout/ProgressionUI';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import {
  DEMO_BLUR_AT,
  DEMO_HOLD,
  DEMO_PANEL_AT,
  DEMO_TOGGLE_AT,
  demoStep,
  DemoSwitch,
  WorkoutCardDemo,
} from './IntroDemo';
import { BackButton, MAX_FONT_SCALE, PrimaryButton } from './parts';

const noop = () => {};

const WORDMARK = require('../../../assets/brand/upward-wordmark-white.png');
const WORDMARK_RATIO = 1129 / 303;
const WORDMARK_HEIGHT = 46;

/** Back, the animation filling the middle, then the title, subtitle and Next. */
function IntroLayout({
  title,
  subtitle,
  logo,
  stageLabel,
  onBack,
  onNext,
  children,
}: {
  title: string;
  subtitle: string;
  /** Shows the Upward wordmark on its own line above the title. */
  logo?: boolean;
  /** What the animation shows, for VoiceOver. */
  stageLabel: string;
  onBack: () => void;
  onNext: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[layout.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
      <View style={layout.header}>
        <BackButton onPress={onBack} />
      </View>
      <View
        style={layout.stage}
        accessible
        accessibilityRole="image"
        accessibilityLabel={stageLabel}
        pointerEvents="none"
      >
        {children}
      </View>
      <View style={layout.copy}>
        <View accessible accessibilityRole="header" accessibilityLabel={logo ? `Upward ${title}` : title}>
          {logo ? (
            <Image
              source={WORDMARK}
              style={layout.wordmark}
              contentFit="contain"
              accessibilityElementsHidden
            />
          ) : null}
          <Text style={layout.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {title}
          </Text>
        </View>
        <Text style={layout.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {subtitle}
        </Text>
      </View>
      <View style={layout.footer}>
        <PrimaryButton label="Next" onPress={onNext} />
      </View>
    </View>
  );
}

/**
 * A timeline that plays once from 0 to `end` and holds there (straight to `end` with Reduce
 * Motion). The flow remounts a slide each time its step is entered, so going Back to it, or
 * returning from the next step, replays it from the start.
 */
function usePlayOnce(end: number, delay = 0) {
  const reduced = useReducedMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      t.setValue(end);
      return;
    }
    t.setValue(0);
    const play = Animated.timing(t, {
      toValue: end,
      duration: end,
      delay,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    play.start();
    return () => play.stop();
  }, [t, end, delay, reduced]);
  return t;
}

// ── Upward adapts as you train ─────────────────────────────────────────────────────────────

/**
 * Sets fill in on a workout card and the top set levels up; then the card blurs and the
 * suggestion for next time floats in, its switch turning on. Plays once each time the slide
 * is entered and holds; Reduce Motion shows the end state.
 */
export function AdaptsScreen({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const styles = useThemedStyles(createStyles);
  const t = usePlayOnce(DEMO_HOLD, 250);
  const blur = demoStep(t, DEMO_BLUR_AT, 520);
  const panel = demoStep(t, DEMO_PANEL_AT, 520);
  const toggle = demoStep(t, DEMO_TOGGLE_AT, 320);
  return (
    <IntroLayout
      logo
      title="adapts as you train"
      subtitle="Weights, reps and exercises adjust automatically"
      stageLabel="A workout card logs four sets, then suggests adding 2.5 kilograms next time."
      onBack={onBack}
      onNext={onNext}
    >
      <View style={styles.demo}>
        <Animated.View
          style={{ transform: [{ scale: blur.interpolate({ inputRange: [0, 1], outputRange: [1, 0.96] }) }] }}
        >
          <WorkoutCardDemo t={t} />
          {/* Frosts and dims the card once its sets are done. */}
          <Animated.View style={[StyleSheet.absoluteFill, styles.frost, { opacity: blur }]}>
            <BlurView intensity={14} tint="light" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, styles.dim]} />
          </Animated.View>
        </Animated.View>

        <Animated.View
          style={[
            styles.panelWrap,
            {
              opacity: panel,
              transform: [
                { translateY: panel.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) },
                { scale: panel.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
              ],
            },
          ]}
        >
          <View style={styles.panel}>
            <View style={styles.panelRow}>
              <View style={styles.panelChip}>
                <SuggestionChip kind="levelUp" headline="+2.5 kg next time" open={false} onToggle={noop} />
              </View>
              <DemoSwitch progress={toggle} />
            </View>
            <View style={styles.panelRule} />
            <Text style={styles.panelNote} maxFontSizeMultiplier={1}>
              You hit the top of your rep range, so the weight goes up.
            </Text>
          </View>
        </Animated.View>
      </View>
    </IntroLayout>
  );
}

// ── Built on real science ──────────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
const SCIENCE_NOW = Date.UTC(2026, 0, 1);
/** Eight weeks of an overhead extension, rising about 12%. */
const SCIENCE_POINTS: TrendChartPoint[] = [25, 25, 25.5, 26, 26, 26.5, 27, 27.5, 28].map((value, week) => ({
  t: SCIENCE_NOW - (8 - week) * 7 * DAY_MS,
  value,
}));

/**
 * A stack of tip cards settles in, stepping up and to the right; the front one explains a
 * research-backed tip and its chart scrubs upward once, then holds. Replays each time the
 * slide is entered; Reduce Motion shows it all at rest.
 */
export function ScienceScreen({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const [enter] = useState(() => new Animated.Value(0));
  const [scrub] = useState(() => new Animated.Value(-1));

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    const intro = Animated.timing(enter, {
      toValue: 1,
      duration: 1300,
      delay: 150,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    intro.start();
    return () => intro.stop();
  }, [enter, reduced]);

  // The chart runs its climb once, like a finger along it, then lets go to show the whole line.
  useEffect(() => {
    if (reduced) {
      scrub.setValue(-1);
      return;
    }
    const run = Animated.sequence([
      Animated.delay(1100),
      Animated.timing(scrub, { toValue: 0.02, duration: 0, useNativeDriver: false }),
      Animated.timing(scrub, {
        toValue: 1,
        duration: 2200,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: false,
      }),
      Animated.delay(350),
      Animated.timing(scrub, { toValue: -1, duration: 0, useNativeDriver: false }),
    ]);
    run.start();
    return () => run.stop();
  }, [scrub, reduced]);

  const ease = (from: number, to: number) =>
    enter.interpolate({
      inputRange: [from, to],
      outputRange: [0, 1],
      extrapolate: 'clamp',
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
  const front = ease(0, 0.45);
  const fan = ease(0.25, 0.75);

  return (
    <IntroLayout
      title="Built on real science"
      subtitle="Every recommendation is backed by research, with sources throughout the app."
      stageLabel="A tip card: overhead extensions build more triceps, with a chart rising 12 percent in 8 weeks."
      onBack={onBack}
      onNext={onNext}
    >
      <View style={styles.demo}>
        <View style={styles.stack}>
          {/* The cards behind, stepping up and to the right out of the front one. */}
          {[2, 1].map((depth) => (
            <Animated.View
              key={depth}
              style={[
                StyleSheet.absoluteFill,
                styles.backCard,
                {
                  // Navy needs less fading than white to step back, or it turns brand blue.
                  opacity: fan.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, depth === 1 ? (isDark ? 0.9 : 0.72) : isDark ? 0.75 : 0.45],
                  }),
                  transform: [
                    { translateX: fan.interpolate({ inputRange: [0, 1], outputRange: [0, 11 * depth] }) },
                    { translateY: fan.interpolate({ inputRange: [0, 1], outputRange: [0, -10 * depth] }) },
                  ],
                },
              ]}
            />
          ))}

          <Animated.View
            style={[
              styles.tipCard,
              {
                opacity: front,
                transform: [{ translateY: front.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }],
              },
            ]}
          >
            <LinearGradient
              colors={colors.brandGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.tipBadge}
            >
              <Glyph name="up" color="#FFFFFF" size={15} />
            </LinearGradient>
            <Text style={styles.tipTitle} maxFontSizeMultiplier={1}>
              More triceps growth
            </Text>
            <Text style={styles.tipBody} maxFontSizeMultiplier={1}>
              Overhead extensions train your triceps at a long stretch, which studies link to more growth.
            </Text>
            <TrendChart
              points={SCIENCE_POINTS}
              unit="kg"
              title="Overhead extension · 8 weeks"
              ranges={[]}
              height={74}
              interactive={false}
              scrubTo={scrub}
              now={SCIENCE_NOW}
              style={styles.chart}
            />
          </Animated.View>
        </View>
      </View>
    </IntroLayout>
  );
}

const layout = StyleSheet.create({
  root: { flex: 1 },
  header: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  stage: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  copy: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 26 },
  wordmark: {
    alignSelf: 'center',
    width: WORDMARK_HEIGHT * WORDMARK_RATIO,
    height: WORDMARK_HEIGHT,
    marginBottom: 4,
  },
  title: {
    textAlign: 'center',
    // The black italic leans past its box; padding keeps the last letter whole.
    paddingHorizontal: 8,
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.9,
    color: '#FFFFFF',
  },
  subtitle: {
    marginTop: 8,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    color: 'rgba(255, 255, 255, 0.78)',
  },
  footer: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 20 },
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    demo: { width: '100%', maxWidth: 360, alignSelf: 'center', justifyContent: 'center' },
    frost: { overflow: 'hidden', borderRadius: 28, borderCurve: 'continuous' },
    dim: { backgroundColor: 'rgba(0, 40, 150, 0.1)' },
    panelWrap: { position: 'absolute', left: -10, right: -10, top: '50%', marginTop: -24 },
    // Room around the suggestion and its note, with a hairline between them.
    panel: {
      paddingTop: 16,
      paddingBottom: 17,
      paddingHorizontal: 16,
      borderRadius: 26,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.brandBorder,
      backgroundColor: colors.surface,
      boxShadow: '0 20px 48px rgba(0, 30, 120, 0.34)',
    },
    panelRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    panelChip: { flex: 1 },
    panelRule: { height: 1, marginVertical: 14, backgroundColor: colors.surfaceBorder },
    panelNote: { paddingHorizontal: 2, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.icon },

    // Leaves room on the right for the cards stepping out behind.
    stack: { marginRight: 22 },
    // The same card colour as the front one (white by day, navy at night), so the stack reads
    // as one set of cards.
    backCard: {
      borderRadius: 28,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
    },
    tipCard: {
      paddingTop: 20,
      paddingHorizontal: 20,
      paddingBottom: 20,
      borderRadius: 28,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: '0 18px 44px rgba(0, 30, 120, 0.3)',
    },
    tipBadge: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 15,
    },
    tipTitle: {
      marginTop: 14,
      fontFamily: fonts.semiBold,
      fontSize: 20,
      letterSpacing: -0.4,
      color: colors.text,
    },
    tipBody: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20, color: colors.icon },
    chart: { marginTop: 16 },
  });
}
