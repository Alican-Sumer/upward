// The workout screen's side of the Workout Live Activity: keeps it in step with the screen,
// routes its buttons back, and falls back to the rest-over notification when no activity shows.

import { type RefObject, useEffect, useRef } from 'react';

import {
  addRestOverActionListener,
  cancelRestOver,
  scheduleRestOver,
} from '../notifications/restOver';
import { widgetsImageDirectory } from './native';
import { handleActivityInteractions, reconcileLiveActivitiesOnce, workoutActivity } from './runtime';
import {
  buildWorkoutActivityProps,
  buildWorkoutSummaryProps,
  parseWorkoutTarget,
  SUMMARY_DISMISS_MS,
  type WorkoutAction,
  type WorkoutSnapshot,
  workoutStaleDate,
  type WorkoutSummary,
} from './workoutState';
import { restNoticeDecision, type RestNotice } from './restNotice';

// Activities left by a killed or crashed session end as soon as the app loads.
reconcileLiveActivitiesOnce();

export type WorkoutActivityHandlers = {
  /** +15 s from the activity, or +30 s from the notification (with its new end). */
  onAddRest: (seconds: number, endsAt?: number) => void;
  onSkipRest: () => void;
  onDoneSet: () => void;
  onApplyBackOff: () => void;
  onEffort: (rir: number) => void;
  /** The rest-over notification's "Start set". */
  onStartSet: () => void;
};

/**
 * Mirrors the live workout in its Live Activity. Call `end(summary)` when the workout is saved
 * (shows WORKOUT SAVED for 15 minutes) or `end()` when it's thrown away; unmounting ends it too.
 */
export function useWorkoutLiveActivity(
  snapshot: Omit<WorkoutSnapshot, 'img'>,
  restNotice: RestNotice | null,
  /** The screen keeps this current (assigned in an effect), so taps always see its latest state. */
  handlers: RefObject<WorkoutActivityHandlers | null>,
) {
  const ended = useRef(false);
  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  });

  // A fresh workout may show an activity again even if the last one was swiped away.
  useEffect(() => {
    workoutActivity.reset();
    return () => {
      if (!ended.current) void workoutActivity.end('immediate');
      void cancelRestOver();
    };
  }, []);

  // Show / update on every render; the controller skips updates when nothing changed. The
  // screen re-renders on its clock, so the rest → go flip is picked up while it's open.
  const scheduled = useRef<number | null>(null);
  useEffect(() => {
    if (ended.current) return;
    const now = Date.now();
    const full = { ...snapshot, img: widgetsImageDirectory() };
    const showing = workoutActivity.show(buildWorkoutActivityProps(full, now), workoutStaleDate(full, now));
    const decision = restNoticeDecision(restNotice, showing, scheduled.current, now);
    if (decision.type === 'schedule') {
      scheduled.current = decision.notice.endsAt;
      void scheduleRestOver(decision.notice);
    } else if (decision.type === 'cancel') {
      scheduled.current = null;
      void cancelRestOver();
    } else if (decision.type === 'forget') {
      scheduled.current = null;
    }
  });

  // Buttons on the activity, and on the rest-over notification.
  useEffect(() => {
    const dispatch = (action: WorkoutAction) => {
      const h = handlers.current;
      if (!h) return;
      if (action.type === 'addRest') h.onAddRest(action.seconds);
      else if (action.type === 'skipRest') h.onSkipRest();
      else if (action.type === 'doneSet') h.onDoneSet();
      else if (action.type === 'applyBackOff') h.onApplyBackOff();
      else h.onEffort(action.rir);
    };
    const taps = handleActivityInteractions(workoutActivity, (target) => {
      const action = parseWorkoutTarget(target);
      if (action) dispatch(action);
    });
    const stopNotice = addRestOverActionListener((event) => {
      const h = handlers.current;
      if (!h) return;
      if (event.action === 'start-set') h.onStartSet();
      else if (event.action === 'add-30') h.onAddRest(30, event.endsAt);
    });
    return () => {
      taps.remove();
      stopNotice();
    };
  }, [handlers]);

  return {
    /** Ends the activity: with the saved summary for 15 minutes, or at once without one. */
    end(summary?: WorkoutSummary) {
      if (ended.current) return;
      ended.current = true;
      scheduled.current = null;
      void cancelRestOver();
      if (!summary) {
        void workoutActivity.end('immediate');
        return;
      }
      const current = latest.current;
      const props = buildWorkoutSummaryProps({ ...current, img: widgetsImageDirectory() }, summary);
      void workoutActivity.end({ after: new Date(Date.now() + SUMMARY_DISMISS_MS) }, props);
    },
  };
}
