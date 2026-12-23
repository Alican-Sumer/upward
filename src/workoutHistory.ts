import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import * as Crypto from 'expo-crypto';

import type { PartyMember, PastExercise, PastWorkout } from './myWorkoutsData';
import { type Exercise, MY_ROUTINES, type Routine } from './routines';
import { EXERCISES } from './exerciseLibrary';
import { cleanRestSeconds } from './restTimer';
import { localDayKey } from './workoutDays';
import type { ThemePreference } from './theme';

import {
  type ActiveDeloadRecommendation,
  buildExerciseTrend,
  evaluateSystemicFatigue,
  type ExperienceTier,
  type HistoricalSession,
  type HistoricalSet,
  type TrendPoint,
} from '../shared/progression';
import {
  fractionalMuscleWeights,
  isCompoundExercise,
  type MuscleGroupKey,
} from '../shared/exerciseMeta';
import { parseWorkoutCsv } from '../shared/csvImport';

/**
 * Workout history, stored on the device with SQLite. Every row carries a user id so the same
 * tables work once real accounts exist; until then everything belongs to the local user.
 */
export const LOCAL_USER_ID = 'local';

const DATABASE_VERSION = 9;
const exercisesByName = new Map(EXERCISES.map((exercise) => [exercise.name.toLowerCase(), exercise]));

/**
 * A routine's exercises as stored (JSON in `routines.exercises`). Routines saved before rest
 * could be set have no `restSeconds` and keep none, so they follow the advised rest; a bad
 * stored value is dropped rather than trusted.
 */
export function parseStoredRoutineExercises(json: string): Exercise[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return (parsed as Exercise[]).map(({ restSeconds, ...exercise }) => {
    const rest = cleanRestSeconds(restSeconds);
    return rest === undefined ? exercise : { ...exercise, restSeconds: rest };
  });
}

let database: Promise<SQLiteDatabase> | null = null;
let activeUserId: string | null = null;
let pendingTransaction: Promise<void> = Promise.resolve();
const workoutDataListeners = new Set<() => void>();

function notifyWorkoutDataChanged() {
  workoutDataListeners.forEach((listener) => listener());
}

export function subscribeWorkoutDataChanges(listener: () => void) {
  workoutDataListeners.add(listener);
  return () => workoutDataListeners.delete(listener);
}

function db() {
  database ??= openDatabaseAsync('upward.db').then(async (handle) => {
    await migrate(handle);
    return handle;
  });
  return database;
}

// Expo SQLite's async transaction can otherwise absorb queries from concurrent callbacks.
function writeTransaction(handle: SQLiteDatabase, task: () => Promise<void>) {
  const result = pendingTransaction.then(() => handle.withTransactionAsync(task));
  pendingTransaction = result.catch(() => {});
  return result;
}

