// The Live Activity's effort check-in saves its rating onto the set that was just logged.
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

async function setup() {
  const history = await import('../../src/workoutHistory');
  await history.claimWorkoutDataForUser('owner');
  const workoutId = await history.startWorkout({ id: 'r', name: 'Legs', session: 'Lower' }, 1000, 'owner');
  const setId = await history.logSet(
    workoutId,
    { exercise: 'Leg Press', setNumber: 2, weight: 180, reps: 12, durationMs: 40_000, completedAt: 2000, rir: null },
    'owner',
  );
  await history.acknowledgeWorkoutWrites(await history.getPendingWorkoutWrites('owner'));
  return { history, setId };
}

const rirOf = (setId: number) => sqlite.prepare('SELECT rir, updated_at FROM workout_sets WHERE id = ?').get(setId)!;

describe('updateSetRir', () => {
  it('saves the rating on the logged set, bumps updated_at and queues it for sync', async () => {
    const { history, setId } = await setup();
    const before = rirOf(setId);
    const changes = vi.fn();
    history.subscribeWorkoutDataChanges(changes);
    await new Promise((resolve) => setTimeout(resolve, 2));
    expect(await history.updateSetRir(setId, 1, 'owner')).toBe(true);
    const after = rirOf(setId);
    expect(after.rir).toBe(1);
    expect(Number(after.updated_at)).toBeGreaterThan(Number(before.updated_at));
    const writes = (await history.getPendingWorkoutWrites('owner')).filter((w) => w.entityType === 'set');
    expect(writes).toHaveLength(1);
    expect(writes[0].payload).toMatchObject({ rir: 1 });
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it('clamps to 0–5 and null clears it', async () => {
    const { history, setId } = await setup();
    await history.updateSetRir(setId, 9, 'owner');
    expect(rirOf(setId).rir).toBe(5);
    await history.updateSetRir(setId, -2, 'owner');
    expect(rirOf(setId).rir).toBe(0);
    await history.updateSetRir(setId, null, 'owner');
    expect(rirOf(setId).rir).toBeNull();
  });

  it("does nothing for another user's set or a missing one", async () => {
    const { history, setId } = await setup();
    const changes = vi.fn();
    history.subscribeWorkoutDataChanges(changes);
    expect(await history.updateSetRir(setId, 2, 'intruder')).toBe(false);
    expect(await history.updateSetRir(9999, 2, 'owner')).toBe(false);
    expect(rirOf(setId).rir).toBeNull();
    expect(await history.getPendingWorkoutWrites('owner')).toHaveLength(0);
    expect(changes).not.toHaveBeenCalled();
  });
});
