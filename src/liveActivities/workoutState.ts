// Pure builders from the live workout screen's state to the Workout Live Activity's props.
// No React Native or native imports, so the state machine is unit-testable.

import {
  evaluateSleepReadiness,
  type IntraSessionBackOff,
  type LayoffAdjustment,
  type ProgressionRecommendation,
} from '../../shared/progression';
import type {
  ActivityCoach,
  ActivityControl,
  SummaryStat,
  WorkoutActivityProps,
  WorkoutPhase,
} from './types';

/** The board's "Stale after": 90 min with no sets fades the activity. */
export const WORKOUT_STALE_AFTER_MS = 90 * 60 * 1000;
/** The ended summary leaves the Lock Screen after 15 minutes. */
export const SUMMARY_DISMISS_MS = 15 * 60 * 1000;
/** The effort check-in disappears after 20 s if it isn't answered. */
export const EFFORT_PROMPT_MS = 20 * 1000;

/** Interaction targets the activity's buttons send to the app. */
export const WORKOUT_TARGETS = {
  addRest: 'add-15',
  skipRest: 'skip-rest',
  doneSet: 'done-set',
  applyBackOff: 'apply-backoff',
  /** `effort-0` … `effort-3`: Max, Tough, Sweet, Smooth. */
  effort: (rir: number) => `effort-${rir}`,
} as const;

export const EFFORT_OPTIONS = [
  { rir: 0, label: 'Max', sub: '0 left' },
  { rir: 1, label: 'Tough', sub: '1 left' },
  { rir: 2, label: 'Sweet', sub: '2 left' },
  { rir: 3, label: 'Smooth', sub: '3+ left' },
] as const;

export type WorkoutSnapshot = {
  routine: string;
  startedAt: number;
  unit: 'kg' | 'lb';
  freestyle: boolean;
  /** The set coming up, or null when nothing is in progress (all done / empty freestyle queue). */
  current: {
    name: string;
    /** 1-based. */
    exerciseNumber: number;
    exerciseCount: number;
    /** 1-based, the set you're about to do. */
    setNumber: number;
    /** Planned sets on this exercise; 0 in freestyle (no plan). */
    setCount: number;
    weight: number;
    reps: number;
    timed: boolean;
  } | null;
  /** All planned sets are done (vs. an empty freestyle queue). */
  allDone: boolean;
  rest: { startedAt: number; endsAt: number } | null;
  /** When the last set was logged (or the workout started), for the 90-minute stale date. */
  lastSetAt: number;
  /** The engine's outputs, exactly as the screen shows them. */
  recommendation: ProgressionRecommendation | null;
  backOff: IntraSessionBackOff | null;
  layoff: LayoffAdjustment | null;
  /** recommendNextSet held this lift because of short sleep (see isSleepShieldHold). */
  sleepShield: boolean;
  /** A set was just logged without an effort rating on a lift where RIR drives the target. */
  askEffort: boolean;
  img: string;
};

export type WorkoutSummary = {
  durationMs: number;
  volume: number;
  sets: number;
  /** Sets that beat their engine target (beatTarget). */
  beaten: number;
};

function fmtWeight(weight: number, unit: 'kg' | 'lb') {
  if (weight === 0) return 'BW';
  return `${Number.isInteger(weight) ? weight : weight.toFixed(1)} ${unit}`;
}

/** "80 kg × 8", "45 s", "20 kg × 45 s". */
export function formatSet(weight: number, reps: number, unit: 'kg' | 'lb', timed = false) {
  if (timed) return weight > 0 ? `${fmtWeight(weight, unit)} × ${reps} s` : `${reps} s`;
  return `${fmtWeight(weight, unit)} × ${reps}`;
}

/** "54:12" or "1:04:12". */
export function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