async function migrate(handle: SQLiteDatabase) {
  const row = await handle.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= DATABASE_VERSION) return;
  const fresh = version === 0;

  if (version === 0) {
    await handle.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS workouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        routine_id TEXT NOT NULL,
        routine_name TEXT NOT NULL,
        session TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS workout_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workout_id INTEGER NOT NULL REFERENCES workouts (id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        exercise TEXT NOT NULL,
        set_number INTEGER NOT NULL,
        weight REAL NOT NULL,
        reps INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS workout_sets_by_exercise
        ON workout_sets (user_id, exercise, completed_at);
    `);
    version = 1;
  }

  if (version === 1) {
    await handle.execAsync(`
      CREATE TABLE IF NOT EXISTS routines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        session TEXT NOT NULL,
        exercises TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    version = 2;
  }

  if (version === 2) {
    await handle.execAsync('ALTER TABLE routines ADD COLUMN summary TEXT');
    version = 3;
  }

  if (version === 3) {
    // Installs from before personalized plans got these starter routines as ordinary saved
    // ones (dated at the epoch, so anything saved lists ahead of them). A fresh install starts
    // empty instead: its routines come from the plan built from onboarding.
    for (const [i, routine] of (fresh ? [] : MY_ROUTINES).entries()) {
      const sets = routine.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
      await handle.runAsync(
        'INSERT INTO routines (user_id, name, summary, session, exercises, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        LOCAL_USER_ID,
        routine.name,
        `${routine.exercises.length} exercises · ${sets} sets`,
        routine.session,
        JSON.stringify(routine.exercises),
        MY_ROUTINES.length - i,
      );
    }
    version = 4;
  }

  if (version === 4) {
    await handle.execAsync(`
      CREATE TABLE IF NOT EXISTS app_preferences (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);
    version = 5;
  }

  if (version < 7) {
    // The Party Queue preview also wrote v6. Only the backend v6 has sync_id.
    const workoutColumns = await handle.getAllAsync<{ name: string }>('PRAGMA table_info(workouts)');
    if (!workoutColumns.some((column) => column.name === 'sync_id')) {
      await handle.withTransactionAsync(async () => {
        await handle.execAsync(`
          ALTER TABLE workouts ADD COLUMN sync_id TEXT;
          ALTER TABLE workouts ADD COLUMN exercise_plan_snapshot TEXT NOT NULL DEFAULT '[]';
          ALTER TABLE workouts ADD COLUMN timezone_at_completion TEXT;
          ALTER TABLE workouts ADD COLUMN local_day_key TEXT;
          ALTER TABLE workouts ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE workout_sets ADD COLUMN sync_id TEXT;
          ALTER TABLE workout_sets ADD COLUMN exercise_id TEXT;
          ALTER TABLE workout_sets ADD COLUMN exercise_order INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE workout_sets ADD COLUMN measurement_kind TEXT NOT NULL DEFAULT 'reps';
          ALTER TABLE workout_sets ADD COLUMN duration_seconds REAL;
          ALTER TABLE workout_sets ADD COLUMN weight_unit TEXT NOT NULL DEFAULT 'kg';
          ALTER TABLE workout_sets ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE routines ADD COLUMN sync_id TEXT;
          ALTER TABLE routines ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
          CREATE UNIQUE INDEX workouts_by_sync_id ON workouts (sync_id);
          CREATE UNIQUE INDEX workout_sets_by_sync_id ON workout_sets (sync_id);
          CREATE UNIQUE INDEX routines_by_sync_id ON routines (sync_id);
          CREATE TABLE sync_outbox (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            document_id TEXT NOT NULL,
            parent_document_id TEXT,
            operation TEXT NOT NULL,
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            UNIQUE (user_id, entity_type, document_id)
          );
          CREATE INDEX sync_outbox_by_user ON sync_outbox (user_id, id);
        `);

        const workouts = await handle.getAllAsync<{ id: number }>('SELECT id FROM workouts');
        for (const workout of workouts) {
          await handle.runAsync(
            'UPDATE workouts SET sync_id = ?, updated_at = ? WHERE id = ?',
            Crypto.randomUUID(),
            Date.now(),
            workout.id,
          );
        }

        const sets = await handle.getAllAsync<{ id: number }>('SELECT id FROM workout_sets');
        for (const set of sets) {
          await handle.runAsync(
            'UPDATE workout_sets SET sync_id = ?, updated_at = ? WHERE id = ?',
            Crypto.randomUUID(),
            Date.now(),
            set.id,
          );
        }

        const workoutExercises = await handle.getAllAsync<{
          workout_id: number;
          exercise: string;
        }>(
          `SELECT workout_id, exercise FROM workout_sets
           GROUP BY workout_id, exercise ORDER BY workout_id, MIN(id)`,
        );
        let lastWorkoutId = -1;
        let exerciseOrder = -1;
        for (const item of workoutExercises) {
          if (item.workout_id !== lastWorkoutId) {
            lastWorkoutId = item.workout_id;
            exerciseOrder = 0;
          } else {
            exerciseOrder += 1;
          }
          const catalogExercise = exercisesByName.get(item.exercise.toLowerCase());
          await handle.runAsync(
            'UPDATE workout_sets SET exercise_order = ?, exercise_id = ? WHERE workout_id = ? AND exercise = ?',
            exerciseOrder,
            catalogExercise?.id ?? null,
            item.workout_id,
            item.exercise,
          );
        }

        const routines = await handle.getAllAsync<{ id: number }>('SELECT id FROM routines');
        for (const routine of routines) {
          await handle.runAsync(
            'UPDATE routines SET sync_id = ?, updated_at = ? WHERE id = ?',
            Crypto.randomUUID(),
            Date.now(),
            routine.id,
          );
        }
        await handle.execAsync('PRAGMA user_version = 6');
      });
    }

    await handle.withTransactionAsync(async () => {
      await handle.execAsync(`
        ALTER TABLE sync_outbox ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
        DROP INDEX workouts_by_sync_id;
        DROP INDEX workout_sets_by_sync_id;
        DROP INDEX routines_by_sync_id;
        CREATE UNIQUE INDEX workouts_by_sync_id ON workouts (user_id, sync_id);
        CREATE UNIQUE INDEX workout_sets_by_sync_id ON workout_sets (user_id, sync_id);
        CREATE UNIQUE INDEX routines_by_sync_id ON routines (user_id, sync_id);
        PRAGMA user_version = 7;
      `);
    });
    version = 7;
  }

  if (version === 7) {
    // Party Queue workouts remember who they were done with (a JSON list; see parseStoredParty). The
    // Party Queue preview may already have added the column.
    const columns = await handle.getAllAsync<{ name: string }>('PRAGMA table_info(workouts)');
    if (!columns.some((column) => column.name === 'party')) {
      await handle.execAsync('ALTER TABLE workouts ADD COLUMN party TEXT');
    }
    await handle.execAsync('PRAGMA user_version = 8');
    version = 8;
  }

  if (version === 8) {
    // Progressive overload fields: optional RIR (0–5 reps left in reserve) and warm-up marker.
    const setColumns = await handle.getAllAsync<{ name: string }>('PRAGMA table_info(workout_sets)');
    if (!setColumns.some((column) => column.name === 'rir')) {
      await handle.execAsync('ALTER TABLE workout_sets ADD COLUMN rir REAL');
    }
    if (!setColumns.some((column) => column.name === 'is_warmup')) {
      await handle.execAsync('ALTER TABLE workout_sets ADD COLUMN is_warmup INTEGER NOT NULL DEFAULT 0');
    }
    await handle.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
  }
}

/** Loads the user's theme override; System is represented by the absence of an override. */
export async function loadThemePreference(): Promise<ThemePreference> {
  const handle = await db();
  const row = await handle.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    'theme',
  );
  if (!row) return 'system';
  if (row.value === 'light' || row.value === 'dark') return row.value;
  throw new Error(`Invalid stored theme preference: ${row.value}`);
}

/** Stores explicit Light/Dark choices, or removes the override for System mode. */
export async function saveThemePreference(preference: ThemePreference) {
  const handle = await db();
  if (preference === 'system') {
    await handle.runAsync('DELETE FROM app_preferences WHERE key = ?', 'theme');
    return;
  }
  await handle.runAsync(
    'INSERT OR REPLACE INTO app_preferences (key, value) VALUES (?, ?)',
    'theme',
    preference,
  );
}

/** Reads one stored app preference, or null if it has never been set. */
export async function loadPreference(key: string): Promise<string | null> {
  const handle = await db();
  const row = await handle.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_preferences WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

/** Stores one app preference, replacing any earlier value. */
export async function savePreference(key: string, value: string) {
  const handle = await db();
  await handle.runAsync(
    'INSERT OR REPLACE INTO app_preferences (key, value) VALUES (?, ?)',
    key,
    value,
  );
}

export type WorkoutSyncWrite = {
  id: number;
  revision: number;
  entityType: 'workout' | 'set' | 'routine';
  documentId: string;
  parentDocumentId: string | null;
  operation: 'upsert' | 'delete';
  payload: Record<string, unknown>;
};

async function queueSyncWrite(
  handle: SQLiteDatabase,
  userId: string,
  entityType: WorkoutSyncWrite['entityType'],
  documentId: string,
  parentDocumentId: string | null,
  operation: WorkoutSyncWrite['operation'],
  payload: Record<string, unknown>,
  updatedAt: number,
) {
  await handle.runAsync(
    `INSERT INTO sync_outbox
      (user_id, entity_type, document_id, parent_document_id, operation, payload, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, entity_type, document_id) DO UPDATE SET
       parent_document_id = excluded.parent_document_id,
       operation = excluded.operation,
       payload = excluded.payload,
       updated_at = excluded.updated_at,
       revision = sync_outbox.revision + 1`,
    userId,
    entityType,
    documentId,
    parentDocumentId,
    operation,
    JSON.stringify(payload),
    updatedAt,
  );
}

/** The most friends one Party Queue workout keeps, matching the party cap and the rules. */
const MAX_PARTY_MEMBERS = 4;

/**
 * Cleans a Party Queue friend list into `{ uid, name }` pairs that fit the synced bounds
 * (4 friends, uids of at most 128 characters, names of at most 80). Accepts both the current
 * pair format and the older bare names, which come back with `uid: null`; anything else is dropped.
 */
export function normalizeParty(value: unknown): PartyMember[] {
  if (!Array.isArray(value)) return [];
  const members: PartyMember[] = [];
  for (const entry of value) {
    const raw =
      typeof entry === 'string'
        ? { uid: null, name: entry }
        : typeof entry === 'object' && entry !== null
          ? (entry as { uid?: unknown; name?: unknown })
          : null;
    if (!raw || typeof raw.name !== 'string') continue;
    const name = raw.name.trim().slice(0, 80);
    if (!name) continue;
    const uid =
      typeof raw.uid === 'string' && raw.uid.length > 0 && raw.uid.length <= 128 ? raw.uid : null;
    members.push({ uid, name });
    if (members.length === MAX_PARTY_MEMBERS) break;
  }
  return members;
}

/** Reads the `workouts.party` column: a JSON list of `{ uid, name }` pairs, or of names in older rows. */
function parseStoredParty(stored: string | null): PartyMember[] {
  if (!stored) return [];
  try {
    return normalizeParty(JSON.parse(stored));
  } catch {
    return [];
  }
}

/** A history entry's party: the names every consumer reads, plus the `{ uid, name }` pairs. */
function partyFields(stored: string | null): Pick<PastWorkout, 'party' | 'partyMembers'> {
  const partyMembers = parseStoredParty(stored);
  return partyMembers.length
    ? { party: partyMembers.map((member) => member.name), partyMembers }
    : {};
}

function workoutPayload(row: {
  sync_id: string;
  user_id: string;
  routine_id: string;
  routine_name: string;
  session: string;
  started_at: number;
  ended_at: number | null;
  exercise_plan_snapshot: string;
  timezone_at_completion: string | null;
  local_day_key: string | null;
  updated_at: number;
  party?: string | null;
}) {
  const party = parseStoredParty(row.party ?? null);
  return {
    id: row.sync_id,
    ownerUid: row.user_id,
    routineId: row.routine_id,
    routineNameSnapshot: row.routine_name,
    sessionNameSnapshot: row.session,
    status: row.ended_at === null ? 'inProgress' : 'completed',
    startedAt: row.started_at,
    ...(row.ended_at === null ? {} : { endedAt: row.ended_at }),
    durationMs: row.ended_at === null ? 0 : Math.max(0, row.ended_at - row.started_at),
    timezoneAtCompletion: row.timezone_at_completion,
    localDayKey: row.local_day_key,
    exercisePlanSnapshot: JSON.parse(row.exercise_plan_snapshot) as unknown[],
    ...(party.length ? { party } : {}),
    createdAt: row.started_at,
    updatedAt: row.updated_at,
  };
}

async function queueWorkout(
  handle: SQLiteDatabase,
  workoutId: number,
  userId: string,
) {
  const row = await handle.getFirstAsync<{
    sync_id: string;
    user_id: string;
    routine_id: string;
    routine_name: string;
    session: string;
    started_at: number;
    ended_at: number | null;
    exercise_plan_snapshot: string;
    timezone_at_completion: string | null;
    local_day_key: string | null;
    updated_at: number;
    party: string | null;
  }>('SELECT * FROM workouts WHERE id = ? AND user_id = ?', workoutId, userId);
  if (!row?.sync_id) throw new Error(`Workout ${workoutId} has no sync identifier.`);
  await queueSyncWrite(
    handle,
    userId,
    'workout',
    row.sync_id,
    null,
    'upsert',
    workoutPayload(row),
    row.updated_at,
  );
}

async function queueSet(
  handle: SQLiteDatabase,
  setId: number,
  userId: string,
) {
  const row = await handle.getFirstAsync<{
    sync_id: string;
    workout_sync_id: string;
    exercise_id: string | null;
    exercise: string;
    exercise_order: number;
    set_number: number;
    measurement_kind: 'reps' | 'timed';
    weight: number;
    weight_unit: 'kg' | 'lb';
    reps: number;
    duration_seconds: number | null;
    duration_ms: number;
    completed_at: number;
    updated_at: number;
    rir: number | null;
    is_warmup: number;
  }>(
    `SELECT s.sync_id, w.sync_id AS workout_sync_id, s.exercise_id, s.exercise,
            s.exercise_order, s.set_number, s.measurement_kind, s.weight, s.weight_unit,
            s.reps, s.duration_seconds, s.duration_ms, s.completed_at, s.updated_at,
            s.rir, s.is_warmup
     FROM workout_sets s JOIN workouts w ON w.id = s.workout_id WHERE s.id = ?`,
    setId,
  );
  if (!row?.sync_id || !row.workout_sync_id) throw new Error(`Workout set ${setId} has no sync identifier.`);
  const payload = {
    id: row.sync_id,
    ...(row.exercise_id || exercisesByName.get(row.exercise.toLowerCase())?.id
      ? { exerciseId: row.exercise_id ?? exercisesByName.get(row.exercise.toLowerCase())!.id }
      : {}),
    exerciseNameSnapshot: row.exercise,
    exerciseOrder: row.exercise_order,
    setNumber: row.set_number,
    measurementKind: row.measurement_kind,
    ...(row.measurement_kind === 'reps' ? { reps: row.reps } : { durationSeconds: row.duration_seconds ?? row.reps }),
    ...(row.weight > 0 ? { weight: row.weight, weightUnit: row.weight_unit } : {}),
    ...(typeof row.rir === 'number' && Number.isFinite(row.rir) ? { rir: row.rir } : {}),
    ...(row.is_warmup ? { isWarmup: true } : {}),
    setDurationMs: row.duration_ms,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
  await queueSyncWrite(
    handle,
    userId,
    'set',
    row.sync_id,
    row.workout_sync_id,
    'upsert',
    payload,
    row.updated_at,
  );
}

async function queueRoutine(
  handle: SQLiteDatabase,
  routineId: number,
  userId: string,
) {
  const row = await handle.getFirstAsync<{
    sync_id: string;
    name: string;
    summary: string | null;
    session: string;
    exercises: string;
    created_at: number;
    updated_at: number;
  }>('SELECT * FROM routines WHERE id = ?', routineId);
  if (!row?.sync_id) throw new Error(`Routine ${routineId} has no sync identifier.`);
  const exercises = parseStoredRoutineExercises(row.exercises);
  await queueSyncWrite(
    handle,
    userId,
    'routine',
    row.sync_id,
    null,
    'upsert',
    {
      id: row.sync_id,
      name: row.name,
      summary: row.summary,
      session: row.session,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      exercises: exercises.map((exercise, order) => ({
        ...(exercise.id
          ? { exerciseId: exercise.id }
          : exercisesByName.get(exercise.name.toLowerCase())
            ? { exerciseId: exercisesByName.get(exercise.name.toLowerCase())!.id }
            : {}),
        nameSnapshot: exercise.name,
        order,
        targetSets: exercise.sets,
        targetReps: exercise.reps,
        // Only when the user set one: absent means the advised rest, on every device.
        ...(exercise.restSeconds !== undefined ? { restSeconds: exercise.restSeconds } : {}),
      })),
    },
    row.updated_at,
  );
}

/**
 * Claims device-local history for the first signed-in account. Local workout data is never
 * silently reassigned to a different Firebase UID.
 */
export async function claimWorkoutDataForUser(userId: string) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    const owner = await handle.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_preferences WHERE key = ?',
      'sync_owner_uid',
    );
    if (owner) return;

    await handle.runAsync(
      'UPDATE workouts SET user_id = ? WHERE user_id = ?',
      userId,
      LOCAL_USER_ID,
    );
    await handle.runAsync(
      'UPDATE workout_sets SET user_id = ? WHERE user_id = ?',
      userId,
      LOCAL_USER_ID,
    );
    await handle.runAsync(
      'UPDATE routines SET user_id = ? WHERE user_id = ?',
      userId,
      LOCAL_USER_ID,
    );
    await handle.runAsync(
      'INSERT OR REPLACE INTO app_preferences (key, value) VALUES (?, ?)',
      'sync_owner_uid',
      userId,
    );

    const workouts = await handle.getAllAsync<{ id: number }>(
      'SELECT id FROM workouts WHERE user_id = ?',
      userId,
    );
    for (const workout of workouts) await queueWorkout(handle, workout.id, userId);
    const sets = await handle.getAllAsync<{ id: number }>(
      'SELECT id FROM workout_sets WHERE user_id = ?',
      userId,
    );
    for (const set of sets) await queueSet(handle, set.id, userId);
    const routines = await handle.getAllAsync<{ id: number }>(
      'SELECT id FROM routines WHERE user_id = ?',
      userId,
    );
    for (const routine of routines) await queueRoutine(handle, routine.id, userId);
    await handle.runAsync('DELETE FROM sync_outbox WHERE user_id = ?', LOCAL_USER_ID);
  });
}

export function getWorkoutDataUser() {
  return activeUserId;
}

export async function clearDeletedAccountData(userId: string) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    await handle.runAsync('DELETE FROM sync_outbox WHERE user_id = ?', userId);
    await handle.runAsync('DELETE FROM workout_sets WHERE user_id = ?', userId);
    await handle.runAsync('DELETE FROM workouts WHERE user_id = ?', userId);
    await handle.runAsync('DELETE FROM routines WHERE user_id = ?', userId);
  });
}

export function setWorkoutDataUser(userId: string) {
  activeUserId = userId;
}

export function clearWorkoutDataUser() {
  activeUserId = null;
}

export async function getPendingWorkoutWrites(userId: string, limit = 400) {
  const handle = await db();
  const rows = await handle.getAllAsync<{
    id: number;
    revision: number;
    entity_type: WorkoutSyncWrite['entityType'];
    document_id: string;
    parent_document_id: string | null;
    operation: WorkoutSyncWrite['operation'];
    payload: string;
  }>(
    `SELECT id, revision, entity_type, document_id, parent_document_id, operation, payload
     FROM sync_outbox WHERE user_id = ? ORDER BY id LIMIT ?`,
    userId,
    limit,
  );
  return rows.map((row) => ({
    id: row.id,
    revision: row.revision,
    entityType: row.entity_type,
    documentId: row.document_id,
    parentDocumentId: row.parent_document_id,
    operation: row.operation,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
  }));
}

export async function acknowledgeWorkoutWrites(writes: Pick<WorkoutSyncWrite, 'id' | 'revision'>[]) {
  if (writes.length === 0) return;
  const handle = await db();
  await writeTransaction(handle, async () => {
    for (const write of writes) {
      await handle.runAsync(
        'DELETE FROM sync_outbox WHERE id = ? AND revision = ?',
        write.id,
        write.revision,
      );
    }
  });
}

async function hasPendingWorkoutWrite(
  handle: SQLiteDatabase,
  userId: string,
  entityType: WorkoutSyncWrite['entityType'],
  documentId: string,
) {
  const row = await handle.getFirstAsync<{ id: number }>(
    'SELECT id FROM sync_outbox WHERE user_id = ? AND entity_type = ? AND document_id = ?',
    userId,
    entityType,
    documentId,
  );
  return Boolean(row);
}

export async function loadWorkoutHistory(userId: string): Promise<PastWorkout[]> {
  const handle = await db();
  const workouts = await handle.getAllAsync<{
    id: number;
    sync_id: string;
    routine_name: string;
    session: string;
    started_at: number;
    ended_at: number;
    local_day_key: string | null;
    party: string | null;
  }>(
    `SELECT id, sync_id, routine_name, session, started_at, ended_at, local_day_key, party
     FROM workouts WHERE user_id = ? AND ended_at IS NOT NULL
     ORDER BY started_at DESC`,
    userId,
  );
  if (workouts.length === 0) return [];

  const sets = await handle.getAllAsync<{
    workout_id: number;
    exercise: string;
    exercise_order: number;
    measurement_kind: 'reps' | 'timed';
    weight: number;
    weight_unit: 'kg' | 'lb';
    reps: number;
    duration_seconds: number | null;
    set_number: number;
  }>(
    `SELECT workout_id, exercise, exercise_order, measurement_kind, weight, weight_unit,
            reps, duration_seconds, set_number
    FROM workout_sets s JOIN workouts w ON w.id = s.workout_id
    WHERE s.user_id = ? AND w.ended_at IS NOT NULL
    ORDER BY s.workout_id, s.exercise_order, s.set_number`,
    userId,
  );

  const grouped = new Map<number, Map<number, PastExercise>>();
  for (const row of sets) {
    let exercises = grouped.get(row.workout_id);
    if (!exercises) {
      exercises = new Map();
      grouped.set(row.workout_id, exercises);
    }
    let exercise = exercises.get(row.exercise_order);
    if (!exercise) {
      exercise = {
        name: row.exercise,
        timed: row.measurement_kind === 'timed',
        sets: [],
      };
      exercises.set(row.exercise_order, exercise);
    }
    exercise.sets.push({
      weight: row.weight,
      weightUnit: row.weight_unit,
      reps:
        row.measurement_kind === 'timed'
          ? Math.round(row.duration_seconds ?? row.reps)
          : row.reps,
    });
  }

  const history = workouts
    // A workout ended before any set was logged isn't a session: it stays out of the list,
    // the workout count and the streak.
    .filter((workout) => (grouped.get(workout.id)?.size ?? 0) > 0)
    .map((workout) => ({
    id: workout.sync_id,
    routine: workout.routine_name,
    session: workout.session,
    startedAt: workout.started_at,
    localDayKey: workout.local_day_key ?? localDayKey(new Date(workout.ended_at)),
    durationSec: Math.max(0, Math.round((workout.ended_at - workout.started_at) / 1000)),
    exercises: [...(grouped.get(workout.id)?.entries() ?? [])]
      .sort(([left], [right]) => left - right)
      .map(([, exercise]) => exercise),
    ...partyFields(workout.party),
  }));
  markPersonalRecords(history);
  return history;
}

export async function exportWorkoutHistory(userId: string) {
  return {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    workouts: await loadWorkoutHistory(userId),
  };
}

export async function applyRemoteWorkout(
  userId: string,
  workout: {
    id: string;
    routineId?: string;
    routineNameSnapshot: string;
    sessionNameSnapshot: string;
    status: 'inProgress' | 'completed';
    startedAt: number;
    endedAt?: number;
    exercisePlanSnapshot?: unknown[];
    timezoneAtCompletion?: string | null;
    localDayKey?: string | null;
    updatedAt: number;
    /** The Party Queue friends, when the synced workout has them. */
    party?: PartyMember[];
  },
) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    if (activeUserId !== userId || await hasPendingWorkoutWrite(handle, userId, 'workout', workout.id)) return;
    const endedAt = workout.endedAt ?? null;
    const party = normalizeParty(workout.party);
    await handle.runAsync(
      `INSERT INTO workouts
        (user_id, routine_id, routine_name, session, started_at, ended_at, sync_id,
         exercise_plan_snapshot, timezone_at_completion, local_day_key, updated_at, party)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sync_id) DO UPDATE SET
         user_id = excluded.user_id,
         routine_id = excluded.routine_id,
         routine_name = excluded.routine_name,
         session = excluded.session,
         started_at = excluded.started_at,
         ended_at = excluded.ended_at,
         exercise_plan_snapshot = excluded.exercise_plan_snapshot,
         timezone_at_completion = excluded.timezone_at_completion,
         local_day_key = excluded.local_day_key,
         updated_at = excluded.updated_at,
         party = COALESCE(excluded.party, workouts.party)`,
      userId,
      workout.routineId ?? '',
      workout.routineNameSnapshot,
      workout.sessionNameSnapshot,
      workout.startedAt,
      endedAt,
      workout.id,
      JSON.stringify(workout.exercisePlanSnapshot ?? []),
      workout.timezoneAtCompletion ?? null,
      workout.localDayKey ?? null,
      workout.updatedAt,
      party.length ? JSON.stringify(party) : null,
    );
  });
}

export async function applyRemoteSet(
  userId: string,
  workoutDocumentId: string,
  set:
    | { id: string; deletedAt: number }
    | {
        id: string;
        exerciseId?: string;
        exerciseNameSnapshot: string;
        exerciseOrder: number;
        setNumber: number;
        measurementKind: 'reps' | 'timed';
        reps?: number;
        durationSeconds?: number;
        weight?: number;
        weightUnit?: 'kg' | 'lb';
        rir?: number;
        isWarmup?: boolean;
        setDurationMs: number;
        completedAt: number;
        updatedAt: number;
      },
) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    if (activeUserId !== userId || await hasPendingWorkoutWrite(handle, userId, 'set', set.id)) return;
    const parent = await handle.getFirstAsync<{ id: number }>(
      'SELECT id FROM workouts WHERE sync_id = ? AND user_id = ?',
      workoutDocumentId,
      userId,
    );
    if (!parent) throw new Error(`Synced workout ${workoutDocumentId} is missing locally.`);
    if ('deletedAt' in set) {
      await handle.runAsync(
        `DELETE FROM workout_sets WHERE sync_id = ? AND user_id = ?`,
        set.id, userId,
      );
      return;
    }
    if (set.measurementKind === 'reps' && set.reps === undefined) {
      throw new Error(`Workout set ${set.id} is missing its repetition count.`);
    }
    if (set.measurementKind === 'timed' && set.durationSeconds === undefined) {
      throw new Error(`Workout set ${set.id} is missing its timed duration.`);
    }
    const measurement = set.measurementKind === 'timed' ? set.durationSeconds! : set.reps!;
    await handle.runAsync(
      `INSERT INTO workout_sets
        (workout_id, user_id, exercise, set_number, weight, reps, duration_ms, completed_at,
         sync_id, exercise_id, exercise_order, measurement_kind, duration_seconds, weight_unit,
         updated_at, rir, is_warmup)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sync_id) DO UPDATE SET
         workout_id = excluded.workout_id,
         user_id = excluded.user_id,
         exercise = excluded.exercise,
         set_number = excluded.set_number,
         weight = excluded.weight,
         reps = excluded.reps,
         duration_ms = excluded.duration_ms,
         completed_at = excluded.completed_at,
         exercise_id = excluded.exercise_id,
         exercise_order = excluded.exercise_order,
         measurement_kind = excluded.measurement_kind,
         duration_seconds = excluded.duration_seconds,
         weight_unit = excluded.weight_unit,
         updated_at = excluded.updated_at,
         rir = excluded.rir,
         is_warmup = excluded.is_warmup`,
      parent.id,
      userId,
      set.exerciseNameSnapshot,
      set.setNumber,
      set.weight ?? 0,
      measurement,
      set.setDurationMs,
      set.completedAt,
      set.id,
      set.exerciseId ?? null,
      set.exerciseOrder,
      set.measurementKind,
      set.measurementKind === 'timed' ? measurement : null,
      set.weightUnit ?? 'kg',
      set.updatedAt,
      typeof set.rir === 'number' && Number.isFinite(set.rir) ? Math.min(5, Math.max(0, set.rir)) : null,
      set.isWarmup ? 1 : 0,
    );
  });
}

export async function applyRemoteRoutine(
  userId: string,
  routine: {
    id: string;
    name: string;
    summary?: string | null;
    session: string;
    exercises: {
      exerciseId?: string;
      nameSnapshot: string;
      targetSets: number;
      targetReps: string;
      restSeconds?: number;
    }[];
    createdAt: number;
    updatedAt: number;
    deletedAt?: number;
  },
) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    if (activeUserId !== userId || await hasPendingWorkoutWrite(handle, userId, 'routine', routine.id)) return;
    if (routine.deletedAt) {
      await handle.runAsync(
        `DELETE FROM routines WHERE sync_id = ? AND user_id = ?`,
        routine.id, userId,
      );
      return;
    }
    const exercises: Exercise[] = routine.exercises.map((exercise) => {
      const rest = cleanRestSeconds(exercise.restSeconds);
      return {
        ...(typeof exercise.exerciseId === 'string' ? { id: exercise.exerciseId } : {}),
        name: exercise.nameSnapshot,
        sets: exercise.targetSets,
        reps: exercise.targetReps,
        ...(rest !== undefined ? { restSeconds: rest } : {}),
      };
    });
    await handle.runAsync(
      `INSERT INTO routines
        (user_id, name, summary, session, exercises, created_at, sync_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sync_id) DO UPDATE SET
         user_id = excluded.user_id,
         name = excluded.name,
         summary = excluded.summary,
         session = excluded.session,
         exercises = excluded.exercises,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at`,
      userId,
      routine.name,
      routine.summary ?? null,
      routine.session,
      JSON.stringify(exercises),
      routine.createdAt,
      routine.id,
      routine.updatedAt,
    );
  });
}

export type LoggedSet = {
  exercise: string;
  setNumber: number;
  weight: number;
  reps: number;
  durationMs: number;
  completedAt: number;
  exerciseId?: string;
  exerciseOrder?: number;
  measurementKind?: 'reps' | 'timed';
  weightUnit?: 'kg' | 'lb';
  /** Optional reps left in reserve (0–5). */
  rir?: number | null;
  /** Warm-up sets are excluded from progressive overload and PR math. */
  isWarmup?: boolean;
};

/** Records the start of a workout and returns its id, for logging sets against. */
export async function startWorkout(
  routine: { id: string; name: string; session: string; exercises?: Exercise[] },
  startedAt: number,
  userId = activeUserId ?? LOCAL_USER_ID,
  /** The friends in a Party Queue workout: `{ uid, name }` pairs (bare names still work). */
  party?: (PartyMember | string)[],
) {
  const handle = await db();
  const plan = (routine.exercises ?? []).map((exercise, order) => ({
    ...(exercise.id || exercisesByName.get(exercise.name.toLowerCase())?.id
      ? { exerciseId: exercise.id ?? exercisesByName.get(exercise.name.toLowerCase())!.id }
      : {}),
    ...(exercisesByName.get(exercise.name.toLowerCase())
      ? { muscleGroups: [exercisesByName.get(exercise.name.toLowerCase())!.muscle] }
      : {}),
    nameSnapshot: exercise.name,
    order,
    targetSets: exercise.sets,
    targetReps: exercise.reps,
  }));
  const partyMembers = normalizeParty(party);
  let workoutId = 0;
  await writeTransaction(handle, async () => {
    const now = Date.now();
    const syncId = Crypto.randomUUID();
    const savedRoutine = /^saved-(\d+)$/.exec(routine.id);
    const storedRoutine = savedRoutine
      ? await handle.getFirstAsync<{ sync_id: string }>(
          'SELECT sync_id FROM routines WHERE id = ? AND user_id = ?',
          Number(savedRoutine[1]),
          userId,
        )
      : null;
    const result = await handle.runAsync(
      `INSERT INTO workouts
        (user_id, routine_id, routine_name, session, started_at, sync_id, exercise_plan_snapshot, updated_at, party)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId,
      storedRoutine?.sync_id ?? routine.id,
      routine.name,
      routine.session,
      startedAt,
      syncId,
      JSON.stringify(plan),
      now,
      partyMembers.length ? JSON.stringify(partyMembers) : null,
    );
    workoutId = result.lastInsertRowId;
    await queueWorkout(handle, workoutId, userId);
  });
  notifyWorkoutDataChanged();
  return workoutId;
}

