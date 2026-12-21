import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BrandFill } from '../common/BrandFill';
import { GradientBackdrop } from '../common/GradientBackdrop';
import { FlameIcon } from '../common/Flame';
import { HapticPressable } from '../common/HapticPressable';
import { MemberAvatar } from '../common/MemberAvatar';
import { useMemberPhoto } from '../../backend/profile';
import { OverscrollBackdrop, useBrandRefresh } from '../common/PullRefresh';
import { setSocialEnabled } from '../../backend/social';
import {
  type FeedItem,
  useFeed,
  useFollows,
  useKudos,
  usePresence,
  useSocialEnabled,
} from '../../backend/useSocial';
import { useAuth } from '../providers/AuthProvider';
import { PostedCard } from '../social/PostedCard';
import { PostOptionsSheet } from '../social/SocialSheets';
import type { ActiveFriend, MilestonePost, WorkoutPost } from '../../discoverData';
import type { MuscleGroup } from '../../exerciseLibrary';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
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

export function toCard(post: FeedItem): WorkoutPost | MilestonePost {
  const shared = {
    id: post.id,
    ownerUid: post.ownerUid,
    name: post.ownerName,
    minutesAgo: post.minutesAgo,
    kudos: post.kudosCount,
    comments: post.commentCount,
    following: true,
  };
  if (post.kind === 'milestone') {
    return { ...shared, kind: 'milestone', headline: post.headline ?? '', detail: post.detail ?? '' };
  }
  return {
    ...shared,
    kind: 'workout',
    place: post.place ?? '',
    title: post.title,
    caption: post.caption,
    durationMin: post.durationMin,
    volumeKg: post.volumeKg,
    sets: post.sets,
    split: post.split,
    exercises: post.exercises,
    streak: post.streak,
    ...(post.card ? { card: post.card } : {}),
  };
}

/** A social feed of the workouts, PRs and milestones of people the user follows. */
export function DiscoverScreen() {
  const social = useSocialEnabled();
  if (social === false) return <SocialOff />;
  return <FeedScreen />;
}

/** Discover with social turned off: what it is, and one tap to turn it back on. */
function SocialOff() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabBarBottom = tabBarBottomOffset(insets.bottom);

  const turnOn = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setSocialEnabled(user.uid, true);
    } catch (cause) {
      console.warn('Could not turn social on', cause);
      setError('That didn’t go through. Check your connection and try again.');
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <GradientBackdrop mirror />
      <View
        style={[
          styles.offContent,
          { paddingTop: insets.top + 14, paddingBottom: tabBarBottom + TAB_BAR_HEIGHT },
        ]}
      >
        <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
          Discover
        </Text>
        <View style={styles.offCenter}>
          <Text style={styles.offTitle} maxFontSizeMultiplier={1.1}>
            Social is turned off
          </Text>
          <Text style={styles.offBody} maxFontSizeMultiplier={1.15}>
            Turn it on to see your friends’ workouts, share yours, and work out together with
            Party Queue.
          </Text>
          {error && (
            <Text accessibilityRole="alert" style={styles.offError} maxFontSizeMultiplier={1.15}>
              {error}
            </Text>
          )}
          <HapticPressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void turnOn()}
            style={({ pressed }) => [styles.offButton, pressed && styles.actionPressed]}
          >
            {busy ? (
              <ActivityIndicator color={colors.brandDeep} />
            ) : (
              <Text style={styles.offButtonText} maxFontSizeMultiplier={1.15}>
                Turn on Social
              </Text>
            )}
          </HapticPressable>
          <HapticPressable
            accessibilityRole="link"
            onPress={() => router.push('/settings')}
            hitSlop={8}
            style={({ pressed }) => pressed && styles.actionPressed}
          >
            <Text style={styles.offLink} maxFontSizeMultiplier={1.15}>
              Open Settings
            </Text>
          </HapticPressable>
        </View>
      </View>
    </View>
  );
}

function FeedScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarBottom = tabBarBottomOffset(insets.bottom);
  const [feed, setFeed] = useState<Feed>('following');
  // Bumped on refresh, so each card replays its entrance.
  const [refreshKey, setRefreshKey] = useState(0);
  const { user } = useAuth();
  const follows = useFollows();
  const { posts: items, loading, error, refresh } = useFeed(feed, follows.following, follows.loaded);
  const training: ActiveFriend[] = usePresence(follows.following).map((person) => ({
    id: person.uid,
    name: person.name,
    doing: person.doing,
  }));
  const kudos = useKudos(items.map((item) => item.id));
  // The post whose "•••" menu is open.
  const [menuPost, setMenuPost] = useState<FeedItem | null>(null);
  const { refreshControl, contentStyle } = useBrandRefresh(() => {
    setRefreshKey((key) => key + 1);
    refresh();
  });

  const posts = items.map(toCard);
  const requests = follows.requests.length;
  const message = error ?? follows.error;

  return (
    <View style={styles.screen}>
      <OverscrollBackdrop />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          contentStyle,
          { flexGrow: 1, paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24 },
        ]}
        refreshControl={refreshControl}
      >
        <View style={styles.sheet}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 14 }]}>
            <View style={styles.topRow}>
              <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
                Discover
              </Text>
              <View style={styles.topActions}>
                {training.length > 0 && (
                  <View style={styles.liveCount}>
                    <LiveDot />
                    <Text style={styles.liveCountText} maxFontSizeMultiplier={1}>
                      {training.length} training now
                    </Text>
                  </View>
                )}
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    requests > 0
                      ? `Friends, ${requests} follow ${requests === 1 ? 'request' : 'requests'}`
                      : 'Find friends'
                  }
                  onPress={() => router.push('/friends')}
                  style={({ pressed }) => [styles.friendsButton, pressed && styles.actionPressed]}
                >
                  <PeopleIcon />
                  {requests > 0 && (
                    <View style={styles.requestBadge}>
                      <Text style={styles.requestBadgeText} maxFontSizeMultiplier={1}>
                        {requests > 9 ? '9+' : requests}
                      </Text>
                    </View>
                  )}
                </HapticPressable>
              </View>
            </View>

            {training.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.friends}
              contentContainerStyle={styles.friendsContent}
            >
              {training.map((friend) => (
                <FriendBubble key={friend.id} friend={friend} />
              ))}
            </ScrollView>
            )}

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
          {message && (
            <Text accessibilityRole="alert" style={styles.errorText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {message}
            </Text>
          )}
          {loading && !message && <ActivityIndicator color={colors.primary} style={styles.loading} />}
          {!loading && posts.length === 0 && !message && (
            <EmptyFeed scope={feed} followsAnyone={follows.following.length > 0} />
          )}
          {posts.map((post, index) => {
            const actions = {
              given: kudos.given.has(post.id),
              onKudos: () => kudos.toggle(post.id),
              ...postLinks(items[index], user?.uid),
              mine: items[index].ownerUid === user?.uid,
              onMore: () => setMenuPost(items[index]),
            };
            return (
              <Appear key={`${post.id}-${feed}-${refreshKey}`} index={index}>
                {post.kind === 'workout' ? (
                  <WorkoutCard post={post} {...actions} />
                ) : (
                  <MilestoneCard post={post} {...actions} />
                )}
              </Appear>
            );
          })}
          {posts.length > 0 && (
            <Text style={styles.endText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              You’re all caught up
            </Text>
          )}
        </View>
      </ScrollView>
      <PostOptionsSheet post={menuPost} myUid={user?.uid ?? ''} onClose={() => setMenuPost(null)} />
    </View>
  );
}

function PeopleIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <Path
        d="M7.5 9.2C9.2 9.2 10.5 7.9 10.5 6.2C10.5 4.5 9.2 3.2 7.5 3.2C5.8 3.2 4.5 4.5 4.5 6.2C4.5 7.9 5.8 9.2 7.5 9.2Z M1.8 16.6C2.4 13.9 4.7 12 7.5 12C10.3 12 12.6 13.9 13.2 16.6 M13.2 9C14.6 9 15.7 7.9 15.7 6.5C15.7 5.1 14.6 4 13.2 4 M15 12.3C16.6 12.9 17.8 14.4 18.2 16.2"
        stroke="#FFFFFF"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** What to show when there are no posts yet. */
function EmptyFeed({ scope, followsAnyone }: { scope: Feed; followsAnyone: boolean }) {
  const styles = useStyles();
  const title =
    scope === 'everyone'
      ? 'Nothing shared yet'
      : followsAnyone
        ? 'Quiet in here'
        : 'Train with friends';
  const body =
    scope === 'everyone'
      ? 'When members share workouts with everyone, they show up here.'
      : followsAnyone
        ? 'Workouts from you and the people you follow show up here. Finish one to post it.'
        : 'Follow people to see their workouts, PRs and streaks. Yours show up here too.';
  return (
    <View style={[styles.card, styles.empty]}>
      <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      <Text style={styles.emptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {body}
      </Text>
      <HapticPressable
        accessibilityRole="button"
        onPress={() => router.push('/friends')}
        style={({ pressed }) => [styles.emptyButton, pressed && styles.actionPressed]}
      >
        <BrandFill style={StyleSheet.absoluteFill} />
        <Text style={styles.emptyButtonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Find friends
        </Text>
      </HapticPressable>
    </View>
  );
}

export type ActionProps = {
  given: boolean;
  onKudos: () => void;
  onComments: () => void;
  /** Opens the poster's profile from their name or avatar. */
  onProfile?: () => void;
  /** Opens the post itself from anywhere else on the card. */
  onOpen?: () => void;
  /** Opens the post's "•••" menu: edit and delete for your own, report for others'. */
  onMore?: () => void;
  /** The post is the signed-in user's own. */
  mine?: boolean;
};

/** Where a post links to: the poster's profile (or your own) and the post's page. */
export function postLinks(post: { id: string; ownerUid: string }, myUid: string | undefined) {
  return {
    onProfile: () =>
      post.ownerUid === myUid
        ? router.navigate('/profile')
        : router.push({ pathname: '/user/[uid]', params: { uid: post.ownerUid } }),
    onOpen: () => router.push({ pathname: '/post/[id]', params: { id: post.id } }),
    onComments: () => router.push({ pathname: '/post/[id]', params: { id: post.id } }),
  };
}

/** A card that opens its post when tapped, leaving its own buttons to work as they do. */
function CardFrame({
  onOpen,
  label,
  style,
  children,
}: {
  onOpen?: () => void;
  label: string;
  style: object | object[];
  children: React.ReactNode;
}) {
  if (!onOpen) return <View style={style}>{children}</View>;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the post"
      // The card's own buttons stay reachable inside it.
      accessible={false}
      onPress={onOpen}
      style={({ pressed }) => [style, pressed && { opacity: 0.94 }]}
    >
      {children}
    </HapticPressable>
  );
}

/** Cards rise in one after another the first time they show. */
export function Appear({ index, children }: { index: number; children: React.ReactNode }) {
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

export function Avatar({ name, size, uid }: { name: string; size: number; uid?: string }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const tints = isDark ? AVATAR_TINTS_DARK : AVATAR_TINTS;
  const photo = useMemberPhoto(uid);
  if (photo) return <MemberAvatar uid={uid} name={name} size={size} photo={photo} accessible={false} />;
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
    <HapticPressable
      style={({ pressed }) => [styles.friend, pressed && styles.actionPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${friend.name}, training ${friend.doing} now`}
      accessibilityHint="Opens their profile"
      onPress={() => router.push({ pathname: '/user/[uid]', params: { uid: friend.id } })}
    >
      <View style={styles.friendRing}>
        <View style={styles.friendRingInner}>
          <Avatar uid={friend.id} name={friend.name} size={50} />
        </View>
        <View style={styles.friendLive} />
      </View>
      <Text style={styles.friendName} numberOfLines={1} maxFontSizeMultiplier={1}>
        {friend.name.split(' ')[0]}
      </Text>
      <Text style={styles.friendDoing} numberOfLines={1} maxFontSizeMultiplier={1}>
        {friend.doing}
      </Text>
    </HapticPressable>
  );
}

function PostHeader({
  uid,
  name,
  detail,
  onBrand,
  onProfile,
  onMore,
  mine,
}: {
  uid?: string;
  name: string;
  detail: string;
  onBrand?: boolean;
  onProfile?: () => void;
  onMore?: () => void;
  mine?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.postHeader}>
      {onProfile ? (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`${name}'s profile`}
          hitSlop={6}
          onPress={onProfile}
          style={({ pressed }) => pressed && styles.actionPressed}
        >
          <Avatar uid={uid} name={name} size={42} />
        </HapticPressable>
      ) : (
        <Avatar uid={uid} name={name} size={42} />
      )}
      <View style={styles.postWho}>
        <Text
          style={[styles.postName, onBrand && styles.onBrand]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          onPress={onProfile}
          suppressHighlighting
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
      {onMore && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={mine ? 'Options for your post' : `Options for ${name}'s post`}
          hitSlop={10}
          onPress={onMore}
          style={({ pressed }) => [styles.more, pressed && styles.actionPressed]}
        >
          <MoreIcon color={onBrand ? colors.onPrimary : colors.icon} />
        </HapticPressable>
      )}
    </View>
  );
}

/** Three dots, for a menu of more options. */
export function MoreIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" fill={color}>
      <Path d="M4.5 11.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Zm5.5 0a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Zm5.5 0a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z" />
    </Svg>
  );
}

