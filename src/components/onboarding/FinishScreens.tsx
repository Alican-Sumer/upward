import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { type Answers, LOCATIONS, type Program } from '../../onboarding/answers';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { BackButton, MAX_FONT_SCALE, PrimaryButton, TextButton } from './parts';

/** Content that rises in, one block after another. */
function Rise({ index, children }: { index: number; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) return;
    Animated.timing(shown, {
      toValue: 1,
      duration: 460,
      delay: 120 + index * 90,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [shown, index, reduced]);
  return (
    <Animated.View
      style={{
        opacity: shown,
        transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

// --- Suggested program, on white ------------------------------------------------------------

export function ProgramScreen({
  program,
  answers,
  onContinue,
}: {
  program: Program;
  answers: Answers;
  onContinue: () => void;
}) {
  const insets = useSafeAreaInsets();
  const place = LOCATIONS.find((item) => item.id === answers.location)?.title ?? 'Large gym';
  const chips = [
    `${program.days.length} days / week`,
    `${program.minutes} min`,
    place,
  ];
  const extras = [
    `${program.sets} sets per exercise`,
    program.cardio,
    program.focus,
  ].filter((item): item is string => Boolean(item));

  return (
    <View style={program_styles.root}>
      <StatusBar style="dark" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          program_styles.content,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 120 },
        ]}
      >
        <Rise index={0}>
          <Text style={program_styles.eyebrow} maxFontSizeMultiplier={1}>
            YOUR PROGRAM
          </Text>
          <Text
            accessibilityRole="header"
            style={program_styles.name}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {program.name}
          </Text>
          <Text style={program_styles.split} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {program.split} · built around your answers
          </Text>
          <View style={program_styles.chips}>
            {chips.map((chip) => (
              <View key={chip} style={program_styles.chip}>
                <Text style={program_styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {chip}
                </Text>
              </View>
            ))}
          </View>
        </Rise>

        <Rise index={1}>
          <View style={program_styles.hero}>
            <BrandFill style={StyleSheet.absoluteFill} />
            <Text style={program_styles.heroLabel} maxFontSizeMultiplier={1}>
              REP RANGE
            </Text>
            <Text style={program_styles.heroValue} maxFontSizeMultiplier={1}>
              {program.scheme}
            </Text>
            <Text style={program_styles.heroDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {program.schemeDetail}
            </Text>
            <View style={program_styles.extras}>
              {extras.map((extra) => (
                <View key={extra} style={program_styles.extra}>
                  <CheckIcon color="#FFFFFF" size={12} />
                  <Text style={program_styles.extraText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {extra}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </Rise>

        <Rise index={2}>
          <Text style={program_styles.weekTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Your week
          </Text>
        </Rise>
        {program.days.map((day, i) => (
          <Rise key={`${day.day}-${i}`} index={3 + i}>
            <View style={program_styles.day}>
              <View style={program_styles.dayBadge}>
                <Text style={program_styles.dayBadgeText} maxFontSizeMultiplier={1}>
                  {day.day.toUpperCase()}
                </Text>
              </View>
              <View style={program_styles.dayCopy}>
                <Text style={program_styles.dayTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {day.title}
                </Text>
                <Text style={program_styles.dayExercises} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {day.exercises.join(' · ')}
                </Text>
              </View>
            </View>
          </Rise>
        ))}
      </ScrollView>
      {/* Keeps the scrolling cards from running under the clock. */}
      <View pointerEvents="none" style={[program_styles.statusCover, { height: insets.top }]} />

      <View style={[program_styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <PrimaryButton label="Get Your Program" variant="brand" onPress={onContinue} />
      </View>
    </View>
  );
}

const program_styles = StyleSheet.create({
  statusCover: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#FFFFFF' },
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 20 },
  eyebrow: { fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 1.4, color: '#0045F5' },
  name: {
    marginTop: 6,
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -1.2,
    color: '#15181D',
  },
  split: { marginTop: 4, fontFamily: fonts.medium, fontSize: 15, color: '#7C838E' },
  chips: { marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 32,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: '#F0F5FB',
  },
  chipText: { fontFamily: fonts.semiBold, fontSize: 13.5, color: '#15181D' },
  hero: {
    marginTop: 22,
    padding: 22,
    overflow: 'hidden',
    borderRadius: 30,
    borderCurve: 'continuous',
    boxShadow: '0 14px 34px rgba(0, 69, 245, 0.28)',
  },
  heroLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 1.4,
    color: 'rgba(255, 255, 255, 0.72)',
  },
  heroValue: {
    marginTop: 4,
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 52,
    letterSpacing: -1.4,
    color: '#FFFFFF',
  },
  heroDetail: {
    marginTop: 4,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  extras: { marginTop: 16, gap: 8 },
  extra: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  extraText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' },
  weekTitle: {
    marginTop: 28,
    marginBottom: 10,
    fontFamily: fonts.semiBold,
    fontSize: 19,
    letterSpacing: -0.3,
    color: '#15181D',
  },
  day: {
    marginBottom: 10,
    flexDirection: 'row',
    gap: 14,
    padding: 14,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(21, 40, 70, 0.08)',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 8px 24px rgba(40, 78, 128, 0.1)',
  },
  dayBadge: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: '#E9F0FF',
  },
  dayBadgeText: { fontFamily: fonts.display, fontSize: 14, color: '#0045F5', paddingHorizontal: 2 },
  dayCopy: { flex: 1, gap: 4, justifyContent: 'center' },
  dayTitle: { fontFamily: fonts.semiBold, fontSize: 16.5, color: '#15181D' },
  dayExercises: { fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: '#7C838E' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
  },
});

// --- Join / log in --------------------------------------------------------------------------

function AppleLogo({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M16.37 12.04c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.79 1.3 10.34.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84 1.57 0 2.01.84 3.38.81 1.4-.02 2.29-1.27 3.14-2.53.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.72-1.04-2.73-4.12zM13.79 4.4c.72-.87 1.2-2.07 1.07-3.27-1.03.04-2.28.69-3.02 1.55-.66.77-1.24 2-1.09 3.18 1.15.09 2.32-.58 3.04-1.46z"
      />
    </Svg>
  );
}

function GoogleLogo() {
  return (
    <Svg width={19} height={19} viewBox="0 0 48 48">
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

function MailIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3.5 6.5h17v11h-17z M3.8 7l8.2 6 8.2-6"
        stroke="#FFFFFF"
        strokeWidth={1.8}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function AuthButton({
  label,
  icon,
  onPress,
  glass,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  glass?: boolean;
}) {
  return (
    <HapticPressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        auth_styles.button,
        glass && auth_styles.buttonGlass,
        pressed && auth_styles.buttonPressed,
      ]}
    >
      <View style={auth_styles.buttonIcon}>{icon}</View>
      <Text
        style={[auth_styles.buttonText, glass && auth_styles.buttonTextGlass]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {label}
      </Text>
    </HapticPressable>
  );
}

/**
 * Join Upward after the program, or Log in for returning users. Sign-in itself isn't wired
 * up yet (the Firebase work lands it), so each option just carries on.
 */
export function AccountScreen({
  mode,
  onBack,
  onAuthenticated,
  onSwitch,
}: {
  mode: 'join' | 'login';
  onBack: () => void;
  onAuthenticated: (method: 'apple' | 'google' | 'email') => void;
  onSwitch: () => void;
}) {
  const insets = useSafeAreaInsets();
  const join = mode === 'join';
  const verb = join ? 'Sign up' : 'Log in';
  return (
    <View style={[auth_styles.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
      <View style={auth_styles.topBar}>
        <BackButton onPress={onBack} />
      </View>
      <View style={auth_styles.hero}>
        <Rise index={0}>
          {join && (
            <View style={auth_styles.readyBadge}>
              <CheckIcon color="#0045F5" size={14} />
              <Text style={auth_styles.readyText} maxFontSizeMultiplier={1}>
                Program ready
              </Text>
            </View>
          )}
          <Text accessibilityRole="header" style={auth_styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {join ? 'Join Upward' : 'Welcome back'}
          </Text>
          <Text style={auth_styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {join
              ? 'Your custom workout program is ready.'
              : 'Log in to pick up right where you left off.'}
          </Text>
        </Rise>
      </View>

      <Rise index={1}>
        <View style={auth_styles.buttons}>
          <AuthButton
            label={`${verb} with Apple`}
            icon={<AppleLogo color="#000000" />}
            onPress={() => onAuthenticated('apple')}
          />
          <AuthButton
            label={`${verb} with Google`}
            icon={<GoogleLogo />}
            onPress={() => onAuthenticated('google')}
          />
          <AuthButton
            label={join ? 'Continue with email' : 'Log in with email'}
            icon={<MailIcon />}
            onPress={() => onAuthenticated('email')}
            glass
          />
          <TextButton
            label={join ? 'Or log in with an existing account' : 'New to Upward? Get started'}
            onPress={onSwitch}
          />
        </View>
      </Rise>
    </View>
  );
}

const auth_styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 22 },
  topBar: { minHeight: 44, justifyContent: 'center' },
  hero: { flex: 1, justifyContent: 'center' },
  readyBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    marginBottom: 14,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
  },
  readyText: { fontFamily: fonts.semiBold, fontSize: 13, color: '#0045F5' },
  title: {
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 46,
    lineHeight: 52,
    letterSpacing: -1.4,
    color: '#FFFFFF',
  },
  subtitle: {
    marginTop: 8,
    fontFamily: fonts.medium,
    fontSize: 17,
    lineHeight: 23,
    color: 'rgba(255, 255, 255, 0.78)',
  },
  buttons: { gap: 12 },
  button: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 29,
    borderCurve: 'continuous',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 10px 26px rgba(0, 30, 120, 0.26)',
  },
  buttonGlass: {
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    boxShadow: 'none',
  },
  buttonPressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  buttonIcon: { width: 22, alignItems: 'center' },
  buttonText: { fontFamily: fonts.semiBold, fontSize: 17, color: '#15181D' },
  buttonTextGlass: { color: '#FFFFFF' },
});

// --- Paywall --------------------------------------------------------------------------------

type Plan = 'yearly' | 'monthly';

const FEATURES = [
  'Your personalized program, adjusted every week',
  'Every routine and the full exercise library',
  'Party Queue workouts with friends',
  'PRs, streaks and your complete history',
];

export function PaywallScreen({
  onBack,
  onFinish,
}: {
  onBack: () => void;
  onFinish: (plan: Plan, trial: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const [plan, setPlan] = useState<Plan>('yearly');
  return (
    <View style={[pay_styles.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 12 }]}>
      <View style={auth_styles.topBar}>
        <BackButton onPress={onBack} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={pay_styles.scroll}>
        <Rise index={0}>
          <Text accessibilityRole="header" style={pay_styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Get Full Access to Upward
          </Text>
        </Rise>
        <Rise index={1}>
          <View style={pay_styles.features}>
            {FEATURES.map((feature) => (
              <View key={feature} style={pay_styles.feature}>
                <View style={pay_styles.featureCheck}>
                  <CheckIcon color="#0045F5" size={11} />
                </View>
                <Text style={pay_styles.featureText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {feature}
                </Text>
              </View>
            ))}
          </View>
        </Rise>
        <Rise index={2}>
          <View style={pay_styles.plans} accessibilityRole="radiogroup">
            <PlanCard
              title="Yearly"
              price="$29.99"
              per="/yr"
              note="Just $2.50 a month"
              badge="SAVE 50%"
              selected={plan === 'yearly'}
              onPress={() => setPlan('yearly')}
            />
            <PlanCard
              title="Monthly"
              price="$4.99"
              per="/mo"
              note="Billed monthly"
              selected={plan === 'monthly'}
              onPress={() => setPlan('monthly')}
            />
          </View>
        </Rise>
      </ScrollView>

      <View style={pay_styles.footer}>
        <PrimaryButton label="Start Free Trial" onPress={() => onFinish(plan, true)} />
        <TextButton label="Join Plan" onPress={() => onFinish(plan, false)} />
        <Text style={pay_styles.legal} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Free trial, then {plan === 'yearly' ? '$29.99 a year' : '$4.99 a month'}. Cancel anytime.
        </Text>
      </View>
    </View>
  );
}

function PlanCard({
  title,
  price,
  per,
  note,
  badge,
  selected,
  onPress,
}: {
  title: string;
  price: string;
  per: string;
  note: string;
  badge?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <HapticPressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${title}, ${price} ${per === '/yr' ? 'per year' : 'per month'}${badge ? `, ${badge.toLowerCase()}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        pay_styles.plan,
        badge && pay_styles.planDeal,
        selected && pay_styles.planOn,
        pressed && pay_styles.planPressed,
      ]}
    >
      {badge && (
        <View style={pay_styles.badge}>
          <Text style={pay_styles.badgeText} maxFontSizeMultiplier={1}>
            {badge}
          </Text>
        </View>
      )}
      <View style={[pay_styles.radio, selected && pay_styles.radioOn]}>
        {selected && <View style={pay_styles.radioDot} />}
      </View>
      <View style={pay_styles.planCopy}>
        <Text style={[pay_styles.planTitle, selected && pay_styles.planTitleOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {title}
        </Text>
        <Text style={[pay_styles.planNote, selected && pay_styles.planNoteOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {note}
        </Text>
      </View>
      <Text style={[pay_styles.planPrice, selected && pay_styles.planPriceOn]} maxFontSizeMultiplier={1}>
        {price}
        <Text style={[pay_styles.planPer, selected && pay_styles.planPerOn]}>{per}</Text>
      </Text>
    </HapticPressable>
  );
}

const pay_styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 22 },
  scroll: { paddingTop: 12, paddingBottom: 12 },
  title: {
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -1.2,
    color: '#FFFFFF',
  },
  features: { marginTop: 20, gap: 12 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureCheck: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
  },
  featureText: { flex: 1, fontFamily: fonts.medium, fontSize: 15.5, color: '#FFFFFF' },
  plans: { marginTop: 28, gap: 14 },
  plan: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  // The discount border: the yearly deal is always ringed, selected or not.
  planDeal: { borderWidth: 2.5, borderColor: '#3BE38B' },
  planOn: { backgroundColor: '#FFFFFF', boxShadow: '0 12px 30px rgba(0, 30, 120, 0.3)' },
  planPressed: { transform: [{ scale: 0.98 }] },
  badge: {
    position: 'absolute',
    top: -12,
    right: 18,
    height: 24,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#3BE38B',
  },
  badgeText: { fontFamily: fonts.semiBold, fontSize: 11.5, letterSpacing: 0.8, color: '#06381E' },
  radio: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.6)',
  },
  radioOn: { borderColor: '#0045F5' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#0045F5' },
  planCopy: { flex: 1, gap: 2 },
  planTitle: { fontFamily: fonts.semiBold, fontSize: 17, color: '#FFFFFF' },
  planTitleOn: { color: '#15181D' },
  planNote: { fontFamily: fonts.medium, fontSize: 13.5, color: 'rgba(255, 255, 255, 0.75)' },
  planNoteOn: { color: '#7C838E' },
  planPrice: { fontFamily: fonts.display, fontSize: 26, color: '#FFFFFF', paddingRight: 2 },
  planPriceOn: { color: '#0045F5' },
  planPer: { fontFamily: fonts.semiBold, fontSize: 14, color: 'rgba(255, 255, 255, 0.75)' },
  planPerOn: { color: '#7C838E' },
  footer: { paddingTop: 10, gap: 2 },
  legal: {
    marginTop: 2,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.7)',
  },
});
