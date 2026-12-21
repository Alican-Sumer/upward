import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';

import {
  isRecord,
  validateOnboardingAnswers,
} from '../../shared/contracts';

const FUNCTIONS_REGION = 'us-east4';
const MIN_RECENT_AUTH_SECONDS = 5 * 60;

const app = getApps()[0] ?? initializeApp();
const auth = getAuth(app);
const db = getFirestore(app);

type CallableHandler = (request: CallableRequest<unknown>) => Promise<unknown>;

function callable(name: string, handler: CallableHandler, timeoutSeconds = 60) {
  return onCall({ region: FUNCTIONS_REGION, timeoutSeconds }, async (request) => {
    try {
      return await handler(request as CallableRequest<unknown>);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error(`Callable ${name} failed`, error);
      throw new HttpsError('internal', 'The request could not be completed. Please try again.');
    }
  });
}

function requireUid(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return uid;
}

function requireRecord(value: unknown, message = 'Request data is invalid.') {
  if (!isRecord(value)) throw new HttpsError('invalid-argument', message);
  return value;
}

function isValidTimezone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validateAnswers(value: unknown) {
  try {
    return validateOnboardingAnswers(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Onboarding answers are invalid.';
    throw new HttpsError('invalid-argument', message);
  }
}

export const completeOnboarding = callable('completeOnboarding', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  const answers = validateAnswers(input.answers);
  if (!isValidTimezone(input.timezone)) {
    throw new HttpsError('invalid-argument', 'A valid device timezone is required.');
  }

  const userRef = db.doc(`users/${uid}`);
  const deletionRef = db.doc(`deletingAccounts/${uid}`);
  const metricsRef = userRef.collection('bodyMetrics').doc('current');
  const now = FieldValue.serverTimestamp();

  await db.runTransaction(async (transaction) => {
    const [userSnapshot, deletion] = await transaction.getAll(userRef, deletionRef);
    if (deletion.exists) throw new HttpsError('failed-precondition', 'This account is being deleted.');
    const existing = userSnapshot.data();
    const onboarding = isRecord(existing?.onboarding) ? existing.onboarding : {};
    if (onboarding.status === 'complete') return;

    transaction.set(
      userRef,
      {
        uid,
        displayName: answers.displayName,
        timezone: input.timezone,
        weightUnit: answers.bodyWeightUnit,
        heightDisplayUnitPreference: 'locale',
        trainingPreferences: {
          goal: answers.goal,
          experienceLevel: answers.experienceLevel,
          workoutStyle: answers.workoutStyle,
          sessionsPerWeek: answers.sessionsPerWeek,
          includeCardio: answers.includeCardio,
          muscleGroupEmphasis: answers.muscleGroupEmphasis,
          targetSessionMinutes: answers.targetSessionMinutes,
          trainingLocation: answers.trainingLocation,
          ...(answers.equipmentIds ? { equipmentIds: answers.equipmentIds } : {}),
        },
        onboarding: {
          ...onboarding,
          schemaVersion: 1,
          status: 'complete',
          currentStep: 4,
          updatedAt: now,
          completedAt: now,
          ...(onboarding.startedAt ? {} : { startedAt: now }),
        },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true },
    );
    transaction.set(
      metricsRef,
      {
        gender: answers.gender,
        ...(answers.genderSelfDescription ? { genderSelfDescription: answers.genderSelfDescription } : {}),
        ageYears: answers.ageYears,
        heightCm: answers.heightCm,
        heightDisplayUnit: answers.heightDisplayUnit,
        bodyWeightValue: answers.bodyWeightValue,
        bodyWeightUnit: answers.bodyWeightUnit,
        updatedAt: now,
        source: 'manual',
      },
      { merge: true },
    );
  });

  return { status: 'complete' };
});

export const deleteAccount = callable('deleteAccount', async (request) => {
  const uid = requireUid(request);
  const input = requireRecord(request.data);
  if (input.confirmation !== true) {
    throw new HttpsError('invalid-argument', 'Confirm account deletion to continue.');
  }
  const authTime = Number(request.auth?.token.auth_time ?? 0);
  if (authTime === 0 || Date.now() / 1000 - authTime > MIN_RECENT_AUTH_SECONDS) {
    throw new HttpsError('failed-precondition', 'Sign in again before deleting your account.');
  }

  const deletionRef = db.doc(`deletingAccounts/${uid}`);
  await deletionRef.set({ requestedAt: FieldValue.serverTimestamp() });
  await db.recursiveDelete(db.doc(`users/${uid}`));
  await db.doc(`revenuecatCustomers/${uid}`).delete();

  // Billing event retention is governed by the store and Upward's published retention policy.
  // Keep the deletion marker past the lifetime of already-issued ID tokens.
  try {
    await auth.deleteUser(uid);
  } catch (error) {
    if (!isRecord(error) || error.code !== 'auth/user-not-found') throw error;
  }
  await deletionRef.update({ expiresAt: Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000) });
  return { status: 'deleted' };
}, 300);
