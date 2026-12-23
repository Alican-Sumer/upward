import { describe, expect, it } from 'vitest';

import {
  ACTIVE_WORKOUT_TTL_MS,
  buildSnapshot,
  buildTimeline,
  headlineSet,
  latestPr,
  nextRoutine,
  resolveWidgetInput,
  routineDetail,
  shouldPushWidgets,
  signedOutSnapshot,
  type WidgetInput,
  type WidgetSources,
  type WidgetWorkout,
} from '../../src/widgets/snapshot';

// December 2026: Monday the 21st, Tuesday the 22nd, Sunday the 27th.
const at = (day: number, hour = 10) => new Date(2026, 11, day, hour);

let nextId = 1;
function workout(day: number, routine = 'Upper A', sets: [string, number, number][] = [['Bench Press', 80, 5]]): WidgetWorkout {
  const id = `w${nextId++}`;
  return {
    id,
    routine,
    startedAt: at(day, 9).getTime(),
    localDayKey: `2026-12-${String(day).padStart(2, '0')}`,
    exercises: sets.map(([name, weight, reps]) => ({ name, sets: [{ weight, weightUnit: 'kg' as const, reps }] })),
  };
}

const ROUTINES = [
  { id: 'saved-1', name: 'Upper A', exercises: [{ name: 'Bench Press', sets: 4 }, { name: 'Row', sets: 3 }] },
  { id: 'saved-2', name: 'Lower A', exercises: [{ name: 'Squat', sets: 5 }] },
];

function input(overrides: Partial<WidgetInput> = {}): WidgetInput {
  return {
    account: 'ready',
    workouts: [],
    plan: { initial: 3, changes: [] },
    trainingDays: [],
    routines: ROUTINES,
    friends: [],
    unit: 'kg',
    images: 'file:///group/ExpoWidgets/upward-v1/',
    ...overrides,
  };
}

describe('widget states', () => {
  it('asks to sign in when signed out, with nothing from any account', () => {
    const props = buildSnapshot(input({ account: 'signedOut', workouts: [workout(21)] }), at(22));
    expect(props).toMatchObject({ state: 'signedOut', message: 'Sign in to Upward', streak: 0, plan: null, pr: null });
    expect(props.week).toEqual([]);
    expect(props.friends).toEqual([]);
    expect(signedOutSnapshot().state).toBe('signedOut');
  });

  it('shows a loading state, never data, while a signed-in history loads', () => {
    const props = buildSnapshot(input({ account: 'loading' }), at(22));
    expect(props.state).toBe('loading');
    expect(props.plan).toBeNull();
  });

  it('starts a new account with one next step', () => {
    const props = buildSnapshot(input(), at(22));
    expect(props.state).toBe('empty');
    expect(props.message).toBe('Log a workout to start your streak');
    expect(props.inline).toBe('Log a workout to start your streak');
    expect(props.status).toBe('onTrack');
    expect(props.plan?.url).toBe('upward://workout?start=saved-1');
  });

  it('says "a new streak" when an old one ended', () => {
    // A workout three weeks ago, then nothing: that week was free, the next ended short.
    const props = buildSnapshot(input({ workouts: [workout(1)] }), at(22));
    expect(props.streak).toBe(0);
    expect(props.state).toBe('empty');
    expect(props.message).toBe('Log a workout to start a new streak');
  });

  it('counts the streak in days and this week toward the target', () => {
    const workouts = [workout(14), workout(16), workout(18), workout(21), workout(22)];
    const props = buildSnapshot(input({ workouts, trainingDays: ['Mon', 'Wed', 'Fri'] }), at(22));
    expect(props.state).toBe('ready');
    expect(props.streak).toBe(9);
    expect(props.streakChip).toBe('9 days');
    expect(props).toMatchObject({ count: 2, target: 3, remaining: 1, status: 'onTrack', weekLine: '2 of 3 this week' });
    expect(props.inline).toBe('9-day streak · 1 to go this week');
    expect(props.week.map((day) => day.n)).toEqual([21, 22, 23, 24, 25, 26, 27]);
    expect(props.week.map((day) => day.l).join('')).toBe('MTWTFSS');
    expect(props.week.filter((day) => day.done).map((day) => day.n)).toEqual([21, 22]);
    expect(props.week.find((day) => day.today)?.n).toBe(22);
    expect(props.week.filter((day) => day.reminder).map((day) => day.n)).toEqual([21, 23, 25]);
    expect(props.streakUrl).toBe('upward://profile?focus=week');
  });

  it('marks the week done once the target is met', () => {
    const workouts = [workout(14), workout(21), workout(22), workout(23)];
    const props = buildSnapshot(input({ workouts }), at(23, 20));
    expect(props.status).toBe('done');
    expect(props.weekLine).toBe('Streak safe · 3 of 3');
    expect(props.inline).toMatch(/week done$/);
  });

  it('flags the last day of a short week as at risk', () => {
    const workouts = [workout(14), workout(16), workout(18), workout(22), workout(24)];
    const props = buildSnapshot(input({ workouts }), at(27));
    expect(props).toMatchObject({ status: 'atRisk', chip: 'SUNDAY', weekLine: '1 to go today', remaining: 1 });
  });

  it('flags every-day-needed weeks before Sunday too', () => {
    const workouts = [workout(14), workout(16), workout(18), workout(22)];
    const props = buildSnapshot(input({ workouts }), at(26));
    expect(props).toMatchObject({ status: 'atRisk', chip: 'SATURDAY', weekLine: '2 to go by Sunday' });
  });

  it('says fresh start when the target is out of reach', () => {
    const workouts = [workout(14), workout(16), workout(18)];
    const props = buildSnapshot(input({ workouts }), at(26));
    expect(props.streak).toBeGreaterThan(0);
    expect(props).toMatchObject({ status: 'missed', weekLine: 'Fresh start Monday', chip: '' });
  });

  it('keeps up to three friends training now, linking to their profiles', () => {
    const friends = ['Maya Ray', 'Diego', 'Testpal', 'Zoe'].map((name, i) => ({ uid: `u${i}`, name, doing: i === 2 ? '' : 'Legs' }));
    const props = buildSnapshot(input({ workouts: [workout(22)], friends }), at(22));
    expect(props.friends.map((friend) => friend.name)).toEqual(['Maya', 'Diego', 'Testpal']);
    expect(props.friends[0]).toMatchObject({ initial: 'M', doing: 'Legs', url: 'upward://user/u0', color: '#FF2D55' });
    expect(props.friends[2].doing).toBe('Training');
    expect(buildSnapshot(input({ workouts: [workout(22)], friends }), at(22), false).friends).toEqual([]);
  });
});

