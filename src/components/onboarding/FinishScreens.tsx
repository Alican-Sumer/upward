import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import type { PurchasesPackage } from 'react-native-purchases';

import { LegalLinks } from '../account/LegalLinks';
import { TermsAgreement } from '../account/TermsAgreement';
import { CheckIcon } from '../common/icons';
import { PAYWALL_SKIP_ALLOWED, useAuth } from '../providers/AuthProvider';
import { getOfferingForAccount, purchaseForAccount, restoreForAccount } from '../../backend/revenuecat';
import { type Answers, LOCATIONS, type Program, WEEKDAYS } from '../../onboarding/answers';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { BackButton, GlassInput, MAX_FONT_SCALE, PrimaryButton, TextButton } from './parts';
import { TrialScreen } from './TrialScreen';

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

const U_ICON = require('../../../assets/brand/upward-u-white.png');

const GOAL_LINE: Record<NonNullable<Answers['goal']>, string> = {
  buildStrength: 'Built to move more weight, week after week.',
  buildMuscle: 'Built to add size with smart, steady volume.',
  loseFat: 'Built to burn fat while you keep your muscle.',
};

/**
 * The plan we'd build, told in broad strokes: the shape of the week and what's included.
 * The workouts themselves stay locked until they join.
 */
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
  const byDay = new Map(program.days.map((day) => [day.day, day.title.split(' ')[0]]));
  const included = [
    'Progressive overload, adjusted every week',
    `Exercises matched to your ${place.toLowerCase()}`,
    program.focus,
    program.cardio,
    // What happens to the routines, from the workout style (shared/trainingPlan.ts).
    program.recommendation === 'add'
      ? `${program.routineCount} ready-made routines in Your Routines`
      : program.recommendation === 'suggest'
        ? `${program.routineCount} suggested routines, yours to add`
        : 'Build your own routines; get this plan any time in Settings',
  ].filter((item): item is string => Boolean(item));

  return (
    <View style={program_styles.root}>
      <StatusBar style="dark" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          program_styles.content,
          { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 120 },
        ]}
      >
        <Rise index={0}>
          <Text
            accessibilityRole="header"
            style={program_styles.name}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {program.name}
          </Text>
          <Text style={program_styles.tagline} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {GOAL_LINE[answers.goal ?? 'buildMuscle']}
          </Text>
        </Rise>

        <Rise index={1}>
          <View style={program_styles.hero}>
            <BrandFill style={StyleSheet.absoluteFill} />
            <Image source={U_ICON} style={program_styles.heroMark} contentFit="contain" />
            <View style={program_styles.stats}>
              <Stat value={String(program.days.length)} label="days a week" />
              <View style={program_styles.statRule} />
              <Stat value={String(program.minutes)} label="min sessions" />
            </View>
            <View style={program_styles.heroFoot}>
              <Text style={program_styles.heroFootLabel} maxFontSizeMultiplier={1}>
                SPLIT
              </Text>
              <Text style={program_styles.heroFootValue} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {program.split}
              </Text>
            </View>
          </View>
        </Rise>

        <Rise index={2}>
          <Text style={program_styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Your week
          </Text>
          <View style={program_styles.week}>
            {WEEKDAYS.map((day) => {
              const session = byDay.get(day);
              return (
                <View
                  key={day}
                  style={[program_styles.weekDay, session ? program_styles.weekOn : program_styles.weekOff]}
                  accessible
                  accessibilityLabel={`${day}, ${session ?? 'rest'}`}
                >
                  {session ? <BrandFill style={StyleSheet.absoluteFill} /> : null}
                  <Text
                    style={[program_styles.weekLetter, session && program_styles.weekLetterOn]}
                    maxFontSizeMultiplier={1}
                  >
                    {day.slice(0, 1)}
                  </Text>
                  <Text
                    style={[program_styles.weekSession, session && program_styles.weekSessionOn]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                  >
                    {session ?? 'Rest'}
                  </Text>
                </View>
              );
            })}
          </View>
        </Rise>

        <Rise index={3}>
          <Text style={program_styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            What’s included
          </Text>
          <View style={program_styles.card}>
            {included.map((item, i) => (
              <View key={item} style={[program_styles.included, i > 0 && program_styles.includedRule]}>
                <View style={program_styles.includedIcon}>
                  <CheckIcon color="#0045F5" size={12} />
                </View>
                <Text style={program_styles.includedText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {item}
                </Text>
              </View>
            ))}
          </View>
        </Rise>

        <Rise index={4}>
          <View style={program_styles.locked} accessible accessibilityLabel="Your workouts unlock when you join">
            {[0.82, 0.64, 0.74].map((width, i) => (
              <View key={i} style={program_styles.ghostRow}>
                <View style={program_styles.ghostIcon} />
                <View style={program_styles.ghostCopy}>
                  <View style={[program_styles.ghostLine, { width: `${width * 100}%` }]} />
                  <View style={[program_styles.ghostLine, program_styles.ghostLineShort]} />
                </View>
              </View>
            ))}
            <View style={program_styles.lockVeil}>
              <View style={program_styles.lockBadge}>
                <LockIcon />
              </View>
              <Text style={program_styles.lockText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Your workouts unlock when you join
              </Text>
            </View>
          </View>
        </Rise>
      </ScrollView>
      {/* Keeps the scrolling cards from running under the clock. */}
      <View pointerEvents="none" style={[program_styles.statusCover, { height: insets.top }]} />

      <View style={[program_styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <PrimaryButton label="Get Your Program" variant="brand" onPress={onContinue} />
      </View>
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={program_styles.stat}>
      <Text style={program_styles.statValue} maxFontSizeMultiplier={1}>
        {value}
      </Text>
      <Text style={program_styles.statLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </View>
  );
}

function LockIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 10.5h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5zM8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"
        stroke="#FFFFFF"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const program_styles = StyleSheet.create({
  statusCover: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#FFFFFF' },
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 20 },
  name: {
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 48,
    letterSpacing: -1.3,
    color: '#15181D',
  },
  tagline: { marginTop: 6, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: '#5B6472' },
  hero: {
    marginTop: 22,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 18,
    overflow: 'hidden',
    borderRadius: 30,
    borderCurve: 'continuous',
    boxShadow: '0 16px 36px rgba(0, 69, 245, 0.3)',
  },
  heroMark: {
    position: 'absolute',
    right: -34,
    bottom: -40,
    width: 190,
    height: 190,
    opacity: 0.14,
  },
  stats: { flexDirection: 'row', alignItems: 'center' },
  stat: { flex: 1 },
  statRule: {
    width: 1,
    alignSelf: 'stretch',
    marginHorizontal: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  statValue: {
    paddingRight: 8,
    fontFamily: fonts.display,
    fontSize: 54,
    lineHeight: 62,
    letterSpacing: -1.6,
    color: '#FFFFFF',
  },
  statLabel: { fontFamily: fonts.semiBold, fontSize: 14, color: 'rgba(255, 255, 255, 0.82)' },
  heroFoot: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.22)',
  },
  heroFootLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 1.3,
    color: 'rgba(255, 255, 255, 0.7)',
  },
  heroFootValue: { marginTop: 2, fontFamily: fonts.semiBold, fontSize: 17, color: '#FFFFFF' },
  sectionTitle: {
    marginTop: 28,
    marginBottom: 12,
    fontFamily: fonts.semiBold,
    fontSize: 19,
    letterSpacing: -0.3,
    color: '#15181D',
  },
  week: { flexDirection: 'row', gap: 6 },
  weekDay: {
    flex: 1,
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
    borderRadius: 18,
    borderCurve: 'continuous',
  },
  weekOn: { boxShadow: '0 8px 18px rgba(0, 69, 245, 0.24)' },
  weekOff: { backgroundColor: '#F2F5FA' },
  weekLetter: { fontFamily: fonts.display, fontSize: 20, color: '#A3ABB8', paddingHorizontal: 2 },
  weekLetterOn: { color: '#FFFFFF' },
  weekSession: { paddingHorizontal: 3, fontFamily: fonts.semiBold, fontSize: 10.5, color: '#A3ABB8' },
  weekSessionOn: { color: 'rgba(255, 255, 255, 0.92)' },
  card: {
    paddingHorizontal: 16,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(21, 40, 70, 0.08)',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 8px 24px rgba(40, 78, 128, 0.1)',
  },
  included: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  includedRule: { borderTopWidth: 1, borderTopColor: 'rgba(21, 40, 70, 0.07)' },
  includedIcon: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#E9F0FF',
  },
  includedText: { flex: 1, fontFamily: fonts.semiBold, fontSize: 15, color: '#15181D' },
  locked: {
    marginTop: 14,
    padding: 16,
    gap: 14,
    overflow: 'hidden',
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: '#F2F5FA',
  },
  ghostRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ghostIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#E1E7F0' },
  ghostCopy: { flex: 1, gap: 7 },
  ghostLine: { height: 10, borderRadius: 5, backgroundColor: '#E1E7F0' },
  ghostLineShort: { width: '38%' },
  lockVeil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: 'rgba(242, 245, 250, 0.6)',
  },
  lockBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: '#0045F5',
    boxShadow: '0 8px 18px rgba(0, 69, 245, 0.3)',
  },
  lockText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#15181D' },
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
  busy,
  disabled,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  glass?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        auth_styles.button,
        glass && auth_styles.buttonGlass,
        disabled && auth_styles.buttonDisabled,
        pressed && auth_styles.buttonPressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={glass ? '#FFFFFF' : '#0045F5'} />
      ) : (
        <>
          <View style={auth_styles.buttonIcon}>{icon}</View>
          <Text
            style={[auth_styles.buttonText, glass && auth_styles.buttonTextGlass]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {label}
          </Text>
        </>
      )}
    </HapticPressable>
  );
}

