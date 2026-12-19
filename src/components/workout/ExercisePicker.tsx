import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFill } from '../common/BrandFill';
import { equipmentName, type EquipmentId } from '../../equipment';
import { EXERCISES, type LibraryExercise } from '../../exerciseLibrary';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon, CloseIcon, SearchIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.2;
const ROW_HEIGHT = 68;

type FilterId =
  'all' | 'chest' | 'back' | 'shoulders' | 'arms' | 'legs' | 'core' | 'cardio' | 'stretching';

const FILTERS: { id: FilterId; name: string }[] = [
  { id: 'all', name: 'All' },
  { id: 'chest', name: 'Chest' },
  { id: 'back', name: 'Back' },
  { id: 'shoulders', name: 'Shoulders' },
  { id: 'arms', name: 'Arms' },
  { id: 'legs', name: 'Legs' },
  { id: 'core', name: 'Core' },
  { id: 'cardio', name: 'Cardio' },
  { id: 'stretching', name: 'Stretching' },
];

function matchesFilter(exercise: LibraryExercise, filter: FilterId) {
  if (filter === 'all') return true;
  if (filter === 'cardio' || filter === 'stretching') return exercise.category === filter;
  // Muscle filters are for training, so stretches and cardio stay under their own chips.
  if (exercise.category === 'stretching' || exercise.category === 'cardio') return false;
  return exercise.muscle === filter;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Props = {
  visible: boolean;
  /** The equipment chosen for this routine; the list only shows what it allows. */
  equipment: ReadonlySet<EquipmentId>;
  /** Name of the chosen setup, shown above the list, e.g. "Home / Garage Gym". */
  setupName: string;
  /** Exercises already in the routine, marked so they aren't added twice. */
  added: ReadonlySet<string>;
  onClose: () => void;
  onAdd: (exercises: LibraryExercise[]) => void;
};

/** A full-screen sheet for finding and picking exercises from the whole library. */
export function ExercisePicker({ visible, equipment, setupName, added, onClose, onAdd }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const [shown] = useState(() => new Animated.Value(0));

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [allEquipment, setAllEquipment] = useState(false);
  const [picked, setPicked] = useState<LibraryExercise[]>([]);

  // Mount as soon as it's asked to show; unmount only after it has slid away.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    Animated.timing(shown, {
      toValue: visible ? 1 : 0,
      duration: visible ? 380 : 260,
      easing: visible ? Easing.bezier(0.22, 1, 0.36, 1) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) {
        setMounted(false);
        setQuery('');
        setFilter('all');
        setAllEquipment(false);
        setPicked([]);
      }
    });
  }, [visible, shown]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const available = useMemo(
    () => (allEquipment ? EXERCISES : EXERCISES.filter((e) => equipment.has(e.equipment))),
    [allEquipment, equipment],
  );

  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return available.filter((exercise) => {
      if (!matchesFilter(exercise, filter)) return false;
      const haystack = `${exercise.name} ${exercise.target} ${exercise.equipment}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [available, filter, query]);

  const pickedIds = useMemo(() => new Set(picked.map((e) => e.id)), [picked]);
  const toggle = (exercise: LibraryExercise) =>
    setPicked((current) =>
      current.some((e) => e.id === exercise.id)
        ? current.filter((e) => e.id !== exercise.id)
        : [...current, exercise],
    );

  if (!mounted) return null;

  const sheet = {
    transform: [
      { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [screenHeight, 0] }) },
    ],
  };
  const count = picked.length;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View
        style={[
          styles.scrim,
          { opacity: shown.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }) },
        ]}
      />
      <Animated.View
        accessibilityViewIsModal
        style={[styles.sheet, { paddingTop: insets.top + 8 }, sheet]}
      >
        <View style={styles.header}>
          <Text
            accessibilityRole="header"
            style={styles.title}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            Add Exercises
          </Text>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => [styles.round, pressed && styles.pressedSmall]}
          >
            <CloseIcon color={colors.text} />
          </HapticPressable>
        </View>

        <View style={styles.search}>
          <SearchIcon color={colors.icon} size={17} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search 887 exercises"
            placeholderTextColor={colors.iconFaint}
            style={styles.searchInput}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel="Search exercises"
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chips}
          contentContainerStyle={styles.chipsContent}
          keyboardShouldPersistTaps="handled"
        >
          {FILTERS.map(({ id, name }) => (
            <HapticPressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: id === filter }}
              onPress={() => setFilter(id)}
              style={({ pressed }) => [
                styles.chip,
                id === filter && styles.chipActive,
                pressed && styles.pressedSmall,
              ]}
            >
              <Text
                style={[styles.chipText, id === filter && styles.chipTextActive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {name}
              </Text>
            </HapticPressable>
          ))}
        </ScrollView>

        <View style={styles.summaryRow}>
          <Text style={styles.summary} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {results.length} {results.length === 1 ? 'exercise' : 'exercises'}
            {allEquipment ? ' · All equipment' : ` · ${setupName}`}
          </Text>
          <HapticPressable
            accessibilityRole="switch"
            accessibilityState={{ checked: allEquipment }}
            hitSlop={8}
            onPress={() => setAllEquipment((on) => !on)}
          >
            <Text style={styles.summaryToggle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {allEquipment ? 'Only my equipment' : 'Show all equipment'}
            </Text>
          </HapticPressable>
        </View>

        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={14}
          windowSize={7}
          getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
          contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
          ListEmptyComponent={
            <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              No exercises match. Try another search{allEquipment ? '' : ', or show all equipment'}.
            </Text>
          }
          renderItem={({ item }) => (
            <Row
              exercise={item}
              selected={pickedIds.has(item.id)}
              alreadyAdded={added.has(item.id)}
              onPress={() => toggle(item)}
            />
          )}
        />

        <View
          style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}
          pointerEvents="box-none"
        >
          <HapticPressable
            accessibilityRole="button"
            accessibilityState={{ disabled: count === 0 }}
            disabled={count === 0}
            onPress={() => onAdd(picked)}
            style={({ pressed }) => [
              styles.cta,
              count === 0 && styles.ctaDisabled,
              pressed && styles.pressed,
            ]}
          >
            <BrandFill style={[StyleSheet.absoluteFill, count === 0 && styles.ctaFillDisabled]} />
            <Text style={styles.ctaText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {count === 0
                ? 'Select exercises'
                : `Add ${count} ${count === 1 ? 'Exercise' : 'Exercises'}`}
            </Text>
          </HapticPressable>
        </View>
      </Animated.View>
    </View>
  );
}

function Row({
  exercise,
  selected,
  alreadyAdded,
  onPress,
}: {
  exercise: LibraryExercise;
  selected: boolean;
  alreadyAdded: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const meta = [capitalize(exercise.target), equipmentName(exercise.equipment)];
  if (alreadyAdded) meta.push('In routine');
  return (
    <HapticPressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${exercise.name}, ${meta.join(', ')}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {exercise.name}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {meta.join(' · ')}
        </Text>
      </View>
      <View style={[styles.check, selected && styles.checkOn]}>
        {selected && (
          <>
            <BrandFill style={StyleSheet.absoluteFill} />
            <CheckIcon color={colors.onPrimary} />
          </>
        )}
      </View>
    </HapticPressable>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(8, 28, 72, 0.18)',
  },
  sheet: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 14,
  },
  title: { fontFamily: fonts.semiBold, fontSize: 26, letterSpacing: -0.7, color: colors.text },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tile,
  },
  pressedSmall: { transform: [{ scale: 0.94 }] },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    marginHorizontal: 20,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: colors.tile,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: fonts.medium,
    fontSize: 16,
    color: colors.text,
  },

  // flexShrink 0 so the list below can't squash the chip row.
  chips: { flexGrow: 0, flexShrink: 0, marginTop: 14 },
  chipsContent: { gap: 8, paddingHorizontal: 20 },
  chip: {
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.brandDeep, backgroundColor: colors.brandDeep },
  chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  chipTextActive: { color: colors.onPrimary },

  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 6,
  },
  summary: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
  summaryToggle: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },

  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
  },
  rowSelected: { backgroundColor: colors.tile },
  rowPressed: { backgroundColor: colors.tile },
  rowText: { flex: 1, gap: 3 },
  rowName: { fontFamily: fonts.semiBold, fontSize: 16, letterSpacing: -0.2, color: colors.text },
  rowMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
  check: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
  },
  checkOn: { borderWidth: 0 },

  empty: {
    paddingHorizontal: 32,
    paddingTop: 48,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.icon,
  },

  footer: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: 20,
    paddingTop: 14,
    backgroundColor: colors.background,
  },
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
  });
}
