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
import { EQUIPMENT, type EquipmentId, matchingSetup, SETUPS, type SetupId } from '../../equipment';
import { EXERCISES, type LibraryExercise, type MuscleGroup } from '../../exerciseLibrary';
import { ExercisePicker } from './ExercisePicker';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon, ChevronLeftIcon, CloseIcon, MinusIcon, PlusIcon } from '../common/icons';
import type { Routine } from '../../routines';
import { saveRoutine } from '../../savedRoutines';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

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
};

function toEntry(exercise: LibraryExercise): Entry {
  const [value, unit] = exercise.reps.split(' ');
  return {
    key: `${exercise.id}-${Math.random().toString(36).slice(2, 8)}`,
    exercise,
    sets: exercise.sets,
    amount: Number(value) || 10,
    unit: (unit as Unit | undefined) ?? 'reps',
  };
}

/** The routine's focus, from the muscle groups it hits most, e.g. "Chest, Arms & Shoulders". */
function focusOf(entries: Entry[]) {
  const counts = new Map<MuscleGroup, number>();
  entries.forEach(({ exercise }) =>
    counts.set(exercise.muscle, (counts.get(exercise.muscle) ?? 0) + 1),
  );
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
};

/** Build a routine in three steps: name it, say what equipment you have, add exercises. */
export function CreateRoutineScreen({ visible, onClose, onSaved }: Props) {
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

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [setup, setSetup] = useState<SetupId | null>('commercial');
  const [equipment, setEquipment] = useState<Set<EquipmentId>>(() => new Set(SETUPS[0].equipment));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const savedRef = useRef<Routine | null>(null);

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
      setName('');
      setSetup('commercial');
      setEquipment(new Set(SETUPS[0].equipment));
      setEntries([]);
      shift.setValue(0);
      if (savedRef.current) onSaved?.(savedRef.current);
      savedRef.current = null;
    });
  }, [visible, cover, rise, presence, shift, onSaved]);

  const back = () => {
    if (pickerOpen) setPickerOpen(false);
    else if (step > 0) goTo(step - 1);
    else onClose();
  };

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const setupName = SETUPS.find((s) => s.id === setup)?.name ?? 'Custom equipment';
  const availableCount = useMemo(
    () => EXERCISES.filter((e) => equipment.has(e.equipment)).length,
    [equipment],
  );
  const added = useMemo(() => new Set(entries.map((e) => e.exercise.id)), [entries]);

  const chooseSetup = (id: SetupId) => {
    setSetup(id);
    setEquipment(new Set(SETUPS.find((s) => s.id === id)?.equipment));
  };
  const toggleEquipment = (id: EquipmentId) => {
    const next = new Set(equipment);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setEquipment(next);
    setSetup(matchingSetup(next));
  };

  const updateEntry = (key: string, change: Partial<Entry>) =>
    setEntries((current) => current.map((e) => (e.key === key ? { ...e, ...change } : e)));

  const save = () => {
    const routine: Routine = {
      id: `custom-${Date.now()}`,
      name: name.trim(),
      summary: `${entries.length} ${entries.length === 1 ? 'exercise' : 'exercises'} · ${setupName}`,
      session: focusOf(entries),
      exercises: entries.map(({ exercise, sets, amount, unit }) => ({
        name: exercise.name,
        sets,
        reps: unit === 'reps' ? String(amount) : `${amount} ${unit}`,
      })),
    };
    saveRoutine(routine);
    savedRef.current = routine;
    onClose();
  };

  if (!mounted) return null;

  const trimmed = name.trim();
  const canContinue = [trimmed.length > 0, equipment.size > 0, entries.length > 0][step];
  const cta = ['Next', 'Next', 'Save Routine'][step];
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
          colors={trimmed ? colors.brandGradient : ['#DCE3EE', '#DCE3EE']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.nameRule}
        />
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
              count={EXERCISES.filter((e) => item.equipment.includes(e.equipment)).length}
              selected={setup === item.id}
              onPress={() => chooseSetup(item.id)}
            />
          ))}
        </View>

        <View style={styles.fineTuneHeader}>
          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Fine-tune your equipment
          </Text>
          <Text style={styles.fineTuneCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {availableCount} exercises
          </Text>
        </View>
        <View style={styles.wrap}>
          {EQUIPMENT.map((item) => (
            <Chip
              key={item.id}
              label={item.name}
              selected={equipment.has(item.id)}
              onPress={() => toggleEquipment(item.id)}
              check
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
              {availableCount} exercises fit your {setup ? setupName.toLowerCase() : 'equipment'}.
            </Text>
          </HapticPressable>
        ) : (
          <View style={styles.entries}>
            {entries.map((entry, index) => (
              <EntryCard
                key={entry.key}
                entry={entry}
                index={index}
                onChange={(change) => updateEntry(entry.key, change)}
                onRemove={() => setEntries((current) => current.filter((e) => e.key !== entry.key))}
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
      <Animated.View accessibilityViewIsModal style={[styles.screen, screen]}>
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
                  accessibilityLabel={step === 0 ? 'Close' : 'Back'}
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
                  New Routine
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
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
  check = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Show a tick when selected, for multi-select chips. */
  check?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole={check ? 'checkbox' : 'button'}
      accessibilityState={check ? { checked: selected } : { selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipActive,
        pressed && styles.pressedSmall,
      ]}
    >
      {check && selected && <CheckIcon color={colors.onPrimary} size={12} />}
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
  count,
  selected,
  onPress,
}: {
  name: string;
  description: string;
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityHint={`${description} ${count} exercises.`}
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
        <Text
          style={[styles.setupCount, selected && styles.onBrand]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {count} exercises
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
  onChange,
  onRemove,
}: {
  entry: Entry;
  index: number;
  onChange: (change: Partial<Entry>) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { exercise, sets, amount, unit } = entry;
  const step = UNIT_STEP[unit];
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
            {MUSCLE_NAMES[exercise.muscle]} ·{' '}
            {EQUIPMENT.find((item) => item.id === exercise.equipment)?.name}
          </Text>
        </View>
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
          min={step}
          max={unit === 's' ? 600 : 999}
          step={step}
          onChange={(value) => onChange({ amount: value })}
        />
      </View>
    </View>
  );
}

function MiniStepper({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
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
      accessibilityValue={{ text: String(value) }}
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
        <Text style={styles.miniValue} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {value}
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
    boxShadow: shadows.brand,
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
    boxShadow: shadows.floating,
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
    boxShadow: shadows.floating,
  },
  setupSelected: { borderColor: 'transparent', boxShadow: shadows.brand },
  setupText: { flex: 1, gap: 3 },
  setupName: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: colors.text },
  setupDescription: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.icon,
  },
  setupCount: { marginTop: 4, fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.brandAccent },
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

  fineTuneHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 30,
    marginBottom: 12,
  },
  fineTuneCount: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },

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
    boxShadow: shadows.brand,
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
    boxShadow: shadows.floating,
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
    boxShadow: shadows.floating,
  },
  miniButtonDisabled: { opacity: 0.4 },
  miniValue: { fontFamily: fonts.semiBold, fontSize: 18, color: colors.text },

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
    boxShadow: shadows.brand,
  },
  ctaDisabled: { boxShadow: 'none' },
  ctaFillDisabled: { opacity: 0.4 },
  ctaText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  pressedSmall: { transform: [{ scale: 0.94 }] },
  });
}
