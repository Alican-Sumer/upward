import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg';

import { useProfileCounts, useSocialEnabled } from '../../backend/useSocial';

import { BadgeGrid, featuredBadges } from '../badges/BadgeGrid';
import { useBadges } from '../../badges/store';
import { BrandFill } from '../common/BrandFill';
import {
  FLAME_BADGE_BODY_Y,
  FLAME_BADGE_HEIGHT,
  FLAME_BADGE_WIDTH,
  FlameBadge,
  FlameIcon,
} from '../common/Flame';
import { HapticPressable } from '../common/HapticPressable';
import { MemberAvatar } from '../common/MemberAvatar';
import {
  ChevronRightIcon,
  SettingsIcon,
} from '../common/icons';
import { useBrandRefresh } from '../common/PullRefresh';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { HeroBackdrop, useHeroBanner } from '../profile/ProfileBanner';
import { PrGrid } from '../profile/PrPanel';
import { useAuth } from '../providers/AuthProvider';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { usePersonalRecords } from '../providers/usePersonalRecords';
import { useWorkoutDays } from '../providers/useWorkoutDays';
import { useProfileLevel } from '../../backend/useXp';
// Records are still mock until the backend tracks them.
import { localDayKey } from '../../workoutDays';
import { useStreak, useTrainingSchedule } from '../../backend/trainingSchedule';
import type { StreakSummary } from '../../../shared/streak';
import { TrainingScheduleSheet } from '../profile/TrainingScheduleSheet';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

