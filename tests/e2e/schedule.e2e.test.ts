import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of the training schedule against the running emulators: completeOnboarding
 * seeding the weekly-goal history, and `updateTrainingSchedule` (through
 * src/backend/trainingPlan.ts) changing the target and the reminder days.
 *
 * Run: npx vitest run tests/e2e/schedule.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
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
  displayName: `Sched ${run}`,
  gender: 'preferNotToSay',
  birthDate: '1996-04-12',
  heightCm: 170,
  heightDisplayUnit: 'cm',
  bodyWeightValue: 70,
  bodyWeightUnit: 'kg',
  goal: 'buildMuscle',
  experienceLevel: 'beginner',
  workoutStyle: 'guided',
  sessionsPerWeek: 3,
  trainingDays: ['Mon', 'Wed', 'Fri'],
  cardio: 'end',
  muscleGroupEmphasis: ['legs', 'chest'],
  targetSessionMinutes: 45,
  trainingLocation: 'commercialGym',
};

async function client(name: string, signedIn = true): Promise<Client> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `sched-${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const uid = signedIn
    ? (await createVerifiedAccount(auth, `sched-${name}-${run}@example.test`, 'test-pass-123')).user.uid
    : null;
  const made = { app, auth, db, functions, uid };
  clients.push(made);
  return made;
}

function onboard(user: Client) {
  return httpsCallable(user.functions, 'completeOnboarding')({
    answers: { ...answers, displayName: `Sched ${name(user)}` },
    timezone: 'America/New_York',
  });
}
const name = (user: Client) => user.uid!.slice(0, 6);

async function account(user: Client) {
  return (await getDoc(doc(user.db, 'users', user.uid!))).data() ?? {};
}

afterAll(async () => {
  await Promise.all(clients.map((made) => deleteApp(made.app)));
});

describe('training schedule', () => {
  it('starts the goal history at onboarding', async () => {
    const sam = await client('sam');
    await onboard(sam);
    const data = await account(sam);
    expect(data.trainingPreferences).toMatchObject({ sessionsPerWeek: 3, trainingDays: ['Mon', 'Wed', 'Fri'] });
    expect(data.weeklyGoalHistory).toHaveLength(1);
    expect(data.weeklyGoalHistory[0]).toMatchObject({ goal: 3 });
    expect(plan.goalPlanOf(data)).toEqual({ initial: 3, changes: [] });
  });

  it('moves the days without touching the goal history', async () => {
    const ana = await client('ana');
    await onboard(ana);
    state.current = ana;
    const result = await plan.saveTrainingSchedule({ sessionsPerWeek: 3, trainingDays: ['Sun', 'Tue', 'Thu'] });
    expect(result).toEqual({ sessionsPerWeek: 3, trainingDays: ['Tue', 'Thu', 'Sun'], goalChanged: false });
    const data = await account(ana);
    expect(data.trainingPreferences).toMatchObject({ sessionsPerWeek: 3, trainingDays: ['Tue', 'Thu', 'Sun'] });
    // Other preferences stay as they were.
    expect(data.trainingPreferences.goal).toBe('buildMuscle');
    expect(data.weeklyGoalHistory).toHaveLength(1);
  });

  it('records a new goal for the streak', async () => {
    const lee = await client('lee');
    await onboard(lee);
    state.current = lee;
    const result = await plan.saveTrainingSchedule({ sessionsPerWeek: 4, trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'] });
    expect(result.goalChanged).toBe(true);
    const data = await account(lee);
    expect(data.weeklyGoalHistory.map((entry: { goal: number }) => entry.goal)).toEqual([3, 4]);
    const goals = plan.goalPlanOf(data);
    expect(goals.initial).toBe(3);
    expect(goals.changes).toHaveLength(1);
    expect(goals.changes[0].goal).toBe(4);
    expect(plan.scheduleFrom(data)).toEqual({ sessionsPerWeek: 4, trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'] });
  });

  it('refuses a bad schedule', async () => {
    const kim = await client('kim');
    await onboard(kim);
    const call = httpsCallable(kim.functions, 'updateTrainingSchedule');
    for (const input of [
      { sessionsPerWeek: 3, trainingDays: ['Mon', 'Wed'] },
      { sessionsPerWeek: 2, trainingDays: ['Mon', 'Mon'] },
      { sessionsPerWeek: 1, trainingDays: ['Funday'] },
      { sessionsPerWeek: 0, trainingDays: [] },
      { sessionsPerWeek: 8, trainingDays: ['Mon'] },
      { sessionsPerWeek: 1, trainingDays: ['Mon'], extra: true },
    ]) {
      await expect(call(input)).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    }
  });

  it('needs a signed-in, onboarded member', async () => {
    const guest = await client('guest', false);
    const call = (user: Client) =>
      httpsCallable(user.functions, 'updateTrainingSchedule')({ sessionsPerWeek: 1, trainingDays: ['Mon'] });
    await expect(call(guest)).rejects.toMatchObject({ code: 'functions/unauthenticated' });
    const fresh = await client('fresh');
    await expect(call(fresh)).rejects.toMatchObject({ code: 'functions/failed-precondition' });
  });
});
