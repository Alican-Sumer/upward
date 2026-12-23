// The app's two Live Activity controllers, wired to the real (lazily loaded) native module, and
// the single interaction listener that routes button taps to whoever is handling them.

import { ActivityController, type Subscription } from './controller';
import { addActivityInteractionListener, loadPartyFactory, loadWorkoutFactory } from './native';
import type { PartyActivityProps, WorkoutActivityProps } from './types';

/** Tapping an activity opens the app on the workout tab; the live workout overlays every tab. */
export const ACTIVITY_URL = 'upward://workout';

export const workoutActivity = new ActivityController<WorkoutActivityProps>({
  name: 'WorkoutActivity',
  loadFactory: loadWorkoutFactory,
  url: ACTIVITY_URL,
});

export const partyActivity = new ActivityController<PartyActivityProps>({
  name: 'PartyActivity',
  loadFactory: loadPartyFactory,
  url: ACTIVITY_URL,
});

type InteractionHandler = (target: string) => void;
const handlers = new Map<ActivityController<object>, InteractionHandler>();
let subscription: Subscription | null = null;

/**
 * Button taps from an activity arrive here while the app process is alive (iOS wakes the app to
 * run the button's App Intent). `source` is the tapped activity's ActivityKit id.
 */
export function handleActivityInteractions<P extends object>(
  controller: ActivityController<P>,
  handler: InteractionHandler,
): Subscription {
  const key = controller as unknown as ActivityController<object>;
  handlers.set(key, handler);
  subscription ??= addActivityInteractionListener(({ source, target }) => {
    for (const [owner, handle] of handlers) {
      if (owner.owns(source)) handle(target);
    }
  });
  return {
    remove() {
      if (handlers.get(key) === handler) handlers.delete(key);
      if (handlers.size === 0) {
        subscription?.remove();
        subscription = null;
      }
    },
  };
}

/** Sends a cheer to a party friend. Null until a backend for party cheers exists. */
let cheerHandler: ((friendUid: string) => Promise<void>) | null = null;
export function setPartyCheerHandler(handler: ((friendUid: string) => Promise<void>) | null) {
  cheerHandler = handler;
}
export function getPartyCheerHandler() {
  return cheerHandler;
}

let reconciled = false;
/**
 * Once per JS launch: a workout never survives a relaunch or reload, so any Upward activity
 * still running belongs to a crashed or killed session. End them so nothing stale lingers.
 */
export function reconcileLiveActivitiesOnce() {
  if (reconciled) return;
  reconciled = true;
  void workoutActivity.reconcile();
  void partyActivity.reconcile();
}
