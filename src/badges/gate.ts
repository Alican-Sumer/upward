import { useEffect, useSyncExternalStore } from 'react';

/**
 * Whether a full-screen workout flow (start menu, live workout, Party Queue lobby) is up.
 * The tabs report it; the badge unlock waits until it's down.
 */
let workoutFlowActive = false;
const listeners = new Set<() => void>();

function setWorkoutFlowActive(active: boolean) {
  if (workoutFlowActive === active) return;
  workoutFlowActive = active;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReportWorkoutFlow(active: boolean) {
  useEffect(() => {
    setWorkoutFlowActive(active);
  }, [active]);
  useEffect(() => () => setWorkoutFlowActive(false), []);
}

export function useWorkoutFlowActive() {
  return useSyncExternalStore(subscribe, () => workoutFlowActive);
}
