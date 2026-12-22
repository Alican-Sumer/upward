import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  acceptFollower,
  loadProfile,
  normalizeSearchText,
  removeFollower,
  requestFollow,
  type SearchProfile,
  searchProfiles,
  unblockUser,
  unfollow,
} from '../backend/social';
import { useBlocks, useFollows } from '../backend/useSocial';
import { ChevronLeftIcon, SearchIcon } from '../components/common/icons';
import { HapticPressable } from '../components/common/HapticPressable';
import { useAuth } from '../components/providers/AuthProvider';
import { PersonRow } from '../components/social/PersonRow';
import { useTheme, useThemedStyles } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

/** Names for uids, fetched once each. */
function useNames(uids: string[]) {
  const key = [...new Set(uids)].sort().join(',');
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let active = true;
    Promise.all(key.split(',').map((uid) => loadProfile(uid).catch(() => null)))
      .then((profiles) => {
        if (!active) return;
        setNames((current) => {
          const next = { ...current };
          for (const profile of profiles) if (profile) next[profile.uid] = profile.displayName;
          return next;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [key]);
  return names;
}

const SEARCH_ERROR = 'Could not search right now.';

export default function FriendsRoute() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const follows = useFollows();
  const blocks = useBlocks();
  const [text, setText] = useState('');
  const [results, setResults] = useState<{ text: string; people: SearchProfile[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Trimmed, lowercased, no leading "@"; null while too short to search.
  const query = normalizeSearchText(text);
  useEffect(() => {
    if (!query || !uid) return;
    let active = true;
    const timer = setTimeout(() => {
      searchProfiles(query, uid)
        .then((people) => {
          if (!active) return;
          setResults({ text: query, people });
          setError((current) => (current === SEARCH_ERROR ? null : current));
        })
        .catch((cause) => {
          console.warn('Could not search people', cause);
          if (!active) return;
          // Settle this query so the spinner stops; the error says why it's empty.
          setResults({ text: query, people: [] });
          setError(SEARCH_ERROR);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, uid]);

  const outgoing = useMemo(
    () => new Map(follows.outgoing.map((follow) => [follow.followeeUid, follow.status])),
    [follows.outgoing],
  );
  const names = useNames([
    ...follows.incoming.map((follow) => follow.followerUid),
    ...follows.outgoing.map((follow) => follow.followeeUid),
    ...blocks.list,
  ]);
  // People the user blocked stay out of every list but "Blocked".
  const visible = <T,>(items: T[], uidOf: (item: T) => string) =>
    blocks.blocked.size === 0 ? items : items.filter((item) => !blocks.blocked.has(uidOf(item)));
  const requests = visible(follows.requests, (follow) => follow.followerUid);
  const followingList = visible(follows.outgoing, (follow) => follow.followeeUid);
  const followers = visible(follows.followers, (follow) => follow.followerUid);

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

  const searching = query !== null;
  const shown =
    query && results?.text === query
      ? visible(results.people, (person) => person.uid)
      : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <ChevronLeftIcon color={colors.text} />
        </HapticPressable>
        <Text accessibilityRole="header" style={styles.title}>
          Friends
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.search}>
        <SearchIcon color={colors.icon} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Search by name or username"
          placeholderTextColor={colors.iconFaint}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search people by name or username"
          style={styles.searchInput}
        />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
      >
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}

        {searching ? (
          <>
            <Text style={styles.sectionTitle}>Results</Text>
            {shown === null ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : shown.length === 0 ? (
              <Text style={styles.emptyText}>No one by that name or username yet.</Text>
            ) : (
              shown.map((person) => {
                const status = outgoing.get(person.uid);
                return (
                  <PersonRow
                    key={person.uid}
                    uid={person.uid}
                    name={person.displayName}
                    handle={person.handle}
                    detail={
                      status === 'accepted' ? 'Following' : status === 'pending' ? 'Requested' : ''
                    }
                    busy={busy === person.uid}
                    primary={
                      status
                        ? undefined
                        : {
                            label: 'Follow',
                            onPress: () => act(person.uid, () => requestFollow(uid, person.uid)),
                          }
                    }
                    secondary={
                      status
                        ? {
                            label: status === 'accepted' ? 'Unfollow' : 'Cancel',
                            onPress: () => act(person.uid, () => unfollow(uid, person.uid)),
                          }
                        : undefined
                    }
                  />
                );
              })
            )}
          </>
        ) : (
          <>
            {requests.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Requests</Text>
                {requests.map((follow) => (
                  <PersonRow
                    key={follow.followerUid}
                    uid={follow.followerUid}
                    name={names[follow.followerUid] ?? '…'}
                    detail="Wants to follow you"
                    busy={busy === follow.followerUid}
                    primary={{
                      label: 'Accept',
                      onPress: () => act(follow.followerUid, () => acceptFollower(uid, follow.followerUid)),
                    }}
                    secondary={{
                      label: 'Decline',
                      onPress: () => act(follow.followerUid, () => removeFollower(uid, follow.followerUid)),
                    }}
                  />
                ))}
              </>
            )}

            <Text style={styles.sectionTitle}>Following</Text>
            {!follows.loaded ? (
              <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : followingList.length === 0 ? (
              <Text style={styles.emptyText}>
                Search for people above. They approve you before you see their workouts.
              </Text>
            ) : (
              followingList.map((follow) => (
                <PersonRow
                  key={follow.followeeUid}
                  uid={follow.followeeUid}
                  name={names[follow.followeeUid] ?? '…'}
                  detail={follow.status === 'pending' ? 'Requested' : 'Following'}
                  busy={busy === follow.followeeUid}
                  secondary={{
                    label: follow.status === 'pending' ? 'Cancel' : 'Unfollow',
                    onPress: () => act(follow.followeeUid, () => unfollow(uid, follow.followeeUid)),
                  }}
                />
              ))
            )}

            {followers.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Followers</Text>
                {followers.map((follow) => {
                  const back = outgoing.get(follow.followerUid);
                  return (
                    <PersonRow
                      key={follow.followerUid}
                      uid={follow.followerUid}
                      name={names[follow.followerUid] ?? '…'}
                      detail={
                        back === 'accepted'
                          ? 'You follow each other'
                          : back === 'pending'
                            ? 'Follows you · Requested'
                            : 'Follows you'
                      }
                      busy={busy === follow.followerUid}
                      primary={
                        back
                          ? undefined
                          : {
                              label: 'Follow back',
                              onPress: () =>
                                act(follow.followerUid, () => requestFollow(uid, follow.followerUid)),
                            }
                      }
                      secondary={
                        back
                          ? {
                              label: 'Remove',
                              onPress: () =>
                                act(follow.followerUid, () => removeFollower(uid, follow.followerUid)),
                            }
                          : undefined
                      }
                    />
                  );
                })}
              </>
            )}

            {blocks.list.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Blocked</Text>
                {blocks.list.map((blockedUid) => (
                  <PersonRow
                    key={blockedUid}
                    uid={blockedUid}
                    name={names[blockedUid] ?? 'Upward member'}
                    detail="Blocked"
                    busy={busy === blockedUid}
                    secondary={{
                      label: 'Unblock',
                      onPress: () => act(blockedUid, () => unblockUser(uid, blockedUid)),
                    }}
                  />
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background },
    header: {
      height: 48,
      marginBottom: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    pressed: { opacity: 0.7 },
    title: { fontFamily: fonts.semiBold, fontSize: 21, letterSpacing: -0.4, color: colors.text },
    headerSpacer: { width: 42 },
    search: {
      height: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    searchInput: { flex: 1, height: 48, fontFamily: fonts.medium, fontSize: 16, color: colors.text },
    sectionTitle: {
      marginTop: 26,
      marginBottom: 10,
      fontFamily: fonts.semiBold,
      fontSize: 20,
      letterSpacing: -0.5,
      color: colors.text,
    },
    loading: { marginTop: 16 },
    emptyText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.icon },
    error: { marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.danger },
  });
}
