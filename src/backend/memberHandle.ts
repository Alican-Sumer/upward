import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { getFirebaseServices } from './firebase';

/**
 * A member's username from profiles/{uid}.handle, kept live. Undefined while it loads, null
 * when they don't have one.
 */
export function useMemberHandle(uid: string | null | undefined): string | null | undefined {
  const [state, setState] = useState<{ uid: string; handle: string | null } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(getFirebaseServices().db, 'profiles', uid),
      (snapshot) => {
        const handle = snapshot.get('handle');
        setState({ uid, handle: typeof handle === 'string' && handle ? handle : null });
      },
      (error) => console.warn('Could not load the username', error),
    );
  }, [uid]);

  if (!uid) return null;
  return state?.uid === uid ? state.handle : undefined;
}
