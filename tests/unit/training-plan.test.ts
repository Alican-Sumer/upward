import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MUSCLE_GROUPS } from '../../shared/contracts';
import {
  buildTrainingPlan,
  DEFAULT_TRAINING_PREFERENCES,
  LOCATION_EQUIPMENT,
  planRecommendation,
  planRoutines,
  storedPlanFor,
  storedPlanFrom,
  type TrainingPreferences,
  trainingPreferencesFrom,
} from '../../shared/trainingPlan';

let sqlite: DatabaseSync;
const respond = vi.fn(async (_planId: string, action: string) => ({ status: action }));

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, ...parameters: SQLInputValue[]) => {
      const result = sqlite.prepare(sql).run(...(parameters.flat() as SQLInputValue[]));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      sqlite.prepare(sql).get(...(parameters.flat() as SQLInputValue[])) ?? null,
    getAllAsync: async (sql: string, ...parameters: SQLInputValue[]) =>
      sqlite.prepare(sql).all(...(parameters.flat() as SQLInputValue[])),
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
vi.mock('../../src/components/providers/AuthProvider', () => ({ useAuth: () => ({}) }));
vi.mock('../../src/backend/trainingPlan', async () => ({
  ...(await import('../../shared/trainingPlan')),
  respondToTrainingPlan: (planId: string, action: string) => respond(planId, action),
}));

const prefs = (patch: Partial<TrainingPreferences> = {}): TrainingPreferences => ({
  ...DEFAULT_TRAINING_PREFERENCES,
  ...patch,
});
const names = (plan: ReturnType<typeof buildTrainingPlan>) =>
  plan.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.name));

describe('training preferences on the account', () => {
  it('reads the onboarding answers from trainingPreferences, not the top of the account', () => {
    const read = trainingPreferencesFrom({
      goal: 'loseFat', // a stray top-level field is ignored
      trainingPreferences: {
        goal: 'buildStrength',
        experienceLevel: 'advanced',
        trainingLocation: 'homeGym',
        workoutStyle: 'buildYourOwn',
        sessionsPerWeek: 4,
        trainingDays: ['Fri', 'Mon', 'Tue', 'Thu'],
        targetSessionMinutes: 45,
        muscleGroupEmphasis: ['arms'],
        equipmentIds: ['dumbbell', 'bodyweight'],
        cardioPlacement: 'end',
        cardioMinutes: 20,
      },
    });
    expect(read).toMatchObject({
      goal: 'buildStrength',
      experienceLevel: 'advanced',
      trainingLocation: 'homeGym',
      workoutStyle: 'buildYourOwn',
      sessionsPerWeek: 4,
      trainingDays: ['Mon', 'Tue', 'Thu', 'Fri'],
      targetSessionMinutes: 45,
      focus: ['arms'],
      equipmentIds: ['dumbbell', 'bodyweight'],
      cardioPlacement: 'end',
      cardioMinutes: 20,
    });
  });

  it('gives accounts from before the cardio timer no cardio, whatever they answered', () => {
    const read = trainingPreferencesFrom({ trainingPreferences: { cardio: 'start' } });
    expect(read.cardioPlacement).toBe('none');
  });

  it('falls back safely, and treats every muscle group as a balanced program', () => {
    expect(trainingPreferencesFrom(null)).toEqual(DEFAULT_TRAINING_PREFERENCES);
    const balanced = trainingPreferencesFrom({
      trainingPreferences: { muscleGroupEmphasis: [...MUSCLE_GROUPS], goal: 'nope', cardioMinutes: 7 },
    });
    expect(balanced.focus).toEqual([]);
    expect(balanced.goal).toBe('buildMuscle');
    expect(balanced.cardioMinutes).toBe(10);
    // No equipment stored: what the place usually has.
    expect(trainingPreferencesFrom({ trainingPreferences: { trainingLocation: 'bodyweightOnly' } }).equipmentIds)
      .toEqual(['bodyweight']);
  });
});

