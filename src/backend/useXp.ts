import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { levelForXp, type LevelProgress } from '../../shared/xp';
import { useAuth } from '../components/providers/AuthProvider';
import { getFirebaseServices } from './firebase';
import { type PublicProfile, subscribeProfile } from './social';
import { recountXp } from './xpSync';

export type ProfileLevel = LevelProgress & {
  xp: number;
  /** False until the profile has loaded and its XP has been counted. */
  loaded: boolean;
  /** When they joined (the public profile's createdAt), once loaded. */
  joinedAt: Date | null;
};

/**
 * A member's level, XP and join date, kept live from `profiles/{uid}`. Another member's XP that
 * was never counted (a profile from before XP) is filled in once by the server; your own is
 * backfilled from this device's history by the XP sync (src/backend/xpSync.ts).
 */
export function useProfileLevel(uid: string | null | undefined): ProfileLevel {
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
        if (profile && !profile.hasXp && uid !== myUid && recounted.current !== uid) {
          recounted.current = uid;
          recountXp(getFirebaseServices().functions, undefined, uid).catch((cause) =>
            console.warn('Could not count XP', cause),
          );
        }
      },
      (cause) => console.warn('Could not load the profile level', cause),
    );
  }, [uid, myUid]);

  const profile = state && state.uid === uid ? state.profile : null;
  const xp = profile?.xp ?? 0;
  return {
    ...levelForXp(xp),
    xp,
    loaded: !!profile?.hasXp,
    joinedAt: profile?.joinedAt ?? null,
  };
}

/** The XP a finished workout earned, once the server has awarded it (null until then, or if none). */
export function useWorkoutXp(workoutId: string | undefined): number | null {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ key: string; xp: number | null } | null>(null);
  const key = uid && workoutId ? `${uid}/${workoutId}` : null;

  useEffect(() => {
    if (!uid || !workoutId || !key) return;
    return onSnapshot(
      doc(getFirebaseServices().db, 'users', uid, 'xpAwards', workoutId),
      (snapshot) => {
        const xp = snapshot.get('xp');
        setState({ key, xp: snapshot.get('revoked') !== true && typeof xp === 'number' && xp > 0 ? xp : null });
      },
      // Signed out or offline: just no XP note.
      () => setState({ key, xp: null }),
    );
  }, [uid, workoutId, key]);

  return state && state.key === key ? state.xp : null;
}