/** Saves one completed set the moment it's done, so nothing is lost if the app closes. Returns its id. */
export async function logSet(
  workoutId: number,
  set: LoggedSet,
  userId = activeUserId ?? LOCAL_USER_ID,
) {
  const handle = await db();
  let setId = 0;
  await writeTransaction(handle, async () => {
    const workout = await handle.getFirstAsync('SELECT id FROM workouts WHERE id = ? AND user_id = ?', workoutId, userId);
    if (!workout) throw new Error('This workout is no longer available for this account.');
    const updatedAt = Date.now();
    const result = await handle.runAsync(
      `INSERT INTO workout_sets
        (workout_id, user_id, exercise, set_number, weight, reps, duration_ms, completed_at,
         sync_id, exercise_id, exercise_order, measurement_kind, duration_seconds, weight_unit,
         updated_at, rir, is_warmup)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      workoutId,
      userId,
      set.exercise,
      set.setNumber,
      set.weight,
      set.reps,
      set.durationMs,
      set.completedAt,
      Crypto.randomUUID(),
      set.exerciseId ?? null,
      set.exerciseOrder ?? 0,
      set.measurementKind ?? 'reps',
      set.measurementKind === 'timed' ? set.reps : null,
      set.weightUnit ?? 'kg',
      updatedAt,
      typeof set.rir === 'number' && Number.isFinite(set.rir) ? Math.min(5, Math.max(0, set.rir)) : null,
      set.isWarmup ? 1 : 0,
    );
    setId = result.lastInsertRowId;
    await queueSet(handle, setId, userId);
  });
  notifyWorkoutDataChanged();
  return setId;
}

/** Records (or with null, clears) the effort rating on a set already logged, e.g. from a Live Activity. */
export async function updateSetRir(setId: number, rir: number | null, userId = activeUserId ?? LOCAL_USER_ID) {
  const handle = await db();
  let changed = false;
  await writeTransaction(handle, async () => {
    const value = typeof rir === 'number' && Number.isFinite(rir) ? Math.min(5, Math.max(0, rir)) : null;
    const result = await handle.runAsync(
      'UPDATE workout_sets SET rir = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      value, Date.now(), setId, userId,
    );
    if (result.changes === 0) return;
    changed = true;
    await queueSet(handle, setId, userId);
  });
  if (changed) notifyWorkoutDataChanged();
  return changed;
}

/** Removes logged sets, e.g. when an exercise is deleted mid-workout. */
export async function deleteSets(ids: number[], userId = activeUserId ?? LOCAL_USER_ID) {
  if (ids.length === 0) return;
  const handle = await db();
  await writeTransaction(handle, async () => {
    const rows = await handle.getAllAsync<{
      sync_id: string;
      workout_sync_id: string;
    }>(
      `SELECT s.sync_id, w.sync_id AS workout_sync_id
       FROM workout_sets s JOIN workouts w ON w.id = s.workout_id
       WHERE s.id IN (${ids.map(() => '?').join(', ')}) AND s.user_id = ?`,
      [...ids, userId],
    );
    const deletedAt = Date.now();
    for (const row of rows) {
      await queueSyncWrite(
        handle,
        userId,
        'set',
        row.sync_id,
        row.workout_sync_id,
        'delete',
        { id: row.sync_id, deletedAt },
        deletedAt,
      );
    }
    await handle.runAsync(
      `DELETE FROM workout_sets WHERE id IN (${ids.map(() => '?').join(', ')}) AND user_id = ?`,
      [...ids, userId],
    );
  });
  notifyWorkoutDataChanged();
}

export async function finishWorkout(
  workoutId: number,
  endedAt: number,
  userId = activeUserId ?? LOCAL_USER_ID,
) {
  const handle = await db();
  const date = new Date(endedAt);
  await writeTransaction(handle, async () => {
    await handle.runAsync(
      `UPDATE workouts SET ended_at = ?, timezone_at_completion = ?, local_day_key = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      endedAt,
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      localDayKey(date),
      Date.now(),
      workoutId,
      userId,
    );
    await queueWorkout(handle, workoutId, userId);
  });
  notifyWorkoutDataChanged();
}

