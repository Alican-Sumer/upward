import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { useAuth } from '../components/providers/AuthProvider';
import type { Friend } from '../friends';
import { getFirebaseServices } from './firebase';
import { type Party, type PartyMember, subscribeInvites, subscribeMembers, subscribeParty } from './party';
import { loadProfile } from './social';
import { useFollows, usePresence } from './useSocial';

/** A party and its members, kept live. `party` is undefined while loading, null if gone. */
export function useParty(partyId: string | null) {
  const [state, setState] = useState<{
    id: string | null;
    party: Party | null | undefined;
    members: PartyMember[];
  }>({ id: null, party: undefined, members: [] });

  useEffect(() => {
    if (!partyId) return;
    const stopParty = subscribeParty(
      partyId,
      (party) => setState((current) => ({ ...(current.id === partyId ? current : { members: [] }), id: partyId, party })),
      (error) => console.warn('Could not load the party', error),
    );
    const stopMembers = subscribeMembers(
      partyId,
      (members) =>
        setState((current) => ({
          ...(current.id === partyId ? current : { party: undefined }),
          id: partyId,
          members,
        })),
      (error) => console.warn('Could not load the party members', error),
    );
    return () => {
      stopParty();
      stopMembers();
    };
  }, [partyId]);

  return state.id === partyId ? state : { id: partyId, party: undefined, members: [] };
}

/** Parties the user is invited to and hasn't answered yet. */
export function usePartyInvites(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [invites, setInvites] = useState<{ uid: string | null; parties: Party[] }>({
    uid: null,
    parties: [],
  });

  useEffect(() => {
    if (!uid || !enabled) return;
    let generation = 0;
    const stop = subscribeInvites(
      uid,
      (parties) => {
        const run = ++generation;
        const { db } = getFirebaseServices();
        // Only the ones still waiting on an answer.
        Promise.all(
          parties.map((party) =>
            getDoc(doc(db, 'parties', party.id, 'members', uid))
              .then((member) => (member.data()?.state === 'invited' ? party : null))
              .catch(() => null),
          ),
        ).then((open) => {
          if (run === generation) {
            setInvites({ uid, parties: open.filter((party): party is Party => party !== null) });
          }
        });
      },
      (error) => console.warn('Could not load party invites', error),
    );
    return stop;
  }, [uid, enabled]);

  return enabled && invites.uid === uid ? invites.parties : [];
}

/** People the user can invite: everyone they follow, with who's training right now. */
export function usePartyFriends(): { friends: Friend[]; loaded: boolean } {
  const follows = useFollows();
  const training = usePresence(follows.following);
  const key = [...follows.following].sort().join(',');
  const [names, setNames] = useState<{ key: string; byUid: Record<string, string> } | null>(null);

  useEffect(() => {
    if (!key) return;
    let active = true;
    Promise.all(key.split(',').map((uid) => loadProfile(uid).catch(() => null))).then((profiles) => {
      if (!active) return;
      setNames({
        key,
        byUid: Object.fromEntries(
          profiles.filter((p) => p !== null).map((profile) => [profile.uid, profile.displayName]),
        ),
      });
    });
    return () => {
      active = false;
    };
  }, [key]);

  const byUid = names?.key === key ? names.byUid : {};
  const trainingNow = new Map(training.map((person) => [person.uid, person.doing]));
  const friends = follows.following
    .filter((uid) => byUid[uid])
    .map((uid) => ({
      id: uid,
      name: byUid[uid],
      handle: 'Following',
      activity: trainingNow.has(uid) ? `Training ${trainingNow.get(uid)}` : 'Not training',
      online: trainingNow.has(uid),
    }))
    // Whoever's training now first, then by name.
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

  return { friends, loaded: follows.loaded && (!key || names?.key === key) };
}
