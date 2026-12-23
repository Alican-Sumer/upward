import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cleanRestSeconds,
  defaultRestSeconds,
  restSecondsFor,
  routineRestSeconds,
  ROUTINE_REST_MAX_SECONDS,
  ROUTINE_REST_MIN_SECONDS,
} from '../../src/restTimer';
import { MY_ROUTINES, POPULAR_ROUTINES } from '../../src/routines';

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

describe('rest precedence', () => {
  const bench = { name: 'Bench Press', reps: '5' };

  it('uses the session override, then the routine’s rest, then the advice', () => {
    const none = new Map<string, number>();
    expect(restSecondsFor(bench, none)).toBe(180);
    expect(restSecondsFor({ ...bench, restSeconds: 120 }, none)).toBe(120);
    expect(restSecondsFor({ ...bench, restSeconds: 120 }, new Map([['Bench Press', 75]]))).toBe(75);
  });

  it('keeps a routine rest to whole 15 s steps from 0:30 to 5:00', () => {
    expect(cleanRestSeconds(97)).toBe(90);
    expect(cleanRestSeconds(5)).toBe(ROUTINE_REST_MIN_SECONDS);
    expect(cleanRestSeconds(900)).toBe(ROUTINE_REST_MAX_SECONDS);
    for (const bad of [undefined, null, 0, -30, Number.NaN, Infinity, '90']) {
      expect(cleanRestSeconds(bad)).toBeUndefined();
    }
    expect(routineRestSeconds({ ...bench, restSeconds: Number.NaN })).toBe(180);
  });

  it('gives every built-in routine exercise the advised rest by default', () => {
    for (const routine of [...MY_ROUTINES, ...POPULAR_ROUTINES]) {
      for (const exercise of routine.exercises) {
        expect(exercise.restSeconds).toBeUndefined();
        const seconds = routineRestSeconds(exercise);
        expect(seconds).toBe(defaultRestSeconds(exercise));
        expect(seconds).toBeGreaterThanOrEqual(ROUTINE_REST_MIN_SECONDS);
        expect(seconds).toBeLessThanOrEqual(ROUTINE_REST_MAX_SECONDS);
      }
    }
  });
});

describe('stored routine rest', () => {
  async function open() {
    const history = await import('../../src/workoutHistory');
    await history.claimWorkoutDataForUser('owner');
    return history;
  }
  const routineWrites = async (history: typeof import('../../src/workoutHistory')) =>
    (await history.getPendingWorkoutWrites('owner')).filter((write) => write.entityType === 'routine');

  it('reads routines saved before rest existed as advised, and drops bad values', async () => {
    const history = await open();
    expect(history.parseStoredRoutineExercises(JSON.stringify([
      { name: 'Bench Press', sets: 3, reps: '5' },
      { name: 'Row', sets: 3, reps: '8', restSeconds: 'soon' },
      { name: 'Curl', sets: 3, reps: '10', restSeconds: 62 },
    ]))).toEqual([
      { name: 'Bench Press', sets: 3, reps: '5' },
      { name: 'Row', sets: 3, reps: '8' },
      { name: 'Curl', sets: 3, reps: '10', restSeconds: 60 },
    ]);

    // A fresh install starts with no routines: they come from the onboarding plan.
    expect(await history.loadSavedRoutines('owner')).toEqual([]);
  });

  it('saves, edits and syncs a per-exercise rest, leaving unset ones out', async () => {
    const history = await open();
    await history.acknowledgeWorkoutWrites(await history.getPendingWorkoutWrites('owner'));
    const rowId = await history.persistRoutine({
      name: 'Push', summary: '2 exercises', session: 'Chest',
      exercises: [
        { name: 'Bench Press', sets: 4, reps: '5', restSeconds: 150 },
        { name: 'Lateral Raise', sets: 3, reps: '15' },
      ],
    }, 'owner');

    const saved = (await history.loadSavedRoutines('owner')).find((r) => r.id === `saved-${rowId}`)!;
    expect(saved.exercises.map((e) => e.restSeconds)).toEqual([150, undefined]);

    await history.updateStoredRoutine(rowId, {
      ...saved, exercises: saved.exercises.map((e, i) => (i === 1 ? { ...e, restSeconds: 45 } : e)),
    }, 'owner');
    const [write] = await routineWrites(history);
    const exercises = write.payload.exercises as Record<string, unknown>[];
    expect(exercises[0]).toMatchObject({ nameSnapshot: 'Bench Press', restSeconds: 150 });
    expect(exercises[1]).toMatchObject({ nameSnapshot: 'Lateral Raise', restSeconds: 45 });

    await history.updateStoredRoutine(rowId, {
      ...saved, exercises: saved.exercises.map(({ restSeconds: _drop, ...e }) => e),
    }, 'owner');
    const [cleared] = await routineWrites(history);
    for (const exercise of cleared.payload.exercises as Record<string, unknown>[]) {
      expect('restSeconds' in exercise).toBe(false);
    }
  });

  it('applies a synced routine’s rest, and older synced routines without one', async () => {
    const history = await open();
    history.setWorkoutDataUser('owner');
    await history.applyRemoteRoutine('owner', {
      id: 'remote-routine', name: 'Legs', session: 'Legs', createdAt: 1, updatedAt: 2,
      exercises: [
        { nameSnapshot: 'Back Squat', targetSets: 5, targetReps: '5', restSeconds: 240 },
        { nameSnapshot: 'Leg Curl', targetSets: 3, targetReps: '12' },
        { nameSnapshot: 'Calf Raise', targetSets: 3, targetReps: '15', restSeconds: 4000 },
      ],
    });
    const legs = (await history.loadSavedRoutines('owner')).find((r) => r.name === 'Legs')!;
    expect(legs.exercises.map((e) => e.restSeconds)).toEqual([240, undefined, ROUTINE_REST_MAX_SECONDS]);
    expect(restSecondsFor(legs.exercises[0], new Map())).toBe(240);
    expect(restSecondsFor(legs.exercises[1], new Map())).toBe(defaultRestSeconds(legs.exercises[1]));
  });
});
