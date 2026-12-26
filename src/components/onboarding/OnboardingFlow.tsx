import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as AppleAuthentication from 'expo-apple-authentication';
import { FirebaseError } from 'firebase/app';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { httpsCallable } from 'firebase/functions';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import {
  authErrorMessage,
  createEmailAccount,
  needsEmailConfirmation,
  refreshEmailConfirmation,
  sendAccountConfirmation,
  requestAppleCredential,
  resetAccountPassword,
  signInWithEmail,
  signInWithGoogle,
  signInWithProvider,
  signOutAccount,
} from '../../backend/auth';
import { readableMessage } from '../../backend/callableError';
import { getFirebaseServices } from '../../backend/firebase';
import { googleConfigured } from '../../backend/googleCredential';
import { saveNewMemberPostMode } from '../../backend/social';
import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import { type EquipmentId, type SetupId } from '../../equipment';
import { rememberSetup } from '../../lastSetup';
import {
  type Answers,
  buildProgram,
  CARDIO,
  CM_PER_IN,
  DEFAULT_ANSWERS,
  DURATIONS,
  EXPERIENCE,
  FOCUS,
  formatHeightFtIn,
  GENDERS,
  GOALS,
  LB_PER_KG,
  type Location,
  LOCATION_EQUIPMENT,
  LOCATIONS,
  MAX_DAYS,
  MIN_DAYS,
  REFERRALS,
  defaultTrainingDays,
  saveAnswersLocally,
  toBackendAnswers,
  typedUsername,
  type Weekday,
  WEEKDAYS,
  WORKOUT_STYLES,
} from '../../onboarding/answers';
import { HEALTH_SOURCE, requestHealthProfile, type HealthProfile } from '../../onboarding/health';
import { HEALTH_ENABLED } from '../../onboarding/healthFlag';
import { enableWorkoutPreviews } from '../../onboarding/notifications';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { EquipmentList } from './EquipmentTile';
import { AccountScreen, type AuthMethod, EmailScreen, ProgramScreen } from './FinishScreens';
import { AdaptsScreen, ScienceScreen } from './IntroScreens';
import {
  BackButton,
  GlassInput,
  MAX_FONT_SCALE,
  OptionCard,
  PrimaryButton,
  SegmentedProgress,
  StepTitle,
  TextButton,
  UnitToggle,
} from './parts';
import { PreparingScreen } from './PreparingScreen';
import { RulerPicker } from './RulerPicker';
import { StartScreen } from './StartScreen';
import { UsernameField, useUsernameCheck } from './UsernameField';

// The answers Apple Health can fill in, for the "Filled in from" notes.
type HealthField = keyof HealthProfile;
const HEALTH_FIELDS: HealthField[] = ['gender', 'birthday', 'weightKg', 'heightCm'];

// The questions, in order. The last stretch gets the "almost done" bar.
const ALL_QUESTIONS = [
  'goal',
  'experience',
  'style',
  'health',
  'name',
  'gender',
  'birthday',
  'weight',
  'height',
  'location',
  'schedule',
  'cardio',
  'focus',
  'duration',
  'equipment',
  'notifications',
  'referral',
] as const;
type Question = (typeof ALL_QUESTIONS)[number];
// The Health step stays out of the flow until the full integration ships (see healthFlag).
const QUESTIONS: readonly Question[] = HEALTH_ENABLED
  ? ALL_QUESTIONS
  : ALL_QUESTIONS.filter((question) => question !== 'health');
// Two intro slides (no question) play between Start and the first question.
type Step =
  | 'start'
  | 'adapts'
  | 'science'
  | 'login'
  | 'email'
  | Question
  | 'preparing'
  | 'program'
  | 'account';

const U_ICON = require('../../../assets/brand/sevel-s-white.png');

const ALMOST_DONE_FROM = QUESTIONS.indexOf('schedule');
const ALMOST_DONE_TOTAL = QUESTIONS.length - ALMOST_DONE_FROM;

// The setup Create a Routine should start on, from where the user trains.
const LOCATION_SETUP: Record<Location, SetupId> = {
  commercialGym: 'commercial',
  smallGym: 'commercial',
  homeGym: 'home',
  bodyweightOnly: 'bodyweight',
};

function isoDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseIso(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function ageFrom(iso: string) {
  const birth = parseIso(iso);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (
    now.getMonth() < birth.getMonth() ||
    (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())
  ) {
    age -= 1;
  }
  return age;
}

function wasCancelled(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ERR_REQUEST_CANCELED' || error.code === 'auth/popup-closed-by-user')
  );
}

/**
 * The whole start flow on the live workout's blue: the questions, the suggested program, and
 * creating the account, which saves the answers to the backend. From there the app's routing
 * takes over (paywall, then the app).
 *
 * `?preview=1` (Settings → Replay onboarding) walks through it without saving anything.
 */