/** The most recent set of an exercise, to start the weight and reps where the user left off. */
export async function lastSetOf(exercise: string, userId = activeUserId ?? LOCAL_USER_ID) {
  const handle = await db();
  return handle.getFirstAsync<{ weight: number; weight_unit: 'kg' | 'lb'; reps: number; completed_at: number }>(
    `SELECT weight, weight_unit, reps, completed_at FROM workout_sets
     WHERE user_id = ? AND exercise = ? AND is_warmup = 0
     ORDER BY completed_at DESC LIMIT 1`,
    userId,
    exercise,
  );
}

/**
 * Returns recent prior sessions' working sets for an exercise (most recent first), excluding
 * warm-ups and the optional `excludeWorkoutId` so live sets don't skew their own baseline.
 */
export async function recentWorkingSetsOf(
  exercise: string,
  userId = activeUserId ?? LOCAL_USER_ID,
  limitSessions = 6,
  excludeWorkoutId?: number,
): Promise<HistoricalSession[]> {
  const handle = await db();
  const workoutIds = excludeWorkoutId !== undefined
    ? await handle.getAllAsync<{ workout_id: number; completed_at: number }>(
        `SELECT workout_id, MAX(completed_at) AS completed_at
         FROM workout_sets
         WHERE user_id = ? AND exercise = ? AND is_warmup = 0 AND workout_id != ?
         GROUP BY workout_id
         ORDER BY completed_at DESC
         LIMIT ?`,
        userId,
        exercise,
        excludeWorkoutId,
        limitSessions,
      )
    : await handle.getAllAsync<{ workout_id: number; completed_at: number }>(
        `SELECT workout_id, MAX(completed_at) AS completed_at
         FROM workout_sets
         WHERE user_id = ? AND exercise = ? AND is_warmup = 0
         GROUP BY workout_id
         ORDER BY completed_at DESC
         LIMIT ?`,
        userId,
        exercise,
        limitSessions,
      );

  if (workoutIds.length === 0) return [];
  const ids = workoutIds.map((row) => row.workout_id);
  const rows = await handle.getAllAsync<{
    workout_id: number;
    set_number: number;
    weight: number;
    reps: number;
    rir: number | null;
    weight_unit: 'kg' | 'lb';
    completed_at: number;
  }>(
    `SELECT workout_id, set_number, weight, reps, rir, weight_unit, completed_at
     FROM workout_sets
     WHERE user_id = ? AND exercise = ? AND is_warmup = 0
       AND workout_id IN (${ids.map(() => '?').join(', ')})
     ORDER BY set_number ASC, completed_at ASC`,
    [userId, exercise, ...ids],
  );

  const byWorkout = new Map<number, HistoricalSet[]>();
  for (const row of rows) {
    const list = byWorkout.get(row.workout_id) ?? [];
    list.push({
      setNumber: row.set_number,
      weight: row.weight,
      reps: row.reps,
      rir: row.rir,
      weightUnit: row.weight_unit,
    });
    byWorkout.set(row.workout_id, list);
  }

  return workoutIds.map((w) => ({
    workoutId: w.workout_id,
    completedAt: w.completed_at,
    sets: byWorkout.get(w.workout_id) ?? [],
  }));
}

