import { useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '../components/providers/AuthProvider';
import {
  type Follow,
  loadMyKudos,
  loadProfile,
  type Post,
  type Presence,
  type PublicProfile,
  recountFollows,
  setKudos,
  subscribeBlocks,
  subscribeFeed,
  subscribeFollows,
  subscribePresence,
  subscribeProfile,
  subscribeSocialEnabled,
  subscribeUserPosts,
} from './social';

const NO_FOLLOWS = { outgoing: [] as Follow[], incoming: [] as Follow[] };

/** The signed-in user's follows, kept live. */
export function useFollows() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ uid: string | null; follows: typeof NO_FOLLOWS }>({
    uid: null,
    follows: NO_FOLLOWS,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    return subscribeFollows(
      uid,
      (follows) => {
        setState({ uid, follows });
        setError(null);
      },
      (cause) => {
        console.warn('Could not load follows', cause);
        setError('Could not load the people you follow.');
      },
    );
  }, [uid]);

  // Follows from a previous account never leak into the next one.
  const follows = state.uid === uid ? state.follows : NO_FOLLOWS;
  const following = useMemo(
    () => follows.outgoing.filter((f) => f.status === 'accepted').map((f) => f.followeeUid),
    [follows],
  );
  return {
    loaded: state.uid === uid && uid !== null,
    outgoing: follows.outgoing,
    incoming: follows.incoming,
    following,
    requests: follows.incoming.filter((f) => f.status === 'pending'),
    followers: follows.incoming.filter((f) => f.status === 'accepted'),
    error,
  };
}

export type FeedItem = Post & { minutesAgo: number };

/** The Discover feed for one scope, newest first. */
export function useFeed(scope: 'following' | 'everyone', following: string[], ready: boolean) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const key = `${uid}|${scope}|${[...following].sort().join(',')}`;
  const [state, setState] = useState<{ key: string; posts: FeedItem[] } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [refreshes, setRefreshes] = useState(0);

  useEffect(() => {
    if (!uid || !ready) return;
    return subscribeFeed(
      scope,
      uid,
      following,
      (posts) => {
        const now = Date.now();
        setState({
          key,
          posts: posts.map((post) => ({
            ...post,
            minutesAgo: Math.max(0, Math.round((now - post.createdAt.getTime()) / 60000)),
          })),
        });
        setError(null);
      },
      (cause) => {
        console.warn('Could not load the feed', cause);
        setError({ key, message: 'Could not load the feed. Pull to try again.' });
      },
    );
    // `key` covers scope, user and the followed set; `refreshes` restarts a failed listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, refreshes]);

  const { blocked } = useBlocks();
  const posts = state?.key === key ? state.posts : NO_POSTS;
  return {
    posts: useMemo(() => withoutBlocked(posts, blocked), [posts, blocked]),
    loading: state?.key !== key && error?.key !== key,
    error: error?.key === key ? error.message : null,
    refresh: () => setRefreshes((count) => count + 1),
  };
}

const NO_POSTS: FeedItem[] = [];

function withoutBlocked<T extends { ownerUid: string }>(posts: T[], blocked: Set<string>) {
  return blocked.size === 0 ? posts : posts.filter((post) => !blocked.has(post.ownerUid));
}

/** Followed people mid-workout right now. */
export function usePresence(following: string[]) {
  const key = [...following].sort().join(',');
  const [state, setState] = useState<{ key: string; people: Presence[] }>({ key: '', people: [] });

  useEffect(() => {
    const uids = key ? key.split(',') : [];
    return subscribePresence(
      uids,
      (people) => setState({ key, people }),
      (cause) => console.warn('Could not load who is training', cause),
    );
  }, [key]);

  const { blocked } = useBlocks();
  const people = state.key === key ? state.people : NO_PEOPLE;
  return useMemo(
    () => (blocked.size === 0 ? people : people.filter((person) => !blocked.has(person.uid))),
    [people, blocked],
  );
}

const NO_PEOPLE: Presence[] = [];

/** Which posts the user gave kudos, with an optimistic toggle. */
export function useKudos(postIds: string[]) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const key = postIds.join(',');
  const [given, setGiven] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!uid || !key) return;
    let active = true;
    loadMyKudos(uid, key.split(','))
      .then((loaded) => {
        if (active) setGiven(loaded);
      })
      .catch((cause) => console.warn('Could not load kudos', cause));
    return () => {
      active = false;
    };
  }, [uid, key]);

  const toggle = (postId: string) => {
    if (!uid) return;
    const give = !given.has(postId);
    const flip = (on: boolean) =>
      setGiven((current) => {
        const next = new Set(current);
        if (on) next.add(postId);
        else next.delete(postId);
        return next;
      });
    flip(give);
    setKudos(uid, postId, give).catch((cause) => {
      console.warn('Could not save kudos', cause);
      flip(!give);
    });
  };

  return { given, toggle };
}

