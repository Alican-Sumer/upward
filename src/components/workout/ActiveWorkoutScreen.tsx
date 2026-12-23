import { BlurTargetView, BlurView } from 'expo-blur';
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { CrossfadeBackdrop, ScreenBackdrop } from '../common/ScreenBackdrop';
import { BrandFill } from '../common/BrandFill';
import { CardioCard } from './CardioCard';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ExerciseDemo } from './ExerciseDemo';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import { CloseIcon, PlayIcon, PlusIcon } from '../common/icons';
import { EQUIPMENT } from '../../equipment';
import { EXERCISES, type LibraryExercise } from '../../exerciseLibrary';
import { stepForEquipment, type TrainingLocation } from '../../../shared/equipmentSteps';
import {
  beatTarget,
  evaluateIntraSessionBackOff,
  evaluateLayoffEasing,
  evaluateSleepReadiness,
  type ExperienceTier,
  type HistoricalSession,
  type IntraSessionBackOff,
  type LayoffAdjustment,
  parseRepRange,
  type ProgressionRecommendation,
  recommendNextSet,
  type TrainingGoal,
} from '../../../shared/progression';
import { loadRecentSleepHours } from '../../onboarding/health';
import type { PartyMember } from '../../myWorkoutsData';
import { ExercisePicker } from './ExercisePicker';
import { type Exercise, FREESTYLE, type Routine } from '../../routines';
import { saveRoutine } from '../../savedRoutines';
import { Stepper } from './Stepper';
import { ProgressionNudge, SuggestionChip, suggestionKindFor } from './ProgressionUI';
import { useAuth } from '../providers/AuthProvider';
import {
  endPresence,
  isSocialEnabled,
  loadShareSetting,
  shareLatestWorkout,
  startPresence,
} from '../../backend/social';
import { trainingPreferencesFrom } from '../../backend/trainingPlan';
import { textProblem } from '../../../shared/moderation';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { Cheer, type CheerMessage, Confetti, nextCheer, nextLevelUpCheer } from './WorkoutCelebration';
import { usePartyLiveActivity } from '../../liveActivities/usePartyLiveActivity';
import {
  useWorkoutLiveActivity,
  type WorkoutActivityHandlers,
} from '../../liveActivities/useWorkoutLiveActivity';
import { EFFORT_PROMPT_MS, formatSet, isSleepShieldHold } from '../../liveActivities/workoutState';
import {
  deleteSets,
  finishWorkout,
  historyIdOf,
  lastSetOf,
  logSet,
  loadPreference,
  LOCAL_USER_ID,
  recentWorkingSetsOf,
  savePreference,
  startWorkout,
  type LoggedSet,
  updateSetRir,
} from '../../workoutHistory';
import {
  adjustRest,
  extendRestTo,
  formatRest,
  isRestOver,
  REST_DONE_SHOWN_MS,
  REST_STEP_SECONDS,
  REST_TIMER_PREFERENCE,
  restAccessibilityLabel,
  restEndsAt,
  restProgress,
  restRemainingMs,
  restScaleStartsAt,
  restSecondsFor,
  type RestState,
  restTotalSeconds,
  startRest,
} from '../../restTimer';

const MAX_FONT_SCALE = 1.15;
// A rough planning figure per remaining set, including rest.
const MINUTES_PER_SET = 2.5;
// The card's set track: the gap between bars, and how many freestyle sets fit on a row.
const SET_GAP = 6;
const FREESTYLE_SETS_PER_ROW = 5;
// A freestyle workout can use anything, so Add Exercise offers the whole library.
const ALL_EQUIPMENT = new Set(EQUIPMENT.map((item) => item.id));

// An empty Olympic bar, for loaded lifts the user has never logged.
const DEFAULT_WEIGHT = 20;
// Moves that are usually done with just bodyweight start at zero ("BW").
const BODYWEIGHT_MOVE = /pull-?ups?|push-?ups?|chin-?ups?|\bdips?\b|plank|leg raise|inverted row|bodyweight/i;
const EXERCISES_BY_ID = new Map(EXERCISES.map((item) => [item.id, item]));
const EXERCISES_BY_NAME = new Map(EXERCISES.map((item) => [item.name.toLowerCase(), item]));
const RIR_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Max' },
  { value: 1, label: 'Tough' },
  { value: 2, label: 'Sweet' },
  { value: 3, label: 'Smooth' },
];
const RIR_LABEL_BY_VALUE = new Map(RIR_OPTIONS.map((option) => [option.value, option.label]));

type SetEntry = {
  weight: number;
  reps: number;
  /** The saved row, so the set can be deleted if its exercise is removed. */
  id?: Promise<number | undefined>;
};

function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