export type ExerciseTrendSummary = {
  exerciseName: string;
  points: TrendPoint[];
  latestEwma: number;
  peakRaw: number;
  atPeak: boolean;
  changePct: number;
};

/**
 * Sums fractional working sets per muscle group over the last `days` days
 * (direct = 1.0, synergist = 0.5; skips warm-ups and easy >4 RIR sets).
 */
export async function loadWeeklyFractionalVolume(
  userId = activeUserId ?? LOCAL_USER_ID,
  days = 7,
  nowMs = Date.now(),
): Promise<Record<MuscleGroupKey, number>> {
  const totals: Record<MuscleGroupKey, number> = {
    chest: 0,
    back: 0,
    shoulders: 0,
    arms: 0,
    legs: 0,
    core: 0,
  };
  const handle = await db();
  const since = nowMs - days * 24 * 60 * 60 * 1000;
  const rows = await handle.getAllAsync<{ exercise: string; rir: number | null }>(
    `SELECT exercise, rir FROM workout_sets
     WHERE user_id = ? AND is_warmup = 0 AND completed_at >= ?
       AND (rir IS NULL OR rir <= 4)`,
    userId,
    since,
  );

  for (const row of rows) {
    const primary = exercisesByName.get(row.exercise.toLowerCase())?.muscle;
    if (!primary) continue;
    const weights = fractionalMuscleWeights(row.exercise, primary);
    for (const [group, weight] of Object.entries(weights) as [MuscleGroupKey, number][]) {
      totals[group] += weight;
    }
  }
  return totals;
}

