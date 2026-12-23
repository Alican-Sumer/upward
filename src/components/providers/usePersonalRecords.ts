import { useEffect, useState } from 'react';

import { type PersonalRecord, personalRecords } from '../../personalRecords';
import { loadWorkoutHistory } from '../../workoutHistory';
import { useAuth } from './AuthProvider';

/**
 * Your personal record on every exercise, heaviest first, in the unit you show weights in.
 * Null until your history has loaded. Refreshes when workouts are logged or synced.
 */
export function usePersonalRecords(): PersonalRecord[] | null {
  const { user, profile, workoutSyncRevision } = useAuth();
  const uid = user?.uid;
  const unit = profile?.weightUnit === 'lb' ? 'lb' : 'kg';
  const [state, setState] = useState<{ key: string; records: PersonalRecord[] } | null>(null);
  const key = `${uid}:${unit}`;

  useEffect(() => {
    if (!uid) return;
    let active = true;
    loadWorkoutHistory(uid)
      .then((workouts) => {
        if (active) setState({ key, records: personalRecords(workouts, unit) });
      })
      .catch((error) => console.warn('Could not load personal records', error));
    return () => {
      active = false;
    };
  }, [uid, unit, key, workoutSyncRevision]);

  return state && state.key === key ? state.records : null;
}
