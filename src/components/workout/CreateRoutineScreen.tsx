import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFill } from '../common/BrandFill';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EQUIPMENT, type EquipmentId, SETUPS, type SetupId } from '../../equipment';
import { lastSetup, rememberSetup } from '../../lastSetup';
import { EXERCISES, type LibraryExercise, type MuscleGroup } from '../../exerciseLibrary';
import { ExercisePicker } from './ExercisePicker';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon, ChevronLeftIcon, ClockIcon, CloseIcon, MinusIcon, PlusIcon } from '../common/icons';
import { type Exercise, moveItem, type Routine, savedRoutineRow } from '../../routines';
import {
  cleanRestSeconds,
  defaultRestSeconds,
  formatRest,
  REST_STEP_SECONDS,
  ROUTINE_REST_MAX_SECONDS,
  ROUTINE_REST_MIN_SECONDS,
} from '../../restTimer';
import { refreshSavedRoutines, saveRoutine } from '../../savedRoutines';
import { getWorkoutDataUser, updateStoredRoutine } from '../../workoutHistory';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { textProblem } from '../../../shared/moderation';

const MAX_FONT_SCALE = 1.2;
const STEPS = 3;
const NAME_LIMIT = 40;
const QUICK_NAMES = ['Push Day', 'Pull Day', 'Leg Day', 'Upper Body', 'Lower Body', 'Full Body'];

const STEP_COPY = [
  { title: 'Name your routine', subtitle: 'Something you’ll recognise at a glance.' },
  { title: 'What equipment do you have?', subtitle: 'We’ll only suggest exercises you can do.' },
  { title: 'Add exercises', subtitle: 'Pick from the full library, then set your sets and reps.' },
];

const MUSCLE_NAMES: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  legs: 'Legs',
  core: 'Core',
};

/** A prescription split into an editable number and its unit: "10" → 10 reps, "30 s" → 30 s. */
type Unit = 'reps' | 's' | 'min' | 'm';
const UNIT_STEP: Record<Unit, number> = { reps: 1, s: 5, min: 1, m: 5 };

type Entry = {
  key: string;
  exercise: LibraryExercise;
  sets: number;
  amount: number;
  unit: Unit;
  /** Not in the library (e.g. a starter routine's own name): no muscle or equipment to show. */
  custom?: boolean;
  /**
   * A target the steppers can't express, like "8–12" or "AMRAP", kept as written until the
   * user changes the number.
   */
  rawReps?: string;
  /** Rest between sets the user picked. Unset follows the advised rest for the exercise. */
  restSeconds?: number;
};

const UNITS: readonly string[] = ['reps', 's', 'min', 'm'];
const LIBRARY_BY_ID = new Map(EXERCISES.map((item) => [item.id, item]));
const LIBRARY_BY_NAME = new Map(EXERCISES.map((item) => [item.name.toLowerCase(), item]));

function newKey(id: string) {
  return `${id}-${Math.random().toString(36).slice(2, 8)}`;
}

function toEntry(exercise: LibraryExercise): Entry {
  const [value, unit] = exercise.reps.split(' ');
  return {
    key: newKey(exercise.id),
    exercise,
    sets: exercise.sets,
    amount: Number(value) || 10,
    unit: (unit as Unit | undefined) ?? 'reps',
  };
}

/** A saved routine's exercise back as an editable entry, keeping its exact target. */
function fromExercise(exercise: Exercise): Entry {
  const library =
    (exercise.id ? LIBRARY_BY_ID.get(exercise.id) : undefined) ??
    LIBRARY_BY_NAME.get(exercise.name.toLowerCase());
  const known: LibraryExercise = library
    ? { ...library, name: exercise.name }
    : {
        id: exercise.id ?? exercise.name,
        name: exercise.name,
        equipment: 'bodyweight',
        muscle: 'core',
        target: '',
        category: 'strength',
        level: 'beginner',
        sets: exercise.sets,
        reps: exercise.reps,
      };
  const simple = /^(\d+)(?: (s|min|m))?$/.exec(exercise.reps.trim());
  const leading = exercise.reps.match(/\d+/);
  return {
    key: newKey(known.id),
    exercise: known,
    sets: exercise.sets,
    amount: simple ? Number(simple[1]) : leading ? Number(leading[0]) : 10,
    unit: simple && simple[2] && UNITS.includes(simple[2]) ? (simple[2] as Unit) : 'reps',
    custom: !library,
    rawReps: simple ? undefined : exercise.reps,
    restSeconds: cleanRestSeconds(exercise.restSeconds),
  };
}