describe('the plan built from the answers', () => {
  it('uses the days a week for the split, and one routine per distinct session', () => {
    expect(buildTrainingPlan(prefs({ sessionsPerWeek: 3 })).sessions.map((s) => s.title)).toEqual([
      'Push Day',
      'Pull Day',
      'Leg Day',
    ]);
    const six = buildTrainingPlan(prefs({ sessionsPerWeek: 6 }));
    expect(six.days).toHaveLength(6);
    expect(six.sessions.map((s) => s.days)).toEqual([
      ['Mon', 'Thu'],
      ['Tue', 'Fri'],
      ['Wed', 'Sat'],
    ]);
    expect(buildTrainingPlan(prefs({ sessionsPerWeek: 4 })).sessions.map((s) => s.title)).toEqual([
      'Upper Body',
      'Lower Body',
    ]);
    // Three-day fat loss runs as full-body sessions.
    expect(buildTrainingPlan(prefs({ sessionsPerWeek: 3, goal: 'loseFat' })).sessions.map((s) => s.title))
      .toEqual(['Full Body']);
  });

  it('puts the sessions on the days they picked', () => {
    const plan = buildTrainingPlan(prefs({ sessionsPerWeek: 3, trainingDays: ['Tue', 'Thu', 'Sat'] }));
    expect(plan.days.map((day) => `${day.day} ${day.title}`)).toEqual([
      'Tue Push Day',
      'Thu Pull Day',
      'Sat Leg Day',
    ]);
  });

  it('sets the rep scheme from the goal, and the sets from the experience', () => {
    const strength = buildTrainingPlan(prefs({ goal: 'buildStrength', experienceLevel: 'intermediate' }));
    expect(strength.sessions[0].exercises[0]).toEqual({ name: 'Barbell Bench Press', sets: 4, reps: '4–6' });
    const beginnerStrength = buildTrainingPlan(prefs({ goal: 'buildStrength' }));
    expect(beginnerStrength.sessions[0].exercises[0]).toEqual({ name: 'Barbell Bench Press', sets: 3, reps: '5' });
    const fatLoss = buildTrainingPlan(prefs({ goal: 'loseFat', sessionsPerWeek: 4 }));
    expect(fatLoss.sessions[0].exercises[0].reps).toBe('10–12');
    expect(fatLoss.sessions[0].exercises[2].reps).toBe('12–15');
    const advanced = buildTrainingPlan(prefs({ experienceLevel: 'advanced' }));
    expect(advanced.sessions[0].exercises[0].sets).toBe(4);
    expect(advanced.sessions[0].exercises.at(-1)!.sets).toBe(3);
  });

  it('only picks exercises the equipment allows', () => {
    const bodyweight = buildTrainingPlan(
      prefs({ trainingLocation: 'bodyweightOnly', equipmentIds: LOCATION_EQUIPMENT.bodyweightOnly }),
    );
    expect(names(bodyweight).some((name) => /barbell|dumbbell|cable|machine|lat pulldown|leg press|ez bar/i.test(name)))
      .toBe(false);
    expect(names(bodyweight)).toContain('Push-Up');
    const dumbbells = buildTrainingPlan(prefs({ equipmentIds: ['dumbbell', 'bodyweight'] }));
    expect(names(dumbbells)).toContain('Dumbbell Bench Press');
    expect(names(dumbbells).some((name) => /barbell|cable|lat pulldown/i.test(name))).toBe(false);
  });

  it('moves focus muscles up and gives them an extra set', () => {
    const balanced = buildTrainingPlan(prefs({ sessionsPerWeek: 4, targetSessionMinutes: 45 }));
    const arms = buildTrainingPlan(prefs({ sessionsPerWeek: 4, targetSessionMinutes: 45, focus: ['arms'] }));
    const upper = (plan: typeof arms) => plan.sessions[0].exercises;
    // Short sessions drop the arm work without a focus; with one, it comes right after the big lifts.
    expect(upper(balanced).some((e) => e.name === 'EZ Bar Curl')).toBe(false);
    expect(upper(arms).slice(2, 4).map((e) => e.name)).toEqual(['EZ Bar Curl', 'Triceps Pushdown']);
    expect(upper(arms).find((e) => e.name === 'EZ Bar Curl')!.sets).toBe(4);
  });

  it('fits the exercises to the session length, less any cardio', () => {
    const count = (patch: Partial<TrainingPreferences>) =>
      buildTrainingPlan(prefs({ sessionsPerWeek: 3, ...patch })).sessions[0].exercises.length;
    expect(count({ targetSessionMinutes: 30 })).toBe(3);
    expect(count({ targetSessionMinutes: 90 })).toBeGreaterThan(count({ targetSessionMinutes: 45 }));
    expect(count({ targetSessionMinutes: 60, cardioPlacement: 'start', cardioMinutes: 20 })).toBeLessThan(
      count({ targetSessionMinutes: 60 }),
    );
    expect(count({ targetSessionMinutes: 120 })).toBeLessThanOrEqual(8);
    const withCardio = buildTrainingPlan(prefs({ cardioPlacement: 'end', cardioMinutes: 15 }));
    expect(withCardio.cardio).toEqual({ placement: 'end', minutes: 15 });
  });

  it('adds the plan for guided members, offers it to new lifters building their own, else leaves it', () => {
    expect(planRecommendation({ workoutStyle: 'guided', experienceLevel: 'advanced' })).toBe('add');
    expect(planRecommendation({ workoutStyle: 'buildYourOwn', experienceLevel: 'beginner' })).toBe('suggest');
    expect(planRecommendation({ workoutStyle: 'buildYourOwn', experienceLevel: 'intermediate' })).toBe('none');
  });
});

