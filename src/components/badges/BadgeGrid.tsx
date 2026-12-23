import { StyleSheet, Text, View } from 'react-native';

import { BadgeMedal, TIER_NAMES } from './BadgeMedal';
import { badgeCategory, badgeShape } from '../../badges/definitions';
import type { BadgeStatus } from '../../badges/store';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.3;
const MEDAL_SIZE = 84;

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

/**
 * Large medals in rows of three, each with only its name under it. Earned medals wear their
 * tier colours; ones still in progress are drawn as a quiet grey outline with a muted name.
 */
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
      <View style={!earned && styles.medalLocked}>
        <BadgeMedal
          shape={badgeShape(badge)}
          tier={badge.tier}
          mark={badge.mark}
          earned={earned}
          size={MEDAL_SIZE}
        />
      </View>
      <Text
        style={[styles.name, !earned && styles.nameLocked]}
        numberOfLines={2}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {badge.name}
      </Text>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 20 },
    tile: { width: '33.33%', alignItems: 'center', paddingHorizontal: 4 },
    medalLocked: { opacity: 0.75 },
    name: {
      marginTop: 10,
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      letterSpacing: -0.1,
      color: colors.text,
      textAlign: 'center',
    },
    nameLocked: { fontFamily: fonts.medium, color: colors.iconFaint },
  });
}