export function OnboardingFlow() {
  const insets = useSafeAreaInsets();
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  const previewing = preview === '1';
  const { user, profile, profileLoading, emailConfirmationRequired } = useAuth();
  const onboarded = profile?.onboarding?.status === 'complete';

  const [step, setStep] = useState<Step>('start');
  const [answers, setAnswers] = useState<Answers>(DEFAULT_ANSWERS);
  const [fromHealth, setFromHealth] = useState<Set<HealthField>>(new Set());
  // Which way the last move went, so the next screen slides in from the matching side.
  const [direction, setDirection] = useState<1 | -1>(1);
  const history = useRef<Step[]>([]);

  const [authBusy, setAuthBusy] = useState<AuthMethod | 'saving' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Whether the email form creates an account or logs in.
  const [emailMode, setEmailMode] = useState<'join' | 'login'>('join');
  // Set after a log-in, until the account's profile has loaded.
  const [awaitingLogin, setAwaitingLogin] = useState(false);
  const confirmationMode = useRef<'join' | 'login'>('login');
  const lastConfirmationSent = useRef(0);
  const [appleAvailable, setAppleAvailable] = useState(false);
  // The username, looked up live while its step is showing.
  const username = useUsernameCheck(answers.username, step === 'name');
  // Set when saving found the username taken: the username step then saves straight away.
  const [fixingUsername, setFixingUsername] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync()
      .then(setAppleAvailable)
      .catch(() => setAppleAvailable(false));
  }, []);

  const go = (next: Step) => {
    history.current.push(step);
    setDirection(1);
    setAuthError(null);
    setNotice(null);
    setStep(next);
  };
  const back = () => {
    let previous = history.current.pop();
    // Once signed in, going back skips the sign-in screens.
    while (user && (previous === 'login' || previous === 'email')) previous = history.current.pop();
    if (!previous) return false;
    setDirection(-1);
    setAuthError(null);
    setNotice(null);
    setStep(previous);
    return true;
  };
  const nextQuestion = () => {
    const index = QUESTIONS.indexOf(step as Question);
    go(index >= 0 && index < QUESTIONS.length - 1 ? QUESTIONS[index + 1] : 'preparing');
  };
  const set = (patch: Partial<Answers>) => setAnswers((current) => ({ ...current, ...patch }));

  // Android's back button steps back through the flow instead of leaving it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      step === 'preparing' || authBusy !== null ? true : back(),
    );
    return () => sub.remove();
  });

  // Someone who logs in but never finished setting up answers the questions first. (Anyone
  // already set up is sent on by the redirect below.)
  if (awaitingLogin && user && !profileLoading && !onboarded) {
    setAwaitingLogin(false);
    setAuthBusy(null);
    setDirection(1);
    setStep('goal');
  }

  /** Sends the answers to the backend. Once it marks onboarding done, the redirect moves on. */
  const saveProgram = async () => {
    setAuthBusy('saving');
    setAuthError(null);
    try {
      const { functions } = getFirebaseServices();
      const handle = typedUsername(answers.username);
      const result = await httpsCallable<unknown, { initialized?: boolean }>(functions, 'completeOnboarding')({
        answers: toBackendAnswers(answers),
        // Claimed on the server; their display name starts out as it, capitals kept.
        ...(handle ? { handle } : {}),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      });
      if (result.data.initialized === false) return;
      if (answers.location) rememberSetup(LOCATION_SETUP[answers.location]);
      // New members choose each workout to post; existing installs keep what they had.
      await saveNewMemberPostMode().catch((error) =>
        console.warn('Could not save the posting setting', error),
      );
      await saveAnswersLocally(answers).catch((error) =>
        console.warn('Could not keep the onboarding answers on this device', error),
      );
    } catch (error) {
      setAuthBusy(null);
      // Someone claimed the username since it was checked: back to that step to pick another.
      if (error instanceof FirebaseError && error.code === 'functions/already-exists') {
        if (username.handle) username.markTaken(username.handle);
        setFixingUsername(true);
        go('name');
        return;
      }
      if (step === 'email') go('account');
      setAuthError(error instanceof Error ? readableMessage(error.message) : 'Your program couldn’t be saved. Try again.');
    }
  };
  /** After picking a new username (the first was taken while saving), save again. */
  const finishUsername = () => {
    setFixingUsername(false);
    go('account');
    void saveProgram();
  };

  /** Runs a sign-in, then saves the program (joining) or waits for the profile (logging in). */
  const authenticate = async (method: AuthMethod, mode: 'join' | 'login', run: () => Promise<unknown>) => {
    if (authBusy) return;
    setAuthBusy(method);
    setAuthError(null);
    setNotice(null);
    try {
      const result = await run();
      if (!result) {
        setAuthBusy(null);
        return;
      }
      const current = getFirebaseServices().auth.currentUser;
      if (needsEmailConfirmation(current) && current) {
        confirmationMode.current = mode;
        if (mode === 'join') {
          await sendAccountConfirmation(current);
          lastConfirmationSent.current = Date.now();
          setNotice('We sent you a confirmation link.');
        }
        setAuthBusy(null);
        return;
      }
    } catch (error) {
      if (!wasCancelled(error)) setAuthError(authErrorMessage(error));
      setAuthBusy(null);
      return;
    }
    if (mode === 'join') await saveProgram();
    else setAwaitingLogin(true);
  };

  const apple = (mode: 'join' | 'login') =>
    authenticate('apple', mode, async () => {
      const { credential } = await requestAppleCredential();
      return signInWithProvider(credential);
    });
  const google = (mode: 'join' | 'login') => authenticate('google', mode, () => signInWithGoogle());
  const openEmail = (mode: 'join' | 'login') => {
    setEmailMode(mode);
    go('email');
  };
  const submitEmail = (email: string, password: string) =>
    authenticate('email', emailMode, () =>
      emailMode === 'join' ? createEmailAccount(email, password) : signInWithEmail(email, password),
    );
  const resetPassword = async (email: string) => {
    setAuthError(null);
    setNotice(null);
    if (!email.trim()) {
      setAuthError('Enter your email first, then tap Forgot your password.');
      return;
    }
    try {
      await resetAccountPassword(email);
      setNotice('If an account uses that email, a reset link is on its way.');
    } catch (error) {
      setAuthError(authErrorMessage(error));
    }
  };

  const confirmEmail = async (resend: boolean) => {
    if (!user || authBusy) return;
    setAuthBusy('email');
    setAuthError(null);
    setNotice(null);
    try {
      if (resend) {
        if (Date.now() - lastConfirmationSent.current < 60_000) {
          setNotice('Wait a minute before requesting another link.');
          return;
        }
        await sendAccountConfirmation(user);
        lastConfirmationSent.current = Date.now();
        setNotice('We sent you a new confirmation link.');
        return;
      }
      if (!(await refreshEmailConfirmation(user))) {
        setNotice('Open the link in your email, then try again.');
        return;
      }
      if (confirmationMode.current === 'join') await saveProgram();
      else setAwaitingLogin(true);
    } catch (error) {
      setAuthError(authErrorMessage(error));
    } finally {
      setAuthBusy(null);
    }
  };

  // Set up already (just now, or logging back in): the app's routing takes it from here.
  if (onboarded && !emailConfirmationRequired && !previewing) return <Redirect href="/" />;

  const questionIndex = QUESTIONS.indexOf(step as Question);
  const almostDone = questionIndex >= ALMOST_DONE_FROM;
  const signedIn = !!user;

  let body: React.ReactNode;
  if (emailConfirmationRequired && user) {
    body = (
      <View style={[styles.question, { paddingTop: insets.top + 36, paddingHorizontal: 24 }]}>
        <StepTitle title="Confirm your email" subtitle={`Open the verification link sent to ${user.email ?? 'your email address'}.`} />
        {notice || authError ? <Text accessibilityRole="alert" style={{ color: '#FFFFFF' }}>{authError ?? notice}</Text> : null}
        <PrimaryButton label="I confirmed my email" disabled={authBusy !== null} onPress={() => void confirmEmail(false)} />
        <PrimaryButton label="Resend email" disabled={authBusy !== null} onPress={() => void confirmEmail(true)} />
        <PrimaryButton label="Sign out" disabled={authBusy !== null} onPress={() => void signOutAccount()} />
      </View>
    );
  } else switch (step) {
    case 'start':
      body = <StartScreen onStart={() => go('adapts')} onLogIn={() => go('login')} />;
      break;
    case 'adapts':
      body = <AdaptsScreen onBack={back} onNext={() => go('science')} />;
      break;
    case 'science':
      body = <ScienceScreen onBack={back} onNext={() => go('goal')} />;
      break;
    case 'login':
      body = (
        <AccountScreen
          mode="login"
          onBack={back}
          onSwitch={() => go('adapts')}
          onApple={() => apple('login')}
          onGoogle={() => google('login')}
          onEmail={() => openEmail('login')}
          busy={authBusy}
          error={authError}
          appleAvailable={appleAvailable}
          googleAvailable={googleConfigured}
        />
      );
      break;
    case 'email':
      body = (
        <EmailScreen
          mode={emailMode}
          onBack={back}
          onSubmit={submitEmail}
          onResetPassword={resetPassword}
          busy={authBusy !== null}
          error={authError}
          notice={notice}
        />
      );
      break;
    case 'preparing':
      body = <PreparingScreen onDone={() => go('program')} />;
      break;
    case 'program':
      body = (
        <ProgramScreen
          program={buildProgram(answers)}
          answers={answers}
          onContinue={() => (previewing ? router.replace('/workout') : go('account'))}
        />
      );
      break;
    case 'account':
      body = signedIn ? (
        // Signed in already (an earlier try didn't save): just save the program.
        <FinishSetup
          email={user.email}
          busy={authBusy === 'saving'}
          error={authError}
          onSave={() => void saveProgram()}
          onSwitchAccount={() => void signOutAccount()}
          onBack={back}
        />
      ) : (
        <AccountScreen
          mode="join"
          onBack={back}
          onSwitch={() => go('login')}
          onApple={() => apple('join')}
          onGoogle={() => google('join')}
          onEmail={() => openEmail('join')}
          busy={authBusy}
          error={authError}
          appleAvailable={appleAvailable}
          googleAvailable={googleConfigured}
        />
      );
      break;
    default:
      body = (
        <QuestionScreen
          step={step}
          answers={answers}
          fromHealth={fromHealth}
          set={set}
          next={step === 'name' && fixingUsername ? finishUsername : nextQuestion}
          username={username}
          fixingUsername={fixingUsername}
          onHealth={async () => {
            const healthProfile = await requestHealthProfile().catch(() => null);
            if (healthProfile) {
              set({
                healthConnected: true,
                ...(healthProfile.gender && { gender: healthProfile.gender }),
                ...(healthProfile.birthday && { birthday: healthProfile.birthday }),
                ...(healthProfile.weightKg && { weightKg: healthProfile.weightKg }),
                ...(healthProfile.heightCm && { heightCm: healthProfile.heightCm }),
              });
              setFromHealth(
                new Set(HEALTH_FIELDS.filter((field) => healthProfile[field] !== undefined)),
              );
            }
            nextQuestion();
          }}
          header={
            <View style={styles.header}>
              <BackButton onPress={back} />
              {almostDone ? (
                <View style={styles.almost}>
                  <Text style={styles.almostText} maxFontSizeMultiplier={1}>
                    Almost done
                  </Text>
                  <SegmentedProgress
                    total={ALMOST_DONE_TOTAL}
                    done={questionIndex - ALMOST_DONE_FROM + 1}
                  />
                </View>
              ) : null}
            </View>
          }
          insetsTop={insets.top}
          insetsBottom={insets.bottom}
        />
      );
  }

  return (
    <View style={styles.root}>
      {/* The program screen is white, and the wave washes into it, so no blue shows mid-fade. */}
      {step === 'program' ? (
        <View style={[StyleSheet.absoluteFill, styles.whiteBackdrop]} />
      ) : (
        <BrandFill style={StyleSheet.absoluteFill} />
      )}
      <StepTransition key={step} direction={direction}>
        {body}
      </StepTransition>
    </View>
  );
}