function formatRestTotal(ms: number) {
  const total = Math.round(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatVolume(volume: number, unit: 'kg' | 'lb') {
  return `${String(Math.round(volume)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} ${unit}`;
}

/** The engine's sleep-shield note (the reason recommendNextSet gives when short sleep holds a lift). */
const SLEEP_SHIELD_NOTE = evaluateSleepReadiness([0, 0, 0]).note;

/** recommendNextSet held this lift because of short sleep (compound lifts only, never lowers weight). */
export function isSleepShieldHold(recommendation: ProgressionRecommendation | null, lowReadiness: boolean) {
  return lowReadiness && recommendation !== null && recommendation.reason === SLEEP_SHIELD_NOTE;
}

/** Where the workout is, at `now`. */
export function workoutPhase(snapshot: Pick<WorkoutSnapshot, 'rest'>, now: number): WorkoutPhase {
  if (!snapshot.rest) return 'active';
  return now < snapshot.rest.endsAt ? 'rest' : 'ready';
}

/**
 * The coach state to show when several apply. The effort check-in is asked right now and
 * times out, so it leads; then the actionable back-off; welcome back on the first set back;
 * the gold level-up; and the sleep shield (which also keeps its own chip, see `shield`).
 */
export function pickCoach(snapshot: WorkoutSnapshot): ActivityCoach | null {
  const { current, unit, recommendation, backOff, layoff } = snapshot;
  if (snapshot.askEffort) {
    return {
      kind: 'effort',
      tone: 'blue',
      chip: 'HOW DID IT FEEL',
      pill: 'Reps left?',
      target: '',
      reason: 'Tap how many reps you had left. It tunes your next targets.',
      island: 'Effort?',
    };
  }
  if (backOff && current) {
    return {
      kind: 'backOff',
      tone: 'amber',
      chip: 'BACK-OFF',
      pill: backOff.headline,
      target: formatSet(backOff.suggestedWeight, current.reps, unit, current.timed),
      reason: `${backOff.reason} Rest +${backOff.suggestedRestBumpSeconds} s.`,
      island: `−${backOff.dropPct}%`,
    };
  }
  if (layoff && current && current.setNumber === 1) {
    return {
      kind: 'welcomeBack',
      tone: 'blue',
      chip: 'WELCOME BACK',
      pill: layoff.headline,
      target: formatSet(layoff.adjustedWeight, current.reps, unit, current.timed),
      reason: layoff.reason,
      island: `−${layoff.reductionPct}%`,
    };
  }
  if (recommendation && recommendation.action === 'increaseLoad' && recommendation.celebrate) {
    return {
      kind: 'levelUp',
      tone: 'gold',
      chip: 'LEVEL UP',
      pill: recommendation.headline,
      target: formatSet(recommendation.weight, recommendation.reps, unit),
      reason: recommendation.reason,
      island: '',
    };
  }
  if (snapshot.sleepShield && recommendation) {
    return {
      kind: 'sleep',
      tone: 'violet',
      chip: 'SLEEP SHIELD',
      pill: recommendation.headline,
      target: formatSet(recommendation.weight, recommendation.reps, unit),
      reason: recommendation.reason,
      island: '',
    };
  }
  return null;
}

function setOf(current: NonNullable<WorkoutSnapshot['current']>) {
  return current.setCount > 0
    ? `SET ${current.setNumber} OF ${current.setCount}`
    : `SET ${current.setNumber}`;
}

/** The activity's props for the workout as it is at `now`. */
export function buildWorkoutActivityProps(snapshot: WorkoutSnapshot, now: number): WorkoutActivityProps {
  const { current, unit, rest } = snapshot;
  const phase = workoutPhase(snapshot, now);
  const coach = pickCoach(snapshot);
  const routineCaps = snapshot.routine.toUpperCase();
  const planned = current ? formatSet(current.weight, current.reps, unit, current.timed) : '';
  const sets = current ? setOf(current) : '';

  let label: string;
  let shortLabel: string;
  let title: string;
  let detail: string;
  if (phase === 'rest' && current) {
    label = `REST · ${sets}`;
    shortLabel = sets;
    title = current.name;
    detail = `Next: ${planned}`;
  } else if (current) {
    const position = snapshot.freestyle
      ? `EXERCISE ${current.exerciseNumber}`
      : `${current.exerciseNumber} OF ${current.exerciseCount}`;
    label = phase === 'ready' ? `GO · ${sets}` : `${routineCaps} · ${position}`;
    shortLabel = snapshot.freestyle
      ? `EXERCISE ${current.exerciseNumber}`
      : `EXERCISE ${current.exerciseNumber} OF ${current.exerciseCount}`;
    title = current.name;
    const setLine = current.setCount > 0
      ? `Set ${current.setNumber} of ${current.setCount}`
      : `Set ${current.setNumber}`;
    detail = `${setLine} · ${planned}`;
  } else {
    label = phase === 'rest' ? 'REST' : routineCaps;
    shortLabel = routineCaps;
    title = snapshot.allDone ? 'All sets done' : snapshot.routine;
    detail = snapshot.allDone ? 'Open Upward to finish your workout' : 'Open Upward to add an exercise';
  }

  const effort = snapshot.askEffort && current !== null;
  let secondary: ActivityControl | null = null;
  let primary: ActivityControl | null = null;
  if (!effort) {
    if (phase === 'rest') {
      secondary = { label: '+15s', target: WORKOUT_TARGETS.addRest };
      primary = snapshot.backOff
        ? { label: snapshot.backOff.headline.replace(/\?$/, ''), target: WORKOUT_TARGETS.applyBackOff }
        : { label: 'Skip rest', target: WORKOUT_TARGETS.skipRest };
    } else if (current) {
      if (snapshot.backOff) secondary = { label: 'Lighten', target: WORKOUT_TARGETS.applyBackOff };
      primary = { label: 'Done set', target: WORKOUT_TARGETS.doneSet };
    }
  }

  const pipsTotal = current && current.setCount > 0 ? Math.min(current.setCount, 8) : 0;
  return {
    v: 1,
    phase,
    img: snapshot.img,
    routine: snapshot.routine,
    label,
    shortLabel,
    title,
    detail,
    goLabel: current ? `GO · ${sets}` : 'GO',
    goTitle: current ? `${current.name} ${planned}` : '',
    startedAt: snapshot.startedAt,
    restStartedAt: rest ? rest.startedAt : 0,
    restEndsAt: rest ? rest.endsAt : 0,
    restTotal: rest ? `of ${formatRestTotal(rest.endsAt - rest.startedAt)}` : '',
    pipsDone: current && pipsTotal > 0 ? Math.min(current.setNumber - 1, pipsTotal) : 0,
    pipsTotal,
    coach,
    shield: snapshot.sleepShield,
    askEffort: effort,
    secondary,
    primary,
    summary: [],
  };
}

/** The final "WORKOUT SAVED" props the activity ends with. */
export function buildWorkoutSummaryProps(
  snapshot: Pick<WorkoutSnapshot, 'routine' | 'startedAt' | 'unit' | 'img'>,
  summary: WorkoutSummary,
): WorkoutActivityProps {
  const stats: SummaryStat[] = [
    { value: formatDuration(summary.durationMs), label: 'time' },
    { value: formatVolume(summary.volume, snapshot.unit), label: 'volume' },
    { value: String(summary.sets), label: summary.sets === 1 ? 'set' : 'sets' },
  ];
  const minutes = Math.max(1, Math.round(summary.durationMs / 60000));
  const coach: ActivityCoach | null = summary.beaten > 0
    ? {
        kind: 'done',
        tone: 'gold',
        chip: `DONE · ${minutes} MIN`,
        pill: 'Targets beaten',
        target: `${summary.beaten} ${summary.beaten === 1 ? 'set' : 'sets'}`,
        reason: '',
        island: `${summary.beaten} beat`,
      }
    : null;
  return {
    v: 1,
    phase: 'ended',
    img: snapshot.img,
    routine: snapshot.routine,
    label: 'WORKOUT SAVED',
    shortLabel: 'WORKOUT SAVED',
    title: snapshot.routine,
    detail: '',
    goLabel: '',
    goTitle: '',
    startedAt: snapshot.startedAt,
    restStartedAt: 0,
    restEndsAt: 0,
    restTotal: '',
    pipsDone: 0,
    pipsTotal: 0,
    coach,
    shield: false,
    askEffort: false,
    secondary: null,
    primary: null,
    summary: stats,
  };
}

/**
 * When the system may treat the activity as out of date. During rest that's the rest's end:
 * the layout reads `isStale` to flip to "GO" with no app update. Otherwise 90 min after the
 * last set, when it fades and asks to finish in the app.
 */
export function workoutStaleDate(snapshot: Pick<WorkoutSnapshot, 'rest' | 'lastSetAt'>, now: number) {
  if (snapshot.rest && now < snapshot.rest.endsAt) return new Date(snapshot.rest.endsAt);
  return new Date(snapshot.lastSetAt + WORKOUT_STALE_AFTER_MS);
}

/** Parses an interaction target from the workout activity. */
export type WorkoutAction =
  | { type: 'addRest'; seconds: number }
  | { type: 'skipRest' }
  | { type: 'doneSet' }
  | { type: 'applyBackOff' }
  | { type: 'effort'; rir: number };

export function parseWorkoutTarget(target: string): WorkoutAction | null {
  if (target === WORKOUT_TARGETS.addRest) return { type: 'addRest', seconds: 15 };
  if (target === WORKOUT_TARGETS.skipRest) return { type: 'skipRest' };
  if (target === WORKOUT_TARGETS.doneSet) return { type: 'doneSet' };
  if (target === WORKOUT_TARGETS.applyBackOff) return { type: 'applyBackOff' };
  const effort = /^effort-([0-3])$/.exec(target);
  if (effort) return { type: 'effort', rir: Number(effort[1]) };
  return null;
}