/** Whether social features are on for this account. Undefined until it's known. */
export function useSocialEnabled() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ uid: string; enabled: boolean } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeSocialEnabled(
      uid,
      (enabled) => setState({ uid, enabled }),
      (cause) => {
        console.warn('Could not load the social setting', cause);
        setState({ uid, enabled: true });
      },
    );
  }, [uid]);
  return state?.uid === uid ? state.enabled : undefined;
}

/** One member's posts for their profile: all of them for followers, public ones otherwise. */
export function useUserPosts(theirUid: string, canSeeAll: boolean, ready: boolean) {
  const key = `${theirUid}|${canSeeAll}`;
  const [state, setState] = useState<{ key: string; posts: FeedItem[] } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    if (!theirUid || !ready) return;
    return subscribeUserPosts(
      theirUid,
      canSeeAll,
      (posts) => {
        const now = Date.now();
        setState({
          key,
          posts: posts.map((post) => ({
            ...post,
            minutesAgo: Math.max(0, Math.round((now - post.createdAt.getTime()) / 60000)),
          })),
        });
        setError(null);
      },
      (cause) => {
        console.warn('Could not load their posts', cause);
        setError({ key, message: 'Could not load their workouts.' });
      },
    );
  }, [key, theirUid, canSeeAll, ready]);

  return {
    posts: state?.key === key ? state.posts : [],
    loading: state?.key !== key && error?.key !== key,
    error: error?.key === key ? error.message : null,
  };
}

const NO_BLOCKS: string[] = [];

/** The people the signed-in user has blocked, newest first, kept live. */
export function useBlocks() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ uid: string; list: string[] } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeBlocks(
      uid,
      (list) => setState({ uid, list }),
      (cause) => console.warn('Could not load blocked people', cause),
    );
  }, [uid]);
  const list = state?.uid === uid ? state.list : NO_BLOCKS;
  const blocked = useMemo(() => new Set(list), [list]);
  return { loaded: state?.uid === uid && uid !== null, list, blocked };
}

export type ProfileCounts = { followerCount: number; followingCount: number; loaded: boolean };

/**
 * A member's follower and following counts (accepted follows only), kept live from
 * `profiles/{uid}`. For the signed-in user's own profile, counts that were never filled in are
 * recounted once by the server.
 */
export function useProfileCounts(uid: string | null | undefined): ProfileCounts {
  const { user } = useAuth();
  const myUid = user?.uid ?? null;
  const [state, setState] = useState<{ uid: string; profile: PublicProfile | null } | null>(null);
  const recounted = useRef<string | null>(null);

  useEffect(() => {
    if (!uid || !myUid) return;
    return subscribeProfile(
      uid,
      (profile) => {
        setState({ uid, profile });
        if (profile && !profile.hasCounts && recounted.current !== uid) {
          recounted.current = uid;
          recountFollows(uid === myUid ? undefined : uid).catch((cause) => console.warn('Could not recount follows', cause));
        }
      },
      (cause) => console.warn('Could not load profile counts', cause),
    );
  }, [uid, myUid]);

  const profile = state && state.uid === uid ? state.profile : null;
  return {
    followerCount: profile?.followerCount ?? 0,
    followingCount: profile?.followingCount ?? 0,
    // Counts never filled in (older profiles) aren't shown as zeros: they stay unloaded until the
    // server recounts them, which the first look at the profile asks for.
    loaded: !!state && state.uid === uid && !!profile?.hasCounts,
  };
}

const NO_NAMES = new Map<string, string>();

/** How an older record's friend name is matched to a profile: case and spacing don't count. */
export function nameKey(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The people you follow or who follow you, uid by display name (see nameKey). For older records
 * that kept only a friend's name. A name two of them share matches neither. Loads only while
 * `wanted`, so screens without such records read nothing.
 */
export function useFriendsByName(wanted: boolean): Map<string, string> {
  const follows = useFollows();
  const key = useMemo(
    () =>
      [...new Set([...follows.following, ...follows.followers.map((f) => f.followerUid)])]
        .sort()
        .join(','),
    [follows.following, follows.followers],
  );
  const [state, setState] = useState<{ key: string; names: Map<string, string> } | null>(null);

  useEffect(() => {
    if (!wanted || !key) return;
    let active = true;
    Promise.all(
      key.split(',').map((uid) =>
        loadProfile(uid).catch((cause) => {
          console.warn('Could not load a friend’s profile', cause);
          return null;
        }),
      ),
    ).then((profiles) => {
      if (!active) return;
      const names = new Map<string, string>();
      const shared = new Set<string>();
      for (const profile of profiles) {
        if (!profile?.displayName) continue;
        const name = nameKey(profile.displayName);
        if (names.has(name)) shared.add(name);
        names.set(name, profile.uid);
      }
      for (const name of shared) names.delete(name);
      setState({ key, names });
    });
    return () => {
      active = false;
    };
  }, [wanted, key]);

  return state && state.key === key && wanted ? state.names : NO_NAMES;
}
