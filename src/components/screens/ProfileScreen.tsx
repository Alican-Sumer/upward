import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFill } from '../common/BrandFill';
import { FlameIcon } from '../common/Flame';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronRightIcon, DumbbellIcon, SettingsIcon } from '../common/icons';
import { OverscrollBackdrop, useBrandRefresh } from '../common/PullRefresh';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useAuth } from '../providers/AuthProvider';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { useWorkoutDays } from '../providers/useWorkoutDays';
import { COMPETITORS, CURRENT_LEAGUE, LEAGUES } from '../../leaderboardData';
// Level, XP, points, records and badges are still mock until the backend tracks them.
import { BADGES, type Badge, PERSONAL_RECORDS, PROFILE } from '../../profileData';
import { localDayKey, workoutStreak } from '../../workoutDays';
import { fonts, shadows, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

const MAX_FONT_SCALE = 1.15;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function formatNumber(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function prWhen(daysAgo: number) {
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return `${daysAgo}d ago`;
}

/** Sunday to Saturday of the current week. */
function thisWeek(today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay());
  return Array.from(
    { length: 7 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
}

export function ProfileScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarBottom = tabBarBottomOffset(insets.bottom);
  const { refreshControl, contentStyle } = useBrandRefresh();

  const rank = COMPETITORS.findIndex((competitor) => competitor.isYou) + 1;
  const points = COMPETITORS.find((competitor) => competitor.isYou)?.points ?? 0;
  const league = LEAGUES[CURRENT_LEAGUE];
  const xpShare = Math.min(1, PROFILE.xp / PROFILE.xpToNext);

  // Who they are and how they've trained, from their account and workout history.
  const { user, profile } = useAuth();
  const summary = useWorkoutDays();
  const name: string = profile?.displayName || user?.displayName || 'You';
  const created = user?.metadata.creationTime ? new Date(user.metadata.creationTime) : null;
  const joined = created
    ? `Joined ${created.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`
    : 'New to Upward';
  const workouts = summary?.count ?? 0;
  const trainedDays = summary?.days ?? new Set<string>();
  const streak = workoutStreak(trainedDays, new Date());

  return (
    <View style={styles.screen}>
      <OverscrollBackdrop />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        contentContainerStyle={[
          contentStyle,
          { flexGrow: 1, paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24 },
        ]}
      >
        <View style={styles.sheet}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 8 }]}>
            <View style={styles.topRow}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Settings"
                hitSlop={12}
                onPress={() => router.push('/settings')}
                style={({ pressed }) => [styles.settings, pressed && styles.settingsPressed]}
              >
                <SettingsIcon color={colors.onPrimary} />
              </HapticPressable>
            </View>

            <View style={styles.hero}>
              <Avatar name={name} />
              <View style={styles.identity}>
                <Text
                  accessibilityRole="header"
                  style={styles.name}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={1}
                >
                  {name}
                </Text>
                <Text style={styles.handle} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {joined}
                </Text>
                <View style={styles.leagueChip}>
                  <Text style={styles.leagueText} maxFontSizeMultiplier={1}>
                    {league.name} League · #{rank}
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={styles.level}
              accessible
              accessibilityLabel={`Level ${PROFILE.level}, ${PROFILE.xp} of ${PROFILE.xpToNext} XP`}
            >
              <View style={styles.levelRow}>
                <Text style={styles.levelTitle} maxFontSizeMultiplier={1}>
                  Level {PROFILE.level}
                </Text>
                <Text style={styles.levelXp} maxFontSizeMultiplier={1}>
                  {formatNumber(PROFILE.xp)} / {formatNumber(PROFILE.xpToNext)} XP
                </Text>
              </View>
              <XpBar share={xpShare} />
              <Text style={styles.levelHint} maxFontSizeMultiplier={1.1}>
                {formatNumber(PROFILE.xpToNext - PROFILE.xp)} XP to Level {PROFILE.level + 1}
              </Text>
            </View>

            <View style={styles.stats}>
              <Stat label="Workouts" value={String(workouts)} />
              <View style={styles.statDivider} />
              <Stat label="Day streak" value={String(streak)} flame />
              <View style={styles.statDivider} />
              <Stat label="Points" value={formatNumber(points)} />
              <View style={styles.statDivider} />
              <Stat label="Rank" value={`#${rank}`} />
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={`My Workouts, ${workouts} sessions`}
            onPress={() => router.push('/my-workouts')}
            style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
          >
            <View style={styles.linkIcon}>
              <BrandFill style={StyleSheet.absoluteFill} />
              <DumbbellIcon color={colors.onPrimary} />
            </View>
            <Text style={styles.linkTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              My Workouts
            </Text>
            <Text style={styles.linkCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {workouts} {workouts === 1 ? 'session' : 'sessions'}
            </Text>
            <ChevronRightIcon color={colors.iconFaint} />
          </HapticPressable>

          <WeekCard trainedDays={trainedDays} streak={streak} />

          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Personal records
            </Text>
            <View style={styles.prGrid}>
              {PERSONAL_RECORDS.map((record) => (
                <View
                  key={record.lift}
                  style={styles.prTile}
                  accessible
                  accessibilityLabel={`${record.lift}, ${record.weight} kilograms for ${record.reps}, ${prWhen(record.daysAgo)}`}
                >
                  <Text style={styles.prLift} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {record.lift}
                  </Text>
                  <View style={styles.prValueRow}>
                    <Text style={styles.prValue} maxFontSizeMultiplier={1}>
                      {record.weight}
                    </Text>
                    <Text style={styles.prUnit} maxFontSizeMultiplier={1}>
                      kg × {record.reps}
                    </Text>
                  </View>
                  <Text style={styles.prWhen} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {prWhen(record.daysAgo)}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text accessibilityRole="header" style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Badges
              </Text>
              <Text style={styles.cardMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {BADGES.filter((badge) => badge.earned).length} of {BADGES.length}
              </Text>
            </View>
            <View style={styles.badges}>
              {BADGES.map((badge) => (
                <BadgeItem key={badge.id} badge={badge} />
              ))}
            </View>
          </View>

        </View>
      </ScrollView>
    </View>
  );
}

/** Initials until users can upload a photo, ringed in white with their level pinned on. */
function Avatar({ name }: { name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.avatarWrap} accessible accessibilityLabel={`${name}, level ${PROFILE.level}`}>
      <View style={styles.avatarRing}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
            {initials(name)}
          </Text>
        </View>
      </View>
      <View style={styles.avatarLevel}>
        <BrandFill style={StyleSheet.absoluteFill} />
        <Text style={styles.avatarLevelText} maxFontSizeMultiplier={1}>
          Lv.{PROFILE.level}
        </Text>
      </View>
    </View>
  );
}

/** The XP bar fills in from empty when the profile opens. */
function XpBar({ share }: { share: number }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [fill] = useState(() => new Animated.Value(reduced ? share : 0));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    Animated.timing(fill, {
      toValue: share,
      duration: reduced ? 0 : 900,
      delay: reduced ? 0 : 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [fill, share, reduced]);
  // A thin sliver is easy to miss, so the bar always shows at least a nub.
  const minShare = width > 0 ? Math.min(1, 10 / width) : 0;
  return (
    <View style={styles.xpTrack} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View
        style={[
          styles.xpFill,
          {
            width,
            transformOrigin: 'left center',
            transform: [
              { scaleX: fill.interpolate({ inputRange: [0, 1], outputRange: [minShare, 1] }) },
            ],
          },
        ]}
      />
    </View>
  );
}

function Stat({ label, value, flame }: { label: string; value: string; flame?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label} ${value}`}>
      <View style={styles.statValueRow}>
        {flame && <FlameIcon size={13} />}
        <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1}>
          {value}
        </Text>
      </View>
      <Text style={styles.statLabel} numberOfLines={1} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </View>
  );
}

/** This week at a glance: a flame on every day of the streak. */
function WeekCard({ trainedDays, streak }: { trainedDays: ReadonlySet<string>; streak: number }) {
  const styles = useStyles();
  const today = new Date();
  const days = thisWeek(today);
  const trainedOn = (day: Date) => trainedDays.has(localDayKey(day));
  const trained = days.filter(trainedOn).length;
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text accessibilityRole="header" style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          This week
        </Text>
        <Text style={styles.cardMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {trained} of 7 days
        </Text>
      </View>
      <View style={styles.week}>
        {days.map((day, i) => {
          const done = trainedOn(day);
          const isToday = day.toDateString() === today.toDateString();
          const future = day > today && !isToday;
          return (
            <View
              key={day.toISOString()}
              style={styles.day}
              accessible
              accessibilityLabel={`${day.toLocaleDateString(undefined, { weekday: 'long' })}${
                done ? ', trained' : future ? '' : ', rest'
              }`}
            >
              <Text
                style={[styles.dayLabel, isToday && styles.dayLabelToday]}
                maxFontSizeMultiplier={1}
              >
                {WEEKDAYS[i]}
              </Text>
              <View
                style={[
                  styles.dayDot,
                  done && styles.dayDotDone,
                  isToday && !done && styles.dayDotToday,
                  future && styles.dayDotFuture,
                ]}
              >
                {done ? (
                  <>
                    <BrandFill style={StyleSheet.absoluteFill} />
                    <FlameIcon size={14} />
                  </>
                ) : (
                  <Text style={styles.dayNumber} maxFontSizeMultiplier={1}>
                    {day.getDate()}
                  </Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
      <Text style={styles.weekHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {streak > 0
          ? `${streak}-day streak. Train tomorrow to keep it going.`
          : 'Log a workout to start a streak.'}
      </Text>
    </View>
  );
}

function BadgeItem({ badge }: { badge: Badge }) {
  const styles = useStyles();
  return (
    <View
      style={styles.badge}
      accessible
      accessibilityLabel={`${badge.name}, ${badge.detail}${badge.earned ? '' : ', locked'}`}
    >
      <View style={[styles.badgeMedal, !badge.earned && styles.badgeMedalLocked]}>
        {badge.earned && <BrandFill style={StyleSheet.absoluteFill} />}
        <Text
          style={[styles.badgeMark, !badge.earned && styles.badgeMarkLocked]}
          maxFontSizeMultiplier={1}
        >
          {badge.mark}
        </Text>
      </View>
      <Text
        style={[styles.badgeName, !badge.earned && styles.badgeNameLocked]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {badge.name}
      </Text>
      <Text style={styles.badgeDetail} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {badge.detail}
      </Text>
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },

    sheet: {
      overflow: 'hidden',
      borderBottomLeftRadius: 32,
      borderBottomRightRadius: 32,
      borderCurve: 'continuous',
      boxShadow: shadows.brand,
    },
    sheetContent: { paddingHorizontal: 20, paddingBottom: 20 },
    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', minHeight: 44 },
    settings: { width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
    settingsPressed: { opacity: 0.6, transform: [{ rotate: '30deg' }] },

    hero: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 16 },
    avatarWrap: { width: 88, height: 96 },
    avatarRing: {
      width: 88,
      height: 88,
      padding: 3,
      borderRadius: 44,
      backgroundColor: 'rgba(255, 255, 255, 0.95)',
      boxShadow: '0 8px 24px rgba(0, 30, 120, 0.3)',
    },
    avatar: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 41,
      backgroundColor: '#E4ECFF',
    },
    avatarText: {
      fontFamily: fonts.display,
      fontSize: 32,
      paddingHorizontal: 4,
      color: '#0045F5',
    },
    avatarLevel: {
      position: 'absolute',
      bottom: 0,
      alignSelf: 'center',
      height: 24,
      paddingHorizontal: 10,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 12,
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    avatarLevelText: { fontFamily: fonts.semiBold, fontSize: 12, color: '#FFFFFF' },
    identity: { flex: 1, gap: 3 },
    name: {
      paddingRight: 6,
      fontFamily: fonts.display,
      fontSize: 32,
      lineHeight: 38,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    handle: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.onPrimaryMuted },
    leagueChip: {
      alignSelf: 'flex-start',
      marginTop: 6,
      height: 26,
      paddingHorizontal: 11,
      justifyContent: 'center',
      borderRadius: 13,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.3)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    leagueText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.onPrimary },

    level: { marginTop: 20 },
    levelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    levelTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },
    levelXp: {
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.onPrimaryMuted,
      fontVariant: ['tabular-nums'],
    },
    xpTrack: {
      marginTop: 8,
      height: 10,
      overflow: 'hidden',
      borderRadius: 5,
      backgroundColor: 'rgba(255, 255, 255, 0.24)',
    },
    xpFill: {
      height: '100%',
      borderRadius: 5,
      backgroundColor: colors.onPrimary,
      boxShadow: '0 0 10px rgba(255, 255, 255, 0.9)',
    },
    levelHint: { marginTop: 6, fontFamily: fonts.medium, fontSize: 12.5, color: colors.onPrimaryMuted },

    stats: {
      marginTop: 18,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
    statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    statValue: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      letterSpacing: -0.3,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    statLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.onPrimaryMuted },
    statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255, 255, 255, 0.24)' },

    body: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: 520,
      paddingHorizontal: 14,
      paddingTop: 16,
      gap: 14,
    },
    card: {
      padding: 18,
      borderRadius: 28,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.card,
    },
    cardHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    cardTitle: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: colors.text },
    cardMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },

    week: { marginTop: 14, flexDirection: 'row', justifyContent: 'space-between' },
    day: { alignItems: 'center', gap: 7 },
    dayLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.iconFaint },
    dayLabelToday: { color: colors.brandAccent },
    dayDot: {
      width: 38,
      height: 38,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 19,
      backgroundColor: colors.tile,
    },
    dayDotDone: { boxShadow: '0 4px 12px rgba(0, 69, 245, 0.28)' },
    dayDotToday: { borderWidth: 2, borderColor: colors.brandAccent },
    dayDotFuture: { opacity: 0.55 },
    dayNumber: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    weekHint: { marginTop: 14, fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },

    prGrid: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    prTile: {
      flexGrow: 1,
      flexBasis: '45%',
      padding: 14,
      borderRadius: 20,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    prLift: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.icon },
    prValueRow: { marginTop: 4, flexDirection: 'row', alignItems: 'baseline', gap: 5 },
    prValue: {
      paddingRight: 2,
      fontFamily: fonts.display,
      fontSize: 30,
      lineHeight: 36,
      letterSpacing: -1,
      color: colors.text,
    },
    prUnit: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
    prWhen: { marginTop: 2, fontFamily: fonts.medium, fontSize: 12, color: colors.brandAccent },

    badges: { marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
    badge: { width: '33.33%', alignItems: 'center', paddingHorizontal: 4 },
    badgeMedal: {
      width: 60,
      height: 60,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 20,
      borderCurve: 'continuous',
      transform: [{ rotate: '45deg' }],
      boxShadow: '0 6px 16px rgba(0, 69, 245, 0.26)',
    },
    badgeMedalLocked: {
      boxShadow: 'none',
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.brandDashed,
      backgroundColor: colors.tile,
    },
    badgeMark: {
      transform: [{ rotate: '-45deg' }],
      paddingHorizontal: 3,
      fontFamily: fonts.display,
      fontSize: 18,
      color: '#FFFFFF',
    },
    badgeMarkLocked: { color: colors.iconFaint },
    badgeName: {
      marginTop: 12,
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.text,
      textAlign: 'center',
    },
    badgeNameLocked: { color: colors.icon },
    badgeDetail: {
      marginTop: 1,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      lineHeight: 15,
      color: colors.iconFaint,
      textAlign: 'center',
    },

    link: {
      height: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingLeft: 12,
      paddingRight: 18,
      borderRadius: 24,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.card,
    },
    linkPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.tilePressed },
    linkIcon: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 14,
      borderCurve: 'continuous',
    },
    linkTitle: { flex: 1, fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
    linkCount: { fontFamily: fonts.medium, fontSize: 14, color: colors.icon },
  });
}
