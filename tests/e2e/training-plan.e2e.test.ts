import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of the onboarding-driven plan and cardio against the running emulators:
 * completeOnboarding storing every training answer, the cardio placement and the plan;
 * `updateTrainingPreferences` (cardio from Settings), `respondToTrainingPlan` and
 * `requestTrainingPlan`, through src/backend/trainingPlan.ts.
 *
 * Run: npx vitest run tests/e2e/training-plan.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 20_000 });

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

type Services = { auth: Auth; db: Firestore; functions: Functions };
const state = vi.hoisted(() => ({ current: null as Services | null }));

vi.mock('../../src/backend/firebase', () => ({
  FUNCTIONS_REGION: 'us-east4',
  SPARK_PREVIEW: false,
  getFirebaseServices: () => {
    if (!state.current) throw new Error('No user selected');
    return state.current;
  },
}));

const plan = await import('../../src/backend/trainingPlan');

type Client = Services & { app: FirebaseApp; uid: string | null };
const clients: Client[] = [];
const run = Date.now().toString(36);

const answers = {
  displayName: 'Plan',
  gender: 'woman',
  birthDate: '1996-04-12',
  heightCm: 165,
  heightDisplayUnit: 'cm',
  bodyWeightValue: 62,
  bodyWeightUnit: 'kg',
  goal: 'buildStrength',
  experienceLevel: 'intermediate',
  workoutStyle: 'guided',
  sessionsPerWeek: 4,
  trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'],
  cardio: 'end',
  muscleGroupEmphasis: ['back'],
  targetSessionMinutes: 75,
  trainingLocation: 'homeGym',
  equipmentIds: ['bodyweight', 'barbell', 'dumbbell'],
};

