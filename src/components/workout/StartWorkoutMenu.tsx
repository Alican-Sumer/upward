import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { BrandFill } from '../common/BrandFill';
import { buttonHaptic, deleteHaptic, HapticPressable } from '../common/HapticPressable';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ChevronLeftIcon, CloseIcon, TrashIcon } from '../common/icons';
import {
  CATEGORIES,
  type CategoryId,
  FREESTYLE,
  POPULAR_ROUTINES,
  type Routine,
  routinesIn,
} from '../../routines';
import { deleteRoutine, useSavedRoutines } from '../../savedRoutines';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

// The wash circle starts this small (as a fraction of its full size) at the button's center.
const WASH_START_SCALE = 0.02;
const SHINE_WIDTH = 72;
const SHINE_EVERY_MS = 5000;
const SHINE_SWEEP_MS = 900;
const CARD_GAP = 12;
// How many exercises a routine card lists before summing up the rest.
const CARD_PREVIEW = 5;
// Deleting a routine: wait for the dialog to fade, pop the card away, then close the gap.
const DELETE_DELAY_MS = 140;
const POP_UP_MS = 90;
const POP_AWAY_MS = 170;
const CLOSE_GAP_MS = 300;

type Point = { x: number; y: number };
export type StartMenuStep = 'options' | 'sources' | 'mine' | 'popular';
type Step = StartMenuStep;

const PARENT: Record<Step, Step | null> = {
  options: null,
  sources: 'options',
  mine: 'sources',
  popular: 'sources',
};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called once the wash has covered the screen; the workout screen takes over from here. */
  onStartRoutine: (routine: Routine) => void;
  /** Opens the Create a Routine flow. */
  onCreateRoutine?: () => void;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  /** Which step to show when it opens, e.g. Your Routines right after saving one. */
  openAt?: Step;
};

