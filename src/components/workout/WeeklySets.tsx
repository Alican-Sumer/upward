import { StyleSheet, Text, View } from 'react-native';

import type { MuscleGroupKey } from '../../../shared/exerciseMeta';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MUSCLES: { key: MuscleGroupKey; label: string }[] = [
  { key: 'chest', label: 'Chest' },
  { key: 'back', label: 'Back' },
  { key: 'shoulders', label: 'Shoulders' },
  { key: 'arms', label: 'Arms' },
  { key: 'legs', label: 'Legs' },
  { key: 'core', label: 'Core' },
];

/**
 * Where a muscle's week stands against its set band: far under, part way, nearly there, in the
 * band, or past its top.
 */
export type VolumeStatus = 'low' | 'mid' | 'close' | 'on' | 'over';

export function volumeStatus(sets: number, min: number, max: number): VolumeStatus {
  if (sets > max) return 'over';
  if (sets >= min) return 'on';
  const share = min > 0 ? sets / min : 1;
  if (share >= 0.75) return 'close';
  if (share >= 0.5) return 'mid';
  return 'low';
}

// Three colours only: brand blue (on track), slate (under) and the neutral grid grey, with the
// target band's empty dots a faint wash of the same blue.
const BLUE = '#007BF5';
const BAND = 'rgba(0, 123, 245, 0.16)';

// One dot per set, capped so a high band still fits the row.
const MAX_DOTS = 20;

function formatSets(sets: number) {
  return sets % 1 === 0 ? String(sets) : sets.toFixed(1);
}

/**
 * The weekly sets card: one row per muscle on a dot matrix, one dot per set. Dots light blue
 * once the muscle is in its band and slate while it's under; the band's empty dots are tinted.
 */
export function WeeklySetsCard({
  volume,
  min,
  max,
  cut,
  title = 'Weekly sets',
}: {
  volume: Record<MuscleGroupKey, number>;
  min: number;
  max: number;
  /** Lose-fat goal: the badge reads "Cut · …". */
  cut?: boolean;
  title?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const dots = Math.min(MAX_DOTS, Math.max(max, 1));
  const perDot = Math.max(max, 1) / dots;
  const bandFrom = Math.floor(min / perDot); // first dot inside the band

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title} maxFontSizeMultiplier={1.15}>
          {title}
        </Text>
        <Text style={styles.badge} maxFontSizeMultiplier={1.15}>
          {cut ? 'Cut · ' : ''}
          {min}–{max} sets
        </Text>
      </View>

      <View style={styles.rows}>
        {MUSCLES.map(({ key, label }) => {
          const sets = Math.round((volume[key] ?? 0) * 10) / 10;
          const status = volumeStatus(sets, min, max);
          const onTrack = status === 'on' || status === 'over';
          const color = onTrack ? BLUE : colors.icon;
          const filled = Math.min(sets / perDot, dots);
          return (
            <View
              key={key}
              style={styles.row}
              accessible
              accessibilityLabel={`${label}: ${sets} sets this week, goal ${min} to ${max}${
                status === 'over' ? ', over the goal' : ''
              }`}
            >
              <Text style={styles.label} maxFontSizeMultiplier={1.15}>
                {label}
              </Text>
              <View style={styles.dotRow}>
                {Array.from({ length: dots }, (_, i) => {
                  // A set lights its dot; half a set lights it at half strength.
                  const fill = Math.max(0, Math.min(1, filled - i));
                  return (
                    <View key={i} style={styles.dotSlot}>
                      <View
                        style={[
                          styles.dot,
                          i >= bandFrom && styles.dotBand,
                          fill > 0 && { backgroundColor: color, opacity: fill < 1 ? 0.45 : 1 },
                        ]}
                      />
                    </View>
                  );
                })}
              </View>
              <Text style={[styles.count, onTrack && styles.countOn]} maxFontSizeMultiplier={1.15}>
                {formatSets(sets)}
                {status === 'over' ? <Text style={styles.countOver}>↑</Text> : null}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: BLUE }]} />
          <Text style={styles.legendText} maxFontSizeMultiplier={1.15}>
            On track
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: colors.icon }]} />
          <Text style={styles.legendText} maxFontSizeMultiplier={1.15}>
            Under
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: BAND }]} />
          <Text style={styles.legendText} maxFontSizeMultiplier={1.15}>
            Target {min}–{max}
          </Text>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      padding: 16,
      borderRadius: 22,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      boxShadow: colors.cardShadow,
    },
    head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
    title: { fontFamily: fonts.display, fontSize: 18, letterSpacing: -0.3, color: colors.text },
    badge: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon, fontVariant: ['tabular-nums'] },
    rows: { marginTop: 14, gap: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    label: { width: 70, fontFamily: fonts.medium, fontSize: 13, color: colors.text },
    dotRow: { flex: 1, flexDirection: 'row' },
    dotSlot: { flex: 1, alignItems: 'center' },
    dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.surfaceBorder },
    dotBand: { backgroundColor: BAND },
    count: {
      width: 32,
      textAlign: 'right',
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    countOn: { color: colors.text, fontFamily: fonts.semiBold },
    countOver: { color: colors.icon, fontSize: 11 },
    legend: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 7, height: 7, borderRadius: 3.5 },
    legendText: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },
  });
