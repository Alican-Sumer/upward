import { spendRequestBudget } from './requestBudget';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { isRecord, WEEKDAYS, type Weekday } from '../../shared/contracts';

const FUNCTIONS_REGION = 'us-east4';
/** Enough history for years of weekly streaks; the oldest entries drop off past this. */
const MAX_GOAL_HISTORY = 100;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

type GoalChange = { goal: number; at: number };

function goalHistoryOf(value: unknown): GoalChange[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is GoalChange =>
      isRecord(entry) && typeof entry.goal === 'number' && typeof entry.at === 'number',
  );
}

/**
 * Changes the signed-in member's training schedule: how many workouts a week they aim for, and
 * which weekdays they plan them on. The target counts toward their streak (shared/streak.ts);
 * the days only time their workout reminders, which the app reschedules itself.
 *
 * Writes users/{uid}.trainingPreferences.{sessionsPerWeek, trainingDays} and appends
 * { goal, at } to users/{uid}.weeklyGoalHistory when the target changes, so past weeks keep the
 * target they had. An account from before the history existed gets its old target first.
 *
 * Input: { sessionsPerWeek: 1–7, trainingDays: Weekday[] } with exactly sessionsPerWeek days.
 * Returns: { sessionsPerWeek, trainingDays, goalChanged }
 * Errors: invalid-argument, failed-precondition (onboarding unfinished or the account is being
 * deleted).
 */
export const updateTrainingSchedule = onCall({ region: FUNCTIONS_REGION }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  await spendRequestBudget(db, 'updateTrainingSchedule', { uid: uid }, 15);
  if (!isRecord(request.data)) invalid('Request data is invalid.');
  const input = request.data;
  if (Object.keys(input).some((key) => key !== 'sessionsPerWeek' && key !== 'trainingDays')) {
    invalid('Request data is invalid.');
  }
  const sessionsPerWeek = input.sessionsPerWeek;
  if (
    typeof sessionsPerWeek !== 'number' ||
    !Number.isInteger(sessionsPerWeek) ||
    sessionsPerWeek < 1 ||
    sessionsPerWeek > 7
  ) {
    invalid('Choose 1 to 7 workouts a week.');
  }
  const days = input.trainingDays;
  if (
    !Array.isArray(days) ||
    days.some((day) => !WEEKDAYS.includes(day as Weekday)) ||
    new Set(days).size !== days.length ||
    days.length !== sessionsPerWeek
  ) {
    invalid(`Pick ${sessionsPerWeek} ${sessionsPerWeek === 1 ? 'day' : 'days'}.`);
  }
  const trainingDays = WEEKDAYS.filter((day) => (days as string[]).includes(day));

  const userRef = db.doc(`users/${uid}`);
  const deletionRef = db.doc(`deletingAccounts/${uid}`);
  return db.runTransaction(async (transaction) => {
    const [user, deletion] = await Promise.all([transaction.get(userRef), transaction.get(deletionRef)]);
    if (deletion.exists) throw new HttpsError('failed-precondition', 'This account is being deleted.');
    const onboarding = user.get('onboarding');
    if (!isRecord(onboarding) || onboarding.status !== 'complete') {
      throw new HttpsError('failed-precondition', 'Finish setting up your account first.');
    }

    const previous = user.get('trainingPreferences.sessionsPerWeek');
    const goalChanged = previous !== sessionsPerWeek;
    let history = goalHistoryOf(user.get('weeklyGoalHistory'));
    const now = Date.now();
    if (goalChanged) {
      // Accounts from before the history: their old target covered everything until now.
      if (history.length === 0 && typeof previous === 'number') history.push({ goal: previous, at: 0 });
      history = [...history, { goal: sessionsPerWeek, at: now }].slice(-MAX_GOAL_HISTORY);
    }

    transaction.set(
      userRef,
      {
        trainingPreferences: { sessionsPerWeek, trainingDays },
        ...(goalChanged ? { weeklyGoalHistory: history } : {}),
        updatedAt: new Date(now),
      },
      { merge: true },
    );
    return { sessionsPerWeek, trainingDays, goalChanged };
  });
});