function formatNumber(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function target(exercise: Exercise) {
  return /\d$/.test(exercise.reps) ? `${exercise.reps} reps` : exercise.reps;
}

/** Timed holds like "45 s" count seconds instead of reps. */
function isTimed(exercise: Exercise) {
  return /\ds$/.test(exercise.reps.replace(/\s/g, ''));
}

/** The number to start the reps stepper at: the low end of the target ("6–8" → 6). */
function targetReps(exercise: Exercise) {
  const match = exercise.reps.match(/\d+/);
  return match ? Number(match[0]) : 10;
}

function startingWeight(exercise: Exercise, category: Routine['category'], unit: 'kg' | 'lb') {
  if (category === 'bodyweight') return 0;
  return BODYWEIGHT_MOVE.test(exercise.name) && !/weighted/i.test(exercise.name)
    ? 0
    : unit === 'lb' ? 45 : DEFAULT_WEIGHT;
}

function formatWeight(weight: number, unit: 'kg' | 'lb') {
  if (weight === 0) return 'BW';
  return `${Number.isInteger(weight) ? weight : weight.toFixed(1)} ${unit}`;
}

/** The rep count the user did most often, as a saved routine's target. */
function typicalReps(sets: SetEntry[]) {
  const counts = new Map<number, number>();
  for (const { reps } of sets) counts.set(reps, (counts.get(reps) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

function defaultRoutineName(startedAt: number) {
  const day = new Date(startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `Freestyle · ${day}`;
}

type Props = {
  routine: Routine;
  /**
   * Called once the workout is over, with its My Workouts id once it's saved. Without an id
   * (it couldn't be saved) the screen has already faded itself out.
   */
  onFinish: (historyId?: string) => void;
  /** The friends in a Party Queue workout, saved with it as `{ uid, name }` pairs. */
  partyWith?: PartyMember[];
  /** Shown under the stats in a Party Queue workout: how the rest of the party is doing. */
  party?: ReactNode;
  /** Confetti colors, e.g. pink for a party workout. */
  confettiPalette?: readonly string[];
  /** Called as sets are logged, e.g. to show the party how far along this workout is. */
  onProgress?: (setsDone: number) => void;
  /** The Party Queue party this workout is part of, for its Live Activity. */
  partyId?: string;
};

/** The live workout: a running clock up top, then the exercise and set you're on. */
export function ActiveWorkoutScreen({
  routine,
  onFinish,
  partyWith,
  party,
  confettiPalette,
  onProgress,
  partyId,
}: Props) {
  const { user, profile } = useAuth();
  const [userId] = useState(user?.uid ?? LOCAL_USER_ID);
  const [weightUnit] = useState<'kg' | 'lb'>(profile?.weightUnit === 'lb' ? 'lb' : 'kg');
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // Freestyle has no plan: exercises are added as the user goes, each with as many sets as they like.
  const freestyle = routine.id === FREESTYLE.id;

  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  const [exercises, setExercises] = useState<Exercise[]>(routine.exercises);
  const [exerciseIndex, setExerciseIndex] = useState(0);
  const [setIndex, setSetIndex] = useState(0);
  // Every set finished this session, grouped by exercise (same order as `exercises`).
  const [sessionLog, setSessionLog] = useState<SetEntry[][]>([]);
  const [setStartedAt, setSetStartedAt] = useState(startedAt);
  const [lastSetMs, setLastSetMs] = useState<number | null>(null);

  // What the user actually lifted on the set they're about to complete.
  const [weight, setWeight] = useState(() =>
    exercises[0] ? startingWeight(exercises[0], routine.category, weightUnit) : 0,
  );
  const [reps, setReps] = useState(() => (exercises[0] ? targetReps(exercises[0]) : 10));
  // Optional effort rating ("reps left in the tank"), collapsed behind a toggle to keep logging calm.
  const [rir, setRir] = useState<number | null>(null);
  const [rirOpen, setRirOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  // The most recent time this exercise was done, from the saved history.
  const [lastTime, setLastTime] = useState<SetEntry | null>(null);
  // Recent prior sessions for the current exercise, powering Dynamic Double Progression per set.
  const [recentSessions, setRecentSessions] = useState<HistoricalSession[]>([]);
  const [backOff, setBackOff] = useState<IntraSessionBackOff | null>(null);
  const [layoffNote, setLayoffNote] = useState<LayoffAdjustment | null>(null);
  // Passive sleep "Bad Day" shield: read once per workout (null without Apple Health sleep
  // access). Compound lifts hold their weight after short nights instead of climbing.
  // Capped at 1.5s: the first set's prefill waits for it, and a slow read means no shield.
  const [sleepCheck] = useState(() =>
    Promise.race([
      loadRecentSleepHours().then(evaluateSleepReadiness),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]).catch(() => null),
  );
  const [lowReadiness, setLowReadiness] = useState(false);
  const [resolvedWorkoutId, setResolvedWorkoutId] = useState<number | undefined>(undefined);
  // The Live Activity's effort check-in for the set just logged (its saved id), and the sets
  // that beat their engine target, for the "WORKOUT SAVED" summary.
  const [effortAsk, setEffortAsk] = useState<{ id?: Promise<number | undefined>; at: number } | null>(null);
  const targetsBeaten = useRef(0);

  useEffect(() => {
    let active = true;
    void sleepCheck.then((status) => {
      if (active) setLowReadiness(status?.lowReadiness === true);
    });
    return () => {
      active = false;
    };
  }, [sleepCheck]);

  // User profile hints for automatic progression mode & equipment step selection.
  // Read once: the onboarding answers live under the account's trainingPreferences.
  const [preferences] = useState(() => trainingPreferencesFrom(profile));
  const tier: ExperienceTier = preferences.experienceLevel;
  const goal: TrainingGoal = preferences.goal;
  const location: TrainingLocation = preferences.trainingLocation;

  // The workout row is created up front so each set can be saved the moment it's done.
  const workoutId = useRef<Promise<number> | null>(null);
  // The party is fixed for the whole workout, so only its first value is saved.
  const [partyNames] = useState(partyWith);
  useEffect(() => {
    workoutId.current ??= startWorkout(routine, startedAt, userId, partyNames);
    workoutId.current
      .then((id) => setResolvedWorkoutId(id))
      .catch((error) => console.warn('Could not save the workout', error));
  }, [routine, startedAt, userId, partyNames]);

  // Followers see "training now" for as long as this screen is open, unless sharing is off.
  const presenceName = profile?.displayName || user?.displayName || '';
  useEffect(() => {
    if (userId === LOCAL_USER_ID || !presenceName) return;
    let active = true;
    const shown = Promise.all([loadShareSetting(), isSocialEnabled(userId)])
      .then(async ([setting, social]) => {
        if (!active || setting === 'off' || !social) return false;
        await startPresence(userId, presenceName, routine.session || routine.name);
        return true;
      })
      .catch((error) => {
        console.warn('Could not show training now', error);
        return false;
      });
    return () => {
      active = false;
      // Waits for the start, so a late write can't leave the user "training" after they leave.
      void shown.then((started) => {
        if (started) {
          endPresence(userId).catch((error) => console.warn('Could not clear training now', error));
        }
      });
    };
  }, [userId, presenceName, routine.session, routine.name]);
  // Saving the end time, so the workout's page opens with its final duration.
  const endSaved = useRef<Promise<unknown>>(Promise.resolve());

  const current = exercises[exerciseIndex];
  const logged = sessionLog[exerciseIndex] ?? [];
  const setsDone = sessionLog.reduce((sum, sets) => sum + (sets?.length ?? 0), 0);
  const progress = useRef(onProgress);
  useEffect(() => {
    progress.current = onProgress;
  });
  useEffect(() => {
    if (setsDone > 0) progress.current?.(setsDone);
  }, [setsDone]);
  const totalSets = exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
  const allDone = !freestyle && exercises.length > 0 && !current;
  const isLastSet =
    !freestyle &&
    current !== undefined &&
    exerciseIndex === exercises.length - 1 &&
    setIndex === current.sets - 1;

  // Cardio from Settings: a timer before the first lift, or once the last one is done.
  const cardio =
    preferences.cardioPlacement === 'none'
      ? null
      : { placement: preferences.cardioPlacement, minutes: preferences.cardioMinutes };
  const [cardioDone, setCardioDone] = useState(false);
  const cardioShown =
    cardio !== null &&
    !cardioDone &&
    (cardio.placement === 'start'
      ? setsDone === 0
      : allDone || (freestyle && !current && setsDone > 0));

  const currentLibrary = current
    ? (current.id ? EXERCISES_BY_ID.get(current.id) : undefined) ??
      EXERCISES_BY_NAME.get(current.name.toLowerCase())
    : undefined;
  const currentEquipment = currentLibrary?.equipment;
  const weightStep = Math.max(
    weightUnit === 'lb' ? 2.5 : 1,
    stepForEquipment(currentEquipment, weightUnit, undefined, location) || (weightUnit === 'lb' ? 5 : 2.5),
  );
  const recommendation: ProgressionRecommendation | null =
    current && !isTimed(current)
      ? recommendNextSet({
          exerciseName: current.name,
          equipment: currentEquipment,
          repRange: parseRepRange(current.reps),
          setNumber: setIndex + 1,
          sessions: recentSessions,
          tier,
          goal,
          unit: weightUnit,
          location,
          defaultWeight: startingWeight(current, routine.category, weightUnit),
          lowReadiness,
        })
      : null;

  // Each new exercise loads its recent working history so Dynamic Double Progression can tailor each set.
  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    Promise.all([
      lastSetOf(current.name, userId),
      recentWorkingSetsOf(current.name, userId, 6, resolvedWorkoutId),
      // Waits for the sleep check, so the first set's prefill already respects it.
      sleepCheck,
    ])
      .then(([previous, sessions, sleep]) => {
        if (cancelled) return;
        setWhyOpen(false);
        setBackOff(null);
        setLayoffNote(null);
        setRir(null);
        const lastWeight = previous
          ? Math.round(previous.weight * (previous.weight_unit === weightUnit ? 1 : weightUnit === 'kg' ? 0.45359237 : 2.20462262) * 10) / 10
          : null;
        setLastTime(previous && lastWeight !== null ? { weight: lastWeight, reps: previous.reps } : null);
        setRecentSessions(sessions);
        if (!isTimed(current) && sessions.length > 0) {
          const equipment = (current.id ? EXERCISES_BY_ID.get(current.id) : undefined)?.equipment ??
            EXERCISES_BY_NAME.get(current.name.toLowerCase())?.equipment;
          const rec = recommendNextSet({
            exerciseName: current.name,
            equipment,
            repRange: parseRepRange(current.reps),
            setNumber: 1,
            sessions,
            tier,
            goal,
            unit: weightUnit,
            location,
            defaultWeight: startingWeight(current, routine.category, weightUnit),
            lowReadiness: sleep?.lowReadiness === true,
          });
          // Return-from-layoff easing: gently lighten after >14 days away from this lift.
          const layoff = evaluateLayoffEasing({
            lastCompletedAt: previous?.completed_at ?? null,
            nowMs: Date.now(),
            weight: rec.weight,
            equipment,
            unit: weightUnit,
            location,
          });
          setLayoffNote(layoff);
          setWeight(layoff ? layoff.adjustedWeight : rec.weight);
          setReps(rec.reps);
        } else {
          setWeight(lastWeight ?? startingWeight(current, routine.category, weightUnit));
          if (freestyle && previous) setReps(previous.reps);
        }
      })
      .catch((error) => console.warn('Could not read workout history', error));
    return () => {
      cancelled = true;
    };
  }, [current, routine.category, freestyle, userId, weightUnit, resolvedWorkoutId, tier, goal, location, sleepCheck]);

  // Freestyle's set bars are sized so five fill a row, like a typical planned exercise.
  const [trackWidth, setTrackWidth] = useState(0);
  const freestyleSetWidth = Math.max(
    0,
    (trackWidth - SET_GAP * (FREESTYLE_SETS_PER_ROW - 1)) / FREESTYLE_SETS_PER_ROW,
  );

  // A quick cheer after every set, and confetti once the last planned set is done.
  const [cheer, setCheer] = useState<CheerMessage | null>(null);
  const [confetti, setConfetti] = useState(0);

  // Rest between sets: a countdown worked out from timestamps, so it stays right in the
  // background. Adjusting it remembers that exercise's rest for the rest of the session.
  const [rest, setRest] = useState<RestState | null>(null);
  const [restOn, setRestOn] = useState(true);
  const restOverrides = useRef(new Map<string, number>());
  useEffect(() => {
    let active = true;
    loadPreference(REST_TIMER_PREFERENCE)
      .then((value) => {
        if (active && value === 'off') setRestOn(false);
      })
      .catch((error) => console.warn('Could not read the rest timer setting', error));
    return () => {
      active = false;
    };
  }, []);
  const restOver = rest !== null && isRestOver(rest, now);
  // "Go!" stays up for a few seconds after the rest ends, then the panel goes.
  const restShown = rest !== null && now < restEndsAt(rest) + REST_DONE_SHOWN_MS;
  const restEndedAt = rest ? restEndsAt(rest) : 0;
  const [restPulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!restOver) return;
    // Only buzz for a rest that just ran out, not one that ended long ago in the background.
    if (Date.now() - restEndedAt < 5000) {
      successHaptic();
      AccessibilityInfo.announceForAccessibility('Rest over. Time for your next set.');
    }
    restPulse.setValue(0);
    Animated.sequence([
      Animated.timing(restPulse, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(restPulse, { toValue: 0, duration: 260, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(restPulse, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(restPulse, { toValue: 0, duration: 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]).start();
  }, [restOver, restEndedAt, restPulse]);
  const changeRest = (seconds: number) => {
    const at = Date.now();
    // From the latest rest, so quick taps in a row all count.
    setRest((current) => {
      if (!current || isRestOver(current, at)) return current;
      const next = adjustRest(current, seconds, at);
      // Remember the new length for this exercise, unless they just cut this rest short.
      if (!isRestOver(next, at)) restOverrides.current.set(current.exercise, restTotalSeconds(next));
      return next;
    });
    // Redraw the clock now rather than on the next tick.
    setNow(at);
  };
  const setRestTimer = (on: boolean) => {
    setRestOn(on);
    if (!on) setRest(null);
    savePreference(REST_TIMER_PREFERENCE, on ? 'on' : 'off').catch((error) =>
      console.warn('Could not save the rest timer setting', error),
    );
  };

  const completeSet = () => {
    if (!current) return;
    const hitLevelUp = recommendation !== null && beatTarget({ weight, reps }, recommendation);
    if (hitLevelUp) targetsBeaten.current += 1;
    if (isLastSet || hitLevelUp) {
      // Final set and milestone level-ups get confetti; regular sets get an upbeat cheer.
      if (isLastSet || recommendation?.action === 'increaseLoad') {
        setConfetti((burst) => burst + 1);
      }
      successHaptic();
    }
    if (!isLastSet) {
      setCheer((previous) => ({
        id: (previous?.id ?? 0) + 1,
        text: hitLevelUp
          ? nextLevelUpCheer(previous?.text ?? null)
          : nextCheer(previous?.text ?? null),
      }));
    }
    const finishedAt = Date.now();
    const set: LoggedSet = {
      exercise: current.name,
      setNumber: setIndex + 1,
      weight,
      reps,
      durationMs: finishedAt - setStartedAt,
      completedAt: finishedAt,
      exerciseId: current.id,
      exerciseOrder: exerciseIndex,
      measurementKind: isTimed(current) ? 'timed' : 'reps',
      weightUnit,
      rir,
    };
    const id = workoutId.current
      ?.then((workout) => logSet(workout, set, userId))
      .catch((error) => {
        console.warn('Could not save the set', error);
        return undefined;
      });

    const updatedExerciseLog = [...(sessionLog[exerciseIndex] ?? []), { weight, reps, id }];
    setSessionLog((log) => {
      const next = [...log];
      next[exerciseIndex] = updatedExerciseLog;
      return next;
    });
    setLastSetMs(finishedAt - setStartedAt);
    setSetStartedAt(finishedAt);
    // Live Activity effort check-in: a set logged without a rating, on a lift where RIR drives the target.
    setEffortAsk(
      rir === null && !isTimed(current) && recommendation?.mode === 'rirAutoregulated'
        ? { id, at: finishedAt }
        : null,
    );
    setRir(null);
    // Completing a set during rest ends it; a new one starts unless that was the last set.
    setRest(
      restOn && !isLastSet
        ? startRest(current.name, restSecondsFor(current, restOverrides.current), finishedAt)
        : null,
    );
    if (freestyle || setIndex + 1 < current.sets) {
      const nextSetNumber = setIndex + 2;
      setSetIndex(setIndex + 1);
      // Intra-session fatigue collapse check after Set 1+.
      if (!isTimed(current) && updatedExerciseLog.length >= 2) {
        const drop = evaluateIntraSessionBackOff({
          exerciseName: current.name,
          firstSetReps: updatedExerciseLog[0].reps,
          lastSetReps: reps,
          lastSetWeight: weight,
          repRange: parseRepRange(current.reps),
          equipment: currentEquipment,
          unit: weightUnit,
          location,
        });
        setBackOff(drop);
      } else {
        setBackOff(null);
      }
      // Dynamic Double Progression: preview the next set's target load/reps if prior history exists.
      if (!isTimed(current) && recentSessions.length > 0) {
        const nextRec = recommendNextSet({
          exerciseName: current.name,
          equipment: currentEquipment,
          repRange: parseRepRange(current.reps),
          setNumber: nextSetNumber,
          sessions: recentSessions,
          tier,
          goal,
          unit: weightUnit,
          location,
          defaultWeight: weight,
          lowReadiness,
        });
        // After a layoff, every set stays eased, not just the first.
        setWeight(layoffNote ? Math.min(nextRec.weight, layoffNote.adjustedWeight) : nextRec.weight);
        setReps(nextRec.reps);
      }
    } else {
      const next = exercises[exerciseIndex + 1];
      setExerciseIndex(exerciseIndex + 1);
      setSetIndex(0);
      setLastTime(null);
      setRecentSessions([]);
      setBackOff(null);
      setWhyOpen(false);
      if (next) {
        setReps(targetReps(next));
        setWeight(startingWeight(next, routine.category, weightUnit));
      }
    }
  };

  const applyBackOff = () => {
    if (!backOff) return;
    setWeight(backOff.suggestedWeight);
    if (rest && !isRestOver(rest, Date.now())) {
      changeRest(backOff.suggestedRestBumpSeconds);
    }
    setBackOff(null);
  };

  // What the activity's buttons and the rest-over notification do (kept current every render).
  const activityHandlers = useRef<WorkoutActivityHandlers | null>(null);
  useEffect(() => {
    activityHandlers.current = {
      onAddRest: (seconds, endsAt) => {
        if (endsAt === undefined) {
          changeRest(seconds);
          return;
        }
        // The notification already moved its own end: match it, even if the rest had run out.
        setRest((previous) => (previous ? extendRestTo(previous, endsAt, Date.now()) : previous));
        setNow(Date.now());
      },
      onSkipRest: () => setRest(null),
      onStartSet: () => setRest(null),
      onDoneSet: completeSet,
      onApplyBackOff: applyBackOff,
      onEffort: (value) => {
        const saved = effortAsk?.id;
        setEffortAsk(null);
        void saved
          ?.then((setId) => (setId === undefined ? false : updateSetRir(setId, value, userId)))
          .catch((error) => console.warn('Could not save the effort rating', error));
      },
    };
  });

  // The Lock Screen / Dynamic Island Live Activity, and the rest-over notification when none shows.
  // Its bar runs from the ring's scale start, so it moves like the in-app ring when time changes.
  const activityRest =
    restOn && rest ? { startedAt: restScaleStartsAt(rest), endsAt: restEndsAt(rest) } : null;
  const liveActivity = useWorkoutLiveActivity(
    {
      routine: routine.name,
      startedAt,
      unit: weightUnit,
      freestyle,
      current: current
        ? {
            name: current.name,
            exerciseNumber: exerciseIndex + 1,
            exerciseCount: exercises.length,
            setNumber: setIndex + 1,
            setCount: freestyle ? 0 : current.sets,
            weight,
            reps,
            timed: isTimed(current),
          }
        : null,
      allDone,
      rest: activityRest,
      lastSetAt: setStartedAt,
      recommendation: recommendation && recommendation.action !== 'firstTime' ? recommendation : null,
      backOff,
      layoff: layoffNote,
      sleepShield: isSleepShieldHold(recommendation, lowReadiness),
      askEffort: effortAsk !== null && now - effortAsk.at < EFFORT_PROMPT_MS,
    },
    activityRest && now < activityRest.endsAt
      ? {
          endsAt: activityRest.endsAt,
          exercise: current?.name ?? rest?.exercise ?? '',
          setNumber: setIndex + 1,
          setCount: current && !freestyle ? current.sets : 0,
          nextTarget: current ? formatSet(weight, reps, weightUnit, isTimed(current)) : undefined,
        }
      : null,
    activityHandlers,
  );
  const partyActivity = usePartyLiveActivity({
    partyId: partyId ?? null,
    myUid: userId,
    startedAt,
    mySetsDone: setsDone,
    myRest: activityRest,
  });

  // Freestyle: Add Exercise opens the exercise library; picked ones queue up after the current.
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  /** Makes exercise `index` the current one, resuming its set count if it was started. */
  const goToExercise = (index: number, list = exercises, log = sessionLog) => {
    const exercise = list[index];
    if (!exercise) return;
    setExerciseIndex(index);
    setSetIndex(log[index]?.length ?? 0);
    setLastTime(null);
    setRecentSessions([]);
    setBackOff(null);
    setWhyOpen(false);
    setRir(null);
    setReps(targetReps(exercise));
    setWeight(startingWeight(exercise, routine.category, weightUnit));
    setSetStartedAt(Date.now());
  };
  // Freestyle: each exercise has an ✕ that removes it (and its logged sets) after a confirm.
  const [pendingRemoval, setPendingRemoval] = useState<number | null>(null);
  const removeExercise = (index: number) => {
    const ids = (sessionLog[index] ?? []).map((set) => set.id);
    Promise.all(ids)
      .then((saved) => deleteSets(saved.filter((id): id is number => id !== undefined), userId))
      .catch((error) => console.warn('Could not delete the sets', error));

    const list = exercises.filter((_, i) => i !== index);
    const log = sessionLog.filter((_, i) => i !== index);
    setExercises(list);
    setSessionLog(log);
    if (index < exerciseIndex) {
      setExerciseIndex(exerciseIndex - 1);
    } else if (index === exerciseIndex) {
      // The next exercise moves up into its place; removing the last steps back one.
      const next = Math.min(index, list.length - 1);
      if (next >= 0) goToExercise(next, list, log);
      else {
        setExerciseIndex(0);
        setSetIndex(0);
      }
    }
  };
  const removalName = pendingRemoval === null ? '' : (exercises[pendingRemoval]?.name ?? '');
  const removalSets = pendingRemoval === null ? 0 : (sessionLog[pendingRemoval]?.length ?? 0);

  const addExercises = (picked: LibraryExercise[]) => {
    setPickerOpen(false);
    if (picked.length === 0) return;
    // Each library exercise brings a sensible starting prescription (e.g. 3 × 10, 2 × 30 s).
    const added: Exercise[] = picked.map((item) => ({
      id: item.id,
      name: item.name,
      sets: item.sets,
      reps: item.reps,
    }));
    const list = [...exercises, ...added];
    setExercises(list);
    // New exercises join the end of the queue. Only start one if nothing is in progress.
    if (!current) goToExercise(exercises.length, list);
  };

  // Freestyle: Finish Exercise moves on to the next queued exercise that hasn't been done yet.
  const finishExercise = () => {
    const open = (i: number) => i !== exerciseIndex && !(sessionLog[i]?.length);
    const after = exercises.findIndex((_, i) => i > exerciseIndex && open(i));
    const next = after !== -1 ? after : exercises.findIndex((_, i) => open(i));
    if (next !== -1) {
      goToExercise(next);
    } else {
      // Nothing left in the queue: the card waits for the next exercise to be added.
      setExerciseIndex(exercises.length);
      setSetIndex(0);
      setLastTime(null);
    }
  };

  // The how-to demo for the current exercise. The name outlives the sheet so it can fade out.
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoName, setDemoName] = useState('');

  // Content rises in once the wash has filled the screen; the whole screen fades out on finish.
  const [entrance] = useState(() => new Animated.Value(0));
  const [exit] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.timing(entrance, {
      toValue: 1,
      duration: 360,
      delay: 60,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [entrance]);

  // Finish opens a centered confirmation; a freestyle session then offers to save itself.
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishStage, setFinishStage] = useState<'confirm' | 'save'>('confirm');
  const [routineName, setRoutineName] = useState('');
  const [routineNameProblem, setRoutineNameProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    if (leaving) return;
    setLeaving(true);
    // Straight on to this workout's page, which slides in over the screen. If it couldn't
    // be saved there's no page to show, so just fade away.
    Promise.all([workoutId.current, endSaved.current])
      .then(([id]) => {
        if (id === null || id === undefined) throw new Error('The workout was not saved');
        // Nothing logged, so there's no page worth opening: just fade away.
        if (setsDone === 0) throw new Error('No sets were logged');
        return historyIdOf(id, userId);
      })
      .then((pageId) => onFinish(pageId))
      .catch(() =>
        Animated.timing(exit, {
          toValue: 0,
          duration: 280,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }).start(() => onFinish()),
      );
  };
  const endWorkout = () => {
    const endedAt = Date.now();
    // Saved: "WORKOUT SAVED" stays on the Lock Screen for 15 minutes. Nothing logged: gone now.
    liveActivity.end(
      setsDone > 0
        ? {
            durationMs: endedAt - startedAt,
            volume: sessionLog.flat().reduce((sum, set) => sum + set.weight * set.reps, 0),
            sets: setsDone,
            beaten: targetsBeaten.current,
          }
        : undefined,
    );
    partyActivity.end(setsDone > 0);
    // A failed end time still leaves the workout to show, so only the warning is kept.
    endSaved.current = (
      workoutId.current?.then((id) => finishWorkout(id, endedAt, userId)) ?? Promise.resolve()
    ).catch((error) => console.warn('Could not save the workout', error));
    if (userId !== LOCAL_USER_ID) {
      // Posting is best effort: the workout is already saved on the device.
      void endSaved.current.then(() =>
        shareLatestWorkout(userId).catch((error) =>
          console.warn('Could not post the workout to Discover', error),
        ),
      );
    }
    if (freestyle && setsDone > 0) {
      // A freestyle session has no last planned set, so it celebrates here instead.
      setConfetti((burst) => burst + 1);
      successHaptic();
      setRoutineName(defaultRoutineName(startedAt));
      setFinishStage('save');
    } else {
      leave();
    }
  };

  const loggedExercises = exercises
    .map((exercise, i) => ({ exercise, sets: sessionLog[i] ?? [] }))
    .filter(({ sets }) => sets.length > 0);
  const saveAsRoutine = () => {
    if (saving) return;
    const problem = textProblem(routineName.trim());
    setRoutineNameProblem(problem);
    if (problem) return;
    setSaving(true);
    const plan = {
      name: routineName.trim() || defaultRoutineName(startedAt),
      session: 'Custom',
      exercises: loggedExercises.map(({ exercise, sets }) => ({
        name: exercise.name,
        sets: sets.length,
        reps: String(typicalReps(sets)),
      })),
    };
    const sets = plan.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
    // Shows up in Your Routines right away, and is stored on the device for next time.
    saveRoutine({
      ...plan,
      id: `freestyle-${startedAt}`,
      summary: `${plan.exercises.length} exercises · ${sets} sets`,
    });
    leave();
  };

  // Android's back gesture closes whatever is open, or asks to finish.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pickerOpen) setPickerOpen(false);
      else if (demoOpen) setDemoOpen(false);
      else if (finishStage === 'confirm') setFinishOpen(!finishOpen);
      return true;
    });
    return () => sub.remove();
  });

  // Exercises still to do. In freestyle, ones already logged are listed under Done instead.
  const upNext = exercises
    .map((exercise, i) => ({ exercise, i }))
    .filter(({ i }) => i > exerciseIndex && !(freestyle && sessionLog[i]?.length));
  const done = freestyle
    ? exercises
        .map((exercise, i) => ({ exercise, i, sets: sessionLog[i] ?? [] }))
        .filter(({ i, sets }) => i !== exerciseIndex && sets.length > 0)
    : [];
  const volume = sessionLog.flat().reduce((sum, set) => sum + set.weight * set.reps, 0);
  const minutesLeft = Math.ceil(
    (totalSets - setsDone) * MINUTES_PER_SET + (cardio && !cardioDone ? cardio.minutes : 0),
  );
  const rise = {
    opacity: entrance,
    transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: exit }]}>
      <BlurTargetView ref={blurTarget} style={StyleSheet.absoluteFill}>
        {party ? (
          // Opens on the lobby's picture, which the countdown was just showing.
          <CrossfadeBackdrop from="partyLobby" to="partyWorkout" />
        ) : (
          <ScreenBackdrop kind="workout" />
        )}

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 32 },
          ]}
        >
          <Animated.View style={rise}>
            <View style={styles.topBar}>
              <View style={styles.titles}>
                <Text style={styles.routineName} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {routine.name}
                </Text>
                <Text style={styles.sessionName} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {routine.session}
                </Text>
              </View>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Finish workout"
                onPress={() => {
                  setFinishStage('confirm');
                  setFinishOpen(true);
                }}
                style={({ pressed }) => [styles.finish, pressed && styles.finishPressed]}
              >
                <Text style={styles.finishText} maxFontSizeMultiplier={1}>
                  Finish
                </Text>
              </HapticPressable>
            </View>

            <View
              style={styles.clock}
              accessible
              accessibilityLabel={`Duration ${formatClock(now - startedAt)}`}
            >
              <Text style={styles.clockLabel} maxFontSizeMultiplier={1}>
                DURATION
              </Text>
              <Text style={styles.clockTime} maxFontSizeMultiplier={1}>
                {formatClock(now - startedAt)}
              </Text>
            </View>

            <View style={styles.stats}>
              {freestyle ? (
                <>
                  <Stat label="Sets" value={String(setsDone)} />
                  <View style={styles.statDivider} />
                  <Stat label="Exercises" value={String(loggedExercises.length)} />
                  <View style={styles.statDivider} />
                  <Stat label="Volume" value={`${formatNumber(volume)} ${weightUnit}`} />
                </>
              ) : (
                <>
                  <Stat label="Sets" value={totalSets ? `${setsDone}/${totalSets}` : '–'} />
                  <View style={styles.statDivider} />
                  <Stat
                    label="Exercise"
                    value={`${Math.min(exerciseIndex + 1, exercises.length)}/${exercises.length}`}
                  />
                  <View style={styles.statDivider} />
                  <Stat label="Est. left" value={`${minutesLeft} min`} />
                </>
              )}
            </View>

            {party}

            {cardioShown && cardio ? (
              <CardioCard
                placement={cardio.placement}
                minutes={cardio.minutes}
                onDone={() => {
                  setCardioDone(true);
                  // The first set's timer starts once the warm-up is over.
                  setSetStartedAt(Date.now());
                }}
              />
            ) : current ? (
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardLabel} maxFontSizeMultiplier={1}>
                    CURRENT EXERCISE
                  </Text>
                  <View style={styles.cardTopRight}>
                    <HapticPressable
                      accessibilityRole="button"
                      accessibilityLabel={`How to do ${current.name}`}
                      hitSlop={8}
                      onPress={() => {
                        setDemoName(current.name);
                        setDemoOpen(true);
                      }}
                      style={({ pressed }) => [styles.remove, pressed && styles.removePressed]}
                    >
                      <PlayIcon color={colors.brandAccent} size={12} />
                    </HapticPressable>
                    {freestyle && (
                      <HapticPressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${current.name}`}
                        hitSlop={8}
                        onPress={() => setPendingRemoval(exerciseIndex)}
                        style={({ pressed }) => [styles.remove, pressed && styles.removePressed]}
                      >
                        <CloseIcon color={colors.icon} />
                      </HapticPressable>
                    )}
                  </View>
                </View>

                <Text style={styles.exerciseName} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {current.name}
                </Text>
                <Text style={styles.exerciseTarget} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {freestyle
                    ? lastTime
                      ? `Last time ${formatWeight(lastTime.weight, weightUnit)} × ${lastTime.reps}`
                      : `Suggested ${current.sets} × ${target(current)} · log as many as you like`
                    : `${current.sets} sets · ${target(current)}${
                        lastTime
                          ? ` · Last time ${formatWeight(lastTime.weight, weightUnit)} × ${lastTime.reps}`
                          : ''
                      }`}
                </Text>

                {recommendation && recommendation.action !== 'firstTime' && (
                  <SuggestionChip
                    style={styles.targetWrap}
                    kind={suggestionKindFor(recommendation, layoffNote)}
                    headline={layoffNote ? layoffNote.headline : recommendation.headline}
                    reason={layoffNote ? layoffNote.reason : recommendation.reason}
                    open={whyOpen}
                    onToggle={() => setWhyOpen((open) => !open)}
                  />
                )}

                {/* Planned sets fill in left to right. Freestyle has no plan, so a new square
                    appears with each set: the ones done, then the one you're on. */}
                <View
                  style={[styles.setTrack, freestyle && styles.setTrackOpen]}
                  onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
                  accessibilityElementsHidden
                >
                  {Array.from({ length: freestyle ? setIndex + 1 : current.sets }, (_, i) => (
                    <SetSegment
                      key={`${exerciseIndex}-${i}`}
                      done={i < setIndex}
                      current={i === setIndex}
                      width={freestyle ? freestyleSetWidth : undefined}
                    />
                  ))}
                </View>

                <View style={styles.steppers}>
                  <Stepper
                    label="Weight"
                    value={weight}
                    onChange={setWeight}
                    step={weightStep}
                    max={1000}
                    unit={weightUnit}
                    format={(value) => (value === 0 ? 'BW' : null)}
                  />
                  <Stepper
                    label={isTimed(current) ? 'Seconds' : 'Reps'}
                    value={reps}
                    onChange={setReps}
                    step={isTimed(current) ? 5 : 1}
                    min={1}
                    max={isTimed(current) ? 600 : 100}
                  />
                </View>

                {!isTimed(current) && (
                  <View style={styles.rirSection}>
                    <HapticPressable
                      accessibilityRole="button"
                      accessibilityLabel={rirOpen ? 'Hide effort rating' : 'Log reps left in the tank'}
                      hitSlop={6}
                      onPress={() => setRirOpen((open) => !open)}
                      style={({ pressed }) => [styles.rirToggle, pressed && styles.restOffPressed]}
                    >
                      <Text style={styles.rirToggleText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {rir !== null
                          ? `Effort: ${RIR_LABEL_BY_VALUE.get(rir) ?? 'Logged'} · Edit`
                          : rirOpen
                            ? 'Hide effort'
                            : '+ Add effort (optional)'}
                      </Text>
                    </HapticPressable>
                    {rirOpen && (
                      <View style={styles.rirRow}>
                        {RIR_OPTIONS.map((option) => {
                          const selected = rir === option.value;
                          return (
                            <HapticPressable
                              key={option.value}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              accessibilityLabel={`Effort ${option.label}`}
                              onPress={() => setRir(selected ? null : option.value)}
                              style={({ pressed }) => [
                                styles.rirPill,
                                selected && styles.rirPillSelected,
                                pressed && styles.targetPillPressed,
                              ]}
                            >
                              <Text
                                style={[styles.rirValue, selected && styles.rirValueSelected]}
                                maxFontSizeMultiplier={MAX_FONT_SCALE}
                              >
                                {option.label}
                              </Text>
                            </HapticPressable>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                <View style={styles.timers}>
                  <Timer label="Set time" value={formatClock(now - setStartedAt)} />
                  <Timer
                    label="Last set"
                    value={lastSetMs === null ? '–' : formatClock(lastSetMs)}
                  />
                </View>

                {backOff && (
                  <ProgressionNudge
                    style={styles.backOffNudge}
                    title={backOff.headline}
                    detail={backOff.reason}
                    actionLabel="Apply"
                    onAction={applyBackOff}
                  />
                )}

                {restOn && rest && restShown ? (
                  <RestPanel
                    rest={rest}
                    now={now}
                    pulse={restPulse}
                    onAdd={() => changeRest(REST_STEP_SECONDS)}
                    onSubtract={() => changeRest(-REST_STEP_SECONDS)}
                    onSkip={() => setRest(null)}
                    onTurnOff={() => setRestTimer(false)}
                  />
                ) : (
                  !restOn && (
                    <HapticPressable
                      accessibilityRole="button"
                      accessibilityLabel="Turn on rest timer"
                      hitSlop={6}
                      onPress={() => setRestTimer(true)}
                      style={({ pressed }) => [styles.restOff, pressed && styles.restOffPressed]}
                    >
                      <Text style={styles.restOffText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        Rest timer off · Turn on
                      </Text>
                    </HapticPressable>
                  )
                )}

                <HapticPressable
                  accessibilityRole="button"
                  onPress={completeSet}
                  style={({ pressed }) => [styles.complete, pressed && styles.completePressed]}
                >
                  <BrandFill style={StyleSheet.absoluteFill} />
                  <Text style={styles.completeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {isLastSet ? 'Complete Final Set' : 'Complete Set'}
                  </Text>
                </HapticPressable>

                {freestyle && (
                  <HapticPressable
                    accessibilityRole="button"
                    accessibilityHint="Moves on to the next exercise in your queue"
                    disabled={logged.length === 0}
                    onPress={finishExercise}
                    style={({ pressed }) => [
                      styles.finishExercise,
                      pressed && styles.finishExercisePressed,
                      logged.length === 0 && styles.finishExerciseDisabled,
                    ]}
                  >
                    <Text style={styles.completeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      Finish Exercise
                    </Text>
                  </HapticPressable>
                )}
              </View>
            ) : (
              // No exercise in progress: a message straight on the blue background.
              <View style={styles.allDone} accessible accessibilityRole="summary">
                <Text style={styles.allDoneTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {allDone ? 'All sets done' : setsDone > 0 ? 'Queue is clear' : 'Freestyle session'}
                </Text>
                <Text style={styles.allDoneDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {allDone
                    ? 'Great work. Tap Finish to wrap up your workout.'
                    : setsDone > 0
                      ? 'Add another exercise with + below, or tap Finish to wrap up.'
                      : 'The clock is running. Tap + below to add your first exercise.'}
                </Text>
              </View>
            )}

            {upNext.length > 0 && (
              <View style={styles.upNext}>
                <Text
                  accessibilityRole="header"
                  style={styles.upNextTitle}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  Up next
                </Text>
                {upNext.map(({ exercise, i }) => (
                  <ListRow
                    key={`${exercise.name}-${i}`}
                    index={i + 1}
                    name={exercise.name}
                    detail={`${exercise.sets} × ${exercise.reps}`}
                    onPress={freestyle ? () => goToExercise(i) : undefined}
                    onRemove={freestyle ? () => setPendingRemoval(i) : undefined}
                  />
                ))}
              </View>
            )}

            {freestyle && (
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Add Exercise"
                onPress={() => setPickerOpen(true)}
                style={({ pressed }) => [styles.addRound, pressed && styles.addRoundPressed]}
              >
                <PlusIcon color={colors.onPrimary} />
              </HapticPressable>
            )}

            {done.length > 0 && (
              <View style={styles.upNext}>
                <Text
                  accessibilityRole="header"
                  style={styles.upNextTitle}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  Done
                </Text>
                {done.map(({ exercise, i, sets }) => (
                  <ListRow
                    key={`${exercise.name}-${i}`}
                    index={i + 1}
                    name={exercise.name}
                    detail={`${sets.length} ${sets.length === 1 ? 'set' : 'sets'} · top ${formatWeight(
                      Math.max(...sets.map((set) => set.weight)), weightUnit,
                    )}`}
                    onPress={() => goToExercise(i)}
                    onRemove={() => setPendingRemoval(i)}
                  />
                ))}
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </BlurTargetView>

      <Cheer message={cheer} blurTarget={blurTarget} />

      <Overlay
        visible={demoOpen}
        onDismiss={() => setDemoOpen(false)}
        blurTarget={blurTarget}
        topInset={insets.top}
      >
        <ExerciseDemo name={demoName} />
        <RoundClose label="Close demo" onPress={() => setDemoOpen(false)} />
      </Overlay>

      <ConfirmDialog
        visible={pendingRemoval !== null}
        title={`Remove ${removalName}?`}
        detail={
          removalSets > 0
            ? `Its ${removalSets} logged ${removalSets === 1 ? 'set' : 'sets'} will be deleted too.`
            : undefined
        }
        confirmLabel="Remove Exercise"
        blurTarget={blurTarget}
        onCancel={() => setPendingRemoval(null)}
        onConfirm={() => {
          if (pendingRemoval !== null) removeExercise(pendingRemoval);
          setPendingRemoval(null);
        }}
      />

      <ExercisePicker
        visible={pickerOpen}
        equipment={ALL_EQUIPMENT}
        setupName="Any equipment"
        added={new Set(exercises.map((exercise) => exercise.name))}
        onClose={() => setPickerOpen(false)}
        onAdd={addExercises}
      />

      <Overlay
        visible={finishOpen}
        onDismiss={() => {
          if (finishStage === 'confirm') setFinishOpen(false);
        }}
        blurTarget={blurTarget}
        topInset={insets.top}
      >
        {finishStage === 'confirm' ? (
          <>
            <Text
              accessibilityRole="header"
              style={styles.overlayTitle}
              maxFontSizeMultiplier={1.2}
            >
              End this workout?
            </Text>
            <Text style={styles.overlayDetail} maxFontSizeMultiplier={1.2}>
              {formatClock(now - startedAt)}
              {freestyle
                ? ` · ${setsDone} ${setsDone === 1 ? 'set' : 'sets'} logged`
                : totalSets
                  ? ` · ${setsDone} of ${totalSets} sets done`
                  : ''}
            </Text>

            <HapticPressable
              accessibilityRole="button"
              onPress={endWorkout}
              style={({ pressed }) => [styles.endButton, pressed && styles.endButtonPressed]}
            >
              <Text style={styles.endButtonText} maxFontSizeMultiplier={1.2}>
                End Workout
              </Text>
            </HapticPressable>

            <RoundClose label="Cancel, keep going" onPress={() => setFinishOpen(false)} />
          </>
        ) : (
          <>
            <Text
              accessibilityRole="header"
              style={styles.overlayTitle}
              maxFontSizeMultiplier={1.2}
            >
              Save as a routine?
            </Text>
            <Text style={styles.overlayDetail} maxFontSizeMultiplier={1.2}>
              {loggedExercises.length} {loggedExercises.length === 1 ? 'exercise' : 'exercises'} ·{' '}
              {setsDone} {setsDone === 1 ? 'set' : 'sets'}. Do it again any time from Your Routines.
            </Text>

            <TextInput
              value={routineName}
              onChangeText={(text) => {
                setRoutineName(text);
                setRoutineNameProblem(null);
              }}
              placeholder="Routine name"
              placeholderTextColor={colors.icon}
              returnKeyType="done"
              onSubmitEditing={saveAsRoutine}
              selectTextOnFocus
              style={[styles.search, styles.nameField]}
              maxFontSizeMultiplier={1.2}
              accessibilityLabel="Routine name"
            />
            {routineNameProblem ? (
              <Text style={styles.nameProblem} accessibilityRole="alert" maxFontSizeMultiplier={1.2}>
                {routineNameProblem}
              </Text>
            ) : null}

            <HapticPressable
              accessibilityRole="button"
              disabled={saving}
              onPress={saveAsRoutine}
              style={({ pressed }) => [styles.saveButton, pressed && styles.completePressed]}
            >
              <BrandFill style={StyleSheet.absoluteFill} />
              <Text style={styles.endButtonText} maxFontSizeMultiplier={1.2}>
                Save Routine
              </Text>
            </HapticPressable>

            <HapticPressable
              accessibilityRole="button"
              disabled={saving}
              hitSlop={8}
              onPress={leave}
              style={({ pressed }) => [styles.notNow, pressed && styles.notNowPressed]}
            >
              <Text style={styles.notNowText} maxFontSizeMultiplier={1.2}>
                Not now
              </Text>
            </HapticPressable>
          </>
        )}
      </Overlay>

      {/* Last, so a finished freestyle session's confetti falls over the save prompt too. */}
      <Confetti burst={confetti} palette={confettiPalette} />
    </Animated.View>
  );
}

type OverlayProps = {
  visible: boolean;
  onDismiss: () => void;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  topInset: number;
  /** Sit near the top instead of the middle, leaving room for the keyboard. */
  alignTop?: boolean;
  children: ReactNode;
};

/** A panel over the blurred, darkened workout. Tapping the backdrop calls onDismiss. */
function Overlay({ visible, onDismiss, blurTarget, topInset, alignTop, children }: OverlayProps) {
  const styles = useStyles();
  const [shown] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  // Mount as soon as it's asked to show; unmount only after the fade-out finishes.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    Animated.timing(shown, {
      toValue: visible ? 1 : 0,
      duration: visible ? 240 : 180,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, shown]);

  if (!mounted) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: shown }]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onDismiss}>
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurView"
          intensity={36}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.overlayScrim} />
      </Pressable>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.overlayBody,
          alignTop && { justifyContent: 'flex-start', paddingTop: topInset + 28 },
        ]}
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            styles.overlayPanel,
            {
              transform: [
                { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
                { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
              ],
            },
          ]}
        >
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

function RoundClose({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.cancel, pressed && styles.cancelPressed]}
    >
      <CloseIcon color={colors.text} />
    </HapticPressable>
  );
}

function ListRow({
  index,
  name,
  detail,
  onPress,
  onRemove,
}: {
  index: number;
  name: string;
  detail: string;
  /** Freestyle rows can be tapped to make that exercise the current one. */
  onPress?: () => void;
  /** Shows an ✕ at the end of the row. */
  onRemove?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const content = (
    <>
      <Text style={styles.nextIndex} maxFontSizeMultiplier={1}>
        {index}
      </Text>
      <Text style={styles.nextName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {name}
      </Text>
      <Text style={styles.nextSets} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {detail}
      </Text>
      {onRemove && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name}`}
          hitSlop={8}
          onPress={onRemove}
          style={({ pressed }) => [styles.rowRemove, pressed && styles.rowRemovePressed]}
        >
          <CloseIcon color={colors.onPrimary} />
        </HapticPressable>
      )}
    </>
  );
  if (!onPress) return <View style={styles.nextRow}>{content}</View>;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityHint="Makes this the current exercise"
      onPress={onPress}
      style={({ pressed }) => [styles.nextRow, pressed && styles.nextRowPressed]}
    >
      {content}
    </HapticPressable>
  );
}