export type AuthMethod = 'apple' | 'google' | 'email';

/** Join Upward after the program, or Log in for returning users. */
export function AccountScreen({
  mode,
  onBack,
  onSwitch,
  onApple,
  onGoogle,
  onEmail,
  busy,
  error,
  appleAvailable,
  googleAvailable,
}: {
  mode: 'join' | 'login';
  onBack: () => void;
  onSwitch: () => void;
  onApple: () => void;
  onGoogle: () => void;
  onEmail: () => void;
  /** Which sign-in is in progress, or 'saving' while the answers are sent. */
  busy: AuthMethod | 'saving' | null;
  error: string | null;
  appleAvailable: boolean;
  googleAvailable: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const join = mode === 'join';
  const verb = join ? 'Sign up' : 'Log in';
  const working = busy !== null;
  const blocked = working || !acceptedTerms;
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
            {busy === 'saving'
              ? 'Saving your program…'
              : join
                ? 'Your custom workout program is ready.'
                : 'Log in to pick up right where you left off.'}
          </Text>
        </Rise>
      </View>

      <Rise index={1}>
        <View style={auth_styles.buttons}>
          {error ? (
            <Text accessibilityRole="alert" style={auth_styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error}
            </Text>
          ) : null}
          {appleAvailable && (
            <AuthButton
              label={`${verb} with Apple`}
              icon={<AppleLogo color="#000000" />}
              onPress={onApple}
              busy={busy === 'apple' || (busy === 'saving' && join)}
              disabled={blocked}
            />
          )}
          <AuthButton
            label={googleAvailable ? `${verb} with Google` : 'Google sign-in isn’t set up yet'}
            icon={<GoogleLogo />}
            onPress={onGoogle}
            busy={busy === 'google'}
            disabled={blocked || !googleAvailable}
          />
          <AuthButton
            label={join ? 'Continue with email' : 'Log in with email'}
            icon={<MailIcon />}
            onPress={onEmail}
            disabled={blocked}
            glass
          />
          <TermsAgreement accepted={acceptedTerms} onToggle={setAcceptedTerms} tone="brand" />
          <View style={auth_styles.legalRow}>
            <LegalLinks color="rgba(255, 255, 255, 0.85)" />
          </View>
          <TextButton
            label={join ? 'Or log in with an existing account' : 'New to Upward? Get started'}
            onPress={onSwitch}
          />
        </View>
      </Rise>
    </View>
  );
}

