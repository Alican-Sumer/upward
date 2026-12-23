import { useMemo } from 'react';

import { summarizeStreak, type StreakSummary } from '../../shared/streak';
import { useAuth } from '../components/providers/AuthProvider';
import { useWorkoutDays } from '../components/providers/useWorkoutDays';
import { localDayKey } from '../workoutDays';
import { goalPlanOf, scheduleFrom } from './trainingPlan';

export { goalPlanOf, saveTrainingSchedule, scheduleFrom, type TrainingSchedule } from './trainingPlan';

/** The signed-in member's schedule, live from their account. */
export function useTrainingSchedule() {
  const { profile } = useAuth();
  return useMemo(() => scheduleFrom(profile), [profile]);
}

/**
 * The signed-in member's streak, from their workout history and weekly targets. Null until the
 * history has loaded.
 */
export function useStreak(): StreakSummary | null {
  const { profile } = useAuth();
  const summary = useWorkoutDays();
  const plan = useMemo(() => goalPlanOf(profile), [profile]);
  return useMemo(
    () => (summary ? summarizeStreak(summary.days, localDayKey(new Date()), plan) : null),
    [summary, plan],
  );
}
