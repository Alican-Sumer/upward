import { useEffect, useState } from 'react';

import { loadWorkoutHistory } from '../../workoutHistory';
import { localDayKey } from '../../workoutDays';
import { useAuth } from './AuthProvider';

export function useWorkoutDays() {
  const { user, workoutSyncRevision } = useAuth();
  const uid = user?.uid;
  const [summary, setSummary] = useState<{ uid: string; count: number; days: Set<string> } | null>(null);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void loadWorkoutHistory(uid).then((workouts) => {
      if (active) {
        setSummary({
          uid,
          count: workouts.length,
          days: new Set(workouts.map((workout) => workout.localDayKey ?? localDayKey(new Date(workout.startedAt)))),
        });
      }
    }).catch((error) => console.warn('Could not load training days', error));
    return () => { active = false; };
  }, [uid, workoutSyncRevision]);

  return summary && summary.uid === uid ? summary : null;
}
