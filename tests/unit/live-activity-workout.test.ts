import { describe, expect, it } from 'vitest';

import {
  evaluateSleepReadiness,
  type IntraSessionBackOff,
  type LayoffAdjustment,
  type ProgressionRecommendation,
} from '../../shared/progression';
import {
  buildWorkoutActivityProps,
  buildWorkoutSummaryProps,
  isSleepShieldHold,
  parseWorkoutTarget,
  pickCoach,
  WORKOUT_STALE_AFTER_MS,
  type WorkoutSnapshot,
  workoutPhase,
  workoutStaleDate,
} from '../../src/liveActivities/workoutState';

const T0 = Date.UTC(2026, 11, 22, 18, 0, 0);
const SLEEP_NOTE = evaluateSleepReadiness([5, 5, 5]).note!;

const rec = (over: Partial<ProgressionRecommendation> = {}): ProgressionRecommendation => ({
  action: 'addReps',
  mode: 'dynamicDouble',
  weight: 80,
  reps: 8,
  targetRir: 2,
  headline: 'Aim for 8 reps',
  reason: 'Building reps.',
  celebrate: false,
  referenceE1rm: 100,
  ...over,
});

const backOff: IntraSessionBackOff = {
  suggestedWeight: 90,
  dropPct: 10,
  suggestedRestBumpSeconds: 60,
  headline: 'Lighten to 90 kg?',
  reason: 'Reps dropped 38% — a −10% drop keeps the next set sharp.',
};

const layoff: LayoffAdjustment = {
  daysSinceLast: 26,
  reductionPct: 10,
  adjustedWeight: 45,
  headline: 'Welcome back · 45 kg',
  reason: 'It’s been 26 days — easing −10% keeps your return smooth.',
};

function snap(over: Partial<WorkoutSnapshot> = {}): WorkoutSnapshot {
  return {
    routine: 'Upper A',
    startedAt: T0,
    unit: 'kg',
    freestyle: false,
    current: {
      name: 'Bench press',
      exerciseNumber: 3,
      exerciseCount: 6,
      setNumber: 3,
      setCount: 5,
      weight: 80,
      reps: 8,
      timed: false,
    },
    allDone: false,
    rest: null,
    lastSetAt: T0,
    recommendation: null,
    backOff: null,
    layoff: null,
    sleepShield: false,
    askEffort: false,
    img: '',
    ...over,
  };
}

const rest = (startedAt: number, seconds: number) => ({ startedAt, endsAt: startedAt + seconds * 1000 });