/** One set in the card's track. A set that's just been done fills in with a quick pop. */
function SetSegment({
  done,
  current,
  width,
}: {
  done: boolean;
  current: boolean;
  /** Freestyle's fixed-width bars, added one per set, instead of a bar split evenly. */
  width?: number;
}) {
  const styles = useStyles();
  const [fill] = useState(() => new Animated.Value(done ? 1 : 0));
  const [grow] = useState(() => new Animated.Value(width !== undefined && current ? 0 : 1));
  useEffect(() => {
    Animated.spring(fill, {
      toValue: done ? 1 : 0,
      speed: 28,
      bounciness: 9,
      useNativeDriver: true,
    }).start();
  }, [done, fill]);
  // A freestyle bar grows in when it first appears.
  useEffect(() => {
    Animated.spring(grow, { toValue: 1, speed: 24, bounciness: 8, useNativeDriver: true }).start();
  }, [grow]);
  return (
    <Animated.View
      style={[
        styles.setSegment,
        width !== undefined && { flex: 0, width },
        current && styles.setSegmentCurrent,
        { transform: [{ scaleX: grow }] },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: fill,
            transform: [
              { scaleX: fill.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
            ],
          },
        ]}
      >
        <BrandFill style={StyleSheet.absoluteFill} />
      </Animated.View>
    </Animated.View>
  );
}

