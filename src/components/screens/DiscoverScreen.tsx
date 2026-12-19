import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { FlameIcon } from '../common/Flame';
import { HapticPressable } from '../common/HapticPressable';
import {
  type ActiveFriend,
  FEED,
  type MilestonePost,
  TRAINING_NOW,
  type WorkoutPost,
} from '../../discoverData';
import type { MuscleGroup } from '../../exerciseLibrary';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

const MAX_FONT_SCALE = 1.15;

const AVATAR_TINTS = ['#E4ECFF', '#DDF1FD', '#E8EDF6', '#E6F6FF'];
const AVATAR_TINTS_DARK = ['#263A53', '#253F45', '#34344F', '#1F3B52'];

// Muscle groups in the split bar, darkest brand blue to lightest.
const MUSCLES: { id: MuscleGroup; name: string; color: string }[] = [
  { id: 'chest', name: 'Chest', color: '#0045F5' },
  { id: 'back', name: 'Back', color: '#1F66F7' },
  { id: 'legs', name: 'Legs', color: '#007BF5' },
  { id: 'shoulders', name: 'Shoulders', color: '#12B5F5' },
  { id: 'arms', name: 'Arms', color: '#6CD2FA' },
  { id: 'core', name: 'Core', color: '#A9E5FC' },
];

type Feed = 'following' | 'everyone';

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2);
}

/** A stable tint per person, so the same friend always gets the same avatar color. */
function tintIndex(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return hash % AVATAR_TINTS.length;
}

function timeAgo(minutes: number) {
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

function formatVolume(kg: number) {
  if (kg >= 1000) return `${(kg / 1000).toFixed(1).replace(/\.0$/, '')}k kg`;
  return `${kg} kg`;
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** A social feed of friends' workouts, PRs, and milestones. Mock data for now. */
export function DiscoverScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarBottom = tabBarBottomOffset(insets.bottom);
  const [feed, setFeed] = useState<Feed>('following');
  const [refreshing, setRefreshing] = useState(false);
  // Bumped on refresh, so each card replays its entrance.
  const [refreshKey, setRefreshKey] = useState(0);

  const posts = FEED.filter((post) => feed === 'everyone' || post.following);

  const refresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
      setRefreshKey((key) => key + 1);
    }, 900);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.onPrimary}
            progressViewOffset={insets.top}
          />
        }
      >
        <View style={styles.sheet}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 14 }]}>
            <View style={styles.topRow}>
              <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
                Discover
              </Text>
              <View style={styles.liveCount}>
                <LiveDot />
                <Text style={styles.liveCountText} maxFontSizeMultiplier={1}>
                  {TRAINING_NOW.length} training now
                </Text>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.friends}
              contentContainerStyle={styles.friendsContent}
            >
              {TRAINING_NOW.map((friend) => (
                <FriendBubble key={friend.id} friend={friend} />
              ))}
            </ScrollView>

            <View style={styles.segment} accessibilityRole="tablist">
              {(['following', 'everyone'] as const).map((option) => {
                const selected = option === feed;
                return (
                  <HapticPressable
                    key={option}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => setFeed(option)}
                    style={[styles.segmentOption, selected && styles.segmentOptionOn]}
                  >
                    <Text
                      style={[styles.segmentText, selected && styles.segmentTextOn]}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {option === 'following' ? 'Following' : 'Everyone'}
                    </Text>
                  </HapticPressable>
                );
              })}
            </View>
          </View>
        </View>

        <View style={styles.feed}>
          {posts.map((post, index) => (
            <Appear key={`${post.id}-${feed}-${refreshKey}`} index={index}>
              {post.kind === 'workout' ? (
                <WorkoutCard post={post} />
              ) : (
                <MilestoneCard post={post} />
              )}
            </Appear>
          ))}
          <Text style={styles.endText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            You’re all caught up
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

/** Cards rise in one after another the first time they show. */
function Appear({ index, children }: { index: number; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(shown, {
      toValue: 1,
      duration: reduced ? 0 : 420,
      delay: reduced ? 0 : Math.min(index, 6) * 70,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [shown, index, reduced]);
  return (
    <Animated.View
      style={{
        opacity: shown,
        transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A soft green dot that breathes, for "happening right now". */
function LiveDot() {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);
  return (
    <View style={styles.liveDotBox}>
      <Animated.View
        style={[
          styles.liveDotHalo,
          {
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }],
          },
        ]}
      />
      <View style={styles.liveDot} />
    </View>
  );
}

function Avatar({ name, size }: { name: string; size: number }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const tints = isDark ? AVATAR_TINTS_DARK : AVATAR_TINTS;
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: tints[tintIndex(name)] },
      ]}
    >
      <Text style={[styles.avatarText, { fontSize: size * 0.36 }]} maxFontSizeMultiplier={1}>
        {initials(name)}
      </Text>
    </View>
  );
}

