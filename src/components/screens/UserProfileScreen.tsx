import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  acceptFollower,
  loadProfile,
  type PublicProfile,
  removeFollower,
  requestFollow,
  unblockUser,
  unfollow,
} from '../../backend/social';
import {
  type FeedItem,
  useBlocks,
  useFollows,
  useKudos,
  usePresence,
  useProfileCounts,
  useUserPosts,
} from '../../backend/useSocial';
import { PostOptionsSheet, ProfileOptionsSheet } from '../social/SocialSheets';
import { HapticPressable } from '../common/HapticPressable';
import { useMemberHandle } from '../../backend/memberHandle';
import { useMemberPhoto } from '../../backend/profile';
import { useProfileLevel } from '../../backend/useXp';
import { ChevronLeftIcon, ClockIcon } from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { Appear, MilestoneCard, MoreIcon, postLinks, toCard, WorkoutCard } from './DiscoverScreen';
import { CalendarIcon } from './ProfileScreen';

const MAX_FONT_SCALE = 1.15;

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2);
}

/** Another member's profile: who they are, following them, and the workouts they share. */
export function UserProfileScreen({ uid: theirUid }: { uid: string }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const myUid = user?.uid ?? '';
  const photo = useMemberPhoto(theirUid);
  const handle = useMemberHandle(theirUid);
  // Their level and join date, from the public profile (XP is kept by the server).
  const level = useProfileLevel(theirUid);
  const follows = useFollows();
  // undefined while loading, null when there's no one to show.
  const [person, setPerson] = useState<PublicProfile | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [confirmUnfollow, setConfirmUnfollow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPost, setMenuPost] = useState<FeedItem | null>(null);
  const { blocked: blockedSet, loaded: blocksLoaded } = useBlocks();
  const blocked = blockedSet.has(theirUid);
  const counts = useProfileCounts(theirUid);

  useEffect(() => {
    let active = true;
    loadProfile(theirUid)
      .then((loaded) => {
        if (active) setPerson(loaded && loaded.displayName && loaded.socialEnabled ? loaded : null);
      })
      .catch((cause) => {
        console.warn('Could not load the profile', cause);
        if (active) setPerson(null);
      });
    return () => {
      active = false;
    };
  }, [theirUid]);

  const mine = follows.outgoing.find((follow) => follow.followeeUid === theirUid);
  const theirs = follows.incoming.find((follow) => follow.followerUid === theirUid);
  const following = mine?.status === 'accepted';
  const requested = mine?.status === 'pending';
  const { posts: items, loading, error: postsError } = useUserPosts(
    theirUid,
    following,
    follows.loaded && blocksLoaded && !!person && !blocked,
  );
  const kudos = useKudos(items.map((item) => item.id));
  const training = usePresence(following && !blocked ? [theirUid] : [])[0];

  async function act(run: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await run();
      setConfirmUnfollow(false);
    } catch (cause) {
      console.warn('Follow action failed', cause);
      setError('That didn’t go through. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const name = person?.displayName ?? '';
  const first = name.split(' ')[0];
  // Only real news goes above the button. "Follows you" is told by Follow back and the
  // note under the button, so there's no filler line when there's nothing to say.
  const status = blocked
    ? 'Blocked'
    : training
      ? `Training ${training.doing} now`
      : theirs?.status === 'pending'
        ? 'Wants to follow you'
        : '';

  const back = (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={8}
      onPress={() => (router.canGoBack() ? router.back() : router.navigate('/discover'))}
      style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
    >
      <ChevronLeftIcon color={colors.onPrimary} size={22} />
    </HapticPressable>
  );

  if (person === undefined || person === null) {
    return (
      <View style={styles.screen}>
        <View style={[styles.sheet, styles.sheetEmpty]}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 8 }]}>{back}</View>
        </View>
        {person === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              This profile isn’t available
            </Text>
            <Text style={styles.emptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              They may have turned social off or left Upward.
            </Text>
          </View>
        )}
      </View>
    );
  }

  const posts = items.map(toCard);

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 32 }}
      >
        <View style={styles.sheet}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <Image
            source={require('../../../assets/backgrounds/profile-hero.jpg')}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition="top"
            accessible={false}
          />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 8 }]}>
            <View style={styles.topRow}>
              {back}
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="More options"
                accessibilityHint={`Block or report ${name}`}
                hitSlop={8}
                onPress={() => setMenuOpen(true)}
                style={({ pressed }) => [styles.more, pressed && styles.backPressed]}
              >
                <MoreIcon color={colors.onPrimary} />
              </HapticPressable>
            </View>
            <View style={styles.hero}>
              <View style={styles.avatarRing}>
                <View style={styles.avatar}>
                  {photo ? (
                    <Image
                      source={{ uri: photo }}
                      style={styles.avatarPhoto}
                      contentFit="cover"
                      transition={120}
                      accessibilityLabel={`${name}’s profile photo`}
                    />
                  ) : (
                    <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
                      {initials(name)}
                    </Text>
                  )}
                </View>
              </View>
              {level.loaded && (
                <View
                  style={styles.levelBadge}
                  accessible
                  accessibilityLabel={`Level ${level.level}, ${level.xp} XP`}
                >
                  <Text style={styles.levelLabel} maxFontSizeMultiplier={1}>
                    LEVEL
                  </Text>
                  <Text style={styles.levelValue} maxFontSizeMultiplier={1}>
                    {level.level}
                  </Text>
                  <View style={styles.levelTrack}>
                    <View style={[styles.levelFill, { width: `${Math.round((level.into / level.span) * 100)}%` }]} />
                  </View>
                </View>
              )}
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
            {counts.loaded && (
              <View style={styles.counts}>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel={`${counts.followingCount} following`}
                  accessibilityHint={`Opens who ${first || 'they'} follows`}
                  accessibilityState={{ disabled: blocked }}
                  disabled={blocked}
                  hitSlop={8}
                  onPress={() =>
                    router.push({ pathname: '/follows/[uid]', params: { uid: theirUid, tab: 'following' } })
                  }
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={styles.count} maxFontSizeMultiplier={1.2}>
                    <Text style={styles.countValue}>{counts.followingCount}</Text> Following
                  </Text>
                </HapticPressable>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel={`${counts.followerCount} ${counts.followerCount === 1 ? 'follower' : 'followers'}`}
                  accessibilityHint={`Opens ${first ? `${first}’s` : 'their'} followers`}
                  accessibilityState={{ disabled: blocked }}
                  disabled={blocked}
                  hitSlop={8}
                  onPress={() =>
                    router.push({ pathname: '/follows/[uid]', params: { uid: theirUid, tab: 'followers' } })
                  }
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={styles.count} maxFontSizeMultiplier={1.2}>
                    <Text style={styles.countValue}>{counts.followerCount}</Text>
                    {counts.followerCount === 1 ? ' Follower' : ' Followers'}
                  </Text>
                </HapticPressable>
              </View>
            )}
            {level.joinedAt && (
              <View style={styles.joinedRow}>
                <CalendarIcon color={colors.onPrimaryMuted} />
                <Text style={styles.status} maxFontSizeMultiplier={1.2}>
                  Joined {level.joinedAt.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                </Text>
              </View>
            )}
            {!!status && (
              <View style={styles.statusRow}>
                {training && <View style={styles.liveDot} />}
                <Text style={styles.status} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                  {status}
                </Text>
              </View>
            )}

            <View style={styles.actions}>
              {busy ? (
                <View style={styles.busy}>
                  <ActivityIndicator color={colors.onPrimary} />
                </View>
              ) : blocked ? (
                <PillButton
                  label="Unblock"
                  a11y={`Unblock ${name}`}
                  filled
                  onPress={() => void act(() => unblockUser(myUid, theirUid))}
                />
              ) : theirs?.status === 'pending' ? (
                <>
                  <PillButton
                    label="Accept"
                    a11y={`Accept ${name}'s follow request`}
                    filled
                    onPress={() => void act(() => acceptFollower(myUid, theirUid))}
                  />
                  <PillButton
                    label="Decline"
                    a11y={`Decline ${name}'s follow request`}
                    onPress={() => void act(() => removeFollower(myUid, theirUid))}
                  />
                </>
              ) : !mine ? (
                <PillButton
                  label={theirs ? 'Follow back' : 'Follow'}
                  a11y={`${theirs ? 'Follow back' : 'Follow'} ${name}`}
                  filled
                  onPress={() => void act(() => requestFollow(myUid, theirUid))}
                />
              ) : requested ? (
                <PillButton
                  label="Requested"
                  a11y={`Follow request sent to ${name}. Tap to cancel the request`}
                  soft
                  icon={<ClockIcon color={colors.onPrimary} size={15} />}
                  onPress={() => void act(() => unfollow(myUid, theirUid))}
                />
              ) : confirmUnfollow ? (
                <>
                  <PillButton
                    label="Unfollow"
                    a11y={`Confirm unfollow ${name}`}
                    danger
                    onPress={() => void act(() => unfollow(myUid, theirUid))}
                  />
                  <PillButton
                    label="Keep following"
                    a11y="Keep following"
                    onPress={() => setConfirmUnfollow(false)}
                  />
                </>
              ) : (
                <PillButton
                  label="Following"
                  a11y={`Following ${name}. Tap to unfollow`}
                  onPress={() => setConfirmUnfollow(true)}
                />
              )}
            </View>
            {/* Both ways: a quiet note under the button. */}
            {!busy && !blocked && theirs?.status === 'accepted' && mine?.status === 'accepted' && (
              <Text style={styles.mutual} maxFontSizeMultiplier={1.1}>
                You follow each other
              </Text>
            )}
            {/* They follow you and you don't follow back yet. */}
            {!busy && !blocked && theirs?.status === 'accepted' && !mine && (
              <Text style={styles.mutual} maxFontSizeMultiplier={1.1}>
                Follows you
              </Text>
            )}
            {/* A sent request: one quiet line saying what happens next, and that the pill undoes it. */}
            {!busy && !blocked && requested && (
              <Text
                style={styles.mutual}
                numberOfLines={1}
                maxFontSizeMultiplier={1.1}
                importantForAccessibility="no-hide-descendants"
                accessibilityElementsHidden
              >
                {theirs?.status === 'accepted'
                  ? `Follows you · Waiting for ${first} to accept`
                  : `Waiting for ${first} to accept · Tap to cancel`}
              </Text>
            )}
          </View>
        </View>

        <View style={styles.feed}>
          {(error ?? postsError) && (
            <Text accessibilityRole="alert" style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error ?? postsError}
            </Text>
          )}
          {blocked ? (
            <View style={[styles.emptyCard, styles.blockedCard]}>
              <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                You blocked {name}
              </Text>
              <Text style={styles.emptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {first} can’t follow you, comment on your posts or invite you to a party, and you
                won’t see their workouts. Unblock to undo this.
              </Text>
            </View>
          ) : (
            <>
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {following ? 'Workouts' : 'Shared with everyone'}
              </Text>
              {loading ? (
                <ActivityIndicator color={colors.primary} style={styles.loading} />
              ) : posts.length === 0 ? (
                <View style={styles.emptyCard}>
                  {requested && (
                    <View style={styles.requestBadge}>
                      <ClockIcon color={colors.primary} size={20} />
                    </View>
                  )}
                  <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {following
                      ? 'Nothing shared yet'
                      : requested
                        ? 'Request sent'
                        : `Follow ${first} to see their workouts`}
                  </Text>
                  <Text style={styles.emptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {following
                      ? `${first}’s workouts will show up here when they share them.`
                      : `Once ${first} accepts, you’ll see what they share with followers.`}
                  </Text>
                </View>
              ) : (
                posts.map((post, index) => {
                  const actions = {
                    given: kudos.given.has(post.id),
                    onKudos: () => kudos.toggle(post.id),
                    ...postLinks(items[index], myUid),
                    // Already on their profile.
                    onProfile: undefined,
                    onMore: () => setMenuPost(items[index]),
                  };
                  return (
                    <Appear key={post.id} index={index}>
                      {post.kind === 'workout' ? (
                        <WorkoutCard post={post} {...actions} />
                      ) : (
                        <MilestoneCard post={post} {...actions} />
                      )}
                    </Appear>
                  );
                })
              )}
              {!following && posts.length > 0 && (
                <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {requested
                    ? `Once ${first} accepts, you’ll also see what they share with followers.`
                    : `Follow ${first} to see the workouts they share with followers.`}
                </Text>
              )}
            </>
          )}
        </View>
      </ScrollView>
      <ProfileOptionsSheet
        visible={menuOpen}
        uid={theirUid}
        name={name}
        myUid={myUid}
        blocked={blocked}
        onClose={() => setMenuOpen(false)}
      />
      <PostOptionsSheet post={menuPost} myUid={myUid} onClose={() => setMenuPost(null)} />
    </View>
  );
}