function toExercise({ exercise, sets, amount, unit, custom, rawReps, restSeconds }: Entry): Exercise {
  return {
    ...(custom ? {} : { id: exercise.id }),
    name: exercise.name,
    sets,
    reps: rawReps ?? (unit === 'reps' ? String(amount) : `${amount} ${unit}`),
    ...(restSeconds !== undefined ? { restSeconds } : {}),
  };
}

/** "Rest 2:00, advised" for VoiceOver: minutes and seconds in words. */
function restWords(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [
    minutes > 0 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : '',
    rest > 0 ? `${rest} seconds` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The setup a routine was built for, from the end of its summary ("4 exercises · Home Gym"). */
function setupOf(routine: Routine): SetupId | null {
  return SETUPS.find((item) => routine.summary.endsWith(`· ${item.name}`))?.id ?? null;
}

/** The routine's focus, from the muscle groups it hits most, e.g. "Chest, Arms & Shoulders". */
function focusOf(entries: Entry[]) {
  const counts = new Map<MuscleGroup, number>();
  entries.forEach(({ exercise, custom }) => {
    if (!custom) counts.set(exercise.muscle, (counts.get(exercise.muscle) ?? 0) + 1);
  });
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([muscle]) => MUSCLE_NAMES[muscle]);
  if (top.length <= 1) return top[0] ?? 'Custom routine';
  return `${top.slice(0, -1).join(', ')} & ${top[top.length - 1]}`;
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called after the routine is saved and the screen has slid away. */
  onSaved?: (routine: Routine) => void;
  /**
   * One of the user's own saved routines to edit. The screen opens filled in, and saving
   * updates that same routine instead of adding a new one.
   */
  routine?: Routine;
};

// Each setup's equipment as a set, built once so the exercise picker gets a stable value.
const SETUP_EQUIPMENT = new Map<SetupId, ReadonlySet<EquipmentId>>(
  SETUPS.map((item) => [item.id, new Set(item.equipment)]),
);
const NO_EQUIPMENT: ReadonlySet<EquipmentId> = new Set();

/** Build a routine in three steps: name it, say what equipment you have, add exercises. */
export function CreateRoutineScreen({ visible, onClose, onSaved, routine: editing }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  // Entrance: the screen mounts under the same gradient the wash ended on, which fades away
  // while the content rises into place. Exit: the whole screen fades with a slight drop.
  const [cover] = useState(() => new Animated.Value(1));
  const [rise] = useState(() => new Animated.Value(0));
  const [presence] = useState(() => new Animated.Value(1));
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);

  // Editing starts from the routine as saved; a new one starts blank.
  const [initial] = useState(() =>
    editing
      ? {
          name: editing.name,
          // A routine that doesn't say which setup it was built for can use anything.
          setup: setupOf(editing) ?? ('commercial' as SetupId),
          entries: editing.exercises.map(fromExercise),
        }
      : null,
  );
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initial?.name ?? '');
  // Starts on the setup used for the last routine built.
  const [setup, setSetup] = useState<SetupId>(() => initial?.setup ?? lastSetup());
  const [entries, setEntries] = useState<Entry[]>(initial?.entries ?? []);
  const [pickerOpen, setPickerOpen] = useState(false);
  const savedRef = useRef<Routine | null>(null);
  // Closing an edited routine with unsaved changes asks first.
  const [discardOpen, setDiscardOpen] = useState(false);
  const screenBlur = useRef<ComponentRef<typeof View>>(null);

  // Step content slides sideways: out one way, in from the other.
  const [shift] = useState(() => new Animated.Value(0));
  const goTo = (next: number) => {
    const direction = next > step ? 1 : -1;
    Animated.timing(shift, {
      toValue: -direction,
      duration: 140,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      setStep(next);
      shift.setValue(direction);
      Animated.timing(shift, {
        toValue: 0,
        duration: 320,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }).start();
    });
  };

  if (visible && !mounted) setMounted(true);

  // The parent passes onSaved inline, so it changes on every parent render. Kept in a ref so
  // the entrance below only runs when the screen opens, not again (re-covering the screen in
  // gradient) each time something above re-renders.
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  useEffect(() => {
    if (visible) {
      cover.setValue(1);
      rise.setValue(0);
      presence.setValue(1);
      const entrance = Animated.parallel([
        Animated.timing(cover, {
          toValue: 0,
          duration: 420,
          delay: 60,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(rise, {
          toValue: 1,
          duration: 560,
          delay: 40,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: true,
        }),
      ]);
      // The keyboard waits until everything has settled, so the two never animate at once.
      entrance.start(({ finished }) => {
        if (finished) nameInput.current?.focus();
      });
      return () => entrance.stop();
    }
    Animated.timing(presence, {
      toValue: 0,
      duration: 260,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return;
      setMounted(false);
      setStep(0);
      setName(initial?.name ?? '');
      setSetup(initial?.setup ?? lastSetup());
      setEntries(initial?.entries ?? []);
      setDiscardOpen(false);
      shift.setValue(0);
      if (savedRef.current) onSavedRef.current?.(savedRef.current);
      savedRef.current = null;
    });
  }, [visible, cover, rise, presence, shift, initial]);

  const chosenSetup = SETUPS.find((s) => s.id === setup) ?? SETUPS[0];
  const setupName = chosenSetup.name;
  const draftExercises = entries.map(toExercise);
  const dirty =
    initial !== null &&
    (name.trim() !== initial.name ||
      setup !== initial.setup ||
      JSON.stringify(draftExercises) !== JSON.stringify(initial.entries.map(toExercise)));

  const close = () => {
    if (dirty) setDiscardOpen(true);
    else onClose();
  };
  const back = () => {
    if (discardOpen) setDiscardOpen(false);
    else if (pickerOpen) setPickerOpen(false);
    else if (step > 0) goTo(step - 1);
    else close();
  };

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const equipment = SETUP_EQUIPMENT.get(chosenSetup.id) ?? NO_EQUIPMENT;
  const added = useMemo(() => new Set(entries.map((e) => e.exercise.id)), [entries]);


  const updateEntry = (key: string, change: Partial<Entry>) =>
    setEntries((current) => current.map((e) => (e.key === key ? { ...e, ...change } : e)));

  const save = () => {
    const summary = `${entries.length} ${entries.length === 1 ? 'exercise' : 'exercises'} · ${setupName}`;
    const row = editing ? savedRoutineRow(editing.id) : null;
    if (editing && row !== null) {
      // The same exercises in any order keep the focus they had; a new mix gets a new one.
      const sameMix =
        [...editing.exercises.map((e) => e.name)].sort().join('\n') ===
        [...draftExercises.map((e) => e.name)].sort().join('\n');
      const session = sameMix ? editing.session : focusOf(entries);
      const updated: Routine = {
        ...editing,
        name: name.trim(),
        summary,
        session: session === 'Custom routine' ? editing.session : session,
        exercises: draftExercises,
      };
      const userId = getWorkoutDataUser();
      if (userId) {
        void updateStoredRoutine(row, updated, userId)
          .catch((error) => console.warn('Could not save the routine', error))
          .finally(() => refreshSavedRoutines(userId));
      }
      rememberSetup(setup);
      savedRef.current = updated;
      onClose();
      return;
    }
    const routine: Routine = {
      id: `custom-${Date.now()}`,
      name: name.trim(),
      summary,
      session: focusOf(entries),
      exercises: draftExercises,
    };
    saveRoutine(routine);
    rememberSetup(setup);
    savedRef.current = routine;
    onClose();
  };

  if (!mounted) return null;

  const trimmed = name.trim();
  const nameBlocked = textProblem(trimmed);
  const canContinue = [trimmed.length > 0 && !nameBlocked, equipment.size > 0, entries.length > 0][step];
  const cta = ['Next', 'Next', editing ? 'Save Changes' : 'Save Routine'][step];
  const onCta = () => {
    if (!canContinue) return;
    if (step < STEPS - 1) goTo(step + 1);
    else save();
  };

  const screen = {
    opacity: presence,
    transform: [{ translateY: presence.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  };
  const rising = {
    transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
  };
  const stepMotion = {
    opacity: shift.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
    transform: [{ translateX: shift.interpolate({ inputRange: [-1, 1], outputRange: [-36, 36] }) }],
  };

  let body: ReactNode;
  if (step === 0) {
    body = (
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Routine name
        </Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g. Morning Push"
          placeholderTextColor={colors.iconFaint}
          style={styles.nameInput}
          maxLength={NAME_LIMIT}
          ref={nameInput}
          autoCapitalize="words"
          returnKeyType="next"
          onSubmitEditing={onCta}
          submitBehavior="submit"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityLabel="Routine name"
        />
        <LinearGradient
          colors={trimmed ? colors.brandGradient : [colors.inputRule, colors.inputRule]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.nameRule}
        />
        {nameBlocked ? (
          <Text style={styles.nameProblem} accessibilityRole="alert" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {nameBlocked}
          </Text>
        ) : null}
        <Text style={styles.counter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {name.length}/{NAME_LIMIT}
        </Text>

        <Text style={[styles.label, styles.labelSpaced]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Quick picks
        </Text>
        <View style={styles.wrap}>
          {QUICK_NAMES.map((quick) => (
            <Chip
              key={quick}
              label={quick}
              selected={trimmed === quick}
              onPress={() => setName(quick)}
            />
          ))}
        </View>
      </ScrollView>
    );
  } else if (step === 1) {
    body = (
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.setups}>
          {SETUPS.map((item) => (
            <SetupCard
              key={item.id}
              name={item.name}
              description={item.description}
              selected={setup === item.id}
              onPress={() => setSetup(item.id)}
            />
          ))}
        </View>
      </ScrollView>
    );
  } else {
    body = (
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {entries.length === 0 ? (
          <HapticPressable
            accessibilityRole="button"
            onPress={() => setPickerOpen(true)}
            style={({ pressed }) => [styles.emptyAdd, pressed && styles.pressed]}
          >
            <View style={styles.emptyIcon}>
              <BrandFill style={StyleSheet.absoluteFill} />
              <PlusIcon color={colors.onPrimary} />
            </View>
            <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Add Exercise
            </Text>
            <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Showing exercises for {setupName}.
            </Text>
          </HapticPressable>
        ) : (
          <View style={styles.entries}>
            {entries.map((entry, index) => (
              <EntryCard
                key={entry.key}
                entry={entry}
                index={index}
                count={entries.length}
                onChange={(change) => updateEntry(entry.key, change)}
                onRemove={() => setEntries((current) => current.filter((e) => e.key !== entry.key))}
                onMove={(direction) =>
                  setEntries((current) =>
                    moveItem(current, current.findIndex((e) => e.key === entry.key), direction),
                  )
                }
              />
            ))}
            <HapticPressable
              accessibilityRole="button"
              onPress={() => setPickerOpen(true)}
              style={({ pressed }) => [styles.addMore, pressed && styles.pressed]}
            >
              <PlusIcon color={colors.brandAccent} />
              <Text style={styles.addMoreText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Add Exercise
              </Text>
            </HapticPressable>
          </View>
        )}
      </ScrollView>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <BlurTargetView ref={screenBlur} style={StyleSheet.absoluteFill}>
        <Animated.View
          // While the discard dialog is up it must be the modal view, or VoiceOver can't reach it.
          accessibilityViewIsModal={!discardOpen}
          accessibilityElementsHidden={discardOpen}
          importantForAccessibility={discardOpen ? 'no-hide-descendants' : 'auto'}
          style={[styles.screen, screen]}
        >
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
              <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
              <Animated.View style={rising}>
                <View style={styles.headerRow}>
                  <HapticPressable
                    accessibilityRole="button"
                    accessibilityLabel={step === 0 ? (editing ? 'Close editor' : 'Close') : 'Back'}
                    hitSlop={8}
                    onPress={back}
                    style={({ pressed }) => [styles.frosted, pressed && styles.pressedSmall]}
                  >
                    {step === 0 ? (
                      <CloseIcon color={colors.onPrimary} />
                    ) : (
                      <ChevronLeftIcon color={colors.onPrimary} />
                    )}
                  </HapticPressable>
                  <Text style={styles.headerLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {editing ? 'Edit Routine' : 'New Routine'}
                  </Text>
                  <Text style={styles.stepCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {step + 1} of {STEPS}
                  </Text>
                </View>

                <View style={styles.progress} accessibilityElementsHidden>
                  {Array.from({ length: STEPS }, (_, i) => (
                    <View key={i} style={[styles.progressTrack, i <= step && styles.progressDone]} />
                  ))}
                </View>

                <Animated.View style={stepMotion}>
                  <Text
                    accessibilityRole="header"
                    style={styles.title}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {step === 2 && trimmed ? trimmed : STEP_COPY[step].title}
                  </Text>
                  <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {step === 2 && trimmed ? STEP_COPY[2].title : STEP_COPY[step].subtitle}
                  </Text>
                </Animated.View>
              </Animated.View>
            </View>

            <Animated.View style={[styles.flex, rising]}>
              <Animated.View style={[styles.flex, stepMotion]}>{body}</Animated.View>
            </Animated.View>

            <Animated.View
              style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }, rising]}
            >
              <HapticPressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !canContinue }}
                disabled={!canContinue}
                onPress={onCta}
                style={({ pressed }) => [
                  styles.cta,
                  !canContinue && styles.ctaDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <BrandFill
                  style={[StyleSheet.absoluteFill, !canContinue && styles.ctaFillDisabled]}
                />
                <Text style={styles.ctaText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {step === 2 && entries.length > 0
                    ? `${cta} · ${entries.length} ${entries.length === 1 ? 'exercise' : 'exercises'}`
                    : cta}
                </Text>
              </HapticPressable>
            </Animated.View>
          </KeyboardAvoidingView>

          {/* The wash's gradient, still covering the screen as it mounts, fading to reveal it. */}
          <Animated.View pointerEvents="none" style={[styles.cover, { opacity: cover }]}>
            <BrandFill style={StyleSheet.absoluteFill} />
          </Animated.View>
        </Animated.View>
      </BlurTargetView>

      <ExercisePicker
        visible={visible && pickerOpen}
        equipment={equipment}
        setupName={setupName}
        added={added}
        onClose={() => setPickerOpen(false)}
        onAdd={(picked) => {
          setEntries((current) => [...current, ...picked.map(toEntry)]);
          setPickerOpen(false);
        }}
      />

      <ConfirmDialog
        visible={visible && discardOpen}
        title="Discard changes?"
        detail={`Your edits to “${initial?.name ?? ''}” won’t be saved.`}
        confirmLabel="Discard Changes"
        blurTarget={screenBlur}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          onClose();
        }}
      />
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipActive,
        pressed && styles.pressedSmall,
      ]}
    >
      <Text
        style={[styles.chipText, selected && styles.chipTextActive]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {label}
      </Text>
    </HapticPressable>
  );
}

function SetupCard({
  name,
  description,
  selected,
  onPress,
}: {
  name: string;
  description: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityHint={description}
      onPress={onPress}
      style={({ pressed }) => [
        styles.setup,
        selected && styles.setupSelected,
        pressed && styles.pressed,
      ]}
    >
      {selected && <BrandFill style={StyleSheet.absoluteFill} />}
      <View style={styles.setupText}>
        <Text
          style={[styles.setupName, selected && styles.onBrand]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {name}
        </Text>
        <Text
          style={[styles.setupDescription, selected && styles.onBrandMuted]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {description}
        </Text>
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected && <CheckIcon color={colors.brandAccent} size={12} />}
      </View>
    </HapticPressable>
  );
}

function EntryCard({
  entry,
  index,
  count,
  onChange,
  onRemove,
  onMove,
}: {
  entry: Entry;
  index: number;
  count: number;
  onChange: (change: Partial<Entry>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { exercise, sets, amount, unit, custom, rawReps, restSeconds } = entry;
  const step = UNIT_STEP[unit];
  // What the timer will use: the user's pick, or the advice for this exercise and rep target.
  const advised = defaultRestSeconds(toExercise({ ...entry, restSeconds: undefined }));
  return (
    <View style={styles.entry}>
      <View style={styles.entryTop}>
        <View style={styles.entryIndex}>
          <BrandFill style={StyleSheet.absoluteFill} />
          <Text style={styles.entryIndexText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {index + 1}
          </Text>
        </View>
        <View style={styles.entryText}>
          <Text style={styles.entryName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {exercise.name}
          </Text>
          <Text style={styles.entryMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {custom
              ? 'Your exercise'
              : `${MUSCLE_NAMES[exercise.muscle]} · ${
                  EQUIPMENT.find((item) => item.id === exercise.equipment)?.name ?? ''
                }`}
          </Text>
        </View>
        {count > 1 && (
          <View style={styles.reorder}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`Move ${exercise.name} up`}
              accessibilityState={{ disabled: index === 0 }}
              disabled={index === 0}
              hitSlop={4}
              onPress={() => onMove(-1)}
              style={({ pressed }) => [
                styles.remove,
                index === 0 && styles.miniButtonDisabled,
                pressed && styles.pressedSmall,
              ]}
            >
              <View style={styles.chevronUp}>
                <ChevronLeftIcon color={colors.icon} />
              </View>
            </HapticPressable>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`Move ${exercise.name} down`}
              accessibilityState={{ disabled: index === count - 1 }}
              disabled={index === count - 1}
              hitSlop={4}
              onPress={() => onMove(1)}
              style={({ pressed }) => [
                styles.remove,
                index === count - 1 && styles.miniButtonDisabled,
                pressed && styles.pressedSmall,
              ]}
            >
              <View style={styles.chevronDown}>
                <ChevronLeftIcon color={colors.icon} />
              </View>
            </HapticPressable>
          </View>
        )}
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${exercise.name}`}
          hitSlop={8}
          onPress={onRemove}
          style={({ pressed }) => [styles.remove, pressed && styles.pressedSmall]}
        >
          <CloseIcon color={colors.icon} />
        </HapticPressable>
      </View>
      <View style={styles.entryControls}>
        <MiniStepper
          label="Sets"
          value={sets}
          min={1}
          max={20}
          step={1}
          onChange={(value) => onChange({ sets: value })}
        />
        <MiniStepper
          label={
            unit === 'reps'
              ? 'Reps'
              : unit === 's'
                ? 'Seconds'
                : unit === 'min'
                  ? 'Minutes'
                  : 'Metres'
          }
          value={amount}
          display={rawReps}
          min={step}
          max={unit === 's' ? 600 : 999}
          step={step}
          onChange={(value) => onChange({ amount: value, rawReps: undefined })}
        />
      </View>
      <RestStepper
        seconds={restSeconds ?? advised}
        advised={advised}
        custom={restSeconds !== undefined && restSeconds !== advised}
        // Landing back on the advice stores nothing, so it keeps following the rep target.
        onChange={(value) => onChange({ restSeconds: value === advised ? undefined : value })}
        onReset={() => onChange({ restSeconds: undefined })}
      />
    </View>
  );
}

/** Rest between sets for one exercise: 15 s steps from 0:30 to 5:00, starting on the advice. */
function RestStepper({
  seconds,
  advised,
  custom,
  onChange,
  onReset,
}: {
  seconds: number;
  advised: number;
  /** Set by the user to something other than the advised rest. */
  custom: boolean;
  onChange: (seconds: number) => void;
  onReset: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const min = ROUTINE_REST_MIN_SECONDS;
  const max = ROUTINE_REST_MAX_SECONDS;
  const nudge = (delta: number) => onChange(Math.min(max, Math.max(min, seconds + delta)));
  return (
    <View style={styles.rest}>
      <View
        style={styles.restInfo}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Rest between sets"
        accessibilityValue={{ text: `${restWords(seconds)}${custom ? '' : ', advised'}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          nudge(e.nativeEvent.actionName === 'increment' ? REST_STEP_SECONDS : -REST_STEP_SECONDS)
        }
      >
        <ClockIcon color={colors.brandAccent} size={18} />
        <View style={styles.restText}>
          <Text style={styles.restLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Rest {formatRest(seconds * 1000)}
          </Text>
          <Text style={styles.restHint} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {custom ? `Advised ${formatRest(advised * 1000)}` : 'Advised for this exercise'}
          </Text>
        </View>
      </View>
      {custom && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`Reset rest to the advised ${restWords(advised)}`}
          hitSlop={6}
          onPress={onReset}
          style={({ pressed }) => [styles.restReset, pressed && styles.pressedSmall]}
        >
          <Text style={styles.restResetText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Reset
          </Text>
        </HapticPressable>
      )}
      <View style={styles.restControls}>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Less rest"
          accessibilityState={{ disabled: seconds <= min }}
          disabled={seconds <= min}
          hitSlop={6}
          onPress={() => nudge(-REST_STEP_SECONDS)}
          style={({ pressed }) => [
            styles.miniButton,
            seconds <= min && styles.miniButtonDisabled,
            pressed && styles.pressedSmall,
          ]}
        >
          <MinusIcon color={colors.brandAccent} />
        </HapticPressable>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="More rest"
          accessibilityState={{ disabled: seconds >= max }}
          disabled={seconds >= max}
          hitSlop={6}
          onPress={() => nudge(REST_STEP_SECONDS)}
          style={({ pressed }) => [
            styles.miniButton,
            seconds >= max && styles.miniButtonDisabled,
            pressed && styles.pressedSmall,
          ]}
        >
          <PlusIcon color={colors.brandAccent} />
        </HapticPressable>
      </View>
    </View>
  );
}

function MiniStepper({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  /** Shown instead of the number, e.g. a target range like "8–12". */
  display?: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View
      style={styles.mini}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: display ?? String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        onChange(
          Math.min(
            max,
            Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step)),
          ),
        )
      }
    >
      <Text style={styles.miniLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
      <View style={styles.miniControls}>
        <HapticPressable
          disabled={value <= min}
          hitSlop={6}
          onPress={() => onChange(Math.max(min, value - step))}
          style={({ pressed }) => [
            styles.miniButton,
            value <= min && styles.miniButtonDisabled,
            pressed && styles.pressedSmall,
          ]}
        >
          <MinusIcon color={colors.brandAccent} />
        </HapticPressable>
        <Text
          style={[styles.miniValue, display !== undefined && styles.miniValueText]}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {display ?? value}
        </Text>
        <HapticPressable
          disabled={value >= max}
          hitSlop={6}
          onPress={() => onChange(Math.min(max, value + step))}
          style={({ pressed }) => [
            styles.miniButton,
            value >= max && styles.miniButtonDisabled,
            pressed && styles.pressedSmall,
          ]}
        >
          <PlusIcon color={colors.brandAccent} />
        </HapticPressable>
      </View>
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  flex: { flex: 1 },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  screen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background,
  },

  header: {
    paddingHorizontal: 20,
    paddingBottom: 22,
    overflow: 'hidden',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  frosted: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  headerLabel: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },
  stepCount: {
    width: 40,
    textAlign: 'right',
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: colors.onPrimaryMuted,
  },
  progress: { flexDirection: 'row', gap: 6, marginTop: 18, marginBottom: 20 },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  progressDone: {
    backgroundColor: colors.onPrimary,
    boxShadow: '0 0 8px rgba(255, 255, 255, 0.7)',
  },
  title: {
    fontFamily: fonts.semiBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.8,
    color: colors.onPrimary,
  },
  subtitle: {
    marginTop: 6,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: 'rgba(255, 255, 255, 0.86)',
  },

  body: { paddingHorizontal: 20, paddingTop: 26, paddingBottom: 32 },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.icon,
  },
  labelSpaced: { marginTop: 30, marginBottom: 12 },

  nameInput: {
    marginTop: 10,
    paddingVertical: 8,
    fontFamily: fonts.semiBold,
    fontSize: 28,
    letterSpacing: -0.6,
    color: colors.text,
  },
  nameRule: { height: 2.5, borderRadius: 2 },
  nameProblem: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13, color: colors.danger },
  counter: {
    marginTop: 8,
    alignSelf: 'flex-end',
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.iconFaint,
  },

  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  chipActive: { borderColor: colors.brandDeep, backgroundColor: colors.brandDeep },
  chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  chipTextActive: { color: colors.onPrimary },

  setups: { gap: 10 },
  setup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 18,
    overflow: 'hidden',
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  setupSelected: { borderColor: 'transparent', boxShadow: colors.brandShadow },
  setupText: { flex: 1, gap: 3 },
  setupName: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: colors.text },
  setupDescription: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.icon,
  },
  onBrand: { color: colors.onPrimary },
  onBrandMuted: { color: 'rgba(255, 255, 255, 0.86)' },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
  },
  radioOn: { borderWidth: 0, backgroundColor: colors.onPrimary },

  emptyAdd: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
    borderRadius: 28,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brandDashed,
    backgroundColor: colors.brandTint,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    boxShadow: colors.brandShadow,
  },
  emptyTitle: {
    marginTop: 14,
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: -0.3,
    color: colors.text,
  },
  emptyText: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14, color: colors.icon },

  entries: { gap: 12 },
  entry: {
    padding: 16,
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  entryTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  entryIndex: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  entryIndexText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.onPrimary },
  entryText: { flex: 1, gap: 2 },
  entryName: { fontFamily: fonts.semiBold, fontSize: 16, letterSpacing: -0.2, color: colors.text },
  entryMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
  remove: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tile,
  },
  entryControls: { flexDirection: 'row', gap: 10, marginTop: 14 },

  mini: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: colors.tile,
  },
  miniLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },
  miniControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  miniButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  miniButtonDisabled: { opacity: 0.4 },
  miniValue: { fontFamily: fonts.semiBold, fontSize: 18, color: colors.text },
  miniValueText: { flexShrink: 1, marginHorizontal: 6, fontSize: 15 },
  rest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: colors.tile,
  },
  restInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  restText: { flex: 1, gap: 1 },
  restLabel: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
  restHint: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },
  restReset: { paddingHorizontal: 6, paddingVertical: 4 },
  restResetText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },
  restControls: { flexDirection: 'row', gap: 8 },
  reorder: { flexDirection: 'row', gap: 6 },
  chevronUp: { transform: [{ rotate: '90deg' }] },
  chevronDown: { transform: [{ rotate: '-90deg' }] },

  addMore: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 27,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brandDashed,
  },
  addMoreText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.brandAccent },

  footer: { paddingHorizontal: 20, paddingTop: 10, backgroundColor: colors.background },
  cta: {
    height: 58,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 29,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  ctaDisabled: { boxShadow: 'none' },
  ctaFillDisabled: { opacity: 0.4 },
  ctaText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  pressedSmall: { transform: [{ scale: 0.94 }] },
  });
}
