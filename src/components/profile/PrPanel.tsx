import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { type PersonalRecord, recordWhen } from '../../personalRecords';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.15;

/**
 * One personal best as a glassy panel: the lift's figure in brand blue, the weight big, the
 * lift under it. The hairline border is a gradient that lights up at the top-left corner (and
 * a little at the bottom-right), and a soft brand-blue sheen fades in from the same corner.
 */
export function PrPanel({ record }: { record: PersonalRecord }) {
  const styles = useThemedStyles(createStyles);
  const { isDark } = useTheme();
  const rim = isDark
    ? (['rgba(125, 182, 255, 0.6)', 'rgba(140, 180, 255, 0.12)', 'rgba(140, 180, 255, 0.12)', 'rgba(18, 181, 245, 0.32)'] as const)
    : (['rgba(0, 123, 245, 0.42)', 'rgba(21, 40, 70, 0.07)', 'rgba(21, 40, 70, 0.07)', 'rgba(18, 181, 245, 0.26)'] as const);
  const sheen = isDark
    ? (['rgba(60, 140, 255, 0.16)', 'rgba(60, 140, 255, 0)'] as const)
    : (['rgba(0, 123, 245, 0.08)', 'rgba(0, 123, 245, 0)'] as const);
  const weight = Number.isInteger(record.weight) ? String(record.weight) : record.weight.toFixed(1);
  const unitName = record.unit === 'kg' ? 'kilograms' : 'pounds';
  const when = recordWhen(record.daysAgo);
  return (
    <View
      style={styles.panel}
      accessible
      accessibilityLabel={`${record.lift}, ${weight} ${unitName} for ${record.reps}, ${when}`}
    >
      <LinearGradient colors={rim} locations={[0, 0.38, 0.72, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.rim}>
        <View style={styles.inner}>
          <LinearGradient
            colors={sheen}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.75, y: 0.75 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.valueRow}>
            <Text style={styles.value} numberOfLines={1} maxFontSizeMultiplier={1}>
              {weight}
            </Text>
            <Text style={styles.unit} maxFontSizeMultiplier={1}>
              {record.unit}
            </Text>
          </View>
          <Text style={styles.lift} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {record.lift}
          </Text>
          <Text style={styles.meta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {record.reps} {record.reps === 1 ? 'rep' : 'reps'}
            {' · '}
            <Text style={styles.when}>{when}</Text>
          </Text>
        </View>
      </LinearGradient>
    </View>
  );
}

/** Records two to a row; an odd last one keeps its half, with an empty cell beside it. */
export function PrGrid({ records }: { records: readonly PersonalRecord[] }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.grid}>
      {records.map((record) => (
        <PrPanel key={record.lift.toLowerCase()} record={record} />
      ))}
      {records.length % 2 === 1 && <View style={styles.filler} />}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    filler: { flexGrow: 1, flexBasis: '45%' },
    panel: {
      flexGrow: 1,
      flexBasis: '45%',
      borderRadius: 24,
      borderCurve: 'continuous',
      boxShadow: colors.floatingShadow,
    },
    // The gradient shows only as the 1pt ring around `inner`: the panel's hairline border.
    rim: { padding: 1, borderRadius: 24, borderCurve: 'continuous' },
    inner: {
      overflow: 'hidden',
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 15,
      borderRadius: 23,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
    },
    // Bare figure, no tile; nudged left so its drawing lines up with the text below.
    valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
    value: {
      // The black italic leans past its own box on both sides; the padding keeps the first and
      // last digits whole, and the negative margin keeps the number flush with the label.
      paddingHorizontal: 4,
      marginLeft: -4,
      fontFamily: fonts.display,
      fontSize: 32,
      lineHeight: 38,
      letterSpacing: -1,
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    unit: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.icon },
    lift: { marginTop: 2, fontFamily: fonts.medium, fontSize: 14, letterSpacing: -0.1, color: colors.icon },
    meta: { marginTop: 3, fontFamily: fonts.medium, fontSize: 12, color: colors.iconFaint },
    when: { fontFamily: fonts.semiBold, color: colors.brandAccent },
  });
}