/** For someone already signed in whose program didn't save: save it, or switch accounts. */
function FinishSetup({
  email,
  busy,
  error,
  onSave,
  onSwitchAccount,
  onBack,
}: {
  email: string | null;
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onSwitchAccount: () => void;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.finish, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.header}>
        <BackButton onPress={onBack} />
      </View>
      <View style={styles.finishBody}>
        <StepTitle
          title="Save your program"
          subtitle={email ? `Signed in as ${email}.` : 'You’re signed in.'}
        />
        {error ? (
          <Text accessibilityRole="alert" style={styles.errorText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {error}
          </Text>
        ) : null}
      </View>
      <View style={styles.finishButtons}>
        <PrimaryButton label="Save my program" onPress={onSave} busy={busy} />
        <TextButton label="Use a different account" onPress={onSwitchAccount} />
      </View>
    </View>
  );
}

/** Each screen fades and slides in from the side it's coming from. */
function StepTransition({ direction, children }: { direction: 1 | -1; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(shown, {
      toValue: 1,
      duration: reduced ? 160 : 340,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [shown, reduced]);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: shown,
          transform: [
            {
              translateX: shown.interpolate({
                inputRange: [0, 1],
                outputRange: [reduced ? 0 : 28 * direction, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

type QuestionProps = {
  step: Question;
  answers: Answers;
  fromHealth: Set<HealthField>;
  set: (patch: Partial<Answers>) => void;
  next: () => void;
  username: ReturnType<typeof useUsernameCheck>;
  fixingUsername: boolean;
  onHealth: () => void;
  header: React.ReactNode;
  insetsTop: number;
  insetsBottom: number;
};

/** A question: the header, then its title and answers, with an optional footer button. */
function QuestionScreen(props: QuestionProps) {
  const { step, header, insetsTop, insetsBottom } = props;
  const { content, footer, scroll = true } = questionContent(props);
  return (
    <View style={[styles.question, { paddingTop: insetsTop + 10 }]}>
      {header}
      {scroll ? (
        <ScrollView
          key={step}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.questionBody, { paddingBottom: footer ? 20 : insetsBottom + 24 }]}
        >
          {content}
        </ScrollView>
      ) : (
        <View style={[styles.questionBody, styles.questionFixed]}>{content}</View>
      )}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insetsBottom + 16 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

function questionContent({
  step,
  answers,
  fromHealth,
  set,
  next,
  username,
  fixingUsername,
  onHealth,
}: QuestionProps): { content: React.ReactNode; footer?: React.ReactNode; scroll?: boolean } {
  switch (step) {
    case 'goal':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.goal} />,
        content: (
          <>
            <StepTitle title="What’s your fitness goal?" subtitle="We’ll build your program around it." />
            <Options>
              {GOALS.map((goal) => (
                <OptionCard
                  key={goal.id}
                  title={goal.title}
                  detail={goal.detail}
                  selected={answers.goal === goal.id}
                  onPress={() => set({ goal: goal.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'experience':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.experience} />,
        content: (
          <>
            <StepTitle
              title="How much training experience do you have?"
              subtitle="So we start you at the right level."
            />
            <Options>
              {EXPERIENCE.map((level) => (
                <OptionCard
                  key={level.id}
                  title={level.title}
                  detail={level.detail}
                  selected={answers.experience === level.id}
                  onPress={() => set({ experience: level.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'style':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.workoutStyle} />,
        content: (
          <>
            <StepTitle
              title="How do you like to train?"
              subtitle="You can switch any time in Settings."
            />
            <Options>
              {WORKOUT_STYLES.map((style) => (
                <OptionCard
                  key={style.id}
                  title={style.title}
                  detail={style.detail}
                  selected={answers.workoutStyle === style.id}
                  onPress={() => set({ workoutStyle: style.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'name':
      return {
        scroll: false,
        footer: (
          <PrimaryButton
            label={fixingUsername ? 'Save my program' : 'Next'}
            onPress={next}
            disabled={!username.usable}
          />
        ),
        content: (
          <>
            <StepTitle
              title="Pick a username"
              subtitle={
                fixingUsername
                  ? 'Someone just took that one. Pick another to finish.'
                  : 'Friends find you by it, and it’s your name on Sevel. You can change both later.'
              }
            />
            <View style={styles.nameField}>
              <UsernameField
                value={answers.username}
                onChangeText={(text) => set({ username: text })}
                handle={username.handle}
                status={username.status}
                onSubmitEditing={() => username.usable && next()}
              />
            </View>
          </>
        ),
      };
    case 'health':
      return {
        scroll: false,
        content: (
          <View style={styles.health}>
            <HealthAppIcon />
            <StepTitle
              title={`Connect ${HEALTH_SOURCE}`}
              subtitle={`Sevel can read your sex, birthday, height, weight and sleep from ${HEALTH_SOURCE} to set things up faster and adjust your targets.`}
            />
          </View>
        ),
        footer: (
          <PrimaryButton label="Continue" onPress={onHealth} />
        ),
      };
    case 'gender':
      return {
        footer: (
          <PrimaryButton
            label="Next"
            onPress={next}
            disabled={
              !answers.gender ||
              (answers.gender === 'selfDescribed' && !answers.genderSelfDescription.trim())
            }
          />
        ),
        content: (
          <>
            <StepTitle
              title="What’s your gender?"
              subtitle={
                fromHealth.has('gender')
                  ? `Filled in from ${HEALTH_SOURCE}. Change it if it’s not right.`
                  : 'It helps us estimate starting weights.'
              }
            />
            <Options>
              {GENDERS.map((gender) => (
                <OptionCard
                  key={gender.id}
                  title={gender.title}
                  compact
                  selected={answers.gender === gender.id}
                  onPress={() => set({ gender: gender.id })}
                />
              ))}
            </Options>
            {answers.gender === 'selfDescribed' ? (
              <View style={styles.describe}>
                <GlassInput
                  label="How do you describe yourself?"
                  value={answers.genderSelfDescription}
                  onChangeText={(genderSelfDescription) => set({ genderSelfDescription })}
                  autoCapitalize="sentences"
                  maxLength={80}
                  autoFocus
                />
              </View>
            ) : null}
          </>
        ),
      };
    case 'birthday':
      return {
        scroll: false,
        content: <BirthdayPicker answers={answers} set={set} fromHealth={fromHealth.has('birthday')} />,
        footer: (
          <PrimaryButton
            label="Next"
            onPress={() => {
              if (!answers.birthday) set({ birthday: defaultBirthday() });
              next();
            }}
          />
        ),
      };
    case 'weight':
      return {
        scroll: false,
        content: <WeightPicker answers={answers} set={set} fromHealth={fromHealth.has('weightKg')} />,
        footer: <PrimaryButton label="Next" onPress={next} />,
      };
    case 'height':
      return {
        scroll: false,
        content: <HeightPicker answers={answers} set={set} fromHealth={fromHealth.has('heightCm')} />,
        footer: <PrimaryButton label="Next" onPress={next} />,
      };
    case 'location':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.location} />,
        content: (
          <>
            <StepTitle title="Where do you usually work out?" />
            <Options>
              {LOCATIONS.map((location) => (
                <OptionCard
                  key={location.id}
                  title={location.title}
                  detail={location.detail}
                  selected={answers.location === location.id}
                  // A new place resets any equipment picked for the old one.
                  onPress={() => set({ location: location.id, equipment: null })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'schedule':
      return {
        content: <SchedulePicker answers={answers} set={set} />,
        footer: <PrimaryButton label="Next" onPress={next} />,
      };
    case 'cardio':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.cardio} />,
        content: (
          <>
            <StepTitle title="Add cardio to your workouts?" />
            <Options>
              {CARDIO.map((option) => (
                <OptionCard
                  key={option.id}
                  title={option.title}
                  detail={option.detail}
                  selected={answers.cardio === option.id}
                  onPress={() => set({ cardio: option.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'focus':
      return {
        content: (
          <>
            <StepTitle
              title="Which muscles do you want to focus on?"
              subtitle="Pick a balanced program, or as many groups as you like."
            />
            <Options>
              <OptionCard
                title="Balanced program"
                detail="Even work for your whole body"
                selected={answers.focus.length === 0}
                onPress={() => set({ focus: [] })}
              />
              {FOCUS.map((group) => {
                const selected = answers.focus.includes(group.id);
                return (
                  <OptionCard
                    key={group.id}
                    title={group.title}
                    compact
                    multi
                    selected={selected}
                    onPress={() =>
                      set({
                        focus: selected
                          ? answers.focus.filter((id) => id !== group.id)
                          : [...answers.focus, group.id],
                      })
                    }
                  />
                );
              })}
            </Options>
          </>
        ),
        footer: <PrimaryButton label="Next" onPress={next} />,
      };
    case 'duration':
      return {
        footer: <PrimaryButton label="Next" onPress={next} disabled={!answers.minutes} />,
        content: (
          <>
            <StepTitle title="How long would you like your workouts to be?" />
            <Options>
              {DURATIONS.map((duration) => (
                <OptionCard
                  key={duration.id}
                  title={duration.title}
                  detail={duration.detail}
                  selected={answers.minutes === duration.id}
                  onPress={() => set({ minutes: duration.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'equipment':
      return {
        // The title stays put and only the list scrolls (see EquipmentPicker).
        scroll: false,
        content: <EquipmentPicker answers={answers} set={set} />,
        footer: (
          <>
            <PrimaryButton label="Next" onPress={next} />
            <TextButton
              label="Skip for now"
              onPress={() => {
                set({ equipment: null });
                next();
              }}
            />
          </>
        ),
      };
    case 'notifications':
      return {
        content: <NotificationPreview answers={answers} set={set} />,
        footer: (
          <PrimaryButton
            label="Continue"
            onPress={async () => {
              const { hour, minute } = answers.notifications;
              // Only on the days they just picked; Profile → This week → Schedule changes them.
              const enabled = await enableWorkoutPreviews(hour, minute, answers.trainingDays).catch(() => false);
              set({ notifications: { ...answers.notifications, enabled } });
              next();
            }}
          />
        ),
      };
    case 'referral':
      return {
        footer: (
          <>
            <PrimaryButton label="Next" onPress={next} disabled={!answers.referral} />
            <TextButton
              label="Skip"
              onPress={() => {
                set({ referral: undefined });
                next();
              }}
            />
          </>
        ),
        content: (
          <>
            <StepTitle title="How did you hear about Sevel?" />
            <Options>
              {REFERRALS.map((source) => (
                <OptionCard
                  key={source}
                  title={source}
                  compact
                  selected={answers.referral === source}
                  onPress={() => set({ referral: source })}
                />
              ))}
            </Options>
          </>
        ),
      };
  }
}

/**
 * Apple's Health app icon (the gradient heart on white) on iOS; a plain heart on Android,
 * where it's Health Connect.
 */
function HealthAppIcon() {
  if (Platform.OS === 'android') {
    return (
      <View style={styles.healthIcon}>
        <Svg width={46} height={46} viewBox="0 0 24 24">
          <Path
            fill="#FF2D55"
            d="M12 21.4C5.6 16.6 1.5 12.9 1.5 8.4 1.5 5.1 4 2.6 7.2 2.6c1.9 0 3.7.9 4.8 2.4 1.1-1.5 2.9-2.4 4.8-2.4 3.2 0 5.7 2.5 5.7 5.8 0 4.5-4.1 8.2-10.5 13z"
          />
        </Svg>
      </View>
    );
  }
  return (
    <View style={styles.healthIcon} accessible accessibilityLabel="Apple Health">
      <Svg width={86} height={86} viewBox="0 0 86 86">
        <Defs>
          <LinearGradient id="healthHeart" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FF6B8B" />
            <Stop offset="1" stopColor="#FF2D55" />
          </LinearGradient>
        </Defs>
        {/* The heart sits up in the top right corner, as on the Health app's icon. */}
        <Path
          fill="url(#healthHeart)"
          transform="translate(39 11) scale(1.55)"
          d="M12 21.4C5.6 16.6 1.5 12.9 1.5 8.4 1.5 5.1 4 2.6 7.2 2.6c1.9 0 3.7.9 4.8 2.4 1.1-1.5 2.9-2.4 4.8-2.4 3.2 0 5.7 2.5 5.7 5.8 0 4.5-4.1 8.2-10.5 13z"
        />
      </Svg>
    </View>
  );
}

function Options({ children }: { children: React.ReactNode }) {
  return <View style={styles.options}>{children}</View>;
}

// --- Birthday -------------------------------------------------------------------------------

function defaultBirthday() {
  return isoDate(new Date(new Date().getFullYear() - 25, 0, 1));
}

function BirthdayPicker({
  answers,
  set,
  fromHealth,
}: {
  answers: Answers;
  set: (patch: Partial<Answers>) => void;
  fromHealth: boolean;
}) {
  const today = new Date();
  const latest = new Date(today.getFullYear() - 13, today.getMonth(), today.getDate());
  const earliest = new Date(today.getFullYear() - 100, 0, 1);
  const value = parseIso(answers.birthday ?? defaultBirthday());
  const onPick = (date?: Date) => {
    if (date) set({ birthday: isoDate(date) });
  };

  return (
    <>
      <StepTitle
        title="When’s your birthday?"
        subtitle={
          fromHealth
            ? `Filled in from ${HEALTH_SOURCE}. Change it if it’s not right.`
            : 'Recovery and progression change with age.'
        }
      />
      <View style={[styles.bigValueBlock, styles.bigValueStack]}>
        <Text style={[styles.bigValue, styles.dateValue]} maxFontSizeMultiplier={1} adjustsFontSizeToFit numberOfLines={1}>
          {value.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
        </Text>
        <Text style={styles.bigValueUnit} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {ageFrom(isoDate(value))} years old
        </Text>
      </View>
      {Platform.OS === 'ios' ? (
        <DateTimePicker
          value={value}
          mode="date"
          display="spinner"
          textColor="#FFFFFF"
          themeVariant="dark"
          maximumDate={latest}
          minimumDate={earliest}
          onValueChange={(_, date) => onPick(date)}
          style={styles.spinner}
        />
      ) : (
        <PrimaryButton
          label={answers.birthday ? 'Change date' : 'Choose date'}
          onPress={() =>
            DateTimePickerAndroid.open({
              value,
              mode: 'date',
              maximumDate: latest,
              minimumDate: earliest,
              onValueChange: (_, date) => onPick(date),
            })
          }
          style={styles.androidPick}
        />
      )}
    </>
  );
}

// --- Weight and height ----------------------------------------------------------------------

const FROM_HEALTH = `Filled in from ${HEALTH_SOURCE}. Change it if it’s not right.`;

function WeightPicker({
  answers,
  set,
  fromHealth,
}: {
  answers: Answers;
  set: (patch: Partial<Answers>) => void;
  fromHealth: boolean;
}) {
  const lb = answers.weightUnit === 'lb';
  const shown = lb ? Math.round(answers.weightKg * LB_PER_KG) : Math.round(answers.weightKg * 2) / 2;
  return (
    <>
      <StepTitle title="What’s your weight?" subtitle={fromHealth ? FROM_HEALTH : 'Slide the scale to set it.'} />
      <UnitToggle
        options={[
          { id: 'lb', label: 'lbs' },
          { id: 'kg', label: 'kg' },
        ]}
        value={answers.weightUnit}
        onChange={(weightUnit) => set({ weightUnit })}
      />
      <View style={styles.bigValueBlock}>
        <Text style={styles.bigValue} maxFontSizeMultiplier={1}>
          {Number.isInteger(shown) ? shown : shown.toFixed(1)}
        </Text>
        <Text style={styles.bigValueUnit} maxFontSizeMultiplier={1}>
          {lb ? 'lbs' : 'kg'}
        </Text>
      </View>
      <RulerPicker
        key={answers.weightUnit}
        kind={lb ? 'lb' : 'kg'}
        min={lb ? 66 : 30}
        max={lb ? 440 : 200}
        step={lb ? 1 : 0.5}
        majorEvery={10}
        value={shown}
        onChange={(value) => set({ weightKg: lb ? value / LB_PER_KG : value })}
        accessibilityLabel="Weight"
        format={(value) => `${value} ${lb ? 'pounds' : 'kilograms'}`}
      />
    </>
  );
}

function HeightPicker({
  answers,
  set,
  fromHealth,
}: {
  answers: Answers;
  set: (patch: Partial<Answers>) => void;
  fromHealth: boolean;
}) {
  const cm = answers.heightUnit === 'cm';
  const inches = Math.round(answers.heightCm / CM_PER_IN);
  const shown = cm ? Math.round(answers.heightCm) : inches;
  return (
    <>
      <StepTitle title="How tall are you?" subtitle={fromHealth ? FROM_HEALTH : 'Slide the scale to set it.'} />
      <UnitToggle
        options={[
          { id: 'ftin', label: 'ft / in' },
          { id: 'cm', label: 'cm' },
        ]}
        value={answers.heightUnit}
        onChange={(heightUnit) => set({ heightUnit })}
      />
      <View style={styles.bigValueBlock}>
        <Text style={styles.bigValue} maxFontSizeMultiplier={1}>
          {cm ? shown : formatHeightFtIn(shown)}
        </Text>
        {cm ? (
          <Text style={styles.bigValueUnit} maxFontSizeMultiplier={1}>
            cm
          </Text>
        ) : null}
      </View>
      <RulerPicker
        key={answers.heightUnit}
        kind={cm ? 'cm' : 'in'}
        min={cm ? 120 : 48}
        max={cm ? 230 : 90}
        step={1}
        majorEvery={cm ? 10 : 12}
        value={shown}
        onChange={(value) => set({ heightCm: cm ? value : value * CM_PER_IN })}
        accessibilityLabel="Height"
        format={(value) => (cm ? `${value} centimetres` : formatHeightFtIn(value))}
      />
    </>
  );
}

// --- Schedule -------------------------------------------------------------------------------

function SchedulePicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const [hint, setHint] = useState<string | null>(null);
  const chosen = answers.trainingDays;
  const sessions = buildProgram(answers).days;

  const setCount = (count: number) => {
    setHint(null);
    set({ daysPerWeek: count, trainingDays: defaultTrainingDays(count) });
  };
  const toggleDay = (day: Weekday) => {
    const on = chosen.includes(day);
    if (on && chosen.length <= MIN_DAYS) {
      setHint('Keep at least one training day.');
      return;
    }
    if (!on && chosen.length >= MAX_DAYS) {
      setHint(`That’s all ${MAX_DAYS} days.`);
      return;
    }
    setHint(null);
    const trainingDays = on
      ? chosen.filter((item) => item !== day)
      : WEEKDAYS.filter((item) => item === day || chosen.includes(item));
    set({ trainingDays, daysPerWeek: trainingDays.length });
  };

  return (
    <>
      <StepTitle title="Set your workout schedule" subtitle="How many days a week can you train?" />
      <View style={styles.dayCounts} accessibilityRole="radiogroup">
        {Array.from({ length: MAX_DAYS - MIN_DAYS + 1 }, (_, i) => MIN_DAYS + i).map((count) => {
          const selected = answers.daysPerWeek === count;
          return (
            <HapticPressable
              key={count}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${count} days a week`}
              onPress={() => setCount(count)}
              style={({ pressed }) => [
                styles.dayCount,
                selected && styles.dayCountOn,
                pressed && !selected && styles.dayCountPressed,
              ]}
            >
              <Text style={[styles.dayCountText, selected && styles.dayCountTextOn]} maxFontSizeMultiplier={1}>
                {count}
              </Text>
            </HapticPressable>
          );
        })}
      </View>

      <Text style={styles.weekHeading} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Which days?
      </Text>
      <View style={styles.week}>
        {WEEKDAYS.map((day) => {
          const index = chosen.indexOf(day);
          const on = index >= 0;
          const session = on ? sessions[index]?.title : undefined;
          return (
            <HapticPressable
              key={day}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={on && session ? `${day}, ${session}` : `${day}, rest day`}
              onPress={() => toggleDay(day)}
              hitSlop={4}
              style={({ pressed }) => [styles.weekDay, pressed && styles.weekDayPressed]}
            >
              <View style={[styles.weekDot, on && styles.weekDotOn]}>
                {on && <CheckIcon color="#0045F5" size={13} />}
              </View>
              <Text style={[styles.weekLabel, on && styles.weekLabelOn]} maxFontSizeMultiplier={1}>
                {day}
              </Text>
            </HapticPressable>
          );
        })}
      </View>
      <Text style={styles.weekHint} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
        {hint ?? 'Tap a day to train or rest.'}
      </Text>
    </>
  );
}

// --- Equipment ------------------------------------------------------------------------------

function EquipmentPicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const place = answers.location ?? 'commercialGym';
  const selected = answers.equipment ?? LOCATION_EQUIPMENT[place];
  const toggle = (id: EquipmentId) =>
    set({
      equipment: selected.includes(id)
        ? selected.filter((item) => item !== id)
        : [...selected, id],
    });
  const placeName = LOCATIONS.find((item) => item.id === place)?.title.toLowerCase() ?? 'gym';
  return (
    <>
      <StepTitle
        title="Personalize your equipment"
        subtitle={`Optional. We picked what a ${placeName} usually has; tap anything to change it.`}
      />
      <ScrollView
        style={styles.kitScroll}
        contentContainerStyle={styles.kitList}
        showsVerticalScrollIndicator={false}
      >
        <EquipmentList selected={selected} onToggle={toggle} />
      </ScrollView>
    </>
  );
}

// --- Notifications --------------------------------------------------------------------------

function NotificationPreview({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const { hour, minute } = answers.notifications;
  const time = new Date();
  time.setHours(hour, minute, 0, 0);
  const program = buildProgram(answers);
  const firstDay = program.days[0];
  const setTime = (date?: Date) => {
    if (date) {
      set({ notifications: { ...answers.notifications, hour: date.getHours(), minute: date.getMinutes() } });
    }
  };
  return (
    <>
      <StepTitle
        title="Get workout previews"
        subtitle="A heads-up each training day with what’s on the plan."
      />
      <View style={styles.notification} accessible accessibilityLabel="Example notification">
        <View style={styles.notificationIcon}>
          <BrandFill style={StyleSheet.absoluteFill} />
          <Image source={U_ICON} style={styles.notificationGlyph} contentFit="contain" />
        </View>
        <View style={styles.notificationCopy}>
          <View style={styles.notificationTop}>
            <Text style={styles.notificationApp} maxFontSizeMultiplier={1}>
              SEVEL
            </Text>
            <Text style={styles.notificationWhen} maxFontSizeMultiplier={1}>
              now
            </Text>
          </View>
          <Text style={styles.notificationTitle} maxFontSizeMultiplier={1}>
            {firstDay.title} day is ready 💪
          </Text>
          <Text style={styles.notificationBody} numberOfLines={2} maxFontSizeMultiplier={1}>
            {firstDay.exercises.length} exercises · {program.minutes} min. First up:{' '}
            {firstDay.exercises[0]}.
          </Text>
        </View>
      </View>

      <Text style={styles.timeLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Send it at
      </Text>
      {Platform.OS === 'ios' ? (
        <DateTimePicker
          value={time}
          mode="time"
          display="spinner"
          textColor="#FFFFFF"
          themeVariant="dark"
          minuteInterval={5}
          onValueChange={(_, date) => setTime(date)}
          style={styles.timeSpinner}
        />
      ) : (
        <PrimaryButton
          label={time.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
          onPress={() =>
            DateTimePickerAndroid.open({ value: time, mode: 'time', onValueChange: (_, date) => setTime(date) })
          }
          style={styles.androidPick}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  describe: { marginTop: 18 },
  nameField: { marginTop: 10 },
  finish: { flex: 1, paddingHorizontal: 2 },
  finishBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 20 },
  finishButtons: { paddingHorizontal: 20, gap: 4 },
  errorText: {
    marginTop: 18,
    padding: 12,
    borderRadius: 16,
    overflow: 'hidden',
    fontFamily: fonts.semiBold,
    fontSize: 14.5,
    lineHeight: 20,
    color: '#FFFFFF',
    backgroundColor: 'rgba(255, 59, 92, 0.32)',
  },
  whiteBackdrop: { backgroundColor: '#FFFFFF' },
  question: { flex: 1 },
  header: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
  },
  almost: { flex: 1, gap: 6 },
  almostText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 1.2,
    color: 'rgba(255, 255, 255, 0.78)',
    textTransform: 'uppercase',
  },
  questionBody: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  questionFixed: { flex: 1 },
  footer: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    gap: 4,
  },
  options: { gap: 10 },

  health: { flex: 1, justifyContent: 'center' },
  healthIcon: {
    width: 86,
    height: 86,
    marginBottom: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 12px 30px rgba(0, 30, 120, 0.3)',
  },

  bigValueBlock: {
    marginTop: 22,
    marginBottom: 18,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 8,
  },
  bigValue: {
    paddingHorizontal: 12,
    fontFamily: fonts.display,
    fontSize: 72,
    lineHeight: 84,
    letterSpacing: -2,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  bigValueStack: { flexDirection: 'column', alignItems: 'center', gap: 2 },
  dateValue: { fontSize: 52, lineHeight: 62, letterSpacing: -1 },
  bigValueUnit: { fontFamily: fonts.semiBold, fontSize: 20, color: 'rgba(255, 255, 255, 0.78)' },
  spinner: { alignSelf: 'stretch', height: 200 },
  timeSpinner: { alignSelf: 'stretch', height: 170 },
  androidPick: { marginTop: 8 },

  dayCounts: { flexDirection: 'row', gap: 7 },
  dayCount: {
    flex: 1,
    aspectRatio: 0.8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  dayCountOn: { backgroundColor: '#FFFFFF', boxShadow: '0 10px 26px rgba(0, 30, 120, 0.28)' },
  dayCountPressed: { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  dayCountText: {
    paddingHorizontal: 4,
    fontFamily: fonts.display,
    fontSize: 26,
    color: '#FFFFFF',
  },
  dayCountTextOn: { color: '#0045F5' },
  weekHeading: {
    marginTop: 28,
    marginBottom: 12,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: 'rgba(255, 255, 255, 0.78)',
  },
  week: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  weekDay: { alignItems: 'center', gap: 8 },
  weekDayPressed: { transform: [{ scale: 0.92 }] },
  weekDot: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  weekDotOn: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF', boxShadow: '0 0 12px rgba(255,255,255,0.7)' },
  weekLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: 'rgba(255, 255, 255, 0.6)' },
  weekLabelOn: { color: '#FFFFFF' },
  weekHint: {
    marginTop: 12,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.78)',
  },

  // Runs to the screen's edges so rows scroll cleanly under the fixed title.
  kitScroll: { flex: 1, marginHorizontal: -20 },
  kitList: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 20 },
  chipPressed: { transform: [{ scale: 0.96 }] },
  chipText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },

  notification: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    boxShadow: '0 16px 40px rgba(0, 30, 120, 0.32)',
  },
  notificationIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 10,
  },
  notificationGlyph: { width: 26, height: 26 },
  notificationCopy: { flex: 1, gap: 2 },
  notificationTop: { flexDirection: 'row', justifyContent: 'space-between' },
  notificationApp: { fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 0.6, color: '#7C838E' },
  notificationWhen: { fontFamily: fonts.medium, fontSize: 12, color: '#9AA1AB' },
  notificationTitle: { fontFamily: fonts.semiBold, fontSize: 15.5, color: '#15181D' },
  notificationBody: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19, color: '#3C4350' },
  timeLabel: {
    marginTop: 26,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: 'rgba(255, 255, 255, 0.78)',
    textAlign: 'center',
  },
});