/**
 * Builds e1RM + EWMA trend summaries for the user's most-trained weighted exercises.
 */
export async function loadExerciseTrends(
  userId = activeUserId ?? LOCAL_USER_ID,
  unit: 'kg' | 'lb' = 'lb',
  tier: ExperienceTier = 'beginner',
  limitExercises = 6,
): Promise<ExerciseTrendSummary[]> {
  const handle = await db();
  const top = await handle.getAllAsync<{ exercise: string; cnt: number }>(
    `SELECT exercise, COUNT(DISTINCT workout_id) AS cnt
     FROM workout_sets
     WHERE user_id = ? AND is_warmup = 0 AND measurement_kind = 'reps' AND weight > 0
     GROUP BY exercise
     HAVING cnt >= 2
     ORDER BY cnt DESC
     LIMIT ?`,
    userId,
    limitExercises,
  );

  const results: ExerciseTrendSummary[] = [];
  for (const { exercise } of top) {
    const sessions = await recentWorkingSetsOf(exercise, userId, 10);
    const points = buildExerciseTrend(sessions, unit, tier);
    if (points.length < 2) continue;
    const latest = points[points.length - 1];
    const first = points[0];
    const peakRaw = Math.max(...points.map((p) => p.rawE1rm));
    const changePct = first.ewma > 0 ? ((latest.ewma - first.ewma) / first.ewma) * 100 : 0;
    results.push({
      exerciseName: exercise,
      points,
      latestEwma: latest.ewma,
      peakRaw,
      atPeak: latest.rawE1rm >= peakRaw - 0.1,
      changePct: Math.round(changePct * 10) / 10,
    });
  }
  return results;
}