const MAX_FONT_SCALE = 1.15;
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function formatNumber(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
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
  const { refreshControl } = useBrandRefresh();
  // The hero picture sits behind the scroll view (so the iOS refresh spinner stays on top of
  // it) and follows the hero: it scrolls up with it, and when pulled down it stretches from the
  // top so the gap above the hero is the same picture, with no seam.
  const hero = useHeroBanner(insets.top + 330);

  // Who they are and how they've trained, from their account and workout history.
  const { user, profile } = useAuth();
  const summary = useWorkoutDays();
  const records = usePersonalRecords();
  const badges = useBadges();
  // Level and XP are kept by the server from finished workouts (shared/xp.ts).
  const level = useProfileLevel(user?.uid);
  const xpShare = level.loaded ? Math.min(1, level.into / level.span) : 0;
  const name: string = profile?.displayName || user?.displayName || 'You';
  const created = user?.metadata.creationTime ? new Date(user.metadata.creationTime) : null;
  const joined = created
    ? `Joined ${created.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`
    : 'New to Upward';
  const handle = typeof profile?.handle === 'string' && profile.handle ? profile.handle : null;
  const workouts = summary?.count ?? 0;
  const trainedDays = summary?.days ?? new Set<string>();
  const streakSummary = useStreak();
  const streak = streakSummary?.current ?? 0;
  const schedule = useTrainingSchedule();
  const [editingSchedule, setEditingSchedule] = useState(false);
  // Followers and following show only while social features are on.
  const social = useSocialEnabled();
  const profileCounts = useProfileCounts(social ? user?.uid : null);
  const counts = profileCounts.loaded
    ? { followers: profileCounts.followerCount, following: profileCounts.followingCount }
    : undefined;

  return (
    <View style={styles.screen}>
      <HeroBackdrop scrollY={hero.scrollY} height={hero.height} />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        scrollEventThrottle={16}
        onScroll={hero.onScroll}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24 }}
      >
        <View style={styles.sheet} onLayout={hero.onLayout}>
          <View style={[styles.sheetContent, { paddingTop: insets.top + 8 }]}>
            <View style={styles.topRow}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Settings"
                hitSlop={8}
                onPress={() => router.push('/settings')}
                style={({ pressed }) => [styles.glassButton, pressed && styles.glassButtonPressed]}
              >
                <SettingsIcon color={colors.onPrimary} />
              </HapticPressable>
            </View>

            {/* Picture on the left, the main action on the right, like a social profile. */}
            <View style={styles.avatarRow}>
              <Avatar uid={user?.uid} name={name} />
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Edit profile"
                onPress={() => router.push('/edit-profile')}
                style={({ pressed }) => [styles.editButton, pressed && styles.editButtonPressed]}
              >
                <PencilIcon color={colors.brandDeep} />
                <Text style={styles.editText} maxFontSizeMultiplier={1.2}>
                  Edit profile
                </Text>
              </HapticPressable>
            </View>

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
            {handle && (
              <Text style={styles.handle} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                @{handle.toLowerCase()}
              </Text>
            )}

            {social === true && counts && user && (
              <View style={styles.follows}>
                {(['following', 'followers'] as const).map((tab) => (
                  <HapticPressable
                    key={tab}
                    accessibilityRole="button"
                    accessibilityLabel={
                      tab === 'following'
                        ? `${formatNumber(counts.following)} following`
                        : `${formatNumber(counts.followers)} followers`
                    }
                    accessibilityHint={tab === 'following' ? 'Opens who you follow' : 'Opens your followers'}
                    hitSlop={8}
                    onPress={() =>
                      router.push({ pathname: '/follows/[uid]', params: { uid: user.uid, tab } })
                    }
                    style={({ pressed }) => pressed && styles.followsPressed}
                  >
                    <FollowCount
                      label={tab === 'following' ? 'Following' : 'Followers'}
                      value={tab === 'following' ? counts.following : counts.followers}
                    />
                  </HapticPressable>
                ))}
              </View>
            )}

            <View style={styles.meta}>
              <CalendarIcon color={colors.onPrimaryMuted} />
              <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>
                {joined}
              </Text>
            </View>

            <View
              style={styles.level}
              accessible
              accessibilityLabel={
                level.loaded
                  ? `Level ${level.level}, ${level.into} of ${level.span} XP`
                  : 'Level loading'
              }
            >
              <View style={styles.levelRow}>
                <Text style={styles.levelTitle} maxFontSizeMultiplier={1}>
                  {level.loaded ? `Level ${level.level}` : 'Level'}
                </Text>
                {level.loaded && (
                  <Text style={styles.levelXp} maxFontSizeMultiplier={1}>
                    {formatNumber(level.into)} / {formatNumber(level.span)} XP
                  </Text>
                )}
              </View>
              <XpBar share={xpShare} />
              <Text style={styles.levelHint} maxFontSizeMultiplier={1.1}>
                {level.loaded
                  ? `${formatNumber(level.toNext)} XP to Level ${level.level + 1}`
                  : 'Counting your XP…'}
              </Text>
            </View>

            <View style={styles.stats}>
              <Stat label="Workouts" value={String(workouts)} />
              <View style={styles.statDivider} />
              <Stat label="Day streak" value={String(streak)} flame />
            </View>
          </View>
        </View>

        <View style={styles.body}>
          <MyWorkoutsCard workouts={workouts} />

          <WeekCard
            trainedDays={trainedDays}
            streak={streakSummary}
            onEditSchedule={() => setEditingSchedule(true)}
          />

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Personal records
              </Text>
              {!!records?.length && (
                <View style={styles.seeAll}>
                  <Text style={styles.cardMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {records.length} {records.length === 1 ? 'lift' : 'lifts'}
                  </Text>
                  <HapticPressable
                    accessibilityRole="link"
                    accessibilityLabel={`View all ${records.length} personal records`}
                    hitSlop={10}
                    onPress={() => router.push('/records')}
                    style={({ pressed }) => pressed && styles.seeAllPressed}
                  >
                    <Text style={styles.seeAllText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      View all
                    </Text>
                  </HapticPressable>
                </View>
              )}
            </View>
            {records?.length === 0 && (
              <Text style={styles.sectionEmpty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Log a weighted set and your best lifts show up here.
              </Text>
            )}
            {!!records?.length && <PrGrid records={records.slice(0, 4)} />}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Badges
              </Text>
              <View style={styles.seeAll}>
                {badges.badges.length > 0 && (
                  <Text style={styles.cardMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {badges.earnedCount} of {badges.badges.length}
                  </Text>
                )}
                <HapticPressable
                  accessibilityRole="link"
                  accessibilityLabel={`See all badges, ${badges.earnedCount} of ${badges.badges.length} earned`}
                  hitSlop={10}
                  onPress={() => router.push('/badges')}
                  style={({ pressed }) => pressed && styles.seeAllPressed}
                >
                  <Text style={styles.seeAllText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    See all
                  </Text>
                </HapticPressable>
              </View>
            </View>
            <BadgeGrid badges={featuredBadges(badges.badges, 3)} />
          </View>

        </View>
      </Animated.ScrollView>
      <TrainingScheduleSheet
        visible={editingSchedule}
        schedule={schedule}
        onClose={() => setEditingSchedule(false)}
      />
    </View>
  );
}

/** A pencil, for editing the profile. */
function PencilIcon({ color, size = 21 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 20h4L18.6 9.4a2.83 2.83 0 0 0-4-4L4 16v4Z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
      />
      <Path d="M13.5 6.5l4 4" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

/** A bold number and a muted word, as plain text: "48 Followers". */
function FollowCount({ label, value }: { label: string; value: number }) {
  const styles = useStyles();
  return (
    <Text style={styles.followLabel} maxFontSizeMultiplier={1.2}>
      <Text style={styles.followValue}>{formatNumber(value)}</Text> {label}
    </Text>
  );
}

export function CalendarIcon({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
      <Rect x={3.5} y={5} width={17} height={15.5} rx={3} stroke={color} strokeWidth={2} />
      <Path d="M3.5 10h17M8 3v4M16 3v4" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/** Their photo (or initials), ringed in white. */
function Avatar({ uid, name }: { uid: string | undefined; name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.avatarRing} accessible accessibilityLabel={name}>
      <MemberAvatar uid={uid} name={name} size={86} tone="light" accessible={false} />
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
        {flame && <FlameIcon size={17} />}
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

/** The app's line dumbbell, scaled up and stroked in the brand gradient (no tile behind it). */
function GradientDumbbell({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 22 22">
      <Defs>
        <SvgGradient id="dumbbellStroke" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#0045F5" />
          <Stop offset="0.55" stopColor="#007BF5" />
          <Stop offset="1" stopColor="#12B5F5" />
        </SvgGradient>
      </Defs>
      <Rect x={3.9} y={3.4} width={4.1} height={15.2} rx={1.8} stroke="url(#dumbbellStroke)" strokeWidth={1.4} fill="none" />
      <Rect x={14} y={3.4} width={4.1} height={15.2} rx={1.8} stroke="url(#dumbbellStroke)" strokeWidth={1.4} fill="none" />
      <Path
        d="M8 11H14M0.9 8.2V13.8M21.1 8.2V13.8"
        stroke="url(#dumbbellStroke)"
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * The way into My Workouts: a large gradient line dumbbell set at an angle,
 * the session count, and a round gradient arrow.
 */
function MyWorkoutsCard({ workouts }: { workouts: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={`My Workouts, ${workouts} ${workouts === 1 ? 'session' : 'sessions'}`}
      onPress={() => router.push('/my-workouts')}
      style={({ pressed }) => [styles.workoutsCard, pressed && styles.workoutsCardPressed]}
    >
      <View style={styles.workoutsIcon}>
        <GradientDumbbell size={50} />
      </View>
      <View style={styles.workoutsCopy}>
        <Text style={styles.workoutsEyebrow} maxFontSizeMultiplier={1}>
          YOUR TRAINING LOG
        </Text>
        <Text style={styles.workoutsTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          My Workouts
        </Text>
        <Text style={styles.workoutsCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {workouts === 0
            ? 'Your first session lands here'
            : `${workouts} ${workouts === 1 ? 'session' : 'sessions'} logged`}
        </Text>
      </View>
      <View style={styles.workoutsArrow} pointerEvents="none">
        <BrandFill style={StyleSheet.absoluteFill} />
        <ChevronRightIcon color={colors.onPrimary} />
      </View>
    </HapticPressable>
  );
}

/** A day's workouts (the workout agent's `/my-workouts/day/[key]` route, key 'YYYY-MM-DD'). */
function openDay(key: string) {
  router.push({ pathname: '/my-workouts/day/[key]', params: { key } });
}

/**
 * This week, the way the home calendar shows it: a living flame on every day trained,
 * today ringed in white, and the streak up top.
 */
function WeekCard({
  trainedDays,
  streak: summary,
  onEditSchedule,
}: {
  trainedDays: ReadonlySet<string>;
  streak: StreakSummary | null;
  onEditSchedule: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const streak = summary?.current ?? 0;
  const today = new Date();
  const days = thisWeek(today);
  const trainedOn = (day: Date) => trainedDays.has(localDayKey(day));
  const trained = days.filter(trainedOn).length;
  return (
    <View style={styles.weekCard}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <View style={styles.cardHeader}>
        <Text
          accessibilityRole="header"
          style={styles.weekTitle}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          This week
        </Text>
        <View style={styles.cardActions}>
          <View style={styles.streakPill} accessibilityLabel={`${streak} day streak`}>
            <FlameIcon size={12} />
            <Text style={styles.streakPillText} maxFontSizeMultiplier={1}>
              {streak}
            </Text>
          </View>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Edit training schedule"
            hitSlop={6}
            onPress={onEditSchedule}
            style={({ pressed }) => [styles.streakPill, pressed && styles.schedulePressed]}
          >
            <PencilIcon color={colors.onPrimary} size={14} />
            <Text style={styles.streakPillText} maxFontSizeMultiplier={1}>
              Schedule
            </Text>
          </HapticPressable>
        </View>
      </View>
      <View style={styles.week}>
        {days.map((day, i) => {
          const done = trainedOn(day);
          const isToday = day.toDateString() === today.toDateString();
          const future = day > today && !isToday;
          return (
            <HapticPressable
              key={day.toISOString()}
              accessibilityRole="button"
              accessibilityLabel={`${day.toLocaleDateString(undefined, { weekday: 'long' })}${
                done ? ', trained' : future ? '' : ', rest'
              }`}
              accessibilityState={{ disabled: future }}
              disabled={future}
              onPress={() => openDay(localDayKey(day))}
              style={({ pressed }) => [styles.day, pressed && styles.dayPressed]}
            >
              <Text
                style={[styles.dayLabel, isToday && styles.dayLabelToday]}
                maxFontSizeMultiplier={1}
              >
                {WEEKDAYS[i]}
              </Text>
              <View style={[styles.dayBox, future && styles.dayFuture]}>
                {done ? (
                  <FlameBadge filled={isToday} delay={i * 140} />
                ) : (
                  isToday && <View style={styles.todayCircle} />
                )}
                <Text
                  style={[styles.dayNumber, isToday && styles.dayNumberToday]}
                  maxFontSizeMultiplier={1}
                >
                  {day.getDate()}
                </Text>
              </View>
            </HapticPressable>
          );
        })}
      </View>
      <Text style={styles.weekHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {weekHint(summary, trained)}
      </Text>
    </View>
  );
}

/** The line under the week: progress toward this week's target and what it means for the streak. */
function weekHint(summary: StreakSummary | null, trained: number) {
  if (!summary || (summary.current === 0 && trained === 0)) return 'Log a workout to start your streak.';
  const { count, target, remaining, reachable } = summary.thisWeek;
  const progress = `${count} of ${target} ${target === 1 ? 'workout' : 'workouts'} this week`;
  const startedThisWeek =
    summary.startDay !== null && summary.current <= 7 && summary.startDay >= mondayKey(new Date());
  if (startedThisWeek) return `${progress} · your streak has started`;
  if (remaining === 0) return `${progress} · streak safe`;
  if (!reachable) return `${progress} · streak ends Sunday`;
  return `${progress} · ${remaining} to go`;
}

function mondayKey(today: Date) {
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return localDayKey(monday);
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },

    // Transparent: the picture comes from heroBackdrop behind the scroll view.
    sheet: {
      borderBottomLeftRadius: 32,
      borderBottomRightRadius: 32,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    sheetContent: { paddingHorizontal: 20, paddingBottom: 20 },
    topRow: { flexDirection: 'row', justifyContent: 'flex-end', minHeight: 44 },
    glassButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.28)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    glassButtonPressed: { backgroundColor: 'rgba(255, 255, 255, 0.26)', transform: [{ scale: 0.95 }] },

    avatarRow: {
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
    },
    avatarRing: {
      width: 92,
      height: 92,
      padding: 3,
      borderRadius: 46,
      backgroundColor: 'rgba(255, 255, 255, 0.95)',
      boxShadow: '0 8px 24px rgba(0, 30, 120, 0.3)',
    },
    editButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      height: 42,
      paddingHorizontal: 18,
      // Centred on the photo rather than resting on its bottom edge.
      alignSelf: 'center',
      borderRadius: 21,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 8px 20px rgba(0, 30, 120, 0.22)',
    },
    editButtonPressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
    editText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.brandDeep },

    name: {
      marginTop: 16,
      // The black italic overhangs its box on both sides (the tail of a leading "j", the lean
      // of the last letter), so it gets room either side, and the matching negative margin
      // keeps it lined up with the handle and the rest of the hero.
      paddingHorizontal: 8,
      marginHorizontal: -8,
      fontFamily: fonts.display,
      fontSize: 30,
      lineHeight: 36,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    handle: {
      marginTop: 1,
      fontFamily: fonts.medium,
      fontSize: 15,
      color: colors.onPrimaryMuted,
    },
    follows: { marginTop: 14, flexDirection: 'row', alignSelf: 'flex-start', gap: 18 },
    followsPressed: { opacity: 0.6 },
    followValue: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    followLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimaryMuted },
    meta: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
    metaText: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.onPrimaryMuted },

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
      paddingVertical: 14,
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
      fontSize: 24,
      letterSpacing: -0.5,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    statLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.onPrimaryMuted },
    statDivider: { width: 1, height: 36, backgroundColor: 'rgba(255, 255, 255, 0.24)' },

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
      boxShadow: colors.cardShadow,
    },
    cardHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    cardTitle: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: colors.text },
    cardMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },

    weekCard: {
      overflow: 'hidden',
      paddingHorizontal: 18,
      paddingTop: 14,
      paddingBottom: 20,
      borderRadius: 28,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    weekTitle: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: colors.onPrimary },
    streakPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 28,
      paddingHorizontal: 11,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.35)',
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    streakPillText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
    cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    schedulePressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
    week: { marginTop: 18, flexDirection: 'row', justifyContent: 'space-between' },
    day: { flex: 1, alignItems: 'center', gap: 2 },
    dayPressed: { opacity: 0.7, transform: [{ scale: 0.95 }] },
    dayLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: 'rgba(255, 255, 255, 0.72)' },
    dayLabelToday: { fontFamily: fonts.semiBold, color: colors.onPrimary },
    dayBox: { width: FLAME_BADGE_WIDTH, height: FLAME_BADGE_HEIGHT + 6 },
    dayFuture: { opacity: 0.5 },
    todayCircle: {
      position: 'absolute',
      top: FLAME_BADGE_BODY_Y - 18,
      left: (FLAME_BADGE_WIDTH - 36) / 2,
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.onPrimary,
      boxShadow: '0 0 14px rgba(255, 255, 255, 0.55)',
    },
    dayNumber: {
      position: 'absolute',
      top: FLAME_BADGE_BODY_Y - 18,
      left: 0,
      right: 0,
      height: 36,
      lineHeight: 36,
      textAlign: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 16,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    dayNumberToday: { color: '#0045F5' },
    weekHint: { marginTop: 12, fontFamily: fonts.medium, fontSize: 13.5, color: colors.onPrimaryMuted },

    // Open sections on the page (no card behind them): a title, then panels or medals.
    section: { marginTop: 8, gap: 14 },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      paddingRight: 4,
    },
    sectionTitle: {
      paddingHorizontal: 4,
      fontFamily: fonts.semiBold,
      fontSize: 19,
      letterSpacing: -0.4,
      color: colors.text,
    },
    sectionEmpty: { paddingHorizontal: 8, fontFamily: fonts.medium, fontSize: 14, color: colors.icon },

    // Two panels a row; an odd last one stretches across the full width.

    seeAll: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
    seeAllText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.brandAccent },
    seeAllPressed: { opacity: 0.6 },

    workoutsCard: {
      height: 104,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingLeft: 16,
      paddingRight: 18,
      overflow: 'hidden',
      borderRadius: 28,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.cardShadow,
    },
    workoutsCardPressed: { transform: [{ scale: 0.98 }] },
    workoutsArrow: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 20,
      boxShadow: colors.brandShadow,
    },
    workoutsIcon: {
      width: 58,
      height: 58,
      alignItems: 'center',
      justifyContent: 'center',
      transform: [{ rotate: '-35deg' }],
    },
    workoutsCopy: { flex: 1, gap: 1 },
    workoutsEyebrow: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      letterSpacing: 1.3,
      color: colors.brandAccent,
    },
    workoutsTitle: {
      paddingRight: 4,
      fontFamily: fonts.display,
      fontSize: 25,
      lineHeight: 30,
      letterSpacing: -0.7,
      color: colors.text,
    },
    workoutsCount: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },
  });
}
