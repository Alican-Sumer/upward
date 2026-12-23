import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { doc, getDoc } from 'firebase/firestore';

import { getFirebaseServices } from '../../backend/firebase';
import {
  type FollowList,
  type FollowListPerson,
  loadFollowList,
  removeFollower,
  requestFollow,
  unfollow,
} from '../../backend/social';
import { memberGeneration, primeMember, primeMemberSnapshot } from '../../backend/profile';
import { useBlocks, useFollows, useProfileCounts } from '../../backend/useSocial';
import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronLeftIcon, ChevronRightIcon } from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { PersonRow, type RowAction } from '../social/PersonRow';
import { fonts, type ThemeColors } from '../../theme';

type Card = { displayName: string; handle: string | null };

/** Names and usernames for uids, read once each from their public profiles. */
function useProfileCards(uids: string[]) {
  const key = [...new Set(uids.filter(Boolean))].sort().join(',');
  const [cards, setCards] = useState<Record<string, Card>>({});
  useEffect(() => {
    if (!key) return;
    let active = true;
    const { db } = getFirebaseServices();
    const since = memberGeneration();
    Promise.all(
      key.split(',').map((uid) =>
        getDoc(doc(db, 'profiles', uid))
          .then((snapshot) => {
            // The whole profile is here: cache it, so opening this person is instant.
            primeMemberSnapshot(uid, snapshot.exists() ? snapshot.data() : undefined, { since });
            if (!snapshot.exists()) return null;
            const name = snapshot.get('displayName');
            const handle = snapshot.get('handle');
            return {
              uid,
              card: {
                displayName: typeof name === 'string' ? name : '',
                handle: typeof handle === 'string' && handle ? handle : null,
              },
            };
          })
          .catch(() => null),
      ),
    ).then((loaded) => {
      if (!active) return;
      setCards((current) => {
        const next = { ...current };
        for (const item of loaded) if (item) next[item.uid] = item.card;
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [key]);
  return cards;
}

type Row = {
  uid: string;
  name: string;
  handle: string | null;
  detail: string;
  primary?: RowAction;
  secondary?: RowAction;
};

type Loaded = { key: string; hidden: boolean; people: FollowListPerson[]; truncated: boolean };

/**
 * A member's Followers or Following, one list at a time with a switch between the two. Your
 * own lists are live and carry the follow actions (unfollow, cancel a request, follow back,
 * remove a follower); another member's come from the server, filtered for blocks and privacy.
 */
export function FollowsScreen({ uid, tab }: { uid: string; tab: FollowList }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user } = useAuth();
  const myUid = user?.uid ?? '';
  const self = uid === myUid;
  const follows = useFollows();
  const blocks = useBlocks();
  const counts = useProfileCounts(uid);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Another member's lists, by tab. Kept so switching back is instant.
  const [loaded, setLoaded] = useState<Partial<Record<FollowList, Loaded>>>({});
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const loadKey = `${uid}|${tab}|${refreshes}`;

  useEffect(() => {
    if (self || !myUid) return;
    let active = true;
    const since = memberGeneration();
    loadFollowList(uid, tab)
      .then((result) => {
        // Names and usernames only: they fill in what isn't cached yet, so opening one of
        // these people shows their name at once while the rest loads.
        for (const person of result.people) {
          primeMember(person.uid, { displayName: person.displayName, handle: person.handle?.toLowerCase() ?? null }, { fill: true, since });
        }
        if (!active) return;
        setLoaded((current) => ({ ...current, [tab]: { key: loadKey, ...result } }));
        setLoadError(null);
      })
      .catch((cause) => {
        console.warn('Could not load the follow list', cause);
        if (active) setLoadError({ key: loadKey, message: 'Could not load this list. Pull to try again.' });
      })
      .finally(() => {
        if (active) setRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [self, myUid, uid, tab, loadKey]);

  const outgoing = useMemo(
    () => new Map(follows.outgoing.map((follow) => [follow.followeeUid, follow.status])),
    [follows.outgoing],
  );
  const notBlocked = (other: string) => !blocks.blocked.has(other);
  const requests = self ? follows.requests.filter((follow) => notBlocked(follow.followerUid)) : [];
  const ownFollowing = self ? follows.outgoing.filter((follow) => notBlocked(follow.followeeUid)) : [];
  const ownFollowers = self ? follows.followers.filter((follow) => notBlocked(follow.followerUid)) : [];
  const cards = useProfileCards([
    uid,
    ...ownFollowing.map((follow) => follow.followeeUid),
    ...ownFollowers.map((follow) => follow.followerUid),
  ]);

  async function act(id: string, run: () => Promise<unknown>) {
    setBusy(id);
    setError(null);
    try {
      await run();
    } catch (cause) {
      console.warn('Follow action failed', cause);
      setError('That didn’t go through. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  const theirs = loaded[tab];
  const relation = (other: string) => {
    if (other === myUid) return 'You';
    const status = outgoing.get(other);
    return status === 'accepted' ? 'Following' : status === 'pending' ? 'Requested' : '';
  };

  let rows: Row[] | null;
  let hidden = false;
  if (self) {
    rows = !follows.loaded
      ? null
      : tab === 'following'
        ? ownFollowing.map((follow) => {
            const other = follow.followeeUid;
            const pending = follow.status === 'pending';
            return {
              uid: other,
              name: cards[other]?.displayName || '…',
              handle: cards[other]?.handle ?? null,
              detail: pending ? 'Requested' : '',
              secondary: {
                label: pending ? 'Cancel' : 'Unfollow',
                onPress: () => act(other, () => unfollow(myUid, other)),
              },
            };
          })
        : ownFollowers.map((follow) => {
            const other = follow.followerUid;
            const back = outgoing.get(other);
            return {
              uid: other,
              name: cards[other]?.displayName || '…',
              handle: cards[other]?.handle ?? null,
              detail:
                back === 'accepted' ? 'You follow each other' : back === 'pending' ? 'Requested' : '',
              primary: back
                ? undefined
                : {
                    label: 'Follow back',
                    onPress: () => act(other, () => requestFollow(myUid, other)),
                  },
              secondary: {
                label: 'Remove',
                onPress: () => act(other, () => removeFollower(myUid, other)),
              },
            };
          });
  } else if (theirs) {
    hidden = theirs.hidden;
    rows = theirs.people
      .filter((person) => notBlocked(person.uid))
      .map((person) => ({
        uid: person.uid,
        name: person.displayName,
        handle: person.handle,
        detail: relation(person.uid),
      }));
  } else {
    rows = null;
  }
  const failed = !self && loadError?.key === loadKey && !theirs ? loadError.message : null;
  const name = cards[uid]?.displayName ?? '';
  const first = name.split(' ')[0] || 'This member';

  function switchTo(next: FollowList) {
    if (next !== tab) router.setParams({ tab: next });
  }

  const empty = hidden
    ? { title: 'These lists are private', body: `${first} isn’t sharing who they follow right now.` }
    : tab === 'following'
      ? self
        ? { title: 'Not following anyone yet', body: 'Find people to follow. They approve you before you see their workouts.' }
        : { title: 'Not following anyone yet', body: `When ${first} follows people, they’ll show up here.` }
      : self
        ? { title: 'No followers yet', body: 'When people follow you, they’ll show up here.' }
        : { title: 'No followers yet', body: `When people follow ${first}, they’ll show up here.` };

  const header = (
    <>
      <View style={styles.segment} accessibilityRole="tablist">
        {(['following', 'followers'] as const).map((option) => {
          const selected = option === tab;
          const value = counts.loaded
            ? option === 'following'
              ? counts.followingCount
              : counts.followerCount
            : null;
          const label = option === 'following' ? 'Following' : 'Followers';
          return (
            <HapticPressable
              key={option}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={value === null ? label : `${label}, ${value}`}
              onPress={() => switchTo(option)}
              style={styles.segmentOption}
            >
              {selected && <BrandFill style={StyleSheet.absoluteFill} />}
              <Text
                style={[styles.segmentText, selected && styles.segmentTextOn]}
                maxFontSizeMultiplier={1.3}
              >
                {value === null ? label : `${value} ${label}`}
              </Text>
            </HapticPressable>
          );
        })}
      </View>

      {self && tab === 'followers' && requests.length > 0 && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`${requests.length} follow ${requests.length === 1 ? 'request' : 'requests'}`}
          accessibilityHint="Opens Friends to accept or decline"
          onPress={() => router.push('/friends')}
          style={({ pressed }) => [styles.requests, pressed && styles.pressed]}
        >
          <View style={styles.requestsBadge}>
            <BrandFill style={StyleSheet.absoluteFill} />
            <Text style={styles.requestsCount}>{requests.length}</Text>
          </View>
          <Text style={styles.requestsText}>
            Follow {requests.length === 1 ? 'request' : 'requests'}
          </Text>
          <ChevronRightIcon color={colors.icon} />
        </HapticPressable>
      )}

      {(error || failed) && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error ?? failed}
        </Text>
      )}
      {theirs?.truncated && !hidden && (
        <Text style={styles.note}>Showing the first {theirs.people.length}.</Text>
      )}
    </>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.topBar}>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
        >
          <ChevronLeftIcon color={colors.text} />
        </HapticPressable>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
          {self ? 'Your people' : name || ' '}
        </Text>
        <View style={styles.iconSpacer} />
      </View>

      <FlatList
        data={rows ?? []}
        keyExtractor={(row) => row.uid}
        renderItem={({ item }) => (
          <PersonRow
            uid={item.uid}
            name={item.name}
            handle={item.handle}
            detail={item.detail}
            busy={busy === item.uid}
            primary={item.primary}
            secondary={item.secondary}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          rows === null ? (
            failed ? undefined : (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            )
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{empty.title}</Text>
              <Text style={styles.emptyText}>{empty.body}</Text>
              {self && !hidden && (
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel="Find people"
                  onPress={() => router.push('/friends')}
                  style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]}
                >
                  <BrandFill style={StyleSheet.absoluteFill} />
                  <Text style={styles.emptyButtonText}>Find people</Text>
                </HapticPressable>
              )}
            </View>
          )
        }
        refreshControl={
          self ? undefined : (
            <RefreshControl
              refreshing={refreshing}
              tintColor={colors.primary}
              onRefresh={() => {
                setRefreshing(true);
                setRefreshes((count) => count + 1);
              }}
            />
          )
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background },
    topBar: {
      height: 48,
      marginBottom: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    iconButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    iconSpacer: { width: 42 },
    pressed: { opacity: 0.7 },
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 21,
      letterSpacing: -0.4,
      color: colors.text,
    },
    segment: {
      marginBottom: 18,
      padding: 4,
      flexDirection: 'row',
      borderRadius: 22,
      backgroundColor: colors.tile,
    },
    segmentOption: {
      flex: 1,
      height: 38,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 19,
    },
    segmentText: {
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    segmentTextOn: { color: colors.onPrimary },
    requests: {
      minHeight: 56,
      marginBottom: 14,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.brandBorder,
      backgroundColor: colors.brandTint,
    },
    requestsBadge: {
      minWidth: 28,
      height: 28,
      paddingHorizontal: 8,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 14,
    },
    requestsCount: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.onPrimary },
    requestsText: { flex: 1, fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
    error: { marginBottom: 12, fontFamily: fonts.medium, fontSize: 14, color: colors.danger },
    note: { marginBottom: 12, fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    loading: { marginTop: 24 },
    empty: { marginTop: 36, alignItems: 'center', paddingHorizontal: 12, gap: 8 },
    emptyTitle: { fontFamily: fonts.semiBold, fontSize: 18, letterSpacing: -0.3, color: colors.text },
    emptyText: {
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 20,
      color: colors.icon,
    },
    emptyButton: {
      marginTop: 10,
      height: 42,
      paddingHorizontal: 22,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 21,
    },
    emptyButtonText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },
  });
}