function FriendBubble({ friend }: { friend: ActiveFriend }) {
  const styles = useStyles();
  return (
    <View
      style={styles.friend}
      accessible
      accessibilityLabel={`${friend.name}, training ${friend.doing} now`}
    >
      <View style={styles.friendRing}>
        <View style={styles.friendRingInner}>
          <Avatar name={friend.name} size={50} />
        </View>
        <View style={styles.friendLive} />
      </View>
      <Text style={styles.friendName} numberOfLines={1} maxFontSizeMultiplier={1}>
        {friend.name.split(' ')[0]}
      </Text>
      <Text style={styles.friendDoing} numberOfLines={1} maxFontSizeMultiplier={1}>
        {friend.doing}
      </Text>
    </View>
  );
}

function PostHeader({ name, detail, onBrand }: { name: string; detail: string; onBrand?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.postHeader}>
      <Avatar name={name} size={42} />
      <View style={styles.postWho}>
        <Text
          style={[styles.postName, onBrand && styles.onBrand]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {name}
        </Text>
        <Text
          style={[styles.postDetail, onBrand && styles.onBrandMuted]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {detail}
        </Text>
      </View>
    </View>
  );
}

function WorkoutCard({ post }: { post: WorkoutPost }) {
  const styles = useStyles();
  const prs = post.exercises.filter((exercise) => exercise.pr).length;
  return (
    <View style={styles.card}>
      <PostHeader name={post.name} detail={`${timeAgo(post.minutesAgo)} · ${post.place}`} />

      <View style={styles.titleRow}>
        <Text style={styles.postTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {post.title}
        </Text>
        {post.streak !== undefined && (
          <View style={styles.streak} accessibilityLabel={`${post.streak} day streak`}>
            <BrandFill style={StyleSheet.absoluteFill} />
            <FlameIcon size={11} />
            <Text style={styles.streakText} maxFontSizeMultiplier={1}>
              {post.streak}
            </Text>
          </View>
        )}
      </View>
      {post.caption && (
        <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {post.caption}
        </Text>
      )}

      <View style={styles.stats}>
        <Stat label="Time" value={formatDuration(post.durationMin)} />
        <Stat label="Volume" value={post.volumeKg > 0 ? formatVolume(post.volumeKg) : 'BW'} />
        <Stat label="Sets" value={String(post.sets)} />
        {prs > 0 && <Stat label={prs === 1 ? 'PR' : 'PRs'} value={String(prs)} highlight />}
      </View>

      <SplitBar split={post.split} />

      <View style={styles.exercises}>
        {post.exercises.map((exercise) => (
          <View key={exercise.name} style={styles.exercise}>
            <Text style={styles.exerciseName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {exercise.name}
            </Text>
            {exercise.pr && (
              <View style={styles.prBadge}>
                <Text style={styles.prText} maxFontSizeMultiplier={1}>
                  PR
                </Text>
              </View>
            )}
            <Text style={styles.exerciseDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {exercise.detail}
            </Text>
          </View>
        ))}
      </View>

      <Actions kudos={post.kudos} comments={post.comments} name={post.name} />
    </View>
  );
}

function MilestoneCard({ post }: { post: MilestonePost }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, styles.milestone]}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <Sparkles />
      <PostHeader name={post.name} detail={timeAgo(post.minutesAgo)} onBrand />
      <Text style={styles.milestoneHeadline} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {post.headline}
      </Text>
      <Text style={styles.milestoneDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {post.detail}
      </Text>
      <Actions kudos={post.kudos} comments={post.comments} name={post.name} onBrand />
    </View>
  );
}

/** A few four-point stars scattered over a milestone card. */
function Sparkles() {
  const star = 'M10 0L12.2 7.8L20 10L12.2 12.2L10 20L7.8 12.2L0 10L7.8 7.8Z';
  const spots = [
    { right: 22, top: 18, size: 22, opacity: 0.9 },
    { right: 64, top: 46, size: 12, opacity: 0.6 },
    { right: 36, top: 78, size: 9, opacity: 0.5 },
  ];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden>
      {spots.map((spot, i) => (
        <Svg
          key={i}
          width={spot.size}
          height={spot.size}
          viewBox="0 0 20 20"
          style={{ position: 'absolute', right: spot.right, top: spot.top, opacity: spot.opacity }}
        >
          <Path d={star} fill="#FFFFFF" />
        </Svg>
      ))}
    </View>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text
        style={[styles.statValue, highlight && styles.statValueHighlight]}
        numberOfLines={1}
        maxFontSizeMultiplier={1}
      >
        {value}
      </Text>
      <Text style={styles.statLabel} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </View>
  );
}

/** How the session's sets split across muscle groups, as one rounded bar with a legend. */
function SplitBar({ split }: { split: WorkoutPost['split'] }) {
  const styles = useStyles();
  const parts = MUSCLES.filter((muscle) => (split[muscle.id] ?? 0) > 0);
  const label = parts
    .map((muscle) => `${muscle.name} ${Math.round((split[muscle.id] ?? 0) * 100)}%`)
    .join(', ');
  return (
    <View accessible accessibilityLabel={`Muscle split: ${label}`}>
      <View style={styles.splitBar}>
        {parts.map((muscle) => (
          <View
            key={muscle.id}
            style={{ flex: split[muscle.id], backgroundColor: muscle.color }}
          />
        ))}
      </View>
      <View style={styles.legend}>
        {parts.map((muscle) => (
          <View key={muscle.id} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: muscle.color }]} />
            <Text style={styles.legendText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {muscle.name}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ChatIcon({ color }: { color: string }) {
  return (
    <Svg width={19} height={19} viewBox="0 0 20 20" fill="none">
      <Path
        d="M4 15.5L2.8 18L6.4 16.6C7.5 17.1 8.7 17.4 10 17.4C14.4 17.4 18 14.2 18 10.2C18 6.2 14.4 3 10 3C5.6 3 2 6.2 2 10.2C2 12.3 2.7 14.1 4 15.5Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Kudos and comments. Kudos is a flame: tapping it lights it up with a springy pop and a
 * little "+1" that floats away.
 */
function Actions({
  kudos,
  comments,
  name,
  onBrand,
}: {
  kudos: number;
  comments: number;
  name: string;
  onBrand?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [given, setGiven] = useState(false);
  const [pop] = useState(() => new Animated.Value(1));
  const [float] = useState(() => new Animated.Value(0));

  const toggle = () => {
    const next = !given;
    setGiven(next);
    if (!next || reduced) return;
    pop.setValue(0.6);
    Animated.spring(pop, { toValue: 1, speed: 18, bounciness: 18, useNativeDriver: true }).start();
    float.setValue(0);
    Animated.timing(float, {
      toValue: 1,
      duration: 700,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const idle = onBrand ? colors.onPrimary : colors.icon;
  const lit = onBrand ? colors.onPrimary : colors.brandDeep;
  const count = kudos + (given ? 1 : 0);

  return (
    <View style={[styles.actions, onBrand && styles.actionsOnBrand]}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={given ? `Remove kudos for ${name}` : `Give ${name} kudos`}
        accessibilityState={{ selected: given }}
        hitSlop={8}
        onPress={toggle}
        style={({ pressed }) => [
          styles.action,
          given && (onBrand ? styles.actionOnBrandLit : styles.actionLit),
          pressed && styles.actionPressed,
        ]}
      >
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          {given && !onBrand ? (
            <View style={styles.kudosLit}>
              <BrandFill style={StyleSheet.absoluteFill} />
              <FlameIcon size={11} />
            </View>
          ) : (
            <FlameIcon size={14} color={given ? lit : idle} />
          )}
        </Animated.View>
        <Text
          style={[
            styles.actionText,
            onBrand && styles.onBrand,
            given && !onBrand && styles.actionTextLit,
          ]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {count}
        </Text>
        <Animated.Text
          pointerEvents="none"
          style={[
            styles.plusOne,
            onBrand && styles.onBrand,
            {
              opacity: float.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -26] }) },
              ],
            },
          ]}
          maxFontSizeMultiplier={1}
        >
          +1
        </Animated.Text>
      </HapticPressable>

      <View
        style={styles.action}
        accessible
        accessibilityLabel={`${comments} ${comments === 1 ? 'comment' : 'comments'}`}
      >
        <ChatIcon color={idle} />
        <Text style={[styles.actionText, onBrand && styles.onBrand]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {comments}
        </Text>
      </View>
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
    sheetContent: { paddingBottom: 18 },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
    },
    screenTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 20,
      letterSpacing: -0.3,
      color: colors.onPrimary,
    },
    liveCount: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: 30,
      paddingHorizontal: 12,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.3)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    liveCountText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.onPrimary },
    liveDotBox: { width: 8, height: 8, alignItems: 'center', justifyContent: 'center' },
    liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#3BE38B' },
    liveDotHalo: {
      position: 'absolute',
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#3BE38B',
    },

    friends: { marginTop: 18, flexGrow: 0 },
    friendsContent: { paddingHorizontal: 16, gap: 14 },
    friend: { width: 64, alignItems: 'center' },
    friendRing: {
      width: 60,
      height: 60,
      borderRadius: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: 'rgba(255, 255, 255, 0.9)',
    },
    friendRingInner: { padding: 2 },
    friendLive: {
      position: 'absolute',
      right: 1,
      bottom: 1,
      width: 14,
      height: 14,
      borderRadius: 7,
      borderWidth: 2.5,
      borderColor: colors.brandGradient[1],
      backgroundColor: '#3BE38B',
    },
    friendName: {
      marginTop: 6,
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.onPrimary,
    },
    friendDoing: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.onPrimaryMuted },

    segment: {
      flexDirection: 'row',
      alignSelf: 'center',
      marginTop: 18,
      padding: 3,
      borderRadius: 20,
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    segmentOption: { height: 34, paddingHorizontal: 22, justifyContent: 'center', borderRadius: 17 },
    segmentOptionOn: { backgroundColor: colors.onPrimary },
    segmentText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
    segmentTextOn: { color: colors.brandDeep },

    feed: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: 520,
      paddingHorizontal: 14,
      paddingTop: 16,
      gap: 14,
    },
    card: {
      overflow: 'hidden',
      padding: 18,
      borderRadius: 28,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.card,
    },
    postHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    avatar: { alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontFamily: fonts.semiBold, color: colors.brandAccent },
    postWho: { flex: 1, gap: 1 },
    postName: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
    postDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    onBrand: { color: colors.onPrimary },
    onBrandMuted: { color: colors.onPrimaryMuted },

    titleRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    postTitle: {
      flexShrink: 1,
      fontFamily: fonts.display,
      fontSize: 24,
      lineHeight: 30,
      letterSpacing: -0.6,
      paddingRight: 4,
      color: colors.text,
    },
    streak: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      height: 24,
      paddingHorizontal: 9,
      overflow: 'hidden',
      borderRadius: 12,
    },
    streakText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.onPrimary },
    caption: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      color: colors.text,
    },

    stats: {
      marginTop: 14,
      flexDirection: 'row',
      paddingVertical: 12,
      borderRadius: 18,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    stat: { flex: 1, alignItems: 'center', gap: 2 },
    statValue: {
      fontFamily: fonts.semiBold,
      fontSize: 17,
      letterSpacing: -0.3,
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    statValueHighlight: { color: colors.brandAccent },
    statLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },

    splitBar: {
      marginTop: 14,
      height: 8,
      flexDirection: 'row',
      gap: 2,
      overflow: 'hidden',
      borderRadius: 4,
    },
    legend: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendDot: { width: 7, height: 7, borderRadius: 3.5 },
    legendText: { fontFamily: fonts.medium, fontSize: 12, color: colors.icon },

    exercises: { marginTop: 14, gap: 9 },
    exercise: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    exerciseName: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14.5, color: colors.text },
    exerciseDetail: {
      marginLeft: 'auto',
      fontFamily: fonts.semiBold,
      fontSize: 13.5,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    prBadge: {
      height: 19,
      paddingHorizontal: 6,
      justifyContent: 'center',
      borderRadius: 6,
      backgroundColor: colors.brandTint,
      borderWidth: 1,
      borderColor: colors.brandBorder,
    },
    prText: { fontFamily: fonts.semiBold, fontSize: 10.5, letterSpacing: 0.6, color: colors.brandAccent },

    actions: {
      marginTop: 16,
      paddingTop: 12,
      flexDirection: 'row',
      gap: 10,
      borderTopWidth: 1,
      borderTopColor: colors.surfaceBorder,
    },
    actionsOnBrand: { borderTopColor: 'rgba(255, 255, 255, 0.24)' },
    action: {
      height: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 12,
      borderRadius: 18,
    },
    actionLit: { backgroundColor: colors.tile },
    actionOnBrandLit: { backgroundColor: 'rgba(255, 255, 255, 0.2)' },
    actionPressed: { opacity: 0.7 },
    actionText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    actionTextLit: { color: colors.brandAccent },
    kudosLit: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 11,
    },
    plusOne: {
      position: 'absolute',
      left: 14,
      top: -4,
      fontFamily: fonts.display,
      fontSize: 14,
      color: colors.brandAccent,
    },

    milestone: { borderWidth: 0, boxShadow: shadows.brand },
    milestoneHeadline: {
      marginTop: 14,
      paddingRight: 6,
      fontFamily: fonts.display,
      fontSize: 34,
      lineHeight: 40,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    milestoneDetail: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      color: 'rgba(255, 255, 255, 0.9)',
    },

    endText: {
      marginTop: 8,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.iconFaint,
    },
  });
}