function PillButton({
  label,
  a11y,
  filled,
  danger,
  soft,
  icon,
  onPress,
}: {
  label: string;
  a11y: string;
  filled?: boolean;
  danger?: boolean;
  /** A waiting state: dimmer glass than Following, so it reads as "not yet". */
  soft?: boolean;
  icon?: ReactNode;
  onPress: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        filled && styles.pillFilled,
        danger && styles.pillDanger,
        soft && styles.pillSoft,
        pressed && styles.pressed,
      ]}
    >
      {icon}
      <Text
        style={[styles.pillText, filled && styles.pillTextFilled, danger && styles.pillTextDanger]}
        maxFontSizeMultiplier={1.1}
      >
        {label}
      </Text>
    </HapticPressable>
  );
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
    sheetEmpty: { minHeight: 140 },
    sheetContent: { paddingHorizontal: 20, paddingBottom: 22 },
    back: {
      width: 40,
      height: 40,
      alignItems: 'flex-start',
      justifyContent: 'center',
      // A bare chevron, lined up with the content edge; the tap area stays 40pt.
      marginLeft: -4,
    },
    backPressed: { opacity: 0.5 },
    pressed: { opacity: 0.7 },
    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    // The dots sit bare too, mirroring the chevron at the right edge.
    more: {
      width: 40,
      height: 40,
      alignItems: 'flex-end',
      justifyContent: 'center',
      marginRight: -4,
    },
    // The same header as your own profile: name, @username, then plain counts.
    handle: { marginTop: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimaryMuted },
    counts: { marginTop: 14, flexDirection: 'row', alignSelf: 'flex-start', gap: 18 },
    count: { fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimaryMuted },
    countValue: { fontFamily: fonts.semiBold, color: colors.onPrimary, fontVariant: ['tabular-nums'] },
    blockedCard: { marginTop: 14 },
    hero: { marginTop: 4, flexDirection: 'row' },
    avatarRing: {
      width: 92,
      height: 92,
      padding: 3,
      borderRadius: 46,
      backgroundColor: 'rgba(255, 255, 255, 0.95)',
      boxShadow: '0 8px 24px rgba(0, 30, 120, 0.3)',
    },
    avatar: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 43,
      backgroundColor: '#E4ECFF',
      overflow: 'hidden',
    },
    avatarPhoto: { width: '100%', height: '100%' },
    avatarText: { fontFamily: fonts.display, fontSize: 30, paddingHorizontal: 4, color: '#0045F5' },
    name: {
      marginTop: 16,
      paddingRight: 6,
      fontFamily: fonts.display,
      fontSize: 30,
      lineHeight: 36,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    statusRow: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
    liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#3DDC84' },
    status: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.onPrimaryMuted },
    actions: { marginTop: 20, flexDirection: 'row', gap: 10 },
    busy: { height: 44, flex: 1, alignItems: 'center', justifyContent: 'center' },
    pill: {
      flex: 1,
      height: 44,
      flexDirection: 'row',
      gap: 7,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.55)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    pillFilled: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
    pillDanger: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
    pillSoft: { backgroundColor: 'rgba(255, 255, 255, 0.08)', borderColor: 'rgba(255, 255, 255, 0.38)' },
    pillText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },
    pillTextFilled: { color: '#0045F5' },
    pillTextDanger: { color: colors.danger },
    mutual: {
      marginTop: 10,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.onPrimaryMuted,
    },
    feed: { paddingHorizontal: 16, paddingTop: 8, gap: 14 },
    sectionTitle: {
      marginTop: 14,
      marginLeft: 4,
      fontFamily: fonts.semiBold,
      fontSize: 20,
      letterSpacing: -0.5,
      color: colors.text,
    },
    loading: { marginTop: 24 },
    error: { fontFamily: fonts.medium, fontSize: 14, color: colors.danger, textAlign: 'center' },
    empty: { padding: 32, alignItems: 'center', gap: 6 },
    emptyCard: {
      padding: 20,
      gap: 6,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    // A small brand-tinted clock over "Request sent".
    requestBadge: {
      alignSelf: 'center',
      width: 40,
      height: 40,
      marginBottom: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
      backgroundColor: 'rgba(0, 69, 245, 0.08)',
    },
    emptyTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 16.5,
      color: colors.text,
      textAlign: 'center',
    },
    emptyBody: {
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 20,
      color: colors.icon,
      textAlign: 'center',
    },
    hint: {
      marginTop: 4,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.icon,
    },
    // Level: a glass tile across from the photo, where your own profile has Edit profile.
    levelBadge: {
      marginLeft: 'auto',
      alignSelf: 'center',
      minWidth: 76,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 10,
      alignItems: 'center',
      borderRadius: 20,
      borderCurve: 'continuous',
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.32)',
    },
    levelLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      letterSpacing: 1.4,
      color: colors.onPrimaryMuted,
    },
    levelValue: {
      fontFamily: fonts.display,
      fontSize: 28,
      lineHeight: 32,
      letterSpacing: -0.5,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    levelTrack: {
      marginTop: 6,
      alignSelf: 'stretch',
      height: 4,
      borderRadius: 2,
      overflow: 'hidden',
      backgroundColor: 'rgba(255, 255, 255, 0.22)',
    },
    levelFill: { height: 4, minWidth: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
    joinedRow: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  });
}
