import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BadgeCarousel, BadgeDetailSheet, ProgressBar } from './BadgeCards';
import { BadgeMedal, TIER_NAMES } from './BadgeMedal';
import { BADGE_CATEGORIES, type BadgeMetric, type BadgeTier } from '../../badges/definitions';
import { type BadgeStatus, useBadges } from '../../badges/store';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronLeftIcon } from '../common/icons';
import { useBrandRefresh } from '../common/PullRefresh';
import { HERO_RADIUS, HeroBackdrop, useHeroBanner } from '../profile/ProfileBanner';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const SECTIONS: { title: string; metrics: BadgeMetric[] }[] = [
  { title: 'Showing up', metrics: ['workouts', 'hoursTrained', 'longSessions'] },
  { title: 'Streaks', metrics: ['dayStreak', 'weekStreak', 'bigWeeks', 'bigMonths'] },
  { title: 'Strength', metrics: ['prs', 'heaviestKg', 'volumeKg', 'reps'] },
  { title: 'With friends', metrics: ['partyWorkouts', 'partyFriends'] },
  {
    title: 'Habits',
    metrics: ['earlyWorkouts', 'lateWorkouts', 'weekendWorkouts', 'exercises', 'comebacks'],
  },
  { title: 'Milestones', metrics: ['daysSinceFirst'] },
];

const TIERS: BadgeTier[] = [1, 2, 3, 4];
const order = new Map(BADGE_CATEGORIES.map((category, i) => [category.id, i]));

/** Earned first (newest first), then locked in the order they'll unlock. */
function sortSection(items: BadgeStatus[]) {
  return items.sort((a, b) => {
    if ((a.earnedAt === null) !== (b.earnedAt === null)) return a.earnedAt === null ? 1 : -1;
    if (a.earnedAt !== null && b.earnedAt !== null) return b.earnedAt - a.earnedAt;
    return (
      order.get(a.badge.metric)! - order.get(b.badge.metric)! ||
      a.badge.threshold - b.badge.threshold
    );
  });
}

export function BadgesScreen() {
  const { loaded, badges, earnedCount } = useBadges();
  return <BadgesView loaded={loaded} badges={badges} earnedCount={earnedCount} />;
}

export function BadgesView({
  loaded,
  badges,
  earnedCount,
}: {
  loaded: boolean;
  badges: BadgeStatus[];
  earnedCount: number;
}) {
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const [open, setOpen] = useState<BadgeStatus | null>(null);
  // Same pull as the Profile page: the hero picture stretches down behind a white spinner.
  const { refreshControl } = useBrandRefresh();
  const hero = useHeroBanner(insets.top + 250);

  const earned = badges.filter((status) => status.earnedAt !== null);
  const recent = [...earned].sort((a, b) => b.earnedAt! - a.earnedAt!).slice(0, 8);
  // The next step in each family, closest first: one per stat, so it isn't all workouts.
  const nextByMetric = new Map<BadgeMetric, BadgeStatus>();
  for (const status of badges) {
    if (status.earnedAt !== null) continue;
    const current = nextByMetric.get(status.badge.metric);
    if (!current || status.badge.threshold < current.badge.threshold) {
      nextByMetric.set(status.badge.metric, status);
    }
  }
  const upNext = [...nextByMetric.values()]
    .sort((a, b) => b.value / b.badge.threshold - a.value / a.badge.threshold)
    .slice(0, 6);

  return (
    <View style={styles.screen}>
      {/* The Profile hero, behind the scroll view so the refresh spinner stays on top. */}
      <HeroBackdrop scrollY={hero.scrollY} height={hero.height} />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        scrollEventThrottle={16}
        onScroll={hero.onScroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 36 }]}
      >
        <View style={[styles.header, { paddingTop: insets.top + 8 }]} onLayout={hero.onLayout}>
          <View style={styles.topBar}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={6}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
              style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
            >
              <ChevronLeftIcon color={colors.onPrimary} size={22} />
            </HapticPressable>
            <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.1}>
              Badges
            </Text>
            <View style={styles.backSpacer} />
          </View>

          <View
            style={styles.hero}
            accessible
            accessibilityLabel={`${earnedCount} of ${badges.length} badges earned`}
          >
            <View style={styles.heroLine}>
              <Text style={styles.heroValue} maxFontSizeMultiplier={1}>
                {earnedCount}
              </Text>
              <Text style={styles.heroTotal} maxFontSizeMultiplier={1.1}>
                of {badges.length} earned
              </Text>
            </View>
            <ProgressBar
              light
              progress={badges.length ? earnedCount / badges.length : 0}
              style={styles.heroBar}
            />
          </View>

          <View style={styles.tiers}>
            {TIERS.map((tier) => (
              <View
                key={tier}
                style={styles.tierChip}
                accessible
                accessibilityLabel={`${TIER_NAMES[tier]}: ${
                  earned.filter((status) => status.badge.tier === tier).length
                }`}
              >
                <BadgeMedal shape="hexagon" tier={tier} mark="" earned size={22} />
                <View>
                  <Text style={styles.tierCount} maxFontSizeMultiplier={1.1}>
                    {earned.filter((status) => status.badge.tier === tier).length}
                  </Text>
                  <Text style={styles.tierName} maxFontSizeMultiplier={1.1}>
                    {TIER_NAMES[tier]}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.sheet}>
          {!loaded ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : (
            <>
              <BadgeCarousel title="Recently earned" items={recent} onOpen={setOpen} />
              <BadgeCarousel title="Up next" items={upNext} wide onOpen={setOpen} />
              {SECTIONS.map((section) => {
                const items = sortSection(
                  badges.filter((status) => section.metrics.includes(status.badge.metric)),
                );
                const done = items.filter((status) => status.earnedAt !== null).length;
                return (
                  <BadgeCarousel
                    key={section.title}
                    title={section.title}
                    meta={`${done} of ${items.length}`}
                    items={items}
                    onOpen={setOpen}
                  />
                );
              })}
            </>
          )}
        </View>
      </Animated.ScrollView>
      <BadgeDetailSheet status={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1 },
    // Transparent, shaped like the Profile hero: the picture comes from HeroBackdrop behind.
    header: {
      paddingHorizontal: 18,
      paddingBottom: 22,
      borderBottomLeftRadius: HERO_RADIUS,
      borderBottomRightRadius: HERO_RADIUS,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    topBar: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
    },
    back: {
      width: 40,
      height: 40,
      alignItems: 'flex-start',
      justifyContent: 'center',
      // A bare chevron, lined up with the content edge; the tap area stays 40pt.
      marginLeft: -4,
    },
    backPressed: { opacity: 0.5 },
    backSpacer: { width: 40 },
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 17,
      letterSpacing: -0.3,
      color: colors.onPrimary,
    },
    hero: { width: '100%', maxWidth: 520, alignSelf: 'center', marginTop: 26 },
    heroLine: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
    heroValue: {
      // The black italic leans past its own box; padding keeps the last digit whole.
      paddingRight: 6,
      fontFamily: fonts.display,
      fontSize: 64,
      lineHeight: 72,
      letterSpacing: -2,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    heroTotal: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimaryMuted },
    heroBar: { marginTop: 10 },
    tiers: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      marginTop: 18,
      flexDirection: 'row',
      gap: 8,
    },
    tierChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 9,
      paddingHorizontal: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    tierCount: {
      fontFamily: fonts.display,
      fontSize: 16,
      lineHeight: 19,
      color: colors.onPrimary,
    },
    tierName: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.onPrimaryMuted },
    sheet: { flexGrow: 1, paddingTop: 6 },
    loading: { marginTop: 48 },
  });
}
