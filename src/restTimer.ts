// The rest countdown between sets. Pure timing: everything is worked out from timestamps,
// so the countdown stays right while the app is in the background.

import { EXERCISES, type ExerciseCategory } from './exerciseLibrary';
import { isCompoundExercise } from '../shared/exerciseMeta';
import type { Exercise } from './routines';

export const REST_STEP_SECONDS = 15;
export const MIN_REST_SECONDS = 15;
export const MAX_REST_SECONDS = 10 * 60;
/** The range a routine's per-exercise rest can be set to in the routine editor. */
export const ROUTINE_REST_MIN_SECONDS = 30;
export const ROUTINE_REST_MAX_SECONDS = 5 * 60;
/** How long the "Go!" message stays up once rest is over. */
export const REST_DONE_SHOWN_MS = 6000;

/** Preference keys (stored with savePreference). */
export const REST_TIMER_PREFERENCE = 'restTimer';

export type RestState = {
  /** The exercise just done, whose rest this is. */
  exercise: string;
  startedAt: number;
  durationMs: number;
  /**
   * What a full ring stands for: the rest's length when it started, grown only if more time
   * than that is ever left. Drawing the time left against this fixed scale makes every +15 s
   * or −15 s move the ring by the same amount, wherever in the rest it's tapped.
   */
  scaleMs?: number;
};

const byName = new Map(EXERCISES.map((item) => [item.name.toLowerCase(), item]));
const byId = new Map(EXERCISES.map((item) => [item.id, item]));

function clampSeconds(seconds: number) {
  return Math.min(MAX_REST_SECONDS, Math.max(MIN_REST_SECONDS, seconds));
}

function roundToStep(seconds: number) {
  return Math.round(seconds / REST_STEP_SECONDS) * REST_STEP_SECONDS;
}

function categoryOf(exercise: Pick<Exercise, 'id' | 'name'>): ExerciseCategory | undefined {
  return (
    (exercise.id ? byId.get(exercise.id) : undefined) ?? byName.get(exercise.name.toLowerCase())
  )?.category;
}

/** Whether the target is a time or distance ("45 s", "10 min", "30 m") rather than reps. */
function isTimedTarget(reps: string) {
  return /\d\s*(s|sec|min|m)\b/i.test(reps);
}

/** The low end of a rep target: "6–8" → 6, "5 / 5 / 5+" → 5, "AMRAP" → null. */
export function lowReps(reps: string): number | null {
  const match = reps.match(/\d+/);
  return match ? Number(match[0]) : null;
}

/**
 * A sensible rest before the next set, in seconds: heavy, low-rep compound lifts get 2–3
 * minutes, accessories 60–90 seconds, timed holds and stretches less.
 */
export function defaultRestSeconds(exercise: Pick<Exercise, 'id' | 'name' | 'reps'>): number {
  const category = categoryOf(exercise);
  if (category === 'stretching') return 30;
  if (category === 'cardio') return 60;
  if (category === 'olympic' || category === 'strongman') return 180;
  if (isTimedTarget(exercise.reps)) return category === 'plyometrics' ? 90 : 60;

  const compound = isCompoundExercise(exercise.name);
  const reps = lowReps(exercise.reps);
  // AMRAP-style sets without a number go to failure: rest like a heavy set.
  if (reps === null) return compound ? 150 : 90;
  if (category === 'plyometrics') return 90;
  if (reps <= 5) return compound ? 180 : 120;
  if (reps <= 8) return compound ? 150 : 90;
  if (reps <= 12) return compound ? 120 : 75;
  return compound ? 90 : 60;
}

/**
 * A routine exercise's stored rest, cleaned up: a whole 15 s step from 0:30 to 5:00, or
 * undefined when there is none (or it isn't a usable number), meaning "use the advised rest".
 */
export function cleanRestSeconds(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(
    ROUTINE_REST_MAX_SECONDS,
    Math.max(ROUTINE_REST_MIN_SECONDS, roundToStep(value)),
  );
}

