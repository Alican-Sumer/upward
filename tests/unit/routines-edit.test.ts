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


const plan = (names: string[]) => names.map((name, i) => ({ name, sets: 3 + i, reps: String(8 + i) }));

async function setup() {
  const history = await import('../../src/workoutHistory');
  await history.claimWorkoutDataForUser('owner');
  const rowId = await history.persistRoutine(
    { name: 'Push', summary: '3 exercises · Home / Garage Gym', session: 'Chest', exercises: plan(['Bench Press', 'Dips', 'Fly']) },
    'owner',
  );
  // Start from a clean outbox, as if everything so far had synced.
  await history.acknowledgeWorkoutWrites(await history.getPendingWorkoutWrites('owner'));
  return { history, rowId };
}

const routineWrites = async (history: typeof import('../../src/workoutHistory')) =>
  (await history.getPendingWorkoutWrites('owner')).filter((write) => write.entityType === 'routine');

describe('editing a saved routine', () => {
  it('renames and reorders in place, keeping the row and sync id, and queues one upsert', async () => {
    const { history, rowId } = await setup();
    const before = sqlite.prepare('SELECT sync_id, created_at, updated_at FROM routines WHERE id = ?').get(rowId)!;
    const { moveItem } = await import('../../src/routines');
    const reordered = moveItem(plan(['Bench Press', 'Dips', 'Fly']), 2, -1);
    expect(reordered.map((e) => e.name)).toEqual(['Bench Press', 'Fly', 'Dips']);

    expect(await history.updateStoredRoutine(rowId, {
      name: 'Push Day', summary: '3 exercises · Home / Garage Gym', session: 'Chest', exercises: reordered,
    }, 'owner')).toBe(true);
    // A second edit before syncing still leaves a single pending write for the routine.
    await history.updateStoredRoutine(rowId, {
      name: 'Push Day', summary: '3 exercises · Home / Garage Gym', session: 'Chest',
      exercises: reordered.map((e, i) => (i === 0 ? { ...e, sets: 5 } : e)),
    }, 'owner');

    const after = sqlite.prepare('SELECT sync_id, created_at, updated_at FROM routines WHERE id = ?').get(rowId)!;
    expect(after.sync_id).toBe(before.sync_id);
    expect(after.created_at).toBe(before.created_at);
    expect(Number(after.updated_at)).toBeGreaterThan(Number(before.updated_at));
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM routines WHERE user_id = ?').get('owner')!.n)
      .toBe(1); // a fresh install seeds no starter routines

    const writes = await routineWrites(history);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      documentId: before.sync_id,
      operation: 'upsert',
      payload: {
        id: before.sync_id,
        name: 'Push Day',
        exercises: [
          { nameSnapshot: 'Bench Press', order: 0, targetSets: 5 },
          { nameSnapshot: 'Fly', order: 1 },
          { nameSnapshot: 'Dips', order: 2 },
        ],
      },
    });
    // Within what firestore.rules validRoutine accepts.
    expect(Object.keys(writes[0].payload).sort())
      .toEqual(['createdAt', 'exercises', 'id', 'name', 'session', 'summary', 'updatedAt']);

    const saved = (await history.loadSavedRoutines('owner')).find((r) => r.id === `saved-${rowId}`)!;
    expect(saved.name).toBe('Push Day');
    expect(saved.exercises.map((e) => e.name)).toEqual(['Bench Press', 'Fly', 'Dips']);
  });

  it('adds and removes exercises', async () => {
    const { history, rowId } = await setup();
    await history.updateStoredRoutine(rowId, {
      name: 'Push', summary: '2 exercises · Home / Garage Gym', session: 'Chest',
      exercises: plan(['Dips', 'Push-Up']),
    }, 'owner');
    const saved = (await history.loadSavedRoutines('owner')).find((r) => r.id === `saved-${rowId}`)!;
    expect(saved.exercises.map((e) => e.name)).toEqual(['Dips', 'Push-Up']);
  });

  it('does nothing for a routine that is gone or belongs to someone else', async () => {
    const { history, rowId } = await setup();
    expect(await history.updateStoredRoutine(rowId, {
      name: 'Hijack', summary: '', session: 'x', exercises: [],
    }, 'other')).toBe(false);
    expect(await history.updateStoredRoutine(99999, {
      name: 'Missing', summary: '', session: 'x', exercises: [],
    }, 'owner')).toBe(false);
    expect(await routineWrites(history)).toEqual([]);
  });

  it('leaves past workouts as they were done', async () => {
    const { history, rowId } = await setup();
    const workout = await history.startWorkout(
      { id: `saved-${rowId}`, name: 'Push', session: 'Chest', exercises: plan(['Bench Press', 'Dips', 'Fly']) },
      100, 'owner',
    );
    await history.logSet(workout, {
      exercise: 'Bench Press', setNumber: 1, weight: 60, reps: 8, durationMs: 1000, completedAt: 150,
    }, 'owner');
    await history.finishWorkout(workout, 300, 'owner');
    const before = await history.loadWorkoutHistory('owner');

    await history.updateStoredRoutine(rowId, {
      name: 'Renamed', summary: '1 exercise · Home / Garage Gym', session: 'Back', exercises: plan(['Row']),
    }, 'owner');

    expect(await history.loadWorkoutHistory('owner')).toEqual(before);
    expect(before[0]).toMatchObject({ routine: 'Push', session: 'Chest' });
    const plannedSnapshot = sqlite.prepare('SELECT exercise_plan_snapshot FROM workouts WHERE id = ?').get(workout);
    expect(String(plannedSnapshot?.exercise_plan_snapshot)).toContain('Bench Press');
  });

  it('still deletes an edited routine with a tombstone for the same document', async () => {
    const { history, rowId } = await setup();
    await history.updateStoredRoutine(rowId, {
      name: 'Push Day', summary: '', session: 'Chest', exercises: plan(['Dips']),
    }, 'owner');
    const [upsert] = await routineWrites(history);
    await history.deleteStoredRoutine(rowId, 'owner');
    expect(await routineWrites(history)).toMatchObject([
      { documentId: upsert.documentId, operation: 'delete' },
    ]);
    expect((await history.loadSavedRoutines('owner')).some((r) => r.id === `saved-${rowId}`)).toBe(false);
  });

  it('reads the stored row from a saved routine id', async () => {
    const { savedRoutineRow, moveItem } = await import('../../src/routines');
    expect(savedRoutineRow('saved-12')).toBe(12);
    expect(savedRoutineRow('ppl')).toBeNull();
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });
});
