import {
  collection,
  doc,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  type CollectionReference,
  type QueryDocumentSnapshot,
  Timestamp,
  runTransaction,
  type Firestore,
} from 'firebase/firestore';

import {
  acknowledgeWorkoutWrites,
  applyRemoteRoutine,
  applyRemoteSet,
  applyRemoteWorkout,
  applyRemoteWorkoutDeletion,
  getPendingWorkoutWrites,
  normalizeParty,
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

async function* pages(source: CollectionReference, current: () => boolean) {
  let cursor: QueryDocumentSnapshot | undefined;
  while (current()) {
    const page = await getDocsFromServer(query(
      source,
      orderBy(documentId()),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(100),
    ));
    if (!current()) return;
    yield* page.docs;
    if (page.size < 100) return;
    cursor = page.docs.at(-1);
  }
}

async function flushOutbox(db: Firestore, uid: string, current: () => boolean) {
  while (current()) {
    const page = await getPendingWorkoutWrites(uid, 16);
    if (page.length === 0 || !current()) return;
    const entries = page.map((write) => {
      if (write.entityType === 'workout') return { write, ref: workoutRef(db, uid, write.documentId) };
      if (write.entityType === 'routine') return { write, ref: routineRef(db, uid, write.documentId) };
      if (!write.parentDocumentId) throw new Error(`Workout set ${write.documentId} has no parent workout ID.`);
      return { write, ref: setRef(db, uid, write.parentDocumentId, write.documentId) };
    });
    const committed = await runTransaction(db, async (transaction) => {
      if (!current()) return false;
      const existing = await Promise.all(entries.map(({ ref }) => transaction.get(ref)));
      if (!current()) return false;
      for (const [index, { write, ref }] of entries.entries()) {
        // A stale offline edit must never bring back a deleted set or routine.
        if (write.operation === 'upsert' && existing[index].data()?.deletedAt) continue;
        // Prevent an older in-progress snapshot from reopening a completed workout.
        if (write.entityType === 'workout' && write.payload.status === 'inProgress' &&
            existing[index].data()?.status === 'completed') continue;
        transaction.set(ref, firestorePayload(write));
      }
      return true;
    });
    if (!committed) return;
    await acknowledgeWorkoutWrites(page);
  }
}

async function pullWorkouts(db: Firestore, uid: string, current: () => boolean) {
  for await (const snapshot of pages(collection(db, 'users', uid, 'workouts'), current)) {
    const data = snapshot.data();
    if (data.deletedAt) {
      await applyRemoteWorkoutDeletion(uid, snapshot.id);
      continue;
    }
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
      // Party Queue friends as { uid, name } pairs; workouts synced before this have none.
      ...(Array.isArray(data.party) ? { party: normalizeParty(data.party) } : {}),
    };
    await applyRemoteWorkout(uid, workout);

    for await (const setSnapshot of pages(collection(db, 'users', uid, 'workouts', snapshot.id, 'sets'), current)) {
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
        rir: optionalNumberField(set.rir, 'rir', setSnapshot.id),
        isWarmup: typeof set.isWarmup === 'boolean' ? set.isWarmup : undefined,
        setDurationMs: numberField(set.setDurationMs, 'setDurationMs', setSnapshot.id),
        completedAt: timestampMillis(set.completedAt, 'completedAt', setSnapshot.id),
        updatedAt: timestampMillis(set.updatedAt, 'updatedAt', setSnapshot.id),
      };
      await applyRemoteSet(uid, snapshot.id, parsed);
    }
  }
}

async function pullRoutines(db: Firestore, uid: string, current: () => boolean) {
  for await (const snapshot of pages(collection(db, 'users', uid, 'routines'), current)) {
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
        // Optional: routines synced before per-exercise rest have none (the advised rest).
        ...(typeof exercise.restSeconds === 'number' ? { restSeconds: exercise.restSeconds } : {}),
      })),
      createdAt: timestampMillis(data.createdAt, 'createdAt', snapshot.id),
      updatedAt: timestampMillis(data.updatedAt, 'updatedAt', snapshot.id),
    });
  }
}

/** Local writes win until committed. The last server commit wins across devices. */
export async function syncWorkoutData(
  db: Firestore,
  uid: string,
  hasPremium: boolean,
  pull: boolean,
  current: () => boolean,
) {
  if (hasPremium) await flushOutbox(db, uid, current);
  if (!pull || !current()) return;
  await pullWorkouts(db, uid, current);
  if (hasPremium && current()) await pullRoutines(db, uid, current);
}
