// Lets a screen pause swiping between tabs while a finger is on something that drags
// vertically (the Workout tab's calendar). The tab pager is native and would otherwise
// take over any drag that wanders a little sideways, cancelling the drag the user meant.

import { useSyncExternalStore } from 'react';

let holds = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Pauses tab swiping until the returned function is called (safe to call more than once). */
export function holdTabSwipe(): () => void {
  holds += 1;
  if (holds === 1) emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds === 0) emit();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether something has paused tab swiping. */
export function useTabSwipeHeld() {
  return useSyncExternalStore(subscribe, () => holds > 0);
}
