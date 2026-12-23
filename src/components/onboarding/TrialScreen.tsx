// "We want you to try Upward for free": the first view of the paywall, right after the account
// is created. A phone showing a live workout, a glass suggestion card over it, and the trial
// button, which opens the plans (see PaywallScreen in FinishScreens.tsx).

import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { CheckIcon } from '../common/icons';
import { useTheme } from '../providers/ThemeProvider';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { DEMO_SETS_DONE, WorkoutCardDemo } from './IntroDemo';
import { MAX_FONT_SCALE, PrimaryButton } from './parts';

const PHONE_WIDTH = 240;
const PHONE_HEIGHT = 380;
const CARD_WIDTH = 300;
const CARD_SCALE = (PHONE_WIDTH - 14 - 20) / CARD_WIDTH;

/** Rises into place after `delay` ms (instantly with Reduce Motion). */
function useRise(delay: number) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      shown.setValue(1);
      return;
    }
    const anim = Animated.timing(shown, {
      toValue: 1,
      duration: 560,
      delay,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [shown, delay, reduced]);
  return {
    opacity: shown,
    transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }],
  };
}

export function TrialScreen({
  onTry,
  freeTrial = true,
  busy,
  topBar,
}: {
  onTry: () => void;
  /** False once the store says the plan has no free trial: the copy then drops "free". */
  freeTrial?: boolean;
  busy?: boolean;
  /** Optional controls for the top right, e.g. the testing skip. */
  topBar?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const titleRise = useRise(60);
  const phoneRise = useRise(180);
  const panelRise = useRise(420);
  const footRise = useRise(560);
  const [still] = useState(() => new Animated.Value(DEMO_SETS_DONE));

  return (
    <View style={[styles.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.topBar}>{topBar}</View>
      <Animated.View style={titleRise}>
        <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {freeTrial ? 'We want you to try Upward for free' : 'Get the most out of Upward'}
        </Text>
      </Animated.View>

      <View
        style={styles.stage}
        accessible
        accessibilityRole="image"
        accessibilityLabel="Upward on a phone: a workout with every set logged, and a suggestion to add 2.5 kilograms next time."
        pointerEvents="none"
      >
        <Animated.View style={[styles.phone, phoneRise]}>
          <View style={styles.screen}>
            <BrandFill style={StyleSheet.absoluteFill} />
            <View style={styles.statusBar}>
              <Text style={styles.clock} maxFontSizeMultiplier={1}>
                9:41
              </Text>
              <StatusIcons />
            </View>
            <View style={styles.island} />
            <Text style={styles.workoutTitle} maxFontSizeMultiplier={1}>
              Push Day
            </Text>
            <Text style={styles.workoutTime} maxFontSizeMultiplier={1}>
              24:15
            </Text>
            <View style={styles.cardSlot}>
              <WorkoutCardDemo
                t={still}
                name="Overhead Extension"
                target="4 sets · 8–12 reps"
                sets={[
                  { weight: 17.5, reps: 12 },
                  { weight: 17.5, reps: 12 },
                  { weight: 17.5, reps: 11 },
                  { weight: 17.5, reps: 10 },
                ]}
                style={styles.card}
              />
            </View>
          </View>
        </Animated.View>

        <Animated.View style={[styles.panelWrap, panelRise]}>
          <SuggestionPanel />
        </Animated.View>
      </View>

      <Animated.View style={[styles.footer, footRise]}>
        {freeTrial ? (
          <View style={styles.noPayment}>
            <CheckIcon color="#FFFFFF" size={17} />
            <Text style={styles.noPaymentText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              No Payment Due Now
            </Text>
          </View>
        ) : null}
        <PrimaryButton label={freeTrial ? 'Try for $0.00' : 'See plans'} onPress={onTry} busy={busy} />
      </Animated.View>
    </View>
  );
}

/** The glass card the app shows after a level-up set, as it appears over the workout. */
function SuggestionPanel() {
  const { colors } = useTheme();
  return (
    <View style={styles.panel}>
      <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, styles.panelWash]} />
      <LinearGradient
        colors={['rgba(18, 181, 245, 0)', 'rgba(0, 123, 245, 0.16)', 'rgba(0, 123, 245, 0.32)']}
        locations={[0.45, 0.8, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.panelTop}>
        <View style={styles.close}>
          <Svg width={10} height={10} viewBox="0 0 10 10">
            <Path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="#5B6577" strokeWidth={1.6} strokeLinecap="round" />
          </Svg>
        </View>
      </View>
      <View style={styles.headline}>
        <Text style={styles.headlineText} maxFontSizeMultiplier={1}>
          +2.5 kg next time
        </Text>
      </View>
      <Text style={styles.explain} maxFontSizeMultiplier={1}>
        You hit the top of your rep range, so we’re adding 2.5 kg next time. This is progressive
        overload, the key to building muscle.
      </Text>
      <View style={styles.pills}>
        <LinearGradient
          colors={colors.brandGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.pill}
        >
          <Text style={styles.learnText} maxFontSizeMultiplier={1}>
            Learn more
          </Text>
        </LinearGradient>
        <View style={[styles.pill, styles.dontShow]}>
          <Text style={styles.dontShowText} maxFontSizeMultiplier={1}>
            Don’t show again
          </Text>
        </View>
      </View>
    </View>
  );
}

function StatusIcons() {
  return (
    <Svg width={44} height={10} viewBox="0 0 44 10">
      <Path d="M1 9h2V7H1zM5 9h2V5H5zM9 9h2V3H9zM13 9h2V1h-2z" fill="#FFFFFF" />
      <Path d="M20 4.2a5.6 5.6 0 0 1 7.6 0M21.7 6a3.1 3.1 0 0 1 4.2 0" stroke="#FFFFFF" strokeWidth={1.3} fill="none" strokeLinecap="round" />
      <Path d="M23.8 8.6l.9-.9" stroke="#FFFFFF" strokeWidth={1.6} strokeLinecap="round" />
      <Path d="M31 2.5h10a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 41 8.5H31A1.5 1.5 0 0 1 29.5 7V4A1.5 1.5 0 0 1 31 2.5z" fill="#FFFFFF" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 22 },
  topBar: { minHeight: 34, flexDirection: 'row', justifyContent: 'flex-end' },
  title: {
    marginTop: 10,
    alignSelf: 'center',
    maxWidth: 340,
    paddingHorizontal: 8,
    textAlign: 'center',
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -1,
    color: '#FFFFFF',
  },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 12 },
  phone: {
    width: PHONE_WIDTH,
    height: PHONE_HEIGHT,
    padding: 7,
    paddingBottom: 0,
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    borderCurve: 'continuous',
    backgroundColor: '#0B1430',
    boxShadow: '0 24px 60px rgba(0, 20, 90, 0.45)',
  },
  screen: {
    flex: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 33,
    borderTopRightRadius: 33,
    borderCurve: 'continuous',
  },
  statusBar: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    paddingHorizontal: 20,
  },
  clock: { fontFamily: fonts.semiBold, fontSize: 11.5, color: '#FFFFFF' },
  island: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    width: 62,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#000000',
  },
  workoutTitle: {
    marginTop: 10,
    paddingHorizontal: 12,
    fontFamily: fonts.display,
    fontSize: 20,
    letterSpacing: -0.5,
    color: '#FFFFFF',
  },
  workoutTime: {
    paddingHorizontal: 12,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.75)',
    fontVariant: ['tabular-nums'],
  },
  cardSlot: { marginTop: 10, marginHorizontal: 10 },
  card: { width: CARD_WIDTH, transformOrigin: 'top left', transform: [{ scale: CARD_SCALE }] },
  panelWrap: { width: '100%', maxWidth: 340, marginTop: -100 },
  panel: {
    overflow: 'hidden',
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: 18,
    borderRadius: 26,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    boxShadow: '0 22px 50px rgba(0, 20, 90, 0.4)',
  },
  panelWash: { backgroundColor: 'rgba(255, 255, 255, 0.74)' },
  panelTop: { position: 'absolute', top: 10, right: 10, zIndex: 1 },
  close: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: 'rgba(21, 40, 70, 0.08)',
  },
  headline: { paddingHorizontal: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  headlineText: { fontFamily: fonts.semiBold, fontSize: 18, letterSpacing: -0.3, color: '#15181D' },
  explain: {
    marginTop: 6,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: '#3C4350',
  },
  pills: { marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  // Primary: brand-gradient pill. Secondary: a quiet white pill with dark type.
  pill: {
    height: 34,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    overflow: 'hidden',
  },
  learnText: { fontFamily: fonts.semiBold, fontSize: 13.5, color: '#FFFFFF' },
  dontShow: {
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(21, 40, 70, 0.14)',
  },
  dontShowText: { fontFamily: fonts.semiBold, fontSize: 13.5, color: '#15181D' },
  footer: { gap: 12 },
  noPayment: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  noPaymentText: { fontFamily: fonts.medium, fontSize: 17, color: '#FFFFFF' },
});