/** The choices shown after tapping Start Workout, centered over a blurred screen. */
export function StartWorkoutMenu({
  visible,
  onClose,
  onStartRoutine,
  onCreateRoutine,
  blurTarget,
  openAt = 'options',
}: Props) {
  const styles = useStyles();
  // Routines built with Create a Routine come first, then the starter ones.
  // (The starter routines are seeded into the same store, so every one can be deleted.)
  const myRoutines = useSavedRoutines();
  // Deleting a routine asks first, in a dialog over the blurred menu.
  const menuBlur = useRef<ComponentRef<typeof View>>(null);
  const [pendingDelete, setPendingDelete] = useState<Routine | null>(null);
  // Kept after the dialog closes, so its title doesn't go blank while it fades out.
  const [deleteName, setDeleteName] = useState('');
  // The routine whose card is popping away; it leaves the store once the gap has closed.
  const [removingId, setRemovingId] = useState<string | null>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);

  // Every step shares the same blurred backdrop; only the panel in front changes.
  const [step, setStep] = useState<Step>('options');
  const [stepShown] = useState(() => new Animated.Value(1));
  const [panelOpacity] = useState(() => Animated.multiply(progress, stepShown));
  const goTo = (next: Step) => {
    Animated.timing(stepShown, {
      toValue: 0,
      duration: 120,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      setStep(next);
      Animated.timing(stepShown, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
  };
  const back = () => {
    const parent = PARENT[step];
    if (parent) goTo(parent);
    else onClose();
  };

  // Android's back gesture steps back through the menu before closing it.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  // Picking a workout floods the screen with brand blue, growing out from the button's center.
  const [wash, setWash] = useState<Point | null>(null);
  const [washScale] = useState(() => new Animated.Value(WASH_START_SCALE));
  // Counter-scales the gradient inside the circle so it stays pinned to the screen.
  const [washInverse] = useState(() => Animated.divide(1, washScale));

  // Floods the screen from `center`, then hands over to whatever opens next.
  const washInto = (center: Point, then: () => void) => {
    if (wash) return;
    setWash(center);
    washScale.setValue(WASH_START_SCALE);
    Animated.timing(washScale, {
      toValue: 1,
      duration: 560,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      // The next screen mounts on top with the same gradient, so dropping the wash is seamless.
      if (!finished) {
        setWash(null);
        return;
      }
      then();
      // Keep the wash a beat longer: the next screen mounts above it with the same gradient,
      // and dropping the wash in the same instant can flash the menu for a frame.
      setTimeout(() => setWash(null), 300);
    });
  };
  const start = (routine: Routine, center: Point) =>
    washInto(center, () => onStartRoutine(routine));

  // Mount as soon as it's asked to show; unmount only after the fade-out finishes.
  if (visible && !mounted) {
    setMounted(true);
    setStep(openAt);
  }

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 260 : 200,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) {
        setMounted(false);
        setStep('options');
        stepShown.setValue(1);
      }
    });
  }, [visible, progress, stepShown]);

  if (!mounted && !wash) return null;

  const panel = {
    opacity: panelOpacity,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
      { translateX: stepShown.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
    ],
  };

  let content: ReactNode;
  if (step === 'options') {
    content = (
      <View style={styles.column}>
        <Option
          title="Choose a Routine"
          description="Use one of your saved plans, or browse routines published by the community and popular go-to programs."
          onPress={() => goTo('sources')}
          shine
        />
        <Option
          title="Create a Routine"
          onPress={(center) => (onCreateRoutine ? washInto(center, onCreateRoutine) : onClose())}
        />
        <Option title="Start Empty Workout" onPress={(center) => start(FREESTYLE, center)} />
        <Controls onClose={onClose} />
      </View>
    );
  } else if (step === 'sources') {
    content = (
      <View style={styles.column}>
        <Option
          title="Your Routines"
          description={`The ${myRoutines.length} plans you've saved.`}
          onPress={() => goTo('mine')}
        />
        <Option
          title="Popular Routines"
          description="Proven programs and splits, from Push / Pull / Legs to StrongLifts 5×5."
          onPress={() => goTo('popular')}
        />
        <Controls onBack={back} onClose={onClose} />
      </View>
    );
  } else if (step === 'popular') {
    content = (
      <FilteredCarousel
        screenWidth={screenWidth}
        onStart={start}
        footer={<Controls onBack={back} onClose={onClose} />}
      />
    );
  } else {
    content = (
      <RoutineCarousel
        title="Your Routines"
        routines={myRoutines}
        screenWidth={screenWidth}
        onStart={start}
        onDelete={(routine) => {
          setDeleteName(routine.name);
          setPendingDelete(routine);
        }}
        removingId={removingId}
        onRemoved={(id) => {
          deleteRoutine(id);
          setRemovingId(null);
        }}
        empty="No saved routines yet. Build one with Create a Routine, or save a freestyle workout when you finish."
        footer={<Controls onBack={back} onClose={onClose} />}
      />
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible || wash ? 'auto' : 'none'}>
      <BlurTargetView ref={menuBlur} style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
            <BlurView
              blurTarget={blurTarget}
              blurMethod="dimezisBlurView"
              intensity={32}
              tint="light"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.scrim} />
          </Pressable>
        </Animated.View>

        <View style={styles.center} pointerEvents="box-none">
          <Animated.View style={[styles.panel, panel]}>{content}</Animated.View>
        </View>
      </BlurTargetView>

      <ConfirmDialog
        visible={pendingDelete !== null}
        title={`Delete “${deleteName}”?`}
        detail="It will be removed from Your Routines. Your workout history stays."
        confirmLabel="Delete Routine"
        blurTarget={menuBlur}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) setRemovingId(pendingDelete.id);
          setPendingDelete(null);
        }}
      />

      {wash && (
        <Wash
          origin={wash}
          screenWidth={screenWidth}
          screenHeight={screenHeight}
          scale={washScale}
          inverse={washInverse}
        />
      )}
    </View>
  );
}

/** The round white buttons under each step: back (when there is somewhere to go) and close. */
function Controls({ onBack, onClose }: { onBack?: () => void; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.controls}>
      {onBack && (
        <RoundButton label="Back" onPress={onBack}>
          <ChevronLeftIcon color={colors.text} />
        </RoundButton>
      )}
      <RoundButton label="Close" onPress={onClose}>
        <CloseIcon color={colors.text} />
      </RoundButton>
    </View>
  );
}

function RoundButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
    >
      {children}
    </HapticPressable>
  );
}