/** The rest a routine exercise is set to: the user's choice in the editor, or the advised rest. */
export function routineRestSeconds(
  exercise: Pick<Exercise, 'id' | 'name' | 'reps' | 'restSeconds'>,
): number {
  return cleanRestSeconds(exercise.restSeconds) ?? defaultRestSeconds(exercise);
}

/**
 * Rest for `exercise`: the user's adjusted time this session, then the rest set for it in the
 * routine, then the advised default.
 */
export function restSecondsFor(
  exercise: Pick<Exercise, 'id' | 'name' | 'reps' | 'restSeconds'>,
  overrides: ReadonlyMap<string, number>,
) {
  return overrides.get(exercise.name) ?? routineRestSeconds(exercise);
}

export function startRest(exercise: string, seconds: number, now: number): RestState {
  const durationMs = clampSeconds(seconds) * 1000;
  return { exercise, startedAt: now, durationMs, scaleMs: durationMs };
}

export function restRemainingMs(rest: RestState, now: number) {
  return Math.max(0, rest.startedAt + rest.durationMs - now);
}

/** A full ring's worth of rest, in ms (see RestState.scaleMs). */
export function restScaleMs(rest: RestState) {
  return Math.max(rest.scaleMs ?? rest.durationMs, rest.durationMs > 0 ? 1 : 0);
}

/**
 * 0 at the start of the rest, 1 when it's over: the time left against the rest's fixed scale,
 * so it moves in proportion to time added or taken away.
 */
export function restProgress(rest: RestState, now: number) {
  const scale = restScaleMs(rest);
  if (scale <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - restRemainingMs(rest, now) / scale));
}

/**
 * When the rest's ring and bar start from: the end, less a full scale. The Live Activity draws
 * its countdown bar from this to the end, so it moves in step with the in-app ring.
 */
export function restScaleStartsAt(rest: RestState) {
  return restEndsAt(rest) - restScaleMs(rest);
}

/** Moves a rest's end to `endsAt` (as the rest-over notification's +30 s does). */
export function extendRestTo(rest: RestState, endsAt: number, now: number): RestState {
  const durationMs = Math.max(rest.durationMs, endsAt - rest.startedAt);
  const left = Math.max(0, rest.startedAt + durationMs - now);
  return { ...rest, durationMs, scaleMs: Math.max(restScaleMs(rest), left) };
}

export function restEndsAt(rest: RestState) {
  return rest.startedAt + rest.durationMs;
}

export function isRestOver(rest: RestState, now: number) {
  return now >= restEndsAt(rest);
}

/**
 * Adds (or with a negative number, takes away) time from a running rest, working on the time
 * that's left: +15 s always leaves 15 s more, −15 s always leaves 15 s less. Taking away more
 * than is left ends the rest now. At most MAX_REST_SECONDS can be left.
 */
export function adjustRest(rest: RestState, deltaSeconds: number, now: number): RestState {
  const elapsed = Math.min(rest.durationMs, Math.max(0, now - rest.startedAt));
  const left = Math.min(
    MAX_REST_SECONDS * 1000,
    Math.max(0, restRemainingMs(rest, now) + deltaSeconds * 1000),
  );
  // The scale only grows, when more is left than a full ring: below that, each step is the
  // same slice of the ring.
  return { ...rest, durationMs: elapsed + left, scaleMs: Math.max(restScaleMs(rest), left) };
}

/** The whole rest length to remember for the exercise after an adjustment, in seconds. */
export function restTotalSeconds(rest: RestState) {
  return clampSeconds(roundToStep(rest.durationMs / 1000));
}

/** "1:30", counting the last part-second as a whole one so it reads 0:01 until it's over. */
export function formatRest(ms: number) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "Rest timer, 1 minute 30 seconds left". */
export function restAccessibilityLabel(ms: number) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  if (total === 0) return 'Rest timer, rest is over';
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const parts = [
    minutes > 0 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : '',
    seconds > 0 ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` : '',
  ].filter(Boolean);
  return `Rest timer, ${parts.join(' ')} left`;
}
