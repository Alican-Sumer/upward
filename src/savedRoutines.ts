// The user's own routines: built with Create a Routine or saved after a freestyle workout.
// Kept in memory for instant updates and written through to the device's SQLite database,
// so they're still there next time the app opens.

import { useSyncExternalStore } from 'react';

import type { Routine } from './routines';
import { deleteStoredRoutine, loadSavedRoutines, persistRoutine } from './workoutHistory';

let saved: Routine[] = [];
const listeners = new Set<() => void>();
// Database row ids, by routine id, for routines saved in this session (still being written).
const rowIds = new Map<string, Promise<number>>();
const pendingRoutineIds = new Set<string>();

function publish(next: Routine[]) {
  // A fresh array each time: useSyncExternalStore compares snapshots by identity.
  saved = next;
  listeners.forEach((listener) => listener());
}

// Load what's on the device once, at startup. Anything saved before that finishes is kept
// in front, and its write waits for the load so it can't be read back twice.
const loaded = loadSavedRoutines()
  .then((stored) => publish([...saved, ...stored]))
  .catch((error) => console.warn('Could not load saved routines', error));

export function saveRoutine(routine: Routine) {
  publish([routine, ...saved]);
  const rowId = loaded.then(() => persistRoutine(routine));
  rowIds.set(routine.id, rowId);
  pendingRoutineIds.add(routine.id);
  rowId
    .then(() => pendingRoutineIds.delete(routine.id))
    .catch((error) => {
      pendingRoutineIds.delete(routine.id);
      console.warn('Could not save the routine', error);
    });
}

export async function refreshSavedRoutines(userId: string) {
  const stored = await loadSavedRoutines(userId);
  const pending = saved.filter((routine) => pendingRoutineIds.has(routine.id));
  publish([...pending, ...stored]);
}

/** Removes a routine from Your Routines and from the device. */
export function deleteRoutine(id: string) {
  publish(saved.filter((routine) => routine.id !== id));
  const stored = /^saved-(\d+)$/.exec(id);
  const rowId = stored ? Promise.resolve(Number(stored[1])) : rowIds.get(id);
  rowIds.delete(id);
  rowId
    ?.then((row) => deleteStoredRoutine(row))
    .catch((error) => console.warn('Could not delete the routine', error));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The user's own routines, newest first. Re-renders when one is saved or deleted. */
export function useSavedRoutines() {
  return useSyncExternalStore(
    subscribe,
    () => saved,
    () => saved,
  );
}
