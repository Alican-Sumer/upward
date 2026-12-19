import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import type { PastExercise, PastWorkout } from './myWorkoutsData';
import { type Exercise, MY_ROUTINES, type Routine } from './routines';
import type { ThemePreference } from './theme';

/**
 * Workout history, stored on the device with SQLite. Every row carries a user id so the same
 * tables work once real accounts exist; until then everything belongs to the local user.
 */
export const LOCAL_USER_ID = 'local';

const DATABASE_VERSION = 6;

let database: Promise<SQLiteDatabase> | null = null;

function db() {
  database ??= openDatabaseAsync('upward.db').then(async (handle) => {
    await migrate(handle);
    return handle;
  });
  return database;
}

async function migrate(handle: SQLiteDatabase) {
  const row = await handle.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= DATABASE_VERSION) return;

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
    // The starter routines become ordinary saved ones, so the user can delete them. They're
    // dated at the epoch so anything the user saves always lists ahead of them.
    for (const [i, routine] of MY_ROUTINES.entries()) {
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

  if (version === 5) {
    // Party Queue workouts remember who they were done with (a JSON list of names).
    await handle.execAsync('ALTER TABLE workouts ADD COLUMN party TEXT');
    version = 6;
  }

  await handle.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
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

export type LoggedSet = {
  exercise: string;
  setNumber: number;
  weight: number;
  reps: number;
  durationMs: number;
  completedAt: number;
};

/** Records the start of a workout and returns its id, for logging sets against. */
export async function startWorkout(
  routine: { id: string; name: string; session: string },
  startedAt: number,
  /** The friends in a Party Queue workout. */
  party?: string[],
  userId = LOCAL_USER_ID,
) {
  const handle = await db();
  const result = await handle.runAsync(
    'INSERT INTO workouts (user_id, routine_id, routine_name, session, started_at, party) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    routine.id,
    routine.name,
    routine.session,
    startedAt,
    party?.length ? JSON.stringify(party) : null,
  );
  return result.lastInsertRowId;
}

/** Saves one completed set the moment it's done, so nothing is lost if the app closes. Returns its id. */
export async function logSet(workoutId: number, set: LoggedSet, userId = LOCAL_USER_ID) {
  const handle = await db();
  const result = await handle.runAsync(
    `INSERT INTO workout_sets
      (workout_id, user_id, exercise, set_number, weight, reps, duration_ms, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    workoutId,
    userId,
    set.exercise,
    set.setNumber,
    set.weight,
    set.reps,
    set.durationMs,
    set.completedAt,
  );
  return result.lastInsertRowId;
}

/** Removes logged sets, e.g. when an exercise is deleted mid-workout. */
export async function deleteSets(ids: number[]) {
  if (ids.length === 0) return;
  const handle = await db();
  // One bound parameter per id; the placeholders are fixed text, never user input.
  await handle.runAsync(
    `DELETE FROM workout_sets WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ids,
  );
}

export async function finishWorkout(workoutId: number, endedAt: number) {
  const handle = await db();
  await handle.runAsync('UPDATE workouts SET ended_at = ? WHERE id = ?', endedAt, workoutId);
}

/** The most recent set of an exercise, to start the weight and reps where the user left off. */
export async function lastSetOf(exercise: string, userId = LOCAL_USER_ID) {
  const handle = await db();
  return handle.getFirstAsync<{ weight: number; reps: number; completed_at: number }>(
    `SELECT weight, reps, completed_at FROM workout_sets
     WHERE user_id = ? AND exercise = ?
     ORDER BY completed_at DESC LIMIT 1`,
    userId,
    exercise,
  );
}

/** Stores a routine (from Create a Routine or a saved freestyle workout) on the device. */
export async function persistRoutine(
  routine: { name: string; summary: string; session: string; exercises: Exercise[] },
  userId = LOCAL_USER_ID,
) {
  const handle = await db();
  const result = await handle.runAsync(
    'INSERT INTO routines (user_id, name, summary, session, exercises, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    routine.name,
    routine.summary,
    routine.session,
    JSON.stringify(routine.exercises),
    Date.now(),
  );
  return result.lastInsertRowId;
}

/** The user's stored routines, newest first, in the same shape as the built-in ones. */
export async function loadSavedRoutines(userId = LOCAL_USER_ID): Promise<Routine[]> {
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
    exercises: JSON.parse(row.exercises) as Exercise[],
  }));
}

