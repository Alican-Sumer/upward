import { spendRequestBudget } from './requestBudget';
import { randomUUID } from 'node:crypto';

import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { isRecord, type OnboardingAnswers } from '../../shared/contracts';
import {
  buildTrainingPlan,
  CARDIO_MINUTES,
  cleanCardioMinutes,
  focusFrom,
  isCardioPlacement,
  LOCATION_EQUIPMENT,
  storedPlanFor,
  storedPlanFrom,
  type StoredTrainingPlan,
  trainingPreferencesFrom,
} from '../../shared/trainingPlan';

const FUNCTIONS_REGION = 'us-east4';

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

/** The plan for a new member's onboarding answers, ready to store on the account. */
export function planForAnswers(answers: OnboardingAnswers): StoredTrainingPlan {
  const plan = buildTrainingPlan({
    goal: answers.goal,
    experienceLevel: answers.experienceLevel,
    workoutStyle: answers.workoutStyle,
    trainingLocation: answers.trainingLocation,
    sessionsPerWeek: answers.sessionsPerWeek,
    trainingDays: answers.trainingDays ?? [],
    cardioPlacement: answers.cardio,
    cardioMinutes: cleanCardioMinutes(undefined, answers.cardio),
    focus: focusFrom(answers.muscleGroupEmphasis),
    targetSessionMinutes: answers.targetSessionMinutes,
    equipmentIds: answers.equipmentIds?.length
      ? answers.equipmentIds
      : LOCATION_EQUIPMENT[answers.trainingLocation],
  });
  return storedPlanFor(randomUUID(), plan, Date.now());
}

/** The signed-in, set-up member's account, read in a transaction. */
async function readAccount(transaction: FirebaseFirestore.Transaction, uid: string) {
  const userRef = db.doc(`users/${uid}`);
  const [user, deletion] = await Promise.all([
    transaction.get(userRef),
    transaction.get(db.doc(`deletingAccounts/${uid}`)),
  ]);
  if (deletion.exists) throw new HttpsError('failed-precondition', 'This account is being deleted.');
  const onboarding = user.get('onboarding');
  if (!isRecord(onboarding) || onboarding.status !== 'complete') {
    throw new HttpsError('failed-precondition', 'Finish setting up your account first.');
  }
  return { userRef, user };
}

function requireUid(uid: string | undefined) {
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return uid;
}

/**
 * Changes the signed-in member's cardio: where the timer goes in every workout, and for how long.
 *
 * Writes users/{uid}.trainingPreferences.{cardioPlacement, cardioMinutes} (and the onboarding
 * answer `cardio`, kept in step).
 *
 * Input: { cardioPlacement?: 'none' | 'start' | 'end', cardioMinutes?: 5 | 10 | 15 | 20 | 30 }, at
 * least one.
 * Returns: { cardioPlacement, cardioMinutes }
 * Errors: invalid-argument, failed-precondition (onboarding unfinished or the account is being
 * deleted).
 */
export const updateTrainingPreferences = onCall({ region: FUNCTIONS_REGION }, async (request) => {
  const uid = requireUid(request.auth?.uid);
  await spendRequestBudget(db, 'updateTrainingPreferences', { uid: uid }, 15);
  if (!isRecord(request.data)) invalid('Request data is invalid.');
  const input = request.data;
  if (Object.keys(input).some((key) => key !== 'cardioPlacement' && key !== 'cardioMinutes')) {
    invalid('Request data is invalid.');
  }
  if (!('cardioPlacement' in input) && !('cardioMinutes' in input)) invalid('Nothing to change.');
  if ('cardioPlacement' in input && !isCardioPlacement(input.cardioPlacement)) {
    invalid('Choose no cardio, before or after.');
  }
  if ('cardioMinutes' in input && !(CARDIO_MINUTES as readonly unknown[]).includes(input.cardioMinutes)) {
    invalid(`Choose ${CARDIO_MINUTES.join(', ')} minutes.`);
  }

  return db.runTransaction(async (transaction) => {
    const { userRef, user } = await readAccount(transaction, uid);
    const current = trainingPreferencesFrom(user.data());
    const cardioPlacement = isCardioPlacement(input.cardioPlacement)
      ? input.cardioPlacement
      : current.cardioPlacement;
    // Turning cardio on without a length picks the usual one for where it goes.
    const cardioMinutes =
      'cardioMinutes' in input
        ? (input.cardioMinutes as number)
        : current.cardioPlacement === 'none' && cardioPlacement !== 'none'
          ? cleanCardioMinutes(undefined, cardioPlacement)
          : current.cardioMinutes;
    transaction.set(
      userRef,
      {
        trainingPreferences: { cardioPlacement, cardioMinutes, cardio: cardioPlacement },
        updatedAt: new Date(),
      },
      { merge: true },
    );
    return { cardioPlacement, cardioMinutes };
  });
});

/**
 * Answers the plan stored on the account: the app added its routines, or the member said no.
 * Only a pending plan changes, so a second device can't add the same routines twice.
 *
 * Input: { planId: string, action: 'added' | 'dismissed' }
 * Returns: { status } — the plan's status afterwards ('added', 'dismissed', or what it already was).
 * Errors: invalid-argument, not-found (no such plan), failed-precondition.
 */
export const respondToTrainingPlan = onCall({ region: FUNCTIONS_REGION }, async (request) => {
  const uid = requireUid(request.auth?.uid);
  await spendRequestBudget(db, 'respondToTrainingPlan', { uid: uid }, 15);
  if (!isRecord(request.data)) invalid('Request data is invalid.');
  const { planId, action } = request.data;
  if (typeof planId !== 'string' || !planId || planId.length > 64) invalid('Request data is invalid.');
  if (action !== 'added' && action !== 'dismissed') invalid('Request data is invalid.');

  return db.runTransaction(async (transaction) => {
    const { userRef, user } = await readAccount(transaction, uid);
    const plan = storedPlanFrom(user.data());
    if (!plan || plan.id !== planId) throw new HttpsError('not-found', 'That plan is no longer on your account.');
    if (plan.status !== 'pending') return { status: plan.status };
    transaction.set(
      userRef,
      { trainingPlan: { status: action, respondedAt: Date.now() }, updatedAt: new Date() },
      { merge: true },
    );
    return { status: action };
  });
});

/**
 * Builds a fresh plan from the member's current training preferences, to be added to their
 * routines (Settings → Build my plan). It replaces any plan stored before.
 *
 * Input: none.
 * Returns: { planId, routines } — how many routines it will add.
 * Errors: failed-precondition (onboarding unfinished or the account is being deleted).
 */
export const requestTrainingPlan = onCall({ region: FUNCTIONS_REGION }, async (request) => {
  const uid = requireUid(request.auth?.uid);
  await spendRequestBudget(db, 'requestTrainingPlan', { uid: uid }, 10);
  return db.runTransaction(async (transaction) => {
    const { userRef, user } = await readAccount(transaction, uid);
    const plan = buildTrainingPlan(trainingPreferencesFrom(user.data()));
    // Asked for, so it's added whatever their workout style.
    const stored = storedPlanFor(randomUUID(), { ...plan, recommendation: 'add' }, Date.now());
    // Replaced whole, so nothing from an older plan lingers.
    transaction.update(userRef, { trainingPlan: stored, updatedAt: new Date() });
    return { planId: stored.id, routines: stored.routines.length };
  });
});