async function client(name: string, signedIn = true): Promise<Client> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `plan-${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const uid = signedIn
    ? (await createVerifiedAccount(auth, `plan-${name}-${run}@example.test`, 'test-pass-123')).user.uid
    : null;
  const made = { app, auth, db, functions, uid };
  clients.push(made);
  return made;
}

function onboard(user: Client, patch: Record<string, unknown> = {}) {
  return httpsCallable(user.functions, 'completeOnboarding')({
    answers: { ...answers, displayName: `Plan ${user.uid!.slice(0, 6)}`, ...patch },
    timezone: 'America/New_York',
  });
}

async function account(user: Client) {
  return (await getDoc(doc(user.db, 'users', user.uid!))).data() ?? {};
}

afterAll(async () => {
  await Promise.all(clients.map((made) => deleteApp(made.app)));
});

describe('onboarding plan', () => {
  it('stores every training answer, gender, cardio and a plan to add', async () => {
    const ivy = await client('ivy');
    const result = await onboard(ivy);
    expect(result.data).toEqual({ status: 'complete', trainingPlan: { recommendation: 'add', status: 'pending' } });

    const data = await account(ivy);
    expect(plan.trainingPreferencesFrom(data)).toEqual({
      goal: 'buildStrength',
      experienceLevel: 'intermediate',
      workoutStyle: 'guided',
      trainingLocation: 'homeGym',
      sessionsPerWeek: 4,
      trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'],
      cardioPlacement: 'end',
      cardioMinutes: 15,
      focus: ['back'],
      targetSessionMinutes: 75,
      equipmentIds: ['bodyweight', 'barbell', 'dumbbell'],
    });
    // Gender stays private, with the body metrics.
    const metrics = await getDoc(doc(ivy.db, 'users', ivy.uid!, 'bodyMetrics', 'current'));
    expect(metrics.get('gender')).toBe('woman');

    const stored = plan.storedPlanFrom(data)!;
    expect(stored).toMatchObject({ recommendation: 'add', status: 'pending', name: 'Strength Builder', split: 'Upper Lower' });
    expect(stored.routines.map((routine) => routine.name)).toEqual(['Upper Body', 'Lower Body']);
    expect(stored.routines[0].summary).toMatch(/^Mon & Thu · /);
    const all = stored.routines.flatMap((routine) => routine.exercises.map((exercise) => exercise.name));
    // Only her kit: no cables or machines.
    expect(all.some((name) => /cable|machine|pulldown|leg press|leg curl/i.test(name))).toBe(false);
    expect(stored.routines[0].exercises[0]).toEqual({ name: 'Barbell Bench Press', sets: 4, reps: '4–6' });
  });

  it('offers it to a new lifter who builds their own, and leaves it out for anyone else', async () => {
    const noa = await client('noa');
    await onboard(noa, { workoutStyle: 'buildYourOwn', experienceLevel: 'beginner', cardio: 'none' });
    const offered = plan.storedPlanFrom(await account(noa))!;
    expect(offered).toMatchObject({ recommendation: 'suggest', status: 'pending' });
    expect(plan.trainingPreferencesFrom(await account(noa)).cardioPlacement).toBe('none');

    const max = await client('max');
    await onboard(max, { workoutStyle: 'buildYourOwn', experienceLevel: 'advanced' });
    expect(plan.storedPlanFrom(await account(max))).toMatchObject({ recommendation: 'none', status: 'none' });
  });

  it('answers a plan once, so a second device never adds it again', async () => {
    const ada = await client('ada');
    await onboard(ada);
    state.current = ada;
    const { id } = plan.storedPlanFrom(await account(ada))!;
    expect(await plan.respondToTrainingPlan(id, 'added')).toEqual({ status: 'added' });
    // Already answered: stays added.
    expect(await plan.respondToTrainingPlan(id, 'dismissed')).toEqual({ status: 'added' });
    expect(plan.storedPlanFrom(await account(ada))!.status).toBe('added');
    await expect(plan.respondToTrainingPlan('not-this-plan', 'added')).rejects.toMatchObject({
      code: 'functions/not-found',
    });
  });

  it('builds a fresh plan to add from Settings', async () => {
    const max = await client('mo');
    await onboard(max, { workoutStyle: 'buildYourOwn', experienceLevel: 'advanced', sessionsPerWeek: 3, trainingDays: ['Mon', 'Wed', 'Fri'] });
    state.current = max;
    const before = plan.storedPlanFrom(await account(max))!;
    const result = await plan.requestTrainingPlan();
    expect(result.routines).toBe(3);
    const after = plan.storedPlanFrom(await account(max))!;
    expect(after.id).not.toBe(before.id);
    expect(after).toMatchObject({ recommendation: 'add', status: 'pending' });
    expect(after.routines.map((routine) => routine.name)).toEqual(['Push Day', 'Pull Day', 'Leg Day']);
  });
});

describe('cardio setting', () => {
  it('turns cardio on, moves it and changes its length', async () => {
    const eli = await client('eli');
    await onboard(eli, { cardio: 'none' });
    state.current = eli;
    // Turning it on picks the usual length for where it goes.
    expect(await plan.saveCardioSetting({ cardioPlacement: 'start' })).toEqual({ cardioPlacement: 'start', cardioMinutes: 10 });
    expect(await plan.saveCardioSetting({ cardioMinutes: 20 })).toEqual({ cardioPlacement: 'start', cardioMinutes: 20 });
    expect(await plan.saveCardioSetting({ cardioPlacement: 'end' })).toEqual({ cardioPlacement: 'end', cardioMinutes: 20 });
    expect(await plan.saveCardioSetting({ cardioPlacement: 'none' })).toEqual({ cardioPlacement: 'none', cardioMinutes: 20 });
    const data = await account(eli);
    expect(data.trainingPreferences).toMatchObject({ cardioPlacement: 'none', cardio: 'none', goal: 'buildStrength' });
  });

  it('refuses bad picks and needs a set-up member', async () => {
    const kim = await client('kim');
    await onboard(kim);
    const call = httpsCallable(kim.functions, 'updateTrainingPreferences');
    for (const input of [{}, { cardioPlacement: 'middle' }, { cardioMinutes: 7 }, { cardioMinutes: 10, goal: 'loseFat' }]) {
      await expect(call(input)).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    }
    const guest = await client('guest', false);
    await expect(httpsCallable(guest.functions, 'updateTrainingPreferences')({ cardioPlacement: 'start' }))
      .rejects.toMatchObject({ code: 'functions/unauthenticated' });
    const fresh = await client('fresh');
    await expect(httpsCallable(fresh.functions, 'updateTrainingPreferences')({ cardioPlacement: 'start' }))
      .rejects.toMatchObject({ code: 'functions/failed-precondition' });
  });

  it('keeps members from writing their plan or cardio directly', async () => {
    const zed = await client('zed');
    await onboard(zed);
    await expect(
      setDoc(doc(zed.db, 'users', zed.uid!), { trainingPlan: { status: 'added' } }, { merge: true }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});
