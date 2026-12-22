import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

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
import { HapticPressable } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MUSCLE_ORDER: { key: MuscleGroupKey; label: string }[] = [
  { key: 'chest', label: 'Chest' },
  { key: 'back', label: 'Back' },
  { key: 'shoulders', label: 'Shoulders' },
  { key: 'arms', label: 'Arms' },
  { key: 'legs', label: 'Legs' },
  { key: 'core', label: 'Core' },
];

const CHART_W = 280;
const CHART_H = 88;
const CHART_PAD = 10;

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
 * 3) e1RM + EWMA trend sparkline per lift (gold highlight when at peak)
 */
export function ProgressionInsights({ userId, tier, goal, unit }: Props) {
  const { colors } = useTheme();
  const styles = useStyles();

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

  const band = weeklyVolumeBand(tier, goal);
  const activeTrend = trends.find((t) => t.exerciseName === selectedLift) ?? trends[0] ?? null;
  const hasAnyVolume = volume !== null && Object.values(volume).some((v) => v > 0);

  if (!hasAnyVolume && trends.length === 0 && !deload) return null;

  return (
    <View style={styles.container}>
      {deload && !deloadDismissed && (
        <View style={styles.deloadCard} accessibilityRole="summary">
          <View style={styles.deloadHeader}>
            <Text style={styles.deloadTitle} maxFontSizeMultiplier={1.15}>
              {deload.headline}
            </Text>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss deload suggestion"
              hitSlop={8}
              onPress={() => setDeloadDismissed(true)}
            >
              <Text style={styles.dismissText} maxFontSizeMultiplier={1.15}>
                Skip
              </Text>
            </HapticPressable>
          </View>
          <Text style={styles.deloadReason} maxFontSizeMultiplier={1.15}>
            {deload.reason}
          </Text>
          <Text style={styles.deloadProtocol} maxFontSizeMultiplier={1.15}>
            {deload.protocol}
          </Text>
        </View>
      )}

      {volume && hasAnyVolume && (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle} maxFontSizeMultiplier={1.15}>
              Weekly sets
            </Text>
            <Text style={styles.cardBadge} maxFontSizeMultiplier={1.15}>
              {goal === 'loseFat' ? 'Cut · ' : ''}
              {band.min}–{band.max} goal
            </Text>
          </View>
          <View style={styles.bars}>
            {MUSCLE_ORDER.map(({ key, label }) => {
              const sets = Math.round((volume[key] ?? 0) * 10) / 10;
              const pct = Math.min(100, Math.round((sets / Math.max(band.max, 1)) * 100));
              const inSweetSpot = sets >= band.min;
              return (
                <View key={key} style={styles.barRow}>
                  <Text style={styles.barLabel} maxFontSizeMultiplier={1.15}>
                    {label}
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${pct}%` },
                        inSweetSpot && styles.barFillSweetSpot,
                      ]}
                    />
                  </View>
                  <Text
                    style={[styles.barCount, inSweetSpot && styles.barCountSweetSpot]}
                    maxFontSizeMultiplier={1.15}
                  >
                    {sets % 1 === 0 ? sets : sets.toFixed(1)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {activeTrend && (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle} maxFontSizeMultiplier={1.15}>
              Strength trend
            </Text>
            <View style={[styles.trendBadge, activeTrend.atPeak && styles.trendBadgeGold]}>
              <Text
                style={[styles.trendBadgeText, activeTrend.atPeak && styles.trendBadgeTextGold]}
                maxFontSizeMultiplier={1.15}
              >
                {activeTrend.atPeak
                  ? `Peak · ${Math.round(activeTrend.latestEwma)} ${unit}`
                  : `${activeTrend.changePct >= 0 ? '+' : ''}${activeTrend.changePct}%`}
              </Text>
            </View>
          </View>

          {trends.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {trends.map((item) => {
                const selected = item.exerciseName === activeTrend.exerciseName;
                return (
                  <HapticPressable
                    key={item.exerciseName}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setSelectedLift(item.exerciseName)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.chipText, selected && styles.chipTextSelected]}
                      maxFontSizeMultiplier={1.1}
                    >
                      {item.exerciseName}
                    </Text>
                  </HapticPressable>
                );
              })}
            </ScrollView>
          )}

          <TrendSparkline
            trend={activeTrend}
            lineColor={activeTrend.atPeak ? colors.gold : colors.primary}
            dotColor={colors.brandAccent}
          />
          <Text style={styles.trendCaption} maxFontSizeMultiplier={1.15}>
            Estimated max: {Math.round(activeTrend.latestEwma)} {unit} (smoothed across{' '}
            {activeTrend.points.length} sessions)
          </Text>
        </View>
      )}
    </View>
  );
}

function TrendSparkline({
  trend,
  lineColor,
  dotColor,
}: {
  trend: ExerciseTrendSummary;
  lineColor: string;
  dotColor: string;
}) {
  const values = trend.points.flatMap((p) => [p.rawE1rm, p.ewma]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);

  const xAt = (i: number) =>
    CHART_PAD + (i / Math.max(trend.points.length - 1, 1)) * (CHART_W - CHART_PAD * 2);
  const yAt = (v: number) => CHART_H - CHART_PAD - ((v - min) / span) * (CHART_H - CHART_PAD * 2);

  const ewmaLine = trend.points.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.ewma).toFixed(1)}`).join(' ');

  return (
    <View style={{ alignItems: 'center', marginTop: 10 }}>
      <Svg width="100%" height={CHART_H} viewBox={`0 0 ${CHART_W} ${CHART_H}`}>
        <Polyline
          points={ewmaLine}
          fill="none"
          stroke={lineColor}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {trend.points.map((p, i) => (
          <Circle
            key={`${p.workoutId}-${i}`}
            cx={xAt(i)}
            cy={yAt(p.rawE1rm)}
            r={3.5}
            fill={dotColor}
          />
        ))}
      </Svg>
    </View>
  );
}

const useStyles = () => useThemedStyles(createStyles);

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
    bars: { marginTop: 12, gap: 8 },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    barLabel: {
      width: 72,
      fontFamily: fonts.medium,
      fontSize: 13.5,
      color: colors.text,
    },
    barTrack: {
      flex: 1,
      height: 10,
      borderRadius: 5,
      overflow: 'hidden',
      backgroundColor: colors.tile,
    },
    barFill: {
      height: '100%',
      borderRadius: 5,
      backgroundColor: colors.primary,
    },
    barFillSweetSpot: { backgroundColor: colors.gold },
    barCount: {
      width: 30,
      textAlign: 'right',
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.icon,
    },
    barCountSweetSpot: { color: colors.goldText },
    trendBadge: {
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 999,
      backgroundColor: colors.tile,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    trendBadgeGold: {
      backgroundColor: colors.goldTint,
      borderColor: colors.goldBorder,
      boxShadow: colors.goldShadow,
    },
    trendBadgeText: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.text,
    },
    trendBadgeTextGold: { color: colors.goldText },
    chips: { marginTop: 10, gap: 6, paddingRight: 4 },
    chip: {
      maxWidth: 160,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 999,
      backgroundColor: colors.tile,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    chipSelected: {
      backgroundColor: colors.brandTint,
      borderColor: colors.brandBorder,
    },
    chipText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon },
    chipTextSelected: { color: colors.brandAccent, fontFamily: fonts.semiBold },
    trendCaption: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.icon,
    },
    deloadCard: {
      padding: 16,
      borderRadius: 22,
      borderCurve: 'continuous',
      backgroundColor: colors.goldTint,
      borderWidth: 1,
      borderColor: colors.goldBorder,
      boxShadow: colors.goldShadow,
      gap: 4,
    },
    deloadHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    deloadTitle: {
      fontFamily: fonts.display,
      fontSize: 17,
      color: colors.goldText,
    },
    dismissText: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.goldText,
    },
    deloadReason: {
      fontFamily: fonts.medium,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.text,
    },
    deloadProtocol: {
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.goldText,
    },
  });