/**
 * Checks recent compound lift sessions for multi-session systemic fatigue to suggest an
 * optional Active Deload week.
 */
export async function loadDeloadCheck(
  userId = activeUserId ?? LOCAL_USER_ID,
  unit: 'kg' | 'lb' = 'lb',
  tier: ExperienceTier = 'beginner',
): Promise<ActiveDeloadRecommendation | null> {
  const handle = await db();
  const since = Date.now() - 42 * 24 * 60 * 60 * 1000;
  const exercises = await handle.getAllAsync<{ exercise: string }>(
    `SELECT DISTINCT exercise FROM workout_sets
     WHERE user_id = ? AND is_warmup = 0 AND measurement_kind = 'reps'
       AND weight > 0 AND completed_at >= ?`,
    userId,
    since,
  );

  const compoundNames = exercises
    .map((e) => e.exercise)
    .filter((name) => isCompoundExercise(name))
    .slice(0, 8);
  if (compoundNames.length < 2) return null;

  const compoundHistories = await Promise.all(
    compoundNames.map(async (exerciseName) => ({
      exerciseName,
      sessions: await recentWorkingSetsOf(exerciseName, userId, 8),
    })),
  );
  return evaluateSystemicFatigue({ compoundHistories, unit, tier });
}

/**
 * Imports Strong or Hevy CSV workout history directly into local SQLite and queues rows
 * for sync, immediately seeding EWMA trends and weekly volume baselines.
 */
export async function importWorkoutsFromCsv(
  csvText: string,
  userId = activeUserId ?? LOCAL_USER_ID,
  defaultUnit: 'kg' | 'lb' = 'lb',
): Promise<{ workoutsImported: number; setsImported: number }> {
  const parsed = parseWorkoutCsv(csvText, defaultUnit);
  let workoutsImported = 0;
  let setsImported = 0;

  for (const w of parsed) {
    if (w.sets.length === 0) continue;
    const startedAt = w.startedAt || Date.now();
    const endedAt = startedAt + w.durationMs;
    const workoutId = await startWorkout(
      { id: `csv-${startedAt}-${workoutsImported}`, name: w.name, session: 'Imported' },
      startedAt,
      userId,
    );
    const orderByExercise = new Map<string, number>();
    for (const s of w.sets) {
      let order = orderByExercise.get(s.exercise);
      if (order === undefined) {
        order = orderByExercise.size;
        orderByExercise.set(s.exercise, order);
      }
      await logSet(
        workoutId,
        {
          exercise: s.exercise,
          setNumber: s.setNumber,
          weight: s.weight,
          reps: s.reps,
          durationMs: 0,
          completedAt: startedAt,
          exerciseId: exercisesByName.get(s.exercise.toLowerCase())?.id,
          exerciseOrder: order,
          measurementKind: s.durationSec !== null && s.durationSec > 0 ? 'timed' : 'reps',
          weightUnit: s.weightUnit,
          rir: s.rir,
          isWarmup: s.isWarmup,
        },
        userId,
      );
      setsImported += 1;
    }
    await finishWorkout(workoutId, endedAt, userId);
    workoutsImported += 1;
  }

  return { workoutsImported, setsImported };
}

/** Stores a routine (from Create a Routine or a saved freestyle workout) on the device. */
export async function persistRoutine(
  routine: { name: string; summary: string; session: string; exercises: Exercise[] },
  userId = activeUserId ?? LOCAL_USER_ID,
  /** When it was made, which sets its place in the list (newest first). Defaults to now. */
  createdAt?: number,
  /**
   * A fixed sync id, for routines that must exist once however often they're added (a plan's
   * routines: the same id on every device, so copies collapse when they sync). If a routine
   * with it is already stored, nothing changes and its row id comes back.
   */
  syncId?: string,
) {
  const handle = await db();
  let rowId = 0;
  await writeTransaction(handle, async () => {
    const now = createdAt ?? Date.now();
    const result = await handle.runAsync(
      `INSERT INTO routines
        (user_id, name, summary, session, exercises, created_at, sync_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sync_id) DO NOTHING`,
      userId,
      routine.name,
      routine.summary,
      routine.session,
      JSON.stringify(routine.exercises),
      now,
      syncId ?? Crypto.randomUUID(),
      now,
    );
    if (result.changes === 0) {
      const existing = await handle.getFirstAsync<{ id: number }>(
        'SELECT id FROM routines WHERE user_id = ? AND sync_id = ?',
        userId,
        syncId ?? '',
      );
      rowId = existing?.id ?? 0;
      return;
    }
    rowId = result.lastInsertRowId;
    await queueRoutine(handle, rowId, userId);
  });
  notifyWorkoutDataChanged();
  return rowId;
}

/**
 * Rewrites a stored routine in place (Edit Routine): the same row and sync id, so the change
 * goes up as one upsert of the same routine document. Past workouts keep their own snapshot
 * of the plan, so they are untouched. Returns false if the routine no longer exists.
 */