describe('a workout in progress', () => {
  const active = { name: 'Push Day', startedAt: at(22, 9).getTime() };

  it('shows Training now with Resume instead of the next routine', () => {
    const props = buildSnapshot(input({ activeWorkout: active }), at(22, 9));
    expect(props.plan).toMatchObject({ label: 'TRAINING NOW', name: 'Push Day', cta: 'Resume', url: 'upward://workout' });
    expect(props.nextLine).toBe('Training now · Push Day');
  });

  it('falls back to the next routine once a never-closed workout is old', () => {
    const later = new Date(active.startedAt + ACTIVE_WORKOUT_TTL_MS + 1);
    expect(buildSnapshot(input({ activeWorkout: active }), later).plan?.label).not.toBe('TRAINING NOW');
    const entries = buildTimeline(input({ activeWorkout: active }), at(22, 9));
    const flip = entries.find((entry) => entry.date.getTime() === active.startedAt + ACTIVE_WORKOUT_TTL_MS);
    expect(flip?.props.plan?.label).not.toBe('TRAINING NOW');
    const times = entries.map((entry) => entry.date.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('the next workout', () => {
  it('rotates to the routine done least recently, never-done first', () => {
    expect(nextRoutine(ROUTINES, [])?.routine.id).toBe('saved-1');
    expect(nextRoutine(ROUTINES, [workout(21, 'Upper A')])?.routine.id).toBe('saved-2');
    expect(nextRoutine(ROUTINES, [workout(20, 'Lower A'), workout(21, 'upper a')])?.routine.id).toBe('saved-2');
    expect(nextRoutine(ROUTINES, [workout(20, 'Upper A'), workout(21, 'Lower A')])?.routine.id).toBe('saved-1');
  });

  it('repeats the last workout without routines, and has nothing with no history', () => {
    const next = nextRoutine([], [workout(21, 'Pull A', [['Pull-up', 0, 8], ['Row', 60, 10]])]);
    expect(next).toMatchObject({ startable: false, routine: { name: 'Pull A' } });
    expect(next?.routine.exercises).toHaveLength(2);
    expect(nextRoutine([], [])).toBeNull();
    const props = buildSnapshot(input({ routines: [], workouts: [workout(22, 'Pull A')] }), at(22));
    expect(props.plan?.url).toBe('upward://workout');
    expect(buildSnapshot(input({ routines: [] }), at(22)).plan).toBeNull();
  });

  it('is today on a reminder day not yet trained, else the next reminder day', () => {
    const base = { trainingDays: ['Mon', 'Wed', 'Fri'] as WidgetInput['trainingDays'] };
    // Monday, not trained yet.
    expect(buildSnapshot(input(base), at(21)).plan).toMatchObject({ label: 'TODAY', when: 'Today' });
    // Monday, trained: next is Wednesday.
    const trained = buildSnapshot(input({ ...base, workouts: [workout(21)] }), at(21));
    expect(trained.plan).toMatchObject({ label: 'NEXT · WEDNESDAY', when: 'Wednesday' });
    expect(trained.nextLine).toBe('Next: Lower A · Wednesday');
    // Tuesday (a rest day): tomorrow.
    expect(buildSnapshot(input(base), at(22)).plan).toMatchObject({ label: 'NEXT · TOMORROW' });
    // No reminder days: today until trained, then "next up".
    expect(buildSnapshot(input(), at(22)).plan?.label).toBe('TODAY');
    expect(buildSnapshot(input({ workouts: [workout(22)] }), at(22)).plan?.label).toBe('NEXT UP');
  });

  it('estimates exercises and minutes, and finds the headline set', () => {
    expect(routineDetail([{ sets: 4 }, { sets: 3 }])).toBe('2 exercises · about 25 min');
    expect(routineDetail([{ sets: 3 }])).toBe('1 exercise · about 15 min');
    const workouts = [workout(14, 'Upper A', [['Bench Press', 80, 8]]), workout(18, 'Upper A', [['bench press', 82.5, 8]])];
    expect(headlineSet(ROUTINES[0], workouts, 'kg')).toBe('bench press 82.5 kg × 8');
    expect(headlineSet(ROUTINES[1], workouts, 'kg')).toBe('');
  });
});

describe('latest PR', () => {
  it('is the newest set that beat every earlier workout, with the gain', () => {
    const workouts = [
      workout(10, 'Upper A', [['Bench Press', 80, 5], ['Squat', 100, 5]]),
      workout(14, 'Upper A', [['Bench Press', 82.5, 5]]),
      workout(18, 'Lower A', [['Squat', 105, 3]]),
      workout(21, 'Upper A', [['Bench Press', 85, 5]]),
      workout(22, 'Upper A', [['Bench Press', 85, 6]]),
    ];
    const pr = latestPr(workouts, 'kg');
    expect(pr).toEqual({ text: 'Bench Press 85 kg × 5', delta: '+2.5 kg', url: `upward://my-workouts/${workouts[3].id}` });
    expect(latestPr(workouts, 'lb')?.text).toBe('Bench Press 187.4 lb × 5');
  });

  it('counts reps for bodyweight moves, and has none for a single workout', () => {
    const workouts = [workout(14, 'Pull', [['Pull-up', 0, 8]]), workout(18, 'Pull', [['Pull-up', 0, 10]])];
    expect(latestPr(workouts, 'kg')).toMatchObject({ text: 'Pull-up × 10', delta: '+2 reps' });
    expect(latestPr([workouts[0]], 'kg')).toBeNull();
  });
});

describe('switching accounts', () => {
  const sources = (overrides: Partial<WidgetSources>): WidgetSources => ({
    uid: 'b',
    history: null,
    routines: null,
    friends: null,
    plan: { initial: 3, changes: [] },
    trainingDays: [],
    unit: 'kg',
    images: '',
    ...overrides,
  });

  it('drops anything loaded for another account', () => {
    const fromA = {
      history: { uid: 'a', workouts: [workout(22)] },
      routines: { uid: 'a', routines: ROUTINES },
      friends: { uid: 'a', people: [{ uid: 'x', name: 'Maya', doing: 'Legs' }] },
    };
    const resolved = resolveWidgetInput(sources(fromA));
    expect(resolved).toMatchObject({ account: 'loading', workouts: [], routines: [], friends: [] });
    expect(resolveWidgetInput(sources({ ...fromA, uid: null })).account).toBe('signedOut');
    expect(resolveWidgetInput(sources({ ...fromA, uid: 'a' }))).toMatchObject({ account: 'ready', routines: ROUTINES });
    const partial = resolveWidgetInput(sources({ ...fromA, history: { uid: 'b', workouts: [] } }));
    expect(partial).toMatchObject({ account: 'ready', routines: [], friends: [] });
  });

  it('pushes loading only to replace another account', () => {
    const loading = input({ account: 'loading' });
    expect(shouldPushWidgets(undefined, loading, 'a')).toBe(false);
    expect(shouldPushWidgets('a', loading, 'a')).toBe(false);
    expect(shouldPushWidgets('a', loading, 'b')).toBe(true);
    expect(shouldPushWidgets(null, loading, 'b')).toBe(true);
    expect(shouldPushWidgets(undefined, input({ account: 'signedOut' }), null)).toBe(true);
  });
});
