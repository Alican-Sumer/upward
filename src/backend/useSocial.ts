import { useEffect, useMemo, useState } from 'react';

import { useAuth } from '../components/providers/AuthProvider';
import {
  type Follow,
  loadMyKudos,
  type Post,
  type Presence,
  setKudos,
  subscribeFeed,
  subscribeFollows,
  subscribePresence,
  subscribeSocialEnabled,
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

  return {
    posts: state?.key === key ? state.posts : [],
    loading: state?.key !== key && error?.key !== key,
    error: error?.key === key ? error.message : null,
    refresh: () => setRefreshes((count) => count + 1),
  };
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

  return state.key === key ? state.people : [];
}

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