const REST_RING = 58;
const REST_STROKE = 5;
/** How long the ring takes to glide to its new place after the rest is changed. */
const REST_RING_EASE_MS = 260;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * The ring's fill, 0 → 1, running smoothly to the end of the rest. When the rest changes
 * (time added or taken away) it glides to the new position first, then carries on.
 */
function useRestRing(rest: RestState, reducedMotion: boolean) {
  const [ring] = useState(() => new Animated.Value(restProgress(rest, Date.now())));
  useEffect(() => {
    const now = Date.now();
    const ease = reducedMotion ? 0 : Math.min(REST_RING_EASE_MS, restRemainingMs(rest, now));
    const run = Animated.sequence([
      Animated.timing(ring, {
        toValue: restProgress(rest, now + ease),
        duration: ease,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(ring, {
        toValue: 1,
        duration: Math.max(0, restRemainingMs(rest, now + ease)),
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    ]);
    run.start();
    return () => run.stop();
  }, [rest, ring, reducedMotion]);
  return ring;
}

/** The countdown between sets: a ring that fills as rest runs out, and ways to change it. */
function RestPanel({
  rest,
  now,
  pulse,
  onAdd,
  onSubtract,
  onSkip,
  onTurnOff,
}: {
  rest: RestState;
  now: number;
  pulse: Animated.Value;
  onAdd: () => void;
  onSubtract: () => void;
  onSkip: () => void;
  onTurnOff: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const remaining = restRemainingMs(rest, now);
  const over = remaining === 0;
  const radius = (REST_RING - REST_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const ring = useRestRing(rest, useReducedMotion());
  return (
    <Animated.View
      style={[
        styles.rest,
        over && styles.restOver,
        {
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03] }) }],
        },
      ]}
    >
      {over && <BrandFill style={StyleSheet.absoluteFill} />}
      <View
        style={styles.restMain}
        accessible
        accessibilityRole="timer"
        accessibilityLabel={restAccessibilityLabel(remaining)}
      >
        <Svg width={REST_RING} height={REST_RING}>
          <Circle
            cx={REST_RING / 2}
            cy={REST_RING / 2}
            r={radius}
            stroke={over ? 'rgba(255, 255, 255, 0.35)' : colors.surface}
            strokeWidth={REST_STROKE}
            fill="none"
          />
          <AnimatedCircle
            cx={REST_RING / 2}
            cy={REST_RING / 2}
            r={radius}
            stroke={over ? colors.onPrimary : colors.brandAccent}
            strokeWidth={REST_STROKE}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={ring.interpolate({
              inputRange: [0, 1],
              outputRange: [circumference, 0],
            })}
            transform={`rotate(-90 ${REST_RING / 2} ${REST_RING / 2})`}
          />
        </Svg>
        <View style={styles.restCopy}>
          <Text style={[styles.restLabel, over && styles.restLabelOver]} maxFontSizeMultiplier={1}>
            {over ? 'GO!' : 'REST'}
          </Text>
          <Text style={[styles.restTime, over && styles.restTimeOver]} maxFontSizeMultiplier={1}>
            {over ? 'Next set' : formatRest(remaining)}
          </Text>
        </View>
      </View>
      {!over && (
        <View style={styles.restButtons}>
          <RestButton label="Subtract 15 seconds" text="−15s" onPress={onSubtract} />
          <RestButton label="Add 15 seconds" text="+15s" onPress={onAdd} />
          <RestButton label="Skip rest" text="Skip" onPress={onSkip} />
        </View>
      )}
      {!over && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Turn off rest timer"
          hitSlop={8}
          onPress={onTurnOff}
          style={({ pressed }) => [styles.restTurnOff, pressed && styles.restOffPressed]}
        >
          <CloseIcon color={colors.iconFaint} />
        </HapticPressable>
      )}
    </Animated.View>
  );
}