describe('workout activity states', () => {
  it('rest: REST · SET 3 OF 5, next target, system-timer window, +15s and Skip rest', () => {
    const s = snap({ rest: rest(T0 + 60_000, 150) });
    const props = buildWorkoutActivityProps(s, T0 + 120_000);
    expect(props).toMatchObject({
      v: 1,
      phase: 'rest',
      label: 'REST · SET 3 OF 5',
      shortLabel: 'SET 3 OF 5',
      title: 'Bench press',
      detail: 'Next: 80 kg × 8',
      restStartedAt: T0 + 60_000,
      restEndsAt: T0 + 210_000,
      restTotal: 'of 2:30',
      secondary: { label: '+15s', target: 'add-15' },
      primary: { label: 'Skip rest', target: 'skip-rest' },
      goLabel: 'GO · SET 3 OF 5',
      goTitle: 'Bench press 80 kg × 8',
    });
    // The countdown ticks on its own: nothing time-dependent changes during the rest.
    expect(buildWorkoutActivityProps(s, T0 + 200_000)).toEqual(props);
  });

  it('rest over: GO, counting up from the rest end, with Done set', () => {
    const props = buildWorkoutActivityProps(snap({ rest: rest(T0, 90) }), T0 + 102_000);
    expect(props.phase).toBe('ready');
    expect(props.label).toBe('GO · SET 3 OF 5');
    expect(props.restEndsAt).toBe(T0 + 90_000);
    expect(props.primary).toEqual({ label: 'Done set', target: 'done-set' });
    expect(props.secondary).toBeNull();
  });

  it('active between sets: routine · exercise position, set line, Done set, pips', () => {
    const props = buildWorkoutActivityProps(
      snap({ current: { ...snap().current!, name: 'Incline DB press', setNumber: 2, setCount: 4, weight: 26, reps: 10 } }),
      T0 + 60_000,
    );
    expect(props).toMatchObject({
      phase: 'active',
      label: 'UPPER A · 3 OF 6',
      shortLabel: 'EXERCISE 3 OF 6',
      title: 'Incline DB press',
      detail: 'Set 2 of 4 · 26 kg × 10',
      primary: { label: 'Done set', target: 'done-set' },
      pipsDone: 1,
      pipsTotal: 4,
      startedAt: T0,
    });
  });

  it('freestyle has no plan: no "of N", no pips', () => {
    const props = buildWorkoutActivityProps(
      snap({ freestyle: true, current: { ...snap().current!, setCount: 0, exerciseNumber: 2 }, rest: rest(T0, 60) }),
      T0 + 1000,
    );
    expect(props.label).toBe('REST · SET 3');
    expect(props.pipsTotal).toBe(0);
  });

  it('nothing in progress: no Done set', () => {
    const props = buildWorkoutActivityProps(snap({ current: null, allDone: true }), T0);
    expect(props.title).toBe('All sets done');
    expect(props.primary).toBeNull();
  });

  it('timed sets and bodyweight read naturally', () => {
    const props = buildWorkoutActivityProps(
      snap({ current: { ...snap().current!, name: 'Plank', weight: 0, reps: 45, timed: true }, rest: rest(T0, 60) }),
      T0,
    );
    expect(props.detail).toBe('Next: 45 s');
  });

  it('transitions rest → over → set done → active → summary', () => {
    const resting = snap({ rest: rest(T0, 90), lastSetAt: T0 });
    expect(workoutPhase(resting, T0 + 10_000)).toBe('rest');
    expect(workoutPhase(resting, T0 + 90_000)).toBe('ready');
    // Done set with no rest following (e.g. rest timer off) → active.
    expect(workoutPhase(snap({ rest: null }), T0 + 95_000)).toBe('active');
    const summary = buildWorkoutSummaryProps(snap(), { durationMs: 54 * 60_000 + 12_000, volume: 6840, sets: 18, beaten: 0 });
    expect(summary).toMatchObject({
      phase: 'ended',
      label: 'WORKOUT SAVED',
      title: 'Upper A',
      summary: [
        { value: '54:12', label: 'time' },
        { value: '6,840 kg', label: 'volume' },
        { value: '18', label: 'sets' },
      ],
      primary: null,
      coach: null,
    });
  });

  it('summary counts the sets that beat their target (gold "Workout done")', () => {
    const summary = buildWorkoutSummaryProps(snap(), { durationMs: 58 * 60_000, volume: 6420, sets: 18, beaten: 3 });
    expect(summary.coach).toMatchObject({ kind: 'done', tone: 'gold', chip: 'DONE · 58 MIN', target: '3 sets', island: '3 beat' });
  });

  it('stale date: rest end while resting (so the layout flips to GO alone), else 90 min after the last set', () => {
    const s = snap({ rest: rest(T0, 90), lastSetAt: T0 });
    expect(workoutStaleDate(s, T0 + 1000).getTime()).toBe(T0 + 90_000);
    expect(workoutStaleDate(s, T0 + 95_000).getTime()).toBe(T0 + WORKOUT_STALE_AFTER_MS);
    expect(workoutStaleDate(snap({ lastSetAt: T0 + 5000 }), T0).getTime()).toBe(T0 + 5000 + WORKOUT_STALE_AFTER_MS);
  });
});