/** A pressable that reports its own center in window coordinates, where the wash grows from. */
function CenterPressable({
  onPress,
  style,
  pressedStyle,
  accessibilityLabel,
  accessibilityHint,
  onLayout,
  children,
}: {
  onPress: (center: Point) => void;
  style: StyleProp<ViewStyle>;
  pressedStyle: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onLayout?: (width: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<ComponentRef<typeof HapticPressable>>(null);
  return (
    <HapticPressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={() =>
        ref.current?.measureInWindow((x, y, w, h) => onPress({ x: x + w / 2, y: y + h / 2 }))
      }
      onLayout={onLayout ? (e) => onLayout(e.nativeEvent.layout.width) : undefined}
      style={({ pressed }) => [style, pressed && pressedStyle]}
    >
      {children}
    </HapticPressable>
  );
}

type CarouselProps = {
  title: string;
  routines: Routine[];
  screenWidth: number;
  onStart: (routine: Routine, center: Point) => void;
  footer: ReactNode;
  /** Shown between the title and the cards, e.g. filter chips. */
  filters?: ReactNode;
  /** When given, each card gets a delete button in its top-right corner. */
  onDelete?: (routine: Routine) => void;
  /** A routine to animate away: its card pops, then the next one slides into its place. */
  removingId?: string | null;
  /** Called once the removing card's animation has finished. */
  onRemoved?: (id: string) => void;
  /** What to say when there are no routines. */
  empty?: string;
  /** Changing this (e.g. picking another filter) starts again from the first card. */
  resetKey?: string;
};

/** One routine at a time, swiped sideways, with the next card peeking in from the edge. */
function RoutineCarousel({
  title,
  routines,
  screenWidth,
  onStart,
  footer,
  filters,
  onDelete,
  removingId = null,
  onRemoved,
  empty,
  resetKey = '',
}: CarouselProps) {
  const styles = useStyles();
  const cardWidth = Math.min(screenWidth - 64, 400);
  const sidePadding = (screenWidth - cardWidth) / 2;
  const interval = cardWidth + CARD_GAP;
  const [rawIndex, setIndex] = useState(0);
  // Deleting the last card leaves the index past the end, so keep it in range.
  const index = Math.max(0, Math.min(rawIndex, routines.length - 1));
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  // The removing card swells a touch, then shrinks and fades (native driver). Its slot then
  // narrows to nothing (layout, so JS driver), which slides the next card into its place.
  const [pop] = useState(() => new Animated.Value(0));
  const [slot] = useState(() => new Animated.Value(1));
  const latest = useRef({ routines, onRemoved });
  useEffect(() => {
    latest.current = { routines, onRemoved };
  });
  useEffect(() => {
    if (!removingId) return;
    const removed = latest.current.routines.findIndex((routine) => routine.id === removingId);
    if (removed === -1) {
      latest.current.onRemoved?.(removingId);
      return;
    }
    const isLast = removed === latest.current.routines.length - 1;
    pop.setValue(0);
    slot.setValue(1);
    const animation = Animated.sequence([
      Animated.delay(DELETE_DELAY_MS),
      Animated.timing(pop, {
        toValue: 1,
        duration: POP_UP_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (!finished) return;
      deleteHaptic();
      Animated.timing(pop, {
        toValue: 2,
        duration: POP_AWAY_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        // The last card has nothing after it, so the one before slides over instead.
        if (isLast && removed > 0) {
          setIndex(removed - 1);
          scroller.current?.scrollTo({ x: (removed - 1) * interval, animated: true });
        }
        Animated.timing(slot, {
          toValue: 0,
          duration: CLOSE_GAP_MS,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: false,
        }).start(() => {
          // Don't reset pop/slot here: native values update before React drops the card,
          // so it would flash back at full size for a frame. The next delete resets them.
          latest.current.onRemoved?.(removingId);
        });
      });
    });
    return () => animation.stop();
  }, [removingId, pop, slot, interval]);

  // A new filter starts again from the first card; a deletion keeps your place.
  const [shownKey, setShownKey] = useState(resetKey);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setIndex(0);
  }

  if (routines.length === 0) {
    return (
      <View style={styles.carousel}>
        <View style={styles.carouselHeader}>
          <Text accessibilityRole="header" style={styles.carouselTitle} maxFontSizeMultiplier={1.2}>
            {title}
          </Text>
        </View>
        {filters}
        <Text style={styles.emptyText} maxFontSizeMultiplier={1.2}>
          {empty ?? 'Nothing here yet.'}
        </Text>
        {footer}
      </View>
    );
  }

  return (
    <View style={styles.carousel}>
      <View style={styles.carouselHeader}>
        <Text accessibilityRole="header" style={styles.carouselTitle} maxFontSizeMultiplier={1.2}>
          {title}
        </Text>
        <Text style={styles.carouselCount} maxFontSizeMultiplier={1.2}>
          {index + 1} of {routines.length}
        </Text>
      </View>

      {filters}

      <ScrollView
        ref={scroller}
        key={resetKey}
        scrollEnabled={!removingId}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={interval}
        snapToAlignment="start"
        disableIntervalMomentum
        scrollEventThrottle={16}
        onScroll={(e) => {
          const next = Math.round(e.nativeEvent.contentOffset.x / interval);
          const clamped = Math.max(0, Math.min(routines.length - 1, next));
          if (clamped !== index) {
            // A click each time a new card settles into the middle.
            buttonHaptic();
            setIndex(clamped);
          }
        }}
        contentContainerStyle={{ paddingHorizontal: sidePadding, gap: CARD_GAP }}
      >
        {routines.map((routine) => {
          const removing = routine.id === removingId;
          return (
            <Animated.View
              key={routine.id}
              pointerEvents={removing ? 'none' : 'auto'}
              style={
                removing && {
                  width: slot.interpolate({ inputRange: [0, 1], outputRange: [0, cardWidth] }),
                  marginRight: slot.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-CARD_GAP, 0],
                  }),
                }
              }
            >
              <Animated.View
                style={
                  removing && {
                    opacity: pop.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 1, 0] }),
                    transform: [
                      {
                        scale: pop.interpolate({
                          inputRange: [0, 1, 2],
                          outputRange: [1, 1.05, 0.6],
                        }),
                      },
                    ],
                  }
                }
              >
                <RoutineCard
                  routine={routine}
                  width={cardWidth}
                  onStart={onStart}
                  onDelete={onDelete}
                />
              </Animated.View>
            </Animated.View>
          );
        })}
      </ScrollView>

      <View style={styles.dots} accessibilityElementsHidden>
        {routines.map((routine, i) => (
          <View key={routine.id} style={[styles.dot, i === index && styles.dotActive]} />
        ))}
      </View>

      {footer}
    </View>
  );
}

