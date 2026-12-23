// The workout open in the app right now, for the widgets: while one runs, the Home Screen widgets
// say so ("Training now", with Resume) instead of offering the next routine.

import { useEffect, useSyncExternalStore } from 'react';

export type ActiveWorkout = { name: string; startedAt: number };

let current: ActiveWorkout | null = null;
const listeners = new Set<() => void>();

function setActiveWorkout(next: ActiveWorkout | null) {
  if (current === next || (current && next && current.name === next.name && current.startedAt === next.startedAt)) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reports the open workout (null when none). Call from the one place that owns it. */
export function useReportActiveWorkout(workout: ActiveWorkout | null) {
  const name = workout?.name ?? null;
  const startedAt = workout?.startedAt ?? null;
  useEffect(() => {
    setActiveWorkout(name !== null && startedAt !== null ? { name, startedAt } : null);
  }, [name, startedAt]);
  useEffect(() => () => setActiveWorkout(null), []);
}

export function useActiveWorkout() {
  return useSyncExternalStore(subscribe, () => current);
}