/** Email and password, for creating an account or logging in. */
export function EmailScreen({
  mode,
  onBack,
  onSubmit,
  onResetPassword,
  busy,
  error,
  notice,
}: {
  mode: 'join' | 'login';
  onBack: () => void;
  onSubmit: (email: string, password: string) => void;
  onResetPassword: (email: string) => void;
  busy: boolean;
  error: string | null;
  notice: string | null;
}) {
  const insets = useSafeAreaInsets();
  const join = mode === 'join';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const ready = email.trim().length > 3 && password.length >= (join ? 8 : 1);
  return (
    // Padding on both platforms: Android is edge-to-edge, so the window no longer resizes for
    // the keyboard. The safe-area padding sits on the inner view because the keyboard padding
    // replaces this view's own paddingBottom. On iOS the home indicator is under the keyboard,
    // so the offset takes it back out and the button keeps the usual 16pt above the keyboard.
    <KeyboardAvoidingView
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'ios' ? -insets.bottom : 0}
      style={auth_styles.keyboard}
    >
      <View style={[auth_styles.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
        <View style={auth_styles.topBar}>
          <BackButton onPress={onBack} />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={auth_styles.emailBody}
        >
          <Text accessibilityRole="header" style={auth_styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {join ? 'Create your account' : 'Log in'}
          </Text>
          <Text style={auth_styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {join ? 'Save your program and start training.' : 'Welcome back. Enter your email and password.'}
          </Text>
          <View style={auth_styles.fields}>
            <GlassInput
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoFocus
            />
            <GlassInput
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder={join ? 'At least 8 characters' : 'Your password'}
              secureTextEntry
              textContentType={join ? 'newPassword' : 'password'}
              autoComplete={join ? 'new-password' : 'current-password'}
              onSubmitEditing={() => ready && !busy && onSubmit(email, password)}
            />
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={auth_styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error}
            </Text>
          ) : null}
          {notice ? (
            <Text accessibilityLiveRegion="polite" style={auth_styles.notice} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {notice}
            </Text>
          ) : null}
        </ScrollView>
        <View style={auth_styles.buttons}>
          <PrimaryButton
            label={join ? 'Create account' : 'Log in'}
            onPress={() => onSubmit(email, password)}
            disabled={!ready}
            busy={busy}
          />
          {!join && (
            <TextButton label="Forgot your password?" onPress={() => onResetPassword(email)} />
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const auth_styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 22 },
  keyboard: { flex: 1 },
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
  buttonDisabled: { opacity: 0.55 },
  error: {
    marginBottom: 4,
    padding: 12,
    borderRadius: 16,
    overflow: 'hidden',
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    lineHeight: 20,
    color: '#FFFFFF',
    backgroundColor: 'rgba(255, 59, 92, 0.32)',
  },
  notice: {
    marginTop: 14,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: '#FFFFFF',
  },
  emailBody: { paddingTop: 18, paddingBottom: 20 },
  fields: { marginTop: 26, gap: 14 },
  buttonIcon: { width: 22, alignItems: 'center' },
  buttonText: { fontFamily: fonts.semiBold, fontSize: 17, color: '#15181D' },
  buttonTextGlass: { color: '#FFFFFF' },
  legalRow: { alignItems: 'center' },
});

// --- Paywall --------------------------------------------------------------------------------

type Plan = 'yearly' | 'monthly';

const FEATURES = [
  'Your personalized program, adjusted every week',
  'Every routine and the full exercise library',
  'Party Queue workouts with friends',
  'PRs, streaks and your complete history',
];

// Shown until the store's real prices load, and in builds without subscriptions set up.
const FALLBACK_PRICES: Record<Plan, string> = { yearly: '$29.99', monthly: '$4.99' };

const PURCHASE_PENDING =
  'Your purchase went through. Access can take a moment to arrive; tap Check access to refresh.';

function cancelled(error: unknown) {
  return typeof error === 'object' && error !== null && 'userCancelled' in error && error.userCancelled === true;
}

function trialText(item: PurchasesPackage | undefined) {
  const intro = item?.product.introPrice;
  if (!intro || intro.price !== 0) return null;
  const unit = intro.periodUnit.toLowerCase();
  const count = intro.periodNumberOfUnits;
  return `${count}-${unit}${count === 1 ? '' : 's'} free trial`;
}

/**
 * Get Full Access: first the "try Upward for free" screen, then the yearly and monthly plans
 * from RevenueCat, purchase, restore, and a testing skip in development builds. The trial
 * screen's button opens the plans with yearly (the plan with the free trial) picked, so the
 * price and renewal terms are always on screen before the store sheet.
 */
export function PaywallScreen() {
  const insets = useSafeAreaInsets();
  const { user, refreshEntitlements, skipPaywall } = useAuth();
  const [stage, setStage] = useState<'trial' | 'plans'>('trial');
  const [plan, setPlan] = useState<Plan>('yearly');
  const [packages, setPackages] = useState<Partial<Record<Plan, PurchasesPackage>>>({});
  const web = Platform.OS === 'web';
  const [loading, setLoading] = useState(!web && !!user);
  const [busy, setBusy] = useState<'buy' | 'restore' | 'refresh' | null>(null);
  const [error, setError] = useState<string | null>(web ? 'Subscribe in the iOS or Android app.' : null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!user || web) return;
    let active = true;
    getOfferingForAccount(user.uid)
      .then((offerings) => {
        if (!active) return;
        const current = offerings.current;
        if (!current) {
          setError('Subscription plans aren’t set up in RevenueCat yet.');
          return;
        }
        setPackages({
          yearly: current.annual ?? undefined,
          monthly: current.monthly ?? undefined,
        });
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Plans couldn’t be loaded.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, web]);

  const selected = packages[plan];
  const price = (which: Plan) => packages[which]?.product.priceString ?? FALLBACK_PRICES[which];
  const trial = trialText(selected);

  const buy = async () => {
    if (!user || busy) return;
    if (!selected) {
      setError(error ?? 'This plan isn’t available yet.');
      return;
    }
    setBusy('buy');
    setError(null);
    try {
      const { customerInfo } = await purchaseForAccount(user.uid, selected);
      if (!customerInfo.entitlements.active.premium) {
        throw new Error('The purchase didn’t unlock Upward. Check the "premium" entitlement in RevenueCat.');
      }
      const synced = await refreshEntitlements();
      setPending(!synced);
      if (!synced) setError(PURCHASE_PENDING);
    } catch (purchaseError) {
      if (!cancelled(purchaseError)) {
        setError(purchaseError instanceof Error ? purchaseError.message : 'The purchase didn’t go through.');
      }
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    if (!user || busy) return;
    setBusy('restore');
    setError(null);
    try {
      const customerInfo = await restoreForAccount(user.uid);
      if (!customerInfo.entitlements.active.premium) {
        throw new Error('No Upward subscription was found for this store account.');
      }
      const synced = await refreshEntitlements();
      setPending(!synced);
      if (!synced) setError(PURCHASE_PENDING);
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : 'Purchases couldn’t be restored.');
    } finally {
      setBusy(null);
    }
  };

  const checkAccess = async () => {
    if (busy) return;
    setBusy('refresh');
    setError(null);
    try {
      const synced = await refreshEntitlements(pending);
      if (synced) setPending(false);
      else setError(pending ? PURCHASE_PENDING : 'No active subscription yet.');
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : 'Access couldn’t be checked.');
    } finally {
      setBusy(null);
    }
  };

  const skip = PAYWALL_SKIP_ALLOWED ? (
    <HapticPressable
      accessibilityRole="button"
      accessibilityHint="Testing builds only. Opens the app without a subscription."
      onPress={skipPaywall}
      style={({ pressed }) => [pay_styles.skip, pressed && pay_styles.skipPressed]}
    >
      <Text style={pay_styles.skipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Skip (testing)
      </Text>
    </HapticPressable>
  ) : null;

  if (stage === 'trial') {
    // Only drop the "free" wording once the store has said the yearly plan has no free trial.
    const yearly = packages.yearly;
    return (
      <TrialScreen
        freeTrial={!yearly || trialText(yearly) !== null}
        topBar={skip}
        onTry={() => {
          setPlan('yearly');
          setStage('plans');
        }}
      />
    );
  }

  return (
    <View style={[pay_styles.root, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 12 }]}>
      <View style={[auth_styles.topBar, pay_styles.topBar]}>
        <BackButton onPress={() => setStage('trial')} />
        {skip}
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
              price={price('yearly')}
              per="/yr"
              note={trialText(packages.yearly) ?? 'Best value'}
              badge="SAVE 50%"
              selected={plan === 'yearly'}
              onPress={() => setPlan('yearly')}
            />
            <PlanCard
              title="Monthly"
              price={price('monthly')}
              per="/mo"
              note={trialText(packages.monthly) ?? 'Billed monthly'}
              selected={plan === 'monthly'}
              onPress={() => setPlan('monthly')}
            />
          </View>
          {loading ? <ActivityIndicator color="#FFFFFF" style={pay_styles.loading} /> : null}
          {error ? (
            <Text accessibilityRole="alert" style={auth_styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error}
            </Text>
          ) : null}
        </Rise>
      </ScrollView>

      <View style={pay_styles.footer}>
        <PrimaryButton
          label={trial ? 'Start Free Trial' : 'Join Plan'}
          onPress={buy}
          busy={busy === 'buy'}
          disabled={loading || (busy !== null && busy !== 'buy')}
        />
        <View style={pay_styles.links}>
          <TextButton label="Restore purchases" onPress={restore} />
          <TextButton label={pending ? 'Check access' : 'Already subscribed?'} onPress={checkAccess} />
        </View>
        <Text style={pay_styles.legal} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {trial ? `${trial}, then ` : ''}
          {plan === 'yearly' ? `${price('yearly')} a year` : `${price('monthly')} a month`}. Renews
          automatically. Cancel anytime in your store settings.
        </Text>
        <View style={pay_styles.legalLinks}>
          <LegalLinks color="rgba(255, 255, 255, 0.85)" />
        </View>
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
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skip: {
    height: 34,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  skipPressed: { opacity: 0.7 },
  skipText: { fontFamily: fonts.semiBold, fontSize: 14, color: '#FFFFFF' },
  loading: { marginTop: 14 },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  legalLinks: { alignItems: 'center' },
  legal: {
    marginTop: 2,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: 'rgba(255, 255, 255, 0.7)',
  },
});