/** Every popular routine in one carousel, narrowed by category chips. */
function FilteredCarousel({
  screenWidth,
  onStart,
  footer,
}: {
  screenWidth: number;
  onStart: (routine: Routine, center: Point) => void;
  footer: ReactNode;
}) {
  const styles = useStyles();
  const [filter, setFilter] = useState<CategoryId | 'all'>('all');
  const routines = useMemo(
    () => (filter === 'all' ? POPULAR_ROUTINES : routinesIn(filter)),
    [filter],
  );
  const chips: { id: CategoryId | 'all'; name: string }[] = [
    { id: 'all', name: 'All' },
    ...CATEGORIES,
  ];
  return (
    <RoutineCarousel
      title="Popular Routines"
      routines={routines}
      resetKey={filter}
      screenWidth={screenWidth}
      onStart={onStart}
      footer={footer}
      filters={
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chips}
          contentContainerStyle={styles.chipsContent}
        >
          {chips.map(({ id, name }) => (
            <HapticPressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: id === filter }}
              onPress={() => setFilter(id)}
              style={({ pressed }) => [
                styles.chip,
                id === filter && styles.chipActive,
                pressed && styles.roundPressed,
              ]}
            >
              <Text
                style={[styles.chipText, id === filter && styles.chipTextActive]}
                maxFontSizeMultiplier={1.2}
              >
                {name}
              </Text>
            </HapticPressable>
          ))}
        </ScrollView>
      }
    />
  );
}

