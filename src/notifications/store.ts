// Small in-memory stores the notification pieces talk through. No React Native here, so the
// queue logic stays testable.
// - The banner queue (InAppBannerHost renders it) and whether a workout is on.
// - Navigation requests: a tapped notification or banner asks PushProvider to open a path,
//   which waits until the app is past start-up and the paywall.
// - Rest-over actions (start-set, +30 s) for the workout screen.

import { advance, dismissCurrent, EMPTY_QUEUE, enqueue, type Banner, type BannerQueue } from './foreground';

type Listener = () => void;

// --- Banner queue ---------------------------------------------------------------------------

let queue: BannerQueue = EMPTY_QUEUE;
let workoutActive = false;
const bannerListeners = new Set<Listener>();

function emitBanners(next: BannerQueue) {
  queue = next;
  for (const listener of bannerListeners) listener();
}

export function subscribeBanners(listener: Listener) {
  bannerListeners.add(listener);
  return () => {
    bannerListeners.delete(listener);
  };
}

export function getBannerQueue() {
  return queue;
}

export function pushBanner(banner: Banner) {
  emitBanners(advance(enqueue(queue, banner), workoutActive));
}

/** Dismisses the showing banner (only if it is still `id`, when given). */
export function dismissBanner(id?: string) {
  if (id !== undefined && queue.current?.id !== id) return;
  emitBanners(advance(dismissCurrent(queue), workoutActive));
}

/** Whether a workout flow is up. Held banners show once it ends. */
export function setWorkoutActive(active: boolean) {
  if (workoutActive === active) return;
  workoutActive = active;
  emitBanners(advance(queue, workoutActive));
}

export function isWorkoutActive() {
  return workoutActive;
}

/** For tests. */
export function resetBanners() {
  queue = EMPTY_QUEUE;
  workoutActive = false;
}

// --- Navigation -----------------------------------------------------------------------------

const openListeners = new Set<(path: string) => void>();
let pendingOpen: string | null = null;

/** Asks the app to open `path` (PushProvider does, once it can). */
export function requestOpen(path: string) {
  if (openListeners.size === 0) {
    pendingOpen = path;
    return;
  }
  for (const listener of openListeners) listener(path);
}

export function subscribeOpen(listener: (path: string) => void) {
  openListeners.add(listener);
  if (pendingOpen) {
    const path = pendingOpen;
    pendingOpen = null;
    listener(path);
  }
  return () => {
    openListeners.delete(listener);
  };
}

// --- Rest-over actions ----------------------------------------------------------------------

export type RestOverAction = 'start-set' | 'add-30';
export type RestOverEvent = { action: RestOverAction; endsAt?: number };
const restListeners = new Set<(event: RestOverEvent) => void>();

export function emitRestOverAction(event: RestOverEvent) {
  for (const listener of restListeners) listener(event);
}

/**
 * Hears the rest-over notification's buttons: `start-set` (the app opens, start the next set)
 * and `add-30` (rest was extended by 30 s: `endsAt` is the new end). Returns the unsubscribe.
 */
export function addRestOverActionListener(listener: (event: RestOverEvent) => void) {
  restListeners.add(listener);
  return () => {
    restListeners.delete(listener);
  };
}
