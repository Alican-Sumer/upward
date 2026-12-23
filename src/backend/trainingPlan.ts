import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { type CardioPlacement, WEEKDAYS, type Weekday } from '../../shared/contracts';
import { DEFAULT_WEEKLY_GOAL, goalPlanFrom, type WeeklyGoalPlan } from '../../shared/streak';
import { localDayKey } from '../workoutDays';
import { getFirebaseServices } from './firebase';

export type TrainingSchedule = {
  /** Workouts a week they aim for: this is what keeps the streak going. */
  sessionsPerWeek: number;
  /** The weekdays they plan to train, Monday first: these only time reminders. */
  trainingDays: Weekday[];
};

type ScheduleResult = TrainingSchedule & { goalChanged: boolean };

/** The schedule stored on the account (users/{uid}.trainingPreferences), with safe fallbacks. */
export function scheduleFrom(account: Record<string, unknown> | null | undefined): TrainingSchedule {
  const prefs = (account?.trainingPreferences ?? {}) as Record<string, unknown>;
  const sessions =
    typeof prefs.sessionsPerWeek === 'number' && prefs.sessionsPerWeek >= 1 && prefs.sessionsPerWeek <= 7
      ? Math.round(prefs.sessionsPerWeek)
      : DEFAULT_WEEKLY_GOAL;
  const stored = Array.isArray(prefs.trainingDays) ? (prefs.trainingDays as unknown[]) : [];
  const trainingDays = WEEKDAYS.filter((day) => stored.includes(day));
  return { sessionsPerWeek: sessions, trainingDays };
}

/** The weekly targets over time, for the streak (shared/streak.ts). */
export function goalPlanOf(account: Record<string, unknown> | null | undefined): WeeklyGoalPlan {
  return goalPlanFrom(
    scheduleFrom(account).sessionsPerWeek,
    account?.weeklyGoalHistory,
    (at) => localDayKey(new Date(at)),
  );
}

/** Saves a new schedule. Throws the server's message for a bad pick. */
export async function saveTrainingSchedule(schedule: TrainingSchedule) {
  const { functions } = getFirebaseServices();
  const response = await httpsCallable<TrainingSchedule, ScheduleResult>(
    functions,
    'updateTrainingSchedule',
  )(schedule);
  return response.data;
}

/** The weekly targets for `uid`, read once (falls back to the default target when offline). */
export async function loadGoalPlan(uid: string): Promise<WeeklyGoalPlan> {
  try {
    const { db } = getFirebaseServices();
    const snapshot = await getDoc(doc(db, 'users', uid));
    return goalPlanOf(snapshot.data());
  } catch {
    return goalPlanOf(null);
  }
}

// --- Training preferences and the plan built from them (shared/trainingPlan.ts) -------------

export {
  storedPlanFrom,
  type StoredTrainingPlan,
  type TrainingPreferences,
  trainingPreferencesFrom,
} from '../../shared/trainingPlan';

export type CardioSetting = { cardioPlacement: CardioPlacement; cardioMinutes: number };

/** Saves where the cardio timer goes and for how long. Throws the server's message for a bad pick. */
export async function saveCardioSetting(update: Partial<CardioSetting>) {
  const { functions } = getFirebaseServices();
  const response = await httpsCallable<Partial<CardioSetting>, CardioSetting>(
    functions,
    'updateTrainingPreferences',
  )(update);
  return response.data;
}

/** Tells the backend the stored plan was added to the routines, or turned down. */
export async function respondToTrainingPlan(planId: string, action: 'added' | 'dismissed') {
  const { functions } = getFirebaseServices();
  const response = await httpsCallable<
    { planId: string; action: 'added' | 'dismissed' },
    { status: string }
  >(functions, 'respondToTrainingPlan')({ planId, action });
  return response.data;
}

/** Builds a fresh plan from the current preferences; the app then adds its routines. */
export async function requestTrainingPlan() {
  const { functions } = getFirebaseServices();
  const response = await httpsCallable<undefined, { planId: string; routines: number }>(
    functions,
    'requestTrainingPlan',
  )();
  return response.data;
}