function RoutineCard({
  routine,
  width,
  onStart,
  onDelete,
}: {
  routine: Routine;
  width: number;
  onStart: (routine: Routine, center: Point) => void;
  onDelete?: (routine: Routine) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const preview = routine.exercises.slice(0, CARD_PREVIEW);
  const more = routine.exercises.length - preview.length;
  return (
    <View style={[styles.card, { width }]}>
      <BrandFill style={StyleSheet.absoluteFill} />
      {onDelete && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`Delete ${routine.name}`}
          hitSlop={8}
          onPress={() => onDelete(routine)}
          style={({ pressed }) => [styles.cardDelete, pressed && styles.cardDeletePressed]}
        >
          <TrashIcon color={colors.onPrimary} />
        </HapticPressable>
      )}
      {/* One line each, so a long name can't make this card taller than the others. */}
      <Text
        style={[styles.cardSession, onDelete && styles.cardRoomForDelete]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
      >
        {routine.session}
      </Text>
      <Text
        style={[styles.cardTitle, onDelete && styles.cardRoomForDelete]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        maxFontSizeMultiplier={1.2}
      >
        {routine.name}
      </Text>
      <Text style={styles.cardSummary} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {routine.summary}
      </Text>

      <View style={styles.cardDivider} />

      <View style={styles.cardExercises}>
        {preview.map((exercise, i) => (
          <View key={`${exercise.name}-${i}`} style={styles.cardExercise}>
            <Text style={styles.cardExerciseName} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {exercise.name}
            </Text>
            <Text style={styles.cardExerciseSets} maxFontSizeMultiplier={1.2}>
              {exercise.sets} × {exercise.reps}
            </Text>
          </View>
        ))}
        {/* Every card keeps room for a full preview, so they're all the same height and
            shorter routines just leave space at the bottom. */}
        {Array.from({ length: CARD_PREVIEW - preview.length }, (_, i) => (
          <View
            key={`empty-${i}`}
            style={styles.cardExercise}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.cardExerciseName} maxFontSizeMultiplier={1.2}>
              {' '}
            </Text>
          </View>
        ))}
        <Text
          style={styles.cardMore}
          maxFontSizeMultiplier={1.2}
          accessibilityElementsHidden={more === 0}
          importantForAccessibility={more > 0 ? 'auto' : 'no-hide-descendants'}
        >
          {more > 0 ? `+ ${more} more` : ' '}
        </Text>
      </View>

      <CenterPressable
        accessibilityLabel={`Start ${routine.name}`}
        onPress={(center) => onStart(routine, center)}
        style={styles.cardStart}
        pressedStyle={styles.cardStartPressed}
      >
        <Text style={styles.cardStartText} maxFontSizeMultiplier={1.2}>
          Start Workout
        </Text>
      </CenterPressable>
    </View>
  );
}

type WashProps = {
  origin: Point;
  screenWidth: number;
  screenHeight: number;
  scale: Animated.Value;
  inverse: Animated.AnimatedDivision;
};

/** A circle centered on the button that grows until it covers the farthest screen corner. */
function Wash({ origin: { x, y }, screenWidth, screenHeight, scale, inverse }: WashProps) {
  const styles = useStyles();
  const radius = Math.hypot(Math.max(x, screenWidth - x), Math.max(y, screenHeight - y));
  const size = radius * 2;
  return (
    <Animated.View
      style={[
        styles.wash,
        {
          left: x - radius,
          top: y - radius,
          width: size,
          height: size,
          borderRadius: radius,
          transform: [{ scale }],
        },
      ]}
    >
      <Animated.View style={{ width: size, height: size, transform: [{ scale: inverse }] }}>
        <BrandFill
          style={{
            position: 'absolute',
            left: radius - x,
            top: radius - y,
            width: screenWidth,
            height: screenHeight,
          }}
        />
      </Animated.View>
    </Animated.View>
  );
}

type OptionProps = {
  title: string;
  description?: string;
  /** Called with the button's center, in window coordinates. */
  onPress: (center: Point) => void;
  /** Sweep a highlight across the button every few seconds to draw the eye. */
  shine?: boolean;
};

