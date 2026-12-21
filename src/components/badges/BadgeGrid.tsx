import { StyleSheet, Text, View } from 'react-native';

import { BadgeMedal, TIER_NAMES } from './BadgeMedal';
import { badgeCategory, badgeShape, compact } from '../../badges/definitions';
import type { BadgeStatus } from '../../badges/store';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.3;

function earnedOn(at: number) {
  return new Date(at).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Earned ones first by how recently, then the locked ones closest to unlocking. */
export function featuredBadges(badges: readonly BadgeStatus[], count: number) {
  const earned = badges
    .filter((status) => status.earnedAt !== null)
    .sort((a, b) => b.earnedAt! - a.earnedAt!);
  const next = badges
    .filter((status) => status.earnedAt === null)
    .sort((a, b) => b.value / b.badge.threshold - a.value / a.badge.threshold);
  const recent = earned.slice(0, Math.min(earned.length, Math.max(3, count - next.length)));
  return [...recent, ...next].slice(0, count);
}

export function BadgeGrid({ badges }: { badges: readonly BadgeStatus[] }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.grid}>
      {badges.map((status) => (
        <BadgeTile key={status.badge.id} status={status} />
      ))}
    </View>
  );
}

function BadgeTile({ status }: { status: BadgeStatus }) {
  const styles = useThemedStyles(createStyles);
  const { badge, earnedAt, value } = status;
  const earned = earnedAt !== null;
  const unit = badgeCategory(badge).unit;
  const progress = Math.min(1, value / badge.threshold);
  return (
    <View
      style={styles.tile}
      accessible
      accessibilityLabel={
        earned
          ? `${badge.name}, ${TIER_NAMES[badge.tier]}, ${badge.detail}, earned ${earnedOn(earnedAt)}`
          : `${badge.name}, locked, ${badge.detail}, ${unit(value)} of ${unit(badge.threshold)}`
      }
    >
      <BadgeMedal shape={badgeShape(badge)} tier={badge.tier} mark={badge.mark} earned={earned} />
      <Text
        style={[styles.name, !earned && styles.nameLocked]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {badge.name}
      </Text>
      <Text style={styles.detail} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {badge.detail}
      </Text>
      {earned ? (
        <Text style={styles.when} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {earnedOn(earnedAt)}
        </Text>
      ) : (
        <View style={styles.progress}>
          <View style={styles.track}>
            <View
              style={[styles.fill, { width: `${Math.max(progress * 100, progress > 0 ? 6 : 0)}%` }]}
            />
          </View>
          <Text style={styles.count} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {compact(Math.min(value, badge.threshold))} / {compact(badge.threshold)}
          </Text>
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', rowGap: 18 },
    tile: { width: '33.33%', alignItems: 'center', paddingHorizontal: 4 },
    name: {
      marginTop: 10,
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.text,
      textAlign: 'center',
    },
    nameLocked: { color: colors.icon },
    detail: {
      marginTop: 1,
      minHeight: 30,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      color: colors.iconFaint,
      textAlign: 'center',
    },
    when: {
      marginTop: 4,
      fontFamily: fonts.semiBold,
      fontSize: 11,
      color: colors.brandAccent,
    },
    progress: { marginTop: 6, width: '78%', alignItems: 'center', gap: 4 },
    track: {
      alignSelf: 'stretch',
      height: 5,
      overflow: 'hidden',
      borderRadius: 3,
      backgroundColor: colors.tile,
    },
    fill: { height: '100%', borderRadius: 3, backgroundColor: colors.primary },
    count: {
      fontFamily: fonts.medium,
      fontSize: 10.5,
      color: colors.iconFaint,
      fontVariant: ['tabular-nums'],
    },
  });
}
