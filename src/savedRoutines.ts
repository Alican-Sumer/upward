import { useSyncExternalStore } from 'react';

import type { Routine } from './routines';
import { deleteStoredRoutine, getWorkoutDataUser, loadSavedRoutines, persistRoutine } from './workoutHistory';

let saved: Routine[] = [];
const listeners = new Set<() => void>();
let readRevision = 0;

function publish(next: Routine[]) {
  saved = next;
  listeners.forEach((listener) => listener());
}

export function clearSavedRoutines() {
  readRevision += 1;
  publish([]);
}

export async function refreshSavedRoutines(userId: string) {
  if (getWorkoutDataUser() !== userId) return;
  const revision = ++readRevision;
  const stored = await loadSavedRoutines(userId);
  if (revision === readRevision && getWorkoutDataUser() === userId) publish(stored);
}

export function saveRoutine(routine: Routine) {
  const userId = getWorkoutDataUser();
  if (!userId) return;
  void persistRoutine(routine, userId)
    .then(() => refreshSavedRoutines(userId))
    .catch((error) => console.warn('Could not save the routine', error));
}

export function deleteRoutine(id: string) {
  const userId = getWorkoutDataUser();
  const stored = /^saved-(\d+)$/.exec(id);
  if (!userId || !stored) return;
  publish(saved.filter((routine) => routine.id !== id));
  void deleteStoredRoutine(Number(stored[1]), userId)
    .catch((error) => console.warn('Could not delete the routine', error))
    .finally(() => refreshSavedRoutines(userId));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSavedRoutines() {
  return useSyncExternalStore(subscribe, () => saved, () => saved);
}