function RestButton({ label, text, onPress }: { label: string; text: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.restButton, pressed && styles.restButtonPressed]}
    >
      <Text style={styles.restButtonText} maxFontSizeMultiplier={1.1}>
        {text}
      </Text>
    </HapticPressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text
        style={styles.statValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1}
      >
        {value}
      </Text>
      <Text style={styles.statLabel} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </View>
  );
}

function Timer({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.timer}>
      <Text style={styles.timerLabel} maxFontSizeMultiplier={1}>
        {label}
      </Text>
      <Text style={styles.timerValue} maxFontSizeMultiplier={1}>
        {value}
      </Text>
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  overlayScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.scrim,
  },
  overlayBody: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  overlayPanel: { width: '100%', maxWidth: 440, alignItems: 'center' },
  overlayTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 24,
    letterSpacing: -0.6,
    textAlign: 'center',
    color: colors.onPrimary,
  },
  overlayDetail: {
    marginTop: 6,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    color: 'rgba(255, 255, 255, 0.88)',
    fontVariant: ['tabular-nums'],
  },
  endButton: {
    width: '100%',
    height: 60,
    marginTop: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.dangerRing,
    backgroundColor: colors.danger,
    boxShadow: `0 12px 32px ${colors.dangerShadow}`,
  },
  endButtonPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.dangerPressed },
  endButtonText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  saveButton: {
    width: '100%',
    height: 60,
    marginTop: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 30,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  notNow: {
    height: 44,
    marginTop: 10,
    paddingHorizontal: 22,
    justifyContent: 'center',
    borderRadius: 22,
  },
  notNowPressed: { backgroundColor: 'rgba(255, 255, 255, 0.12)' },
  notNowText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },
  cancel: {
    width: 48,
    height: 48,
    marginTop: 18,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  cancelPressed: { transform: [{ scale: 0.94 }] },

  search: {
    alignSelf: 'stretch',
    height: 54,
    marginTop: 18,
    paddingHorizontal: 20,
    borderRadius: 27,
    backgroundColor: colors.surface,
    fontFamily: fonts.medium,
    fontSize: 16,
    color: colors.text,
  },
  nameField: { marginTop: 20 },
  nameProblem: { marginTop: 8, fontFamily: fonts.semiBold, fontSize: 14, textAlign: 'center', color: '#FFFFFF' },
  suggestions: { alignSelf: 'stretch', marginTop: 10, flexGrow: 0 },
  suggestionsContent: { gap: 6 },
  suggestion: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    overflow: 'hidden',
    borderRadius: 20,
    borderCurve: 'continuous',
  },
  suggestionPlain: { backgroundColor: colors.surface },
  suggestionPressed: { backgroundColor: colors.tile },
  suggestionText: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: colors.text },
  customText: { flex: 1, fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },

  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 18 },

  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  titles: { flex: 1, gap: 1 },
  routineName: { fontFamily: fonts.medium, fontSize: 13, color: colors.onPrimaryMuted },
  sessionName: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: -0.3,
    color: colors.onPrimary,
  },
  finish: {
    height: 38,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: colors.dangerRing,
    backgroundColor: colors.danger,
    boxShadow: `0 6px 18px ${colors.dangerShadow}`,
  },
  finishPressed: { transform: [{ scale: 0.96 }], backgroundColor: colors.dangerPressed },
  finishText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },

  clock: { alignItems: 'center', marginTop: 22 },
  clockLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 1.4,
    color: colors.onPrimaryMuted,
  },
  clockTime: {
    marginTop: 2,
    // The black italic leans past its own box; padding keeps the last digit from clipping.
    paddingHorizontal: 14,
    fontFamily: fonts.display,
    fontSize: 72,
    lineHeight: 84,
    letterSpacing: -2,
    color: colors.onPrimary,
    fontVariant: ['tabular-nums'],
  },

  stats: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
  statValue: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: -0.3,
    color: colors.onPrimary,
    fontVariant: ['tabular-nums'],
  },
  statLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.onPrimaryMuted },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255, 255, 255, 0.24)' },

  card: {
    marginTop: 18,
    padding: 18,
    borderRadius: 30,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    boxShadow: colors.cardShadow,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTopRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  remove: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tile,
  },
  removePressed: { transform: [{ scale: 0.92 }], backgroundColor: colors.tilePressed },
  rowRemove: {
    width: 30,
    height: 30,
    marginRight: -6,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  rowRemovePressed: { transform: [{ scale: 0.92 }], backgroundColor: 'rgba(255, 255, 255, 0.3)' },
  cardLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 1.2,
    color: colors.icon,
  },
  exerciseName: {
    marginTop: 12,
    fontFamily: fonts.semiBold,
    fontSize: 26,
    letterSpacing: -0.7,
    color: colors.text,
  },
  exerciseTarget: {
    marginTop: 4,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.icon,
  },
  targetWrap: { marginTop: 12 },
  targetPillPressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  rirSection: { marginTop: 8, gap: 6 },
  rirToggle: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  rirToggleText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.icon,
  },
  rirRow: { flexDirection: 'row', gap: 6 },
  rirPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: colors.tile,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  rirPillSelected: {
    backgroundColor: colors.brandTint,
    borderColor: colors.brandBorder,
  },
  rirValue: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: colors.text,
  },
  rirValueSelected: { color: colors.brandAccent },
  backOffNudge: { marginTop: 12 },
  setTrack: { marginTop: 16, flexDirection: 'row', gap: SET_GAP },
  setSegment: {
    flex: 1,
    height: 8,
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: colors.tile,
  },
  setSegmentCurrent: { backgroundColor: colors.brandSoft },
  setTrackOpen: { flexWrap: 'wrap' },
  steppers: { marginTop: 16, gap: 8 },
  timers: { marginTop: 8, flexDirection: 'row', gap: 8 },
  timer: {
    flex: 1,
    gap: 2,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderCurve: 'continuous',
    backgroundColor: colors.tile,
  },
  timerLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon },
  timerValue: {
    fontFamily: fonts.semiBold,
    fontSize: 20,
    letterSpacing: -0.3,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  rest: {
    marginTop: 8,
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    overflow: 'hidden',
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.brandBorder,
    backgroundColor: colors.tile,
  },
  restOver: { borderColor: 'transparent', boxShadow: colors.brandShadow },
  restMain: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 28 },
  restCopy: { gap: 1, minWidth: 72 },
  restLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 1.2,
    color: colors.icon,
  },
  restLabelOver: { color: colors.onPrimaryMuted },
  restTime: {
    fontFamily: fonts.semiBold,
    fontSize: 24,
    letterSpacing: -0.5,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  restTimeOver: { color: colors.onPrimary },
  restButtons: { flexDirection: 'row', gap: 8 },
  restButton: {
    flex: 1,
    height: 36,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  restButtonPressed: { transform: [{ scale: 0.94 }], backgroundColor: colors.tilePressed },
  restButtonText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: colors.brandAccent,
    fontVariant: ['tabular-nums'],
  },
  restTurnOff: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restOff: { alignSelf: 'center', marginTop: 10, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12 },
  restOffPressed: { backgroundColor: colors.tile },
  restOffText: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
  complete: {
    marginTop: 16,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 28,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  completePressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  completeText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  finishExercise: {
    marginTop: 8,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 28,
    borderCurve: 'continuous',
    backgroundColor: colors.success,
    boxShadow: '0 10px 26px rgba(22, 194, 107, 0.32)',
  },
  finishExercisePressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.successPressed },
  finishExerciseDisabled: { opacity: 0.4, boxShadow: 'none' },
  addRound: {
    width: 52,
    height: 52,
    marginTop: 18,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  addRoundPressed: { transform: [{ scale: 0.94 }], backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  allDone: { marginTop: 34, marginBottom: 8, alignItems: 'center' },
  allDoneTitle: {
    // The black italic leans past its own box; padding keeps the last letter from clipping.
    paddingHorizontal: 6,
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 46,
    letterSpacing: -1,
    textAlign: 'center',
    color: colors.onPrimary,
  },
  allDoneDetail: {
    marginTop: 6,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    color: colors.onPrimaryMuted,
  },

  upNext: { marginTop: 22, gap: 8 },
  upNextTitle: {
    marginLeft: 4,
    marginBottom: 2,
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.onPrimary,
  },
  nextRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  nextRowPressed: { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  nextIndex: {
    width: 18,
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: colors.onPrimaryMuted,
  },
  nextName: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimary },
  nextSets: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
  });
}
