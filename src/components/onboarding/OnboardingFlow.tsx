import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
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
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { type EquipmentId, EQUIPMENT, type SetupId } from '../../equipment';
import { rememberSetup } from '../../lastSetup';
import {
  type Answers,
  buildProgram,
  CARDIO,
  CM_PER_IN,
  DEFAULT_ANSWERS,
  DURATIONS,
  EXPERIENCE,
  finishOnboarding,
  FOCUS,
  formatHeightFtIn,
  GENDERS,
  GOALS,
  LB_PER_KG,
  type Location,
  LOCATION_EQUIPMENT,
  LOCATIONS,
  REFERRALS,
} from '../../onboarding/answers';
import { HEALTH_SOURCE, requestHealthProfile } from '../../onboarding/health';
import { enableWorkoutPreviews } from '../../onboarding/notifications';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { AccountScreen, PaywallScreen, ProgramScreen } from './FinishScreens';
import {
  BackButton,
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

// The questions, in order. The last stretch gets the "almost done" bar.
const QUESTIONS = [
  'goal',
  'experience',
  'health',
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
type Question = (typeof QUESTIONS)[number];
type Step = 'start' | 'login' | Question | 'preparing' | 'program' | 'account' | 'paywall';

const ALMOST_DONE_FROM = QUESTIONS.indexOf('schedule');
const ALMOST_DONE_TOTAL = QUESTIONS.length - ALMOST_DONE_FROM;
// A single-answer question moves on by itself, just after the pick shows.
const AUTO_ADVANCE_MS = 260;

// The setup Create a Routine should start on, from where the user trains.
const LOCATION_SETUP: Record<Location, SetupId> = {
  largeGym: 'commercial',
  smallGym: 'commercial',
  garageGym: 'home',
  home: 'minimal',
  none: 'bodyweight',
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

/** The whole start flow, from the logo to the paywall, on the live workout's blue. */
export function OnboardingFlow() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('start');
  const [answers, setAnswers] = useState<Answers>(DEFAULT_ANSWERS);
  const [fromHealth, setFromHealth] = useState<Set<'gender' | 'birthday'>>(new Set());
  // Which way the last move went, so the next screen slides in from the matching side.
  const [direction, setDirection] = useState<1 | -1>(1);
  const history = useRef<Step[]>([]);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const go = (next: Step) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    history.current.push(step);
    setDirection(1);
    setStep(next);
  };
  const back = () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    const previous = history.current.pop();
    if (!previous) return false;
    setDirection(-1);
    setStep(previous);
    return true;
  };
  const nextQuestion = () => {
    const index = QUESTIONS.indexOf(step as Question);
    go(index >= 0 && index < QUESTIONS.length - 1 ? QUESTIONS[index + 1] : 'preparing');
  };
  const set = (patch: Partial<Answers>) => setAnswers((current) => ({ ...current, ...patch }));
  /** Records a single-choice answer and moves on once the selection has shown. */
  const pick = (patch: Partial<Answers>) => {
    set(patch);
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = setTimeout(nextQuestion, AUTO_ADVANCE_MS);
  };

  // Android's back button steps back through the flow instead of leaving it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      step === 'preparing' ? true : back(),
    );
    return () => sub.remove();
  });
  useEffect(
    () => () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
    },
    [],
  );

  const complete = async () => {
    if (answers.location) rememberSetup(LOCATION_SETUP[answers.location]);
    await finishOnboarding(answers).catch((error) =>
      console.warn('Could not save onboarding answers', error),
    );
    router.replace('/workout');
  };
  const logIn = async () => {
    await finishOnboarding().catch((error) => console.warn('Could not save onboarding', error));
    router.replace('/workout');
  };

  const questionIndex = QUESTIONS.indexOf(step as Question);
  const almostDone = questionIndex >= ALMOST_DONE_FROM;

  let body: React.ReactNode;
  switch (step) {
    case 'start':
      body = <StartScreen onStart={() => go('goal')} onLogIn={() => go('login')} />;
      break;
    case 'login':
      body = (
        <AccountScreen
          mode="login"
          onBack={back}
          onAuthenticated={logIn}
          onSwitch={() => go('goal')}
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
          onContinue={() => go('account')}
        />
      );
      break;
    case 'account':
      body = (
        <AccountScreen
          mode="join"
          onBack={back}
          onAuthenticated={() => go('paywall')}
          onSwitch={() => go('login')}
        />
      );
      break;
    case 'paywall':
      body = <PaywallScreen onBack={back} onFinish={complete} />;
      break;
    default:
      body = (
        <QuestionScreen
          step={step}
          answers={answers}
          fromHealth={fromHealth}
          set={set}
          pick={pick}
          next={nextQuestion}
          onHealth={async () => {
            const profile = await requestHealthProfile().catch(() => null);
            if (profile) {
              set({
                healthConnected: true,
                ...(profile.gender && { gender: profile.gender }),
                ...(profile.birthday && { birthday: profile.birthday }),
                ...(profile.weightKg && { weightKg: profile.weightKg }),
                ...(profile.heightCm && { heightCm: profile.heightCm }),
              });
              const prefilled = new Set<'gender' | 'birthday'>();
              if (profile.gender) prefilled.add('gender');
              if (profile.birthday) prefilled.add('birthday');
              setFromHealth(prefilled);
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
  fromHealth: Set<'gender' | 'birthday'>;
  set: (patch: Partial<Answers>) => void;
  pick: (patch: Partial<Answers>) => void;
  next: () => void;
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
  pick,
  next,
  onHealth,
}: QuestionProps): { content: React.ReactNode; footer?: React.ReactNode; scroll?: boolean } {
  switch (step) {
    case 'goal':
      return {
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
                  onPress={() => pick({ goal: goal.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'experience':
      return {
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
                  onPress={() => pick({ experience: level.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'health':
      return {
        scroll: false,
        content: (
          <View style={styles.health}>
            <View style={styles.healthIcon}>
              <Svg width={46} height={46} viewBox="0 0 24 24">
                <Path
                  fill="#FF2D55"
                  d="M12 21s-7.5-4.6-9.5-9.1C1.1 8.6 3 5 6.6 5c2.1 0 3.6 1.2 4.4 2.6l1 1.6 1-1.6C13.8 6.2 15.3 5 17.4 5 21 5 22.9 8.6 21.5 11.9 19.5 16.4 12 21 12 21z"
                />
              </Svg>
            </View>
            <StepTitle
              title={`Connect ${HEALTH_SOURCE}`}
              subtitle={`Upward can read your sex, birthday, height and weight from ${HEALTH_SOURCE} to set things up faster, and save your workouts back to it.`}
            />
          </View>
        ),
        footer: (
          <>
            <PrimaryButton label={`Connect ${HEALTH_SOURCE}`} onPress={onHealth} />
            <TextButton label="Not now" onPress={next} />
          </>
        ),
      };
    case 'gender':
      return {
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
                  onPress={() => pick({ gender: gender.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'birthday':
      return {
        scroll: false,
        content: <BirthdayPicker answers={answers} set={set} fromHealth={fromHealth.has('birthday')} />,
        footer: (
          <PrimaryButton
            label="Continue"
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
        content: <WeightPicker answers={answers} set={set} />,
        footer: <PrimaryButton label="Continue" onPress={next} />,
      };
    case 'height':
      return {
        scroll: false,
        content: <HeightPicker answers={answers} set={set} />,
        footer: <PrimaryButton label="Continue" onPress={next} />,
      };
    case 'location':
      return {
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
                  onPress={() => pick({ location: location.id, equipment: null })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'schedule':
      return {
        content: <SchedulePicker answers={answers} set={set} />,
        footer: <PrimaryButton label="Continue" onPress={next} />,
      };
    case 'cardio':
      return {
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
                  onPress={() => pick({ cardio: option.id })}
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
        footer: <PrimaryButton label="Continue" onPress={next} />,
      };
    case 'duration':
      return {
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
                  onPress={() => pick({ minutes: duration.id })}
                />
              ))}
            </Options>
          </>
        ),
      };
    case 'equipment':
      return {
        content: <EquipmentPicker answers={answers} set={set} />,
        footer: (
          <>
            <PrimaryButton label="Continue" onPress={next} />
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
          <>
            <PrimaryButton
              label="Enable Notifications"
              onPress={async () => {
                const { hour, minute } = answers.notifications;
                const enabled = await enableWorkoutPreviews(hour, minute).catch(() => false);
                set({ notifications: { ...answers.notifications, enabled } });
                next();
              }}
            />
            <TextButton label="Not now" onPress={next} />
          </>
        ),
      };
    case 'referral':
      return {
        content: (
          <>
            <StepTitle title="How did you hear about Upward?" />
            <Options>
              {REFERRALS.map((source) => (
                <OptionCard
                  key={source}
                  title={source}
                  compact
                  selected={answers.referral === source}
                  onPress={() => pick({ referral: source })}
                />
              ))}
            </Options>
          </>
        ),
      };
  }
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

function WeightPicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const lb = answers.weightUnit === 'lb';
  const shown = lb ? Math.round(answers.weightKg * LB_PER_KG) : Math.round(answers.weightKg * 2) / 2;
  return (
    <>
      <StepTitle title="What’s your weight?" subtitle="Slide the scale to set it." />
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

function HeightPicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const cm = answers.heightUnit === 'cm';
  const inches = Math.round(answers.heightCm / CM_PER_IN);
  const shown = cm ? Math.round(answers.heightCm) : inches;
  return (
    <>
      <StepTitle title="How tall are you?" subtitle="Slide the scale to set it." />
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

const RECOMMENDED_DAYS = { beginner: 3, intermediate: 4, advanced: 5 } as const;

function SchedulePicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const recommended = RECOMMENDED_DAYS[answers.experience ?? 'beginner'];
  const days = buildProgram(answers).days.map((day) => day.day);
  const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <>
      <StepTitle title="Set your workout schedule" subtitle="How many days a week can you train?" />
      <View style={styles.dayCounts} accessibilityRole="radiogroup">
        {[2, 3, 4, 5, 6].map((count) => {
          const selected = answers.daysPerWeek === count;
          return (
            <HapticPressable
              key={count}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${count} days a week${count === recommended ? ', recommended' : ''}`}
              onPress={() => set({ daysPerWeek: count })}
              style={({ pressed }) => [
                styles.dayCount,
                selected && styles.dayCountOn,
                pressed && !selected && styles.dayCountPressed,
              ]}
            >
              <Text style={[styles.dayCountText, selected && styles.dayCountTextOn]} maxFontSizeMultiplier={1}>
                {count}
              </Text>
              {count === recommended && (
                <View style={[styles.recommendDot, selected && styles.recommendDotOn]} />
              )}
            </HapticPressable>
          );
        })}
      </View>
      <Text style={styles.recommendText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        <Text style={styles.recommendBullet}>● </Text>
        {recommended} days is a great place to start for your experience.
      </Text>
      <View style={styles.week}>
        {week.map((day) => {
          const on = days.includes(day);
          return (
            <View key={day} style={styles.weekDay}>
              <View style={[styles.weekDot, on && styles.weekDotOn]} />
              <Text style={[styles.weekLabel, on && styles.weekLabelOn]} maxFontSizeMultiplier={1}>
                {day}
              </Text>
            </View>
          );
        })}
      </View>
    </>
  );
}

// --- Equipment ------------------------------------------------------------------------------

function EquipmentPicker({ answers, set }: { answers: Answers; set: (patch: Partial<Answers>) => void }) {
  const place = answers.location ?? 'largeGym';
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
      <View style={styles.chips}>
        {EQUIPMENT.filter((item) => item.id !== 'strongman').map((item) => {
          const on = selected.includes(item.id);
          return (
            <HapticPressable
              key={item.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(item.id)}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.chipPressed]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {item.name}
              </Text>
            </HapticPressable>
          );
        })}
      </View>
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
          <Text style={styles.notificationIconText} maxFontSizeMultiplier={1}>
            U
          </Text>
        </View>
        <View style={styles.notificationCopy}>
          <View style={styles.notificationTop}>
            <Text style={styles.notificationApp} maxFontSizeMultiplier={1}>
              UPWARD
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
    borderRadius: 24,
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

  dayCounts: { flexDirection: 'row', gap: 10 },
  dayCount: {
    flex: 1,
    aspectRatio: 0.85,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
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
    fontSize: 32,
    color: '#FFFFFF',
  },
  dayCountTextOn: { color: '#0045F5' },
  recommendDot: {
    position: 'absolute',
    bottom: 10,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#3BE38B',
  },
  recommendDotOn: { backgroundColor: '#16C26B' },
  recommendBullet: { color: '#3BE38B' },
  recommendText: {
    marginTop: 14,
    fontFamily: fonts.medium,
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.85)',
  },
  week: {
    marginTop: 26,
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
  weekDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  weekDotOn: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF', boxShadow: '0 0 12px rgba(255,255,255,0.7)' },
  weekLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: 'rgba(255, 255, 255, 0.6)' },
  weekLabelOn: { color: '#FFFFFF' },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    height: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  chipOn: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF' },
  chipPressed: { transform: [{ scale: 0.96 }] },
  chipText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
  chipTextOn: { color: '#0045F5' },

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
  notificationIconText: { fontFamily: fonts.display, fontSize: 20, color: '#FFFFFF', paddingHorizontal: 2 },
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