/** Removes a stored routine by its row id (the number in a loaded routine's `saved-<id>`). */
export async function deleteStoredRoutine(rowId: number, userId = LOCAL_USER_ID) {
  const handle = await db();
  await handle.runAsync('DELETE FROM routines WHERE id = ? AND user_id = ?', rowId, userId);
}

/** The id My Workouts uses for a saved workout, so it never clashes with the sample ones. */
export function historyId(workoutId: number) {
  return `h-${workoutId}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(time: number) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Every finished (or partly logged) workout on the device, newest first, in the shape the
 * My Workouts screens use. A set is marked as a PR when it beats the best this exercise had
 * reached in earlier workouts: the heaviest weight, or the most reps for bodyweight moves.
 */
export async function loadHistory(userId = LOCAL_USER_ID): Promise<PastWorkout[]> {
  const handle = await db();
  const workouts = await handle.getAllAsync<{
    id: number;
    routine_name: string;
    session: string;
    started_at: number;
    ended_at: number | null;
    party: string | null;
  }>(
    'SELECT id, routine_name, session, started_at, ended_at, party FROM workouts WHERE user_id = ? ORDER BY started_at ASC',
    userId,
  );
  const sets = await handle.getAllAsync<{
    workout_id: number;
    exercise: string;
    weight: number;
    reps: number;
    completed_at: number;
  }>(
    'SELECT workout_id, exercise, weight, reps, completed_at FROM workout_sets WHERE user_id = ? ORDER BY completed_at ASC',
    userId,
  );

  const setsByWorkout = new Map<number, typeof sets>();
  for (const set of sets) {
    const list = setsByWorkout.get(set.workout_id) ?? [];
    list.push(set);
    setsByWorkout.set(set.workout_id, list);
  }

  // The best each exercise had reached before the workout being read, oldest first.
  const best = new Map<string, number>();
  const score = (set: { weight: number; reps: number }) =>
    set.weight > 0 ? set.weight : set.reps / 1000;
  const today = startOfDay(Date.now());
  const result: PastWorkout[] = [];

  for (const workout of workouts) {
    const logged = setsByWorkout.get(workout.id) ?? [];
    if (workout.ended_at === null && logged.length === 0) continue;

    // Exercises in the order they were first done.
    const exercises: PastExercise[] = [];
    const byName = new Map<string, PastExercise>();
    for (const set of logged) {
      let exercise = byName.get(set.exercise);
      if (!exercise) {
        exercise = { name: set.exercise, sets: [] };
        byName.set(set.exercise, exercise);
        exercises.push(exercise);
      }
      exercise.sets.push({ weight: set.weight, reps: set.reps });
    }
    for (const exercise of exercises) {
      const top = exercise.sets.reduce((a, b) => (score(b) > score(a) ? b : a));
      const previous = best.get(exercise.name);
      if (previous !== undefined && score(top) > previous) top.pr = true;
      best.set(exercise.name, Math.max(previous ?? 0, score(top)));
    }

    const endedAt = workout.ended_at ?? logged.at(-1)?.completed_at ?? workout.started_at;
    const start = new Date(workout.started_at);
    result.push({
      id: historyId(workout.id),
      routine: workout.routine_name,
      session: workout.session,
      daysAgo: Math.round((today - startOfDay(workout.started_at)) / DAY_MS),
      startTime: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
      durationSec: Math.max(0, Math.round((endedAt - workout.started_at) / 1000)),
      exercises,
      party: workout.party ? (JSON.parse(workout.party) as string[]) : undefined,
    });
  }
  return result.reverse();
}