export function WorkoutCard({ post, ...actions }: { post: WorkoutPost } & ActionProps) {
  const styles = useStyles();
  return (
    <CardFrame onOpen={actions.onOpen} label={`${post.name}: ${post.title}`} style={styles.card}>
      <PostHeader
        uid={post.ownerUid}
        name={post.name}
        onProfile={actions.onProfile}
        onMore={actions.onMore}
        mine={actions.mine}
        detail={post.place ? `${timeAgo(post.minutesAgo)} · ${post.place}` : timeAgo(post.minutesAgo)}
      />

      {post.card && post.ownerUid ? (
        <>
          {/* The card carries the workout's name, so only the caption sits above it. */}
          {post.caption && (
            <Text style={[styles.caption, styles.cardCaption]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {post.caption}
            </Text>
          )}
          <PostedCard
            card={post.card}
            ownerUid={post.ownerUid}
            ownerName={post.name}
            style={styles.postedCard}
          />
          <Actions kudos={post.kudos} comments={post.comments} name={post.name} {...actions} />
        </>
      ) : (
        <WorkoutStats post={post} {...actions} />
      )}
    </CardFrame>
  );
}

/** A workout post's title, caption and stats block: everything under the header. */
function WorkoutStats({ post, ...actions }: { post: WorkoutPost } & ActionProps) {
  const styles = useStyles();
  const prs = post.exercises.filter((exercise) => exercise.pr).length;
  return (
    <>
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

      <Actions kudos={post.kudos} comments={post.comments} name={post.name} {...actions} />
    </>
  );
}

export function MilestoneCard({ post, ...actions }: { post: MilestonePost } & ActionProps) {
  const styles = useStyles();
  return (
    <CardFrame
      onOpen={actions.onOpen}
      label={`${post.name}: ${post.headline}`}
      style={[styles.card, styles.milestone]}
    >
      <BrandFill style={StyleSheet.absoluteFill} />
      <Sparkles />
      <PostHeader
        uid={post.ownerUid}
        name={post.name}
        detail={timeAgo(post.minutesAgo)}
        onBrand
        onProfile={actions.onProfile}
        onMore={actions.onMore}
        mine={actions.mine}
      />
      <Text style={styles.milestoneHeadline} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {post.headline}
      </Text>
      <Text style={styles.milestoneDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {post.detail}
      </Text>
      <Actions kudos={post.kudos} comments={post.comments} name={post.name} onBrand {...actions} />
    </CardFrame>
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
  given,
  onKudos,
  onComments,
}: {
  kudos: number;
  comments: number;
  name: string;
  onBrand?: boolean;
} & ActionProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(1));
  const [float] = useState(() => new Animated.Value(0));

  const toggle = () => {
    const next = !given;
    onKudos();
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
  const lit = onBrand ? colors.onPrimary : colors.brandAccent;
  // The post's count already includes the user's kudos once the write lands locally.
  const count = kudos;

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

      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={`${comments} ${comments === 1 ? 'comment' : 'comments'}. Open comments`}
        hitSlop={8}
        onPress={onComments}
        style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
      >
        <ChatIcon color={idle} />
        <Text style={[styles.actionText, onBrand && styles.onBrand]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {comments}
        </Text>
      </HapticPressable>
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
      boxShadow: colors.brandShadow,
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
    topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    friendsButton: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.3)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    requestBadge: {
      position: 'absolute',
      top: -4,
      right: -4,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      backgroundColor: colors.onPrimary,
    },
    requestBadgeText: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.brandDeep },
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
      boxShadow: colors.cardShadow,
    },
    postHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    avatar: { alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontFamily: fonts.semiBold, color: colors.brandAccent },
    postWho: { flex: 1, gap: 1 },
    more: {
      width: 34,
      height: 34,
      marginRight: -6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 17,
    },
    postName: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
    postDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    onBrand: { color: colors.onPrimary },
    onBrandMuted: { color: colors.onPrimaryMuted },

    titleRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
    cardCaption: { marginTop: 12 },
    postedCard: { marginTop: 14 },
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

    milestone: { borderWidth: 0, boxShadow: colors.brandShadow },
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

    loading: { marginTop: 40 },
    offContent: { flex: 1, paddingHorizontal: 24 },
    offCenter: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingBottom: 44 },
    offTitle: {
      fontFamily: fonts.display,
      fontSize: 30,
      letterSpacing: -0.8,
      color: colors.onPrimary,
      textAlign: 'center',
    },
    offBody: {
      marginTop: 8,
      maxWidth: 320,
      fontFamily: fonts.medium,
      fontSize: 15.5,
      lineHeight: 22,
      color: colors.onPrimaryMuted,
      textAlign: 'center',
    },
    offError: {
      marginTop: 12,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.onPrimary,
      textAlign: 'center',
    },
    offButton: {
      marginTop: 26,
      height: 52,
      minWidth: 220,
      paddingHorizontal: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 26,
      backgroundColor: colors.onPrimary,
      boxShadow: '0 10px 28px rgba(0, 32, 120, 0.28)',
    },
    offButtonText: { fontFamily: fonts.semiBold, fontSize: 16.5, color: colors.brandDeep },
    offLink: {
      marginTop: 16,
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: colors.onPrimary,
      textDecorationLine: 'underline',
    },
    errorText: {
      marginTop: 12,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
    empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 24 },
    emptyTitle: {
      fontFamily: fonts.display,
      fontSize: 24,
      letterSpacing: -0.6,
      paddingRight: 4,
      color: colors.text,
    },
    emptyBody: {
      marginTop: 6,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14.5,
      lineHeight: 20,
      color: colors.icon,
    },
    emptyButton: {
      marginTop: 18,
      height: 44,
      paddingHorizontal: 22,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 22,
    },
    emptyButtonText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },

    endText: {
      marginTop: 8,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.iconFaint,
    },
  });
}