describe('the plan stored on the account', () => {
  it('turns sessions into routines and reads back what it stored', () => {
    const plan = buildTrainingPlan(prefs({ sessionsPerWeek: 6 }));
    const [push] = planRoutines(plan);
    expect(push.name).toBe('Push Day');
    expect(push.session).toBe('Chest, shoulders & triceps');
    expect(push.summary).toMatch(/^Mon & Thu · \d+ exercises · \d+ sets$/);

    const stored = storedPlanFor('plan-1', plan, 5);
    expect(stored.status).toBe('pending');
    expect(storedPlanFrom({ trainingPlan: stored })).toEqual(stored);
    expect(storedPlanFor('p', { ...plan, recommendation: 'none' }, 5).status).toBe('none');
  });

  it('ignores a missing or malformed plan', () => {
    expect(storedPlanFrom({})).toBeNull();
    expect(storedPlanFrom({ trainingPlan: { id: 'x', version: 2, routines: [] } })).toBeNull();
    expect(
      storedPlanFrom({
        trainingPlan: { id: 'x', version: 1, routines: [{ name: 'A', exercises: [{ name: 'Row', sets: 0, reps: '8' }] }] },
      }),
    ).toBeNull();
  });
});

describe('onboarding preview', () => {
  it('shows exactly the exercises the routines get', async () => {
    vi.doMock('../../src/workoutHistory', () => ({ savePreference: vi.fn() }));
    const answers = await import('../../src/onboarding/answers');
    const filled = {
      ...answers.DEFAULT_ANSWERS,
      goal: 'buildStrength' as const,
      experience: 'intermediate' as const,
      workoutStyle: 'buildYourOwn' as const,
      location: 'homeGym' as const,
      daysPerWeek: 4,
      trainingDays: ['Mon', 'Tue', 'Thu', 'Fri'] as ('Mon' | 'Tue' | 'Thu' | 'Fri')[],
      cardio: 'start' as const,
      focus: ['back' as const],
      minutes: 75 as const,
    };
    const program = answers.buildProgram(filled);
    const plan = buildTrainingPlan(answers.preferencesFromAnswers(filled));
    expect(program.days.map((day) => day.exercises)).toEqual(
      plan.days.map((day) => plan.sessions.find((s) => s.kind === day.kind)!.exercises.map((e) => e.name)),
    );
    expect(program.cardio).toBe('10 min cardio warm-up');
    expect(program.recommendation).toBe('none');
    expect(program.routineCount).toBe(2);
    // Every group picked is a balanced program, as the backend stores it.
    const everything = answers.buildProgram({ ...filled, focus: [...MUSCLE_GROUPS] });
    expect(everything).toEqual(answers.buildProgram({ ...filled, focus: [] }));
    vi.doUnmock('../../src/workoutHistory');
  });
});

describe('adding the plan to the routines', () => {
  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    vi.resetModules();
    respond.mockClear();
  });
  afterEach(() => sqlite.close());

  it('adds each routine once, first session first, and tells the backend', async () => {
    const history = await import('../../src/workoutHistory');
    const { addPlanRoutines } = await import('../../src/trainingPlanSetup');
    await history.claimWorkoutDataForUser('owner');
    history.setWorkoutDataUser('owner');
    const plan = storedPlanFor('plan-1', buildTrainingPlan(prefs({ sessionsPerWeek: 3 })), 1);

    expect(await addPlanRoutines('someone-else', plan)).toBe(false);
    expect(await addPlanRoutines('owner', plan)).toBe(true);
    // A second run (another screen, a retry) never adds them twice.
    expect(await addPlanRoutines('owner', plan)).toBe(true);

    const saved = await history.loadSavedRoutines('owner');
    expect(saved.map((routine) => routine.name)).toEqual(['Push Day', 'Pull Day', 'Leg Day']);
    expect(saved[0].exercises[0]).toEqual({ name: 'Barbell Bench Press', sets: 3, reps: '8–10' });
    expect(respond).toHaveBeenCalledTimes(2);
    expect(respond).toHaveBeenCalledWith('plan-1', 'added');
    // Queued to sync like any saved routine, under ids every device shares.
    const writes = (await history.getPendingWorkoutWrites('owner')).filter((w) => w.entityType === 'routine');
    expect(writes.map((w) => w.documentId)).toEqual(['plan-plan-1-0', 'plan-plan-1-1', 'plan-plan-1-2']);
  });

  it('never makes a second copy, even when the device lost track of adding it', async () => {
    const history = await import('../../src/workoutHistory');
    const { addPlanRoutines } = await import('../../src/trainingPlanSetup');
    await history.claimWorkoutDataForUser('owner');
    history.setWorkoutDataUser('owner');
    const plan = storedPlanFor('plan-2', buildTrainingPlan(prefs({ sessionsPerWeek: 4 })), 1);

    // A step failed halfway (or the app was reinstalled with the routines synced back).
    respond.mockRejectedValueOnce(new Error('offline'));
    await expect(addPlanRoutines('owner', plan)).rejects.toThrow('offline');
    sqlite.prepare('DELETE FROM app_preferences WHERE key LIKE ?').run('trainingPlanAdded:%');
    expect(await addPlanRoutines('owner', plan)).toBe(true);

    expect((await history.loadSavedRoutines('owner')).map((r) => r.name)).toEqual(['Upper Body', 'Lower Body']);
    expect(respond).toHaveBeenLastCalledWith('plan-2', 'added');
  });
});
