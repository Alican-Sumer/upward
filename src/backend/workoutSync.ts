import {
  collection,
  doc,
  getDocs,
  Timestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

import {
  acknowledgeWorkoutWrites,
  applyRemoteRoutine,
  applyRemoteSet,
  applyRemoteWorkout,
  getPendingWorkoutWrites,
  hasPendingWorkoutWrite,
  type WorkoutSyncWrite,
} from '../workoutHistory';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberField(value: unknown, field: string, documentId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Synced ${documentId} is missing a valid ${field}.`);
  }
  return value;
}

function optionalNumberField(value: unknown, field: string, documentId: string) {
  return value === undefined ? undefined : numberField(value, field, documentId);
}

function stringField(value: unknown, field: string, documentId: string): string {
  if (typeof value !== 'string') throw new Error(`Synced ${documentId} is missing ${field}.`);
  return value;
}

function timestampMillis(value: unknown, field: string, documentId: string) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Timestamp) return value.toMillis();
  throw new Error(`Synced ${documentId} is missing a valid ${field} timestamp.`);
}

function firestorePayload(write: WorkoutSyncWrite) {
  if (write.operation === 'delete') {
    const deletedAt =
      typeof write.payload.deletedAt === 'number' ? write.payload.deletedAt : Date.now();
    return {
      id: write.documentId,
      deletedAt: Timestamp.fromMillis(deletedAt),
      updatedAt: Timestamp.fromMillis(deletedAt),
    };
  }

  const payload = { ...write.payload };
  for (const field of [
    'startedAt',
    'endedAt',
    'createdAt',
    'updatedAt',
    'completedAt',
  ]) {
    const value = payload[field];
    if (typeof value === 'number') payload[field] = Timestamp.fromMillis(value);
  }
  return payload;
}

function workoutRef(db: Firestore, uid: string, id: string) {
  return doc(db, 'users', uid, 'workouts', id);
}

function setRef(db: Firestore, uid: string, workoutId: string, id: string) {
  return doc(db, 'users', uid, 'workouts', workoutId, 'sets', id);
}

function routineRef(db: Firestore, uid: string, id: string) {
  return doc(db, 'users', uid, 'routines', id);
}

async function flushOutbox(db: Firestore, uid: string) {
  while (true) {
    const page = await getPendingWorkoutWrites(uid, 400);
    if (page.length === 0) return;
    const batch = writeBatch(db);
    for (const write of page) {
      const payload = firestorePayload(write);
      if (write.entityType === 'workout') {
        batch.set(workoutRef(db, uid, write.documentId), payload, { merge: true });
      } else if (write.entityType === 'set') {
        if (!write.parentDocumentId) {
          throw new Error(`Workout set ${write.documentId} has no parent workout ID.`);
        }
        batch.set(setRef(db, uid, write.parentDocumentId, write.documentId), payload, {
          merge: true,
        });
      } else {
        batch.set(routineRef(db, uid, write.documentId), payload, { merge: true });
      }
    }
    await batch.commit();
    await acknowledgeWorkoutWrites(page.map((write) => write.id));
  }
}

async function pullWorkouts(db: Firestore, uid: string) {
  const snapshots = await getDocs(collection(db, 'users', uid, 'workouts'));
  for (const snapshot of snapshots.docs) {
    const workoutHasPendingWrite = await hasPendingWorkoutWrite(uid, 'workout', snapshot.id);
    const data = snapshot.data();
    if (data.deletedAt) continue;
    const status = data.status;
    if (status !== 'inProgress' && status !== 'completed') {
      throw new Error(`Synced workout ${snapshot.id} has an invalid status.`);
    }
    if (data.routineId !== undefined && typeof data.routineId !== 'string') {
      throw new Error(`Synced workout ${snapshot.id} has an invalid routine ID.`);
    }
    if (
      data.exercisePlanSnapshot !== undefined &&
      !Array.isArray(data.exercisePlanSnapshot)
    ) {
      throw new Error(`Synced workout ${snapshot.id} has an invalid exercise plan.`);
    }
    const workout = {
      id: snapshot.id,
      routineId: typeof data.routineId === 'string' ? data.routineId : '',
      routineNameSnapshot: stringField(data.routineNameSnapshot, 'routineNameSnapshot', snapshot.id),
      sessionNameSnapshot: stringField(data.sessionNameSnapshot, 'sessionNameSnapshot', snapshot.id),
      status,
      startedAt: timestampMillis(data.startedAt, 'startedAt', snapshot.id),
      ...(data.endedAt === undefined
        ? {}
        : { endedAt: timestampMillis(data.endedAt, 'endedAt', snapshot.id) }),
      exercisePlanSnapshot: Array.isArray(data.exercisePlanSnapshot)
        ? data.exercisePlanSnapshot
        : [],
      timezoneAtCompletion:
        typeof data.timezoneAtCompletion === 'string' ? data.timezoneAtCompletion : null,
      localDayKey: typeof data.localDayKey === 'string' ? data.localDayKey : null,
      updatedAt: timestampMillis(data.updatedAt, 'updatedAt', snapshot.id),
    };
    if (!workoutHasPendingWrite) await applyRemoteWorkout(uid, workout);

    const setSnapshots = await getDocs(collection(db, 'users', uid, 'workouts', snapshot.id, 'sets'));
    for (const setSnapshot of setSnapshots.docs) {
      if (await hasPendingWorkoutWrite(uid, 'set', setSnapshot.id)) continue;
      const set = setSnapshot.data();
      if (set.deletedAt) {
        await applyRemoteSet(uid, snapshot.id, {
          id: setSnapshot.id,
          deletedAt: timestampMillis(set.deletedAt, 'deletedAt', setSnapshot.id),
        });
        continue;
      }
      const measurementKind = set.measurementKind;
      if (measurementKind !== 'reps' && measurementKind !== 'timed') {
        throw new Error(`Workout set ${setSnapshot.id} has an invalid measurement kind.`);
      }
      const weight = optionalNumberField(set.weight, 'weight', setSnapshot.id);
      if (
        set.weightUnit !== undefined &&
        set.weightUnit !== 'kg' &&
        set.weightUnit !== 'lb'
      ) {
        throw new Error(`Workout set ${setSnapshot.id} has an invalid weight unit.`);
      }
      if (weight !== undefined && set.weightUnit === undefined) {
        throw new Error(`Weighted set ${setSnapshot.id} is missing its weight unit.`);
      }
      if (
        set.exerciseId !== undefined &&
        typeof set.exerciseId !== 'string'
      ) {
        throw new Error(`Workout set ${setSnapshot.id} has an invalid exercise ID.`);
      }
      const parsed = {
        id: setSnapshot.id,
        exerciseId: typeof set.exerciseId === 'string' ? set.exerciseId : undefined,
        exerciseNameSnapshot: stringField(
          set.exerciseNameSnapshot,
          'exerciseNameSnapshot',
          setSnapshot.id,
        ),
        exerciseOrder: numberField(set.exerciseOrder, 'exerciseOrder', setSnapshot.id),
        setNumber: numberField(set.setNumber, 'setNumber', setSnapshot.id),
        measurementKind,
        reps: optionalNumberField(set.reps, 'reps', setSnapshot.id),
        durationSeconds: optionalNumberField(
          set.durationSeconds,
          'durationSeconds',
          setSnapshot.id,
        ),
        weight,
        weightUnit: set.weightUnit === 'lb' ? 'lb' as const : 'kg' as const,
        setDurationMs: numberField(set.setDurationMs, 'setDurationMs', setSnapshot.id),
        completedAt: timestampMillis(set.completedAt, 'completedAt', setSnapshot.id),
        updatedAt: timestampMillis(set.updatedAt, 'updatedAt', setSnapshot.id),
      };
      await applyRemoteSet(uid, snapshot.id, parsed);
    }
  }
}

async function pullRoutines(db: Firestore, uid: string) {
  const snapshots = await getDocs(collection(db, 'users', uid, 'routines'));
  for (const snapshot of snapshots.docs) {
    if (await hasPendingWorkoutWrite(uid, 'routine', snapshot.id)) continue;
    const data = snapshot.data();
    const exercises = data.exercises;
    if (data.deletedAt) {
      await applyRemoteRoutine(uid, {
        id: snapshot.id,
        name: '',
        session: '',
        exercises: [],
        createdAt: 0,
        updatedAt: timestampMillis(data.updatedAt, 'updatedAt', snapshot.id),
        deletedAt: timestampMillis(data.deletedAt, 'deletedAt', snapshot.id),
      });
      continue;
    }
    if (!Array.isArray(exercises) || exercises.some((exercise) => !isRecord(exercise))) {
      throw new Error(`Synced routine ${snapshot.id} has invalid exercise data.`);
    }
    await applyRemoteRoutine(uid, {
      id: snapshot.id,
      name: stringField(data.name, 'name', snapshot.id),
      summary: typeof data.summary === 'string' ? data.summary : null,
      session: stringField(data.session, 'session', snapshot.id),
      exercises: exercises.map((exercise) => ({
        exerciseId:
          typeof exercise.exerciseId === 'string' ? exercise.exerciseId : undefined,
        nameSnapshot: stringField(exercise.nameSnapshot, 'nameSnapshot', snapshot.id),
        targetSets: numberField(exercise.targetSets, 'targetSets', snapshot.id),
        targetReps: stringField(exercise.targetReps, 'targetReps', snapshot.id),
      })),
      createdAt: timestampMillis(data.createdAt, 'createdAt', snapshot.id),
      updatedAt: timestampMillis(data.updatedAt, 'updatedAt', snapshot.id),
    });
  }
}

/** Flushes acknowledged local writes, then reconciles cloud records into the local SQLite store. */
export async function syncWorkoutData(db: Firestore, uid: string, hasPremium: boolean) {
  await pullWorkouts(db, uid);
  if (!hasPremium) return;
  await pullRoutines(db, uid);
  await flushOutbox(db, uid);
}
