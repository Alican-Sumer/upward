// The rest-over notification's content and its +30 s, as pure functions (restOver.ts schedules).

import { LEVELS, LOCAL_CATEGORIES, LOCAL_IDS, THREADS, type LocalNote } from './ids';

export type RestOverInput = {
  /** When rest ends (ms epoch). */
  endsAt: number;
  exercise: string;
  /** The set coming up, 1-based. */
  setNumber: number;
  setCount: number;
  /** The next set's target, e.g. "80 kg × 8". */
  nextTarget?: string;
};

export const ADD_REST_MS = 30_000;

export function restOverNote(input: RestOverInput): LocalNote {
  const target = input.nextTarget?.trim();
  return {
    id: LOCAL_IDS.restOver,
    kind: 'restOver',
    title: 'Rest’s over',
    // Freestyle workouts have no planned set count (setCount 0).
    body: `Set ${input.setNumber}${input.setCount > 0 ? ` of ${input.setCount}` : ''} is ready. ${input.exercise}${target ? `, ${target}` : ''}.`,
    path: '/workout',
    fireAt: input.endsAt,
    threadId: THREADS.rest,
    level: LEVELS.restOver,
    categoryId: LOCAL_CATEGORIES.restOver,
    actionLabel: 'Start set',
    extra: {
      exercise: input.exercise,
      setNumber: input.setNumber,
      setCount: input.setCount,
      ...(target ? { nextTarget: target } : {}),
      endsAt: input.endsAt,
    },
  };
}

/** The rest input again from a delivered notification's data (for +30 s). */
export function restInputFromData(data: Record<string, unknown> | null | undefined): RestOverInput | null {
  if (!data) return null;
  const { exercise, setNumber, setCount, nextTarget, endsAt } = data;
  if (typeof exercise !== 'string' || typeof setNumber !== 'number' || typeof setCount !== 'number') return null;
  return {
    exercise,
    setNumber,
    setCount,
    endsAt: typeof endsAt === 'number' ? endsAt : Date.now(),
    ...(typeof nextTarget === 'string' ? { nextTarget } : {}),
  };
}

/**
 * +30 s: the new end of rest. Pressed after rest was already over (the usual case, from the
 * delivered notification), the 30 s count from now; pressed early, from the current end.
 */
export function extendRest(endsAt: number, now: number): number {
  return Math.max(endsAt, now) + ADD_REST_MS;
}