export async function updateStoredRoutine(
  rowId: number,
  routine: { name: string; summary: string; session: string; exercises: Exercise[] },
  userId = activeUserId ?? LOCAL_USER_ID,
) {
  const handle = await db();
  let updated = false;
  await writeTransaction(handle, async () => {
    // Always moves forward, so the edit wins over the version it replaces.
    const result = await handle.runAsync(
      `UPDATE routines
       SET name = ?, summary = ?, session = ?, exercises = ?, updated_at = MAX(updated_at + 1, ?)
       WHERE id = ? AND user_id = ?`,
      routine.name,
      routine.summary,
      routine.session,
      JSON.stringify(routine.exercises),
      Date.now(),
      rowId,
      userId,
    );
    if (result.changes === 0) return;
    updated = true;
    await queueRoutine(handle, rowId, userId);
  });
  if (updated) notifyWorkoutDataChanged();
  return updated;
}

/** The user's stored routines, newest first, in the same shape as the built-in ones. */
export async function loadSavedRoutines(userId = activeUserId ?? LOCAL_USER_ID): Promise<Routine[]> {
  const handle = await db();
  const rows = await handle.getAllAsync<{
    id: number;
    name: string;
    summary: string | null;
    session: string;
    exercises: string;
    created_at: number;
  }>(
    'SELECT id, name, summary, session, exercises, created_at FROM routines WHERE user_id = ? ORDER BY created_at DESC',
    userId,
  );
  return rows.map((row) => ({
    id: `saved-${row.id}`,
    name: row.name,
    summary:
      row.summary ||
      `Saved ${new Date(row.created_at).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })}`,
    session: row.session,
    exercises: parseStoredRoutineExercises(row.exercises),
  }));
}

/** Removes a stored routine by its row id (the number in a loaded routine's `saved-<id>`). */
/**
 * Deletes a finished workout and its sets, by its history id. A tombstone goes up with the
 * next sync so the workout disappears from the user's other devices too.
 */
export async function deleteWorkout(historyId: string, userId = activeUserId ?? LOCAL_USER_ID) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    const row = await handle.getFirstAsync<{ id: number }>(
      'SELECT id FROM workouts WHERE sync_id = ? AND user_id = ?',
      historyId,
      userId,
    );
    if (!row) return;
    // Its sets go with it: nothing left to upload for them.
    await handle.runAsync(
      `DELETE FROM sync_outbox WHERE user_id = ? AND entity_type = 'set' AND parent_document_id = ?`,
      userId,
      historyId,
    );
    const deletedAt = Date.now();
    await queueSyncWrite(
      handle,
      userId,
      'workout',
      historyId,
      null,
      'delete',
      { id: historyId, deletedAt },
      deletedAt,
    );
    // Its XP summary comes down with the next sync too (free accounts included), taking its XP back.
    const pending = await handle.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_preferences WHERE key = ?',
      xpDeletionsKey(userId),
    );
    const ids = new Set<string>(pending ? (JSON.parse(pending.value) as string[]) : []);
    ids.add(historyId);
    await handle.runAsync(
      'INSERT OR REPLACE INTO app_preferences (key, value) VALUES (?, ?)',
      xpDeletionsKey(userId),
      JSON.stringify([...ids]),
    );
    await handle.runAsync('DELETE FROM workout_sets WHERE workout_id = ? AND user_id = ?', row.id, userId);
    await handle.runAsync('DELETE FROM workouts WHERE id = ? AND user_id = ?', row.id, userId);
  });
  notifyWorkoutDataChanged();
}

const xpDeletionsKey = (userId: string) => `xpDeleted:${userId}`;

/** Workouts deleted on this device whose XP summaries still have to come down. */
export async function pendingXpDeletions(userId: string): Promise<string[]> {
  const value = await loadPreference(xpDeletionsKey(userId));
  return value ? (JSON.parse(value) as string[]) : [];
}

/** Marks XP summary deletions as done. */
export async function clearXpDeletions(userId: string, done: string[]) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    const left = (await pendingXpDeletions(userId)).filter((id) => !done.includes(id));
    if (left.length) await savePreference(xpDeletionsKey(userId), JSON.stringify(left));
    else await handle.runAsync('DELETE FROM app_preferences WHERE key = ?', xpDeletionsKey(userId));
  });
}

/** Sync ids of the finished workouts that have at least one set (the ones that earn XP). */
export async function finishedWorkoutIds(userId: string): Promise<string[]> {
  const handle = await db();
  const rows = await handle.getAllAsync<{ sync_id: string }>(
    `SELECT DISTINCT w.sync_id FROM workouts w JOIN workout_sets s ON s.workout_id = w.id
     WHERE w.user_id = ? AND w.ended_at IS NOT NULL AND w.sync_id IS NOT NULL`,
    userId,
  );
  return rows.map((row) => row.sync_id);
}

/** A workout deleted on another device: drop it here too, unless this device changed it since. */
export async function applyRemoteWorkoutDeletion(userId: string, workoutDocumentId: string) {
  const handle = await db();
  let removed = false;
  await writeTransaction(handle, async () => {
    if (activeUserId !== userId || await hasPendingWorkoutWrite(handle, userId, 'workout', workoutDocumentId)) return;
    const row = await handle.getFirstAsync<{ id: number }>(
      'SELECT id FROM workouts WHERE sync_id = ? AND user_id = ?',
      workoutDocumentId,
      userId,
    );
    if (!row) return;
    await handle.runAsync('DELETE FROM workout_sets WHERE workout_id = ? AND user_id = ?', row.id, userId);
    await handle.runAsync('DELETE FROM workouts WHERE id = ? AND user_id = ?', row.id, userId);
    removed = true;
  });
  if (removed) notifyWorkoutDataChanged();
}

export async function deleteStoredRoutine(rowId: number, userId = activeUserId ?? LOCAL_USER_ID) {
  const handle = await db();
  await writeTransaction(handle, async () => {
    const row = await handle.getFirstAsync<{ sync_id: string }>(
      'SELECT sync_id FROM routines WHERE id = ? AND user_id = ?',
      rowId,
      userId,
    );
    if (!row?.sync_id) return;
    const deletedAt = Date.now();
    await queueSyncWrite(
      handle,
      userId,
      'routine',
      row.sync_id,
      null,
      'delete',
      { id: row.sync_id, deletedAt },
      deletedAt,
    );
    await handle.runAsync('DELETE FROM routines WHERE id = ? AND user_id = ?', rowId, userId);
  });
  notifyWorkoutDataChanged();
}

/**
 * Marks a workout's top set as a PR when it beats the best that exercise had reached in
 * earlier workouts: the heaviest weight (in kg), or the most reps for bodyweight moves.
 * `history` is newest first.
 */
function markPersonalRecords(history: PastWorkout[]) {
  const best = new Map<string, number>();
  const score = (set: PastWorkout['exercises'][number]['sets'][number]) =>
    set.weight > 0 ? set.weight * (set.weightUnit === 'lb' ? 0.45359237 : 1) : set.reps / 1000;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    for (const exercise of history[i].exercises) {
      if (exercise.timed || exercise.sets.length === 0) continue;
      const top = exercise.sets.reduce((a, b) => (score(b) > score(a) ? b : a));
      const previous = best.get(exercise.name);
      if (previous !== undefined && score(top) > previous) top.pr = true;
      best.set(exercise.name, Math.max(previous ?? 0, score(top)));
    }
  }
}

/** The id a workout's page in My Workouts uses: its sync id. */
export async function historyIdOf(workoutId: number, userId = activeUserId ?? LOCAL_USER_ID) {
  const handle = await db();
  const row = await handle.getFirstAsync<{ sync_id: string }>(
    'SELECT sync_id FROM workouts WHERE id = ? AND user_id = ?',
    workoutId,
    userId,
  );
  if (!row) throw new Error('The workout was not saved');
  return row.sync_id;
}
