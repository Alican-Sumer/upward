import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MuscleGroupKey } from '../../../shared/exerciseMeta';
import {
  type ActiveDeloadRecommendation,
  type ExperienceTier,
  type TrainingGoal,
  weeklyVolumeBand,
} from '../../../shared/progression';
import {
  type ExerciseTrendSummary,
  loadDeloadCheck,
  loadExerciseTrends,
  loadWeeklyFractionalVolume,
  subscribeWorkoutDataChanges,
} from '../../workoutHistory';
import { TrendChart, type TrendChartPoint } from '../charts/TrendChart';
import { HapticPressable } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { ProgressionNudge } from './ProgressionUI';
import { WeeklySetsCard } from './WeeklySets';



type Props = {
  userId: string;
  tier: ExperienceTier;
  goal: TrainingGoal;
  unit: 'kg' | 'lb';
};

/**
 * Milestone 2 insights mounted on My Workouts:
 * 1) Optional Active Deload banner when >=2 compound lifts dip >=4%
 * 2) Fractional weekly muscle-volume bars vs. experience sweet spot
 * 3) e1RM + EWMA trend chart per lift
 */
export function ProgressionInsights({ userId, tier, goal, unit }: Props) {
  const [volume, setVolume] = useState<Record<MuscleGroupKey, number> | null>(null);
  const [trends, setTrends] = useState<ExerciseTrendSummary[]>([]);
  const [selectedLift, setSelectedLift] = useState<string | null>(null);
  const [deload, setDeload] = useState<ActiveDeloadRecommendation | null>(null);
  const [deloadDismissed, setDeloadDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      Promise.all([
        loadWeeklyFractionalVolume(userId, 7),
        loadExerciseTrends(userId, unit, tier, 6),
        loadDeloadCheck(userId, unit, tier),
      ])
        .then(([vol, trendList, deloadRec]) => {
          if (!active) return;
          setVolume(vol);
          setTrends(trendList);
          setSelectedLift((prev) =>
            prev && trendList.some((t) => t.exerciseName === prev)
              ? prev
              : (trendList[0]?.exerciseName ?? null),
          );
          setDeload(deloadRec);
        })
        .catch((error) => console.warn('Could not load progression insights', error));
    };
    refresh();
    const unsubscribe = subscribeWorkoutDataChanges(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, unit, tier]);

  return (
    <ProgressionInsightsView
      tier={tier}
      goal={goal}
      unit={unit}
      volume={volume}
      trends={trends}
      deload={deloadDismissed ? null : deload}
      selectedLift={selectedLift}
      onSelectLift={setSelectedLift}
      onDismissDeload={() => setDeloadDismissed(true)}
    />
  );
}

export type ProgressionInsightsViewProps = {
  tier: ExperienceTier;
  goal: TrainingGoal;
  unit: 'kg' | 'lb';
  /** Fractional weekly sets per muscle group, or null while loading. */
  volume: Record<MuscleGroupKey, number> | null;
  trends: ExerciseTrendSummary[];
  /** The recharge-week suggestion; pass null once dismissed. */
  deload: ActiveDeloadRecommendation | null;
  selectedLift: string | null;
  onSelectLift: (exerciseName: string) => void;
  onDismissDeload: () => void;
  /** "Now" for the chart's range cut-offs (the dev gallery pins it). Default Date.now(). */
  now?: number;
};

/** The insights render on its own, with every input passed in (used by the dev gallery too). */
export function ProgressionInsightsView({
  tier,
  goal,
  unit,
  volume,
  trends,
  deload,
  selectedLift,
  onSelectLift,
  onDismissDeload,
  now,
}: ProgressionInsightsViewProps) {
  const styles = useThemedStyles(createStyles);

  const band = weeklyVolumeBand(tier, goal);
  const activeTrend = trends.find((t) => t.exerciseName === selectedLift) ?? trends[0] ?? null;
  const hasAnyVolume = volume !== null && Object.values(volume).some((v) => v > 0);
  const chartPoints = useMemo<TrendChartPoint[]>(
    () => activeTrend?.points.map((p) => ({ t: p.completedAt, value: p.ewma })) ?? [],
    [activeTrend],
  );

  if (!hasAnyVolume && trends.length === 0 && !deload) return null;

  return (
    <View style={styles.container}>
      {deload && (
        <ProgressionNudge
          title={deload.headline}
          subtitle={deload.reason}
          detail={deload.protocol}
          dismissLabel="Skip"
          onDismiss={onDismissDeload}
          dismissAccessibilityLabel="Dismiss deload suggestion"
        />
      )}

      {volume && hasAnyVolume && (
        <WeeklySetsCard volume={volume} min={band.min} max={band.max} cut={goal === 'loseFat'} />
      )}

      {activeTrend && (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle} maxFontSizeMultiplier={1.15}>
              Strength trend
            </Text>
          </View>

          {trends.length > 1 && (
            <ChipRow>
              {trends.map((item) => (
                <LiftChip
                  key={item.exerciseName}
                  name={item.exerciseName}
                  selected={item.exerciseName === activeTrend.exerciseName}
                  onPress={() => onSelectLift(item.exerciseName)}
                />
              ))}
            </ChipRow>
          )}

          <TrendChart
            style={styles.chart}
            points={chartPoints}
            unit={unit}
            title="Estimated max"
            now={now}
            formatValue={(v) => String(Math.round(v))}
          />
        </View>
      )}
    </View>
  );
}