describe('progression coach states', () => {
  const levelUp = rec({ action: 'increaseLoad', celebrate: true, weight: 82.5, reps: 8, headline: 'Level up! +2.5 kg', reason: 'You hit 10 reps with 2 left in the tank.' });

  it('level-up (increaseLoad + celebrate) shows in gold with the engine target', () => {
    expect(pickCoach(snap({ recommendation: levelUp }))).toEqual({
      kind: 'levelUp',
      tone: 'gold',
      chip: 'LEVEL UP',
      pill: 'Level up! +2.5 kg',
      target: '82.5 kg × 8',
      reason: 'You hit 10 reps with 2 left in the tank.',
      island: '',
    });
    // An increaseLoad that isn't a celebration isn't gold.
    expect(pickCoach(snap({ recommendation: rec({ action: 'increaseLoad', celebrate: false }) }))).toBeNull();
  });

  it('back-off uses the engine suggestion, and its control applies it', () => {
    const s = snap({ backOff, rest: rest(T0, 150) });
    expect(pickCoach(s)).toMatchObject({ kind: 'backOff', tone: 'amber', pill: 'Lighten to 90 kg?', target: '90 kg × 8', island: '−10%' });
    expect(pickCoach(s)!.reason).toContain('Rest +60 s.');
    const props = buildWorkoutActivityProps(s, T0);
    expect(props.primary).toEqual({ label: 'Lighten to 90 kg', target: 'apply-backoff' });
    expect(props.secondary?.target).toBe('add-15');
  });

  it('sleep shield: only when recommendNextSet held the lift for sleep', () => {
    const hold = rec({ action: 'hold', headline: 'Hold 140 kg', weight: 140, reps: 5, reason: SLEEP_NOTE });
    expect(isSleepShieldHold(hold, true)).toBe(true);
    expect(isSleepShieldHold(hold, false)).toBe(false);
    expect(isSleepShieldHold(rec({ action: 'hold', reason: 'Stalled.' }), true)).toBe(false);
    expect(pickCoach(snap({ recommendation: hold, sleepShield: true }))).toMatchObject({
      kind: 'sleep',
      tone: 'violet',
      chip: 'SLEEP SHIELD',
      pill: 'Hold 140 kg',
      target: '140 kg × 5',
      reason: SLEEP_NOTE,
    });
  });

  it('welcome back only on the first set back', () => {
    const first = snap({ layoff, current: { ...snap().current!, setNumber: 1, weight: 45 } });
    expect(pickCoach(first)).toMatchObject({ kind: 'welcomeBack', pill: 'Welcome back · 45 kg', target: '45 kg × 8', island: '−10%' });
    expect(pickCoach(snap({ layoff }))).toBeNull();
  });

  it('effort check-in replaces the controls with Max · Tough · Sweet · Smooth', () => {
    const props = buildWorkoutActivityProps(snap({ askEffort: true, rest: rest(T0, 90) }), T0);
    expect(props.askEffort).toBe(true);
    expect(props.coach).toMatchObject({ kind: 'effort', island: 'Effort?' });
    expect(props.primary).toBeNull();
    expect(props.secondary).toBeNull();
  });

  it('priority when several apply: effort > back-off > welcome back > level-up > sleep', () => {
    const all = snap({
      askEffort: true,
      backOff,
      layoff,
      recommendation: levelUp,
      sleepShield: true,
      current: { ...snap().current!, setNumber: 1 },
    });
    expect(pickCoach(all)?.kind).toBe('effort');
    expect(pickCoach({ ...all, askEffort: false })?.kind).toBe('backOff');
    expect(pickCoach({ ...all, askEffort: false, backOff: null })?.kind).toBe('welcomeBack');
    expect(pickCoach({ ...all, askEffort: false, backOff: null, layoff: null })?.kind).toBe('levelUp');
    expect(pickCoach({ ...all, askEffort: false, backOff: null, layoff: null, recommendation: rec({ reason: SLEEP_NOTE, action: 'hold' }) })?.kind).toBe('sleep');
  });

  it('the sleep shield chip stays while another coach state shows', () => {
    const props = buildWorkoutActivityProps(snap({ sleepShield: true, backOff, recommendation: rec() }), T0);
    expect(props.coach?.kind).toBe('backOff');
    expect(props.shield).toBe(true);
  });

  it('stays well under the 4 KB ActivityKit payload', () => {
    const props = buildWorkoutActivityProps(snap({ backOff, sleepShield: true, rest: rest(T0, 150), img: 'file:///var/mobile/Containers/Shared/AppGroup/0000/ExpoWidgets/upward-v1/' }), T0);
    expect(JSON.stringify(props).length).toBeLessThan(2000);
  });
});

describe('button targets', () => {
  it('parses every control the layouts send', () => {
    expect(parseWorkoutTarget('add-15')).toEqual({ type: 'addRest', seconds: 15 });
    expect(parseWorkoutTarget('skip-rest')).toEqual({ type: 'skipRest' });
    expect(parseWorkoutTarget('done-set')).toEqual({ type: 'doneSet' });
    expect(parseWorkoutTarget('apply-backoff')).toEqual({ type: 'applyBackOff' });
    expect(parseWorkoutTarget('effort-2')).toEqual({ type: 'effort', rir: 2 });
    expect(parseWorkoutTarget('effort-9')).toBeNull();
    expect(parseWorkoutTarget('cheer:abc')).toBeNull();
  });
});
