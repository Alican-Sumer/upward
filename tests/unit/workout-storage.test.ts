import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let sqlite: DatabaseSync;

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, ...parameters: SQLInputValue[]) => {
      const result = sqlite.prepare(sql).run(...parameters.flat() as SQLInputValue[]);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      sqlite.prepare(sql).get(...parameters.flat() as SQLInputValue[]) ?? null,
    getAllAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      sqlite.prepare(sql).all(...parameters.flat() as SQLInputValue[]),
    withTransactionAsync: async (task: () => Promise<void>) => {
      sqlite.exec('BEGIN');
      try {
        await task();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  }),
}));

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  vi.resetModules();
});

afterEach(() => sqlite.close());

const routine = { id: 'routine', name: 'Workout', session: 'Strength' };

describe('workout SQLite migrations and outbox', () => {
  it.each([5, 6])('preserves legacy workouts from main/Party Queue version %i', async (version) => {
    sqlite.exec(`
      CREATE TABLE workouts (id INTEGER PRIMARY KEY, user_id TEXT, routine_id TEXT, routine_name TEXT,
        session TEXT, started_at INTEGER, ended_at INTEGER);
      CREATE TABLE workout_sets (id INTEGER PRIMARY KEY, workout_id INTEGER, user_id TEXT,
        exercise TEXT, set_number INTEGER, weight REAL, reps INTEGER, duration_ms INTEGER, completed_at INTEGER);
      CREATE TABLE routines (id INTEGER PRIMARY KEY, user_id TEXT, name TEXT, summary TEXT,
        session TEXT, exercises TEXT, created_at INTEGER);
      CREATE TABLE app_preferences (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO workouts VALUES (1, 'local', 'test', 'Legacy workout', 'Strength', 100, 150);
      INSERT INTO workout_sets VALUES (1, 1, 'local', 'Bench Press', 1, 20, 10, 20, 140);
      PRAGMA user_version = ${version};
    `);
    if (version === 6) {
      sqlite.exec("ALTER TABLE workouts ADD COLUMN party TEXT; UPDATE workouts SET party = '[1,2]'");
    }

    const history = await import('../../src/workoutHistory');
    await history.claimWorkoutDataForUser('owner');
    expect(await history.loadWorkoutHistory('owner')).toMatchObject([{
      routine: 'Legacy workout', exercises: [{ name: 'Bench Press', sets: [{ weight: 20, reps: 10 }] }],
    }]);
    if (version === 6) expect(sqlite.prepare('SELECT party FROM workouts').get()?.party).toBe('[1,2]');
    expect(await history.getPendingWorkoutWrites('owner')).toHaveLength(2);
    await history.claimWorkoutDataForUser('other');
    expect(await history.loadWorkoutHistory('other')).toEqual([]);
  });

  it('migrates the backend v6 schema without regenerating its sync identifiers', async () => {
    const older = await import('../../src/workoutHistory');
    const id = await older.startWorkout(routine, 100, 'owner');
    const initial = await older.getPendingWorkoutWrites('owner');
    sqlite.exec(`
      ALTER TABLE sync_outbox DROP COLUMN revision;
      DROP INDEX workouts_by_sync_id;
      DROP INDEX workout_sets_by_sync_id;
      DROP INDEX routines_by_sync_id;
      CREATE UNIQUE INDEX workouts_by_sync_id ON workouts(sync_id);
      CREATE UNIQUE INDEX workout_sets_by_sync_id ON workout_sets(sync_id);
      CREATE UNIQUE INDEX routines_by_sync_id ON routines(sync_id);
      PRAGMA user_version = 6;
    `);
    vi.resetModules();
    const migrated = await import('../../src/workoutHistory');
    await migrated.finishWorkout(id, 300, 'owner');
    expect(await migrated.getPendingWorkoutWrites('owner')).toMatchObject([{
      documentId: initial[0].documentId,
      revision: 2,
      payload: { status: 'completed' },
    }]);
  });

  it('adds the party column to a v7 database and keeps a party workout’s friends', async () => {
    const older = await import('../../src/workoutHistory');
    await older.startWorkout(routine, 100, 'owner');
    sqlite.exec('ALTER TABLE workouts DROP COLUMN party; PRAGMA user_version = 7;');
    vi.resetModules();
    const migrated = await import('../../src/workoutHistory');
    const id = await migrated.startWorkout(routine, 200, 'owner', ['Maya Chen', 'Leo Martins']);
    await migrated.logSet(id, {
      exercise: 'Bench Press', setNumber: 1, weight: 60, reps: 5, durationMs: 1000, completedAt: 250,
    }, 'owner');
    await migrated.finishWorkout(id, 300, 'owner');
    expect(sqlite.prepare('PRAGMA user_version').get()?.user_version).toBe(8);
    const [latest] = await migrated.loadWorkoutHistory('owner');
    expect(latest.party).toEqual(['Maya Chen', 'Leo Martins']);
    expect(await migrated.historyIdOf(id, 'owner')).toBe(latest.id);
  });

  it('marks a set that beats an earlier workout as a PR', async () => {
    const history = await import('../../src/workoutHistory');
    for (const [start, weight] of [[100, 50], [1000, 60]] as const) {
      const id = await history.startWorkout(routine, start, 'owner');
      await history.logSet(id, {
        exercise: 'Bench Press', setNumber: 1, weight, reps: 5, durationMs: 1000, completedAt: start + 10,
      }, 'owner');
      await history.finishWorkout(id, start + 50, 'owner');
    }
    const [newer, older] = await history.loadWorkoutHistory('owner');
    expect(newer.exercises[0].sets[0].pr).toBe(true);
    expect(older.exercises[0].sets[0].pr).toBeUndefined();
  });

  it('acknowledges only the revision uploaded and preserves a concurrent local edit', async () => {
    const history = await import('../../src/workoutHistory');
    const id = await history.startWorkout(routine, 100, 'owner');
    const sending = await history.getPendingWorkoutWrites('owner');
    await history.finishWorkout(id, 300, 'owner');
    await history.acknowledgeWorkoutWrites(sending);

    const remaining = await history.getPendingWorkoutWrites('owner');
    expect(remaining).toMatchObject([{ id: sending[0].id, revision: 2, payload: { status: 'completed' } }]);
    await history.acknowledgeWorkoutWrites(remaining);
    expect(await history.getPendingWorkoutWrites('owner')).toEqual([]);
  });

  it('isolates remote identifiers and rejects set writes against another account’s local workout', async () => {
    const history = await import('../../src/workoutHistory');
    const session = {
      id: 'same-imported-id', routineNameSnapshot: 'Session', sessionNameSnapshot: 'Strength',
      status: 'completed' as const, startedAt: 100, endedAt: 200, updatedAt: 200,
    };
    history.setWorkoutDataUser('first');
    await history.applyRemoteWorkout('first', session);
    history.setWorkoutDataUser('other');
    await history.applyRemoteWorkout('other', { ...session, routineNameSnapshot: 'Other session' });

    expect(await history.loadWorkoutHistory('first')).toMatchObject([{ routine: 'Session' }]);
    expect(await history.loadWorkoutHistory('other')).toMatchObject([{ routine: 'Other session' }]);
    const otherWorkout = sqlite.prepare("SELECT id FROM workouts WHERE user_id = 'other'").get();
    await expect(history.logSet(Number(otherWorkout?.id), {
      exercise: 'Bench Press', setNumber: 1, weight: 30, reps: 5, durationMs: 10, completedAt: 150,
    }, 'first')).rejects.toThrow('no longer available');
  });
});