// How wide the soft fade is where chips scroll under the card's edge.
const CHIP_FADE = 36;

/**
 * The lift selector's scrolling row. Chips scroll off softly under a fade at either edge (shown
 * only when there's more that way), instead of being sliced off flat at the card's border.
 */
function ChipRow({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useRef({ offset: 0, content: 0, width: 0 });
  const update = () => {
    const { offset, content, width } = measure.current;
    const left = offset > 2;
    const right = offset + width < content - 2;
    setEdges((current) => (current.left === left && current.right === right ? current : { left, right }));
  };
  const solid = colors.surface;
  const clear = `${colors.surface}00`;
  return (
    <View style={styles.chipScroll}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        scrollEventThrottle={16}
        onScroll={(event) => {
          measure.current.offset = event.nativeEvent.contentOffset.x;
          update();
        }}
        onContentSizeChange={(width) => {
          measure.current.content = width;
          update();
        }}
        onLayout={(event) => {
          measure.current.width = event.nativeEvent.layout.width;
          update();
        }}
      >
        {children}
      </ScrollView>
      {edges.left && (
        <LinearGradient
          pointerEvents="none"
          colors={[solid, solid, clear]}
          locations={[0, 0.3, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.chipFade, { left: 0 }]}
        />
      )}
      {edges.right && (
        <LinearGradient
          pointerEvents="none"
          colors={[clear, solid, solid]}
          locations={[0, 0.7, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.chipFade, { right: 0 }]}
        />
      )}
    </View>
  );
}

/** One lift in the selector: brand gradient with a sheen when selected, light glass otherwise. */
function LiftChip({ name, selected, onPress }: { name: string; selected: boolean; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={name}
      onPress={onPress}
      style={({ pressed }) => [styles.chipOuter, pressed && styles.chipPressed]}
    >
      {selected ? (
        <LinearGradient colors={colors.brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.chip}>
          <Text numberOfLines={1} style={[styles.chipText, styles.chipTextSelected]} maxFontSizeMultiplier={1.1}>
            {name}
          </Text>
        </LinearGradient>
      ) : (
        <View style={[styles.chip, styles.chipPlain]}>
          <Text numberOfLines={1} style={styles.chipText} maxFontSizeMultiplier={1.1}>
            {name}
          </Text>
        </View>
      )}
    </HapticPressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { marginTop: 16, gap: 12 },
    card: {
      padding: 16,
      borderRadius: 22,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      boxShadow: colors.cardShadow,
    },
    cardHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    cardTitle: {
      fontFamily: fonts.display,
      fontSize: 18,
      letterSpacing: -0.3,
      color: colors.text,
    },
    cardBadge: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.icon,
    },
    chipScroll: { marginTop: 12, marginHorizontal: -16 },
    chipFade: { position: 'absolute', top: 0, bottom: 0, width: CHIP_FADE },
    chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 4 },
    chipOuter: { borderRadius: 13, borderCurve: 'continuous' },
    chipPressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
    chip: {
      maxWidth: 190,
      overflow: 'hidden',
      paddingVertical: 8,
      paddingHorizontal: 13,
      borderRadius: 13,
      borderCurve: 'continuous',
    },
    chipPlain: { backgroundColor: colors.tile },
    chipText: { fontFamily: fonts.semiBold, fontSize: 13, letterSpacing: -0.1, color: colors.icon },
    chipTextSelected: { color: '#FFFFFF' },
    chart: { marginTop: 14 },
  });