function Option({ title, description, onPress, shine = false }: OptionProps) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!shine || width === 0) return;
    const animation = Animated.sequence([
      Animated.delay(600),
      Animated.loop(
        Animated.sequence([
          Animated.timing(sweep, {
            toValue: 1,
            duration: SHINE_SWEEP_MS,
            easing: Easing.inOut(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.delay(SHINE_EVERY_MS - SHINE_SWEEP_MS),
        ]),
      ),
    ]);
    sweep.setValue(0);
    animation.start();
    return () => animation.stop();
  }, [shine, width, sweep]);

  return (
    <CenterPressable
      accessibilityHint={description}
      onPress={onPress}
      onLayout={shine ? setWidth : undefined}
      style={styles.option}
      pressedStyle={styles.optionPressed}
    >
      <BrandFill style={StyleSheet.absoluteFill} />
      {shine && width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shine,
            {
              transform: [
                {
                  translateX: sweep.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-SHINE_WIDTH * 2, width + SHINE_WIDTH],
                  }),
                },
                { rotate: '18deg' },
              ],
            },
          ]}
        >
          <LinearGradient
            colors={[
              'rgba(255, 255, 255, 0)',
              'rgba(255, 255, 255, 0.42)',
              'rgba(255, 255, 255, 0)',
            ]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}

      <View style={styles.optionText}>
        <Text style={styles.optionTitle} maxFontSizeMultiplier={1.2}>
          {title}
        </Text>
        {description ? (
          <Text style={styles.optionDescription} maxFontSizeMultiplier={1.2}>
            {description}
          </Text>
        ) : null}
      </View>
    </CenterPressable>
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
    backgroundColor: 'rgba(8, 28, 72, 0.16)',
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  panel: { width: '100%', alignItems: 'center' },
  column: {
    width: '100%',
    maxWidth: 480,
    gap: 10,
    alignItems: 'center',
    paddingHorizontal: 20,
  },

  option: {
    width: '100%',
    minHeight: 72,
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 22,
    borderRadius: 24,
    borderCurve: 'continuous',
    overflow: 'hidden',
    boxShadow: shadows.brand,
  },
  optionPressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  shine: { position: 'absolute', top: -30, bottom: -30, left: 0, width: SHINE_WIDTH },
  optionText: { gap: 3 },
  optionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.onPrimary,
  },
  optionDescription: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.88)',
  },

  controls: { flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 8 },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  roundPressed: { transform: [{ scale: 0.94 }] },

  carousel: { width: '100%', alignItems: 'center' },
  carouselHeader: {
    width: '100%',
    maxWidth: 400,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 36,
    marginBottom: 12,
  },
  carouselTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 22,
    letterSpacing: -0.5,
    color: colors.text,
  },
  carouselCount: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },

  card: {
    padding: 22,
    paddingBottom: 18,
    overflow: 'hidden',
    borderRadius: 30,
    borderCurve: 'continuous',
    boxShadow: shadows.brand,
  },
  cardDelete: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 1,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  cardDeletePressed: { transform: [{ scale: 0.92 }], backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  cardRoomForDelete: { paddingRight: 44 },
  emptyText: {
    maxWidth: 320,
    marginVertical: 30,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: colors.text,
  },
  cardSession: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.onPrimaryMuted,
  },
  cardTitle: {
    marginTop: 6,
    fontFamily: fonts.semiBold,
    fontSize: 26,
    letterSpacing: -0.7,
    color: colors.onPrimary,
  },
  cardSummary: {
    marginTop: 4,
    fontFamily: fonts.medium,
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.88)',
  },
  cardDivider: {
    height: 1,
    marginVertical: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  cardExercises: { gap: 10, marginBottom: 20 },
  cardExercise: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardExerciseName: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimary },
  cardExerciseSets: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
  cardMore: { fontFamily: fonts.medium, fontSize: 14, color: colors.onPrimaryMuted },
  cardStart: {
    marginTop: 'auto',
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    backgroundColor: colors.surface,
  },
  cardStartPressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  cardStartText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.brandAccent },

  dots: { flexDirection: 'row', gap: 6, marginTop: 16, marginBottom: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.iconFaint },
  dotActive: { width: 18, backgroundColor: colors.brandDeep },

  wash: { position: 'absolute', overflow: 'hidden' },

  stepTitle: {
    alignSelf: 'flex-start',
    marginLeft: 4,
    marginBottom: 2,
    fontFamily: fonts.semiBold,
    fontSize: 22,
    letterSpacing: -0.5,
    color: colors.text,
  },

  chips: { flexGrow: 0, marginBottom: 14 },
  chipsContent: { gap: 8, paddingHorizontal: 32 },
  chip: {
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  chipActive: { borderColor: colors.brandDeep, backgroundColor: colors.brandDeep },
  chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  chipTextActive: { color: colors.onPrimary },
  });
}
