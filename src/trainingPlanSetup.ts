// Puts the plan built from onboarding (users/{uid}.trainingPlan) into the member's routines.
//
// A guided member's plan is added as soon as the app sees it; a new lifter who builds their own
// gets it offered in Choose a Routine instead; anyone else's routines start empty. Once added
// (or turned down) the backend marks the plan answered, so no other device adds it again.

import { useEffect, useRef, useState } from 'react';

import {
  respondToTrainingPlan,
  storedPlanFrom,
  type StoredTrainingPlan,
} from './backend/trainingPlan';
import { useAuth } from './components/providers/AuthProvider';
import { refreshSavedRoutines } from './savedRoutines';
import { getWorkoutDataUser, loadPreference, persistRoutine, savePreference } from './workoutHistory';

const inFlight = new Set<string>();
/** Retries quickly while the member's workout data opens, then every few seconds. */
const QUICK_TRIES = 10;
const QUICK_RETRY_MS = 1000;
const SLOW_RETRY_MS = 5000;

/**
 * Each plan routine's sync id, the same on every device: adding a plan twice (two devices, or a
 * retry after a failed step) leaves one copy of each routine once they sync.
 */
export function planRoutineSyncId(planId: string, index: number) {
  return `plan-${planId}-${index}`;
}

function addedKey(uid: string, planId: string) {
  return `trainingPlanAdded:${uid}:${planId}`;
}

/**
 * Adds the plan's routines to this device, first session first, then tells the backend.
 * Returns false when it can't run yet (another add is under way, or the member's workout data
 * isn't open). A device that already added them only reports it again.
 */
export async function addPlanRoutines(uid: string, plan: StoredTrainingPlan): Promise<boolean> {
  if (inFlight.has(plan.id) || getWorkoutDataUser() !== uid) return false;
  inFlight.add(plan.id);
  try {
    const key = addedKey(uid, plan.id);
    if (!(await loadPreference(key))) {
      const base = Date.now();
      for (const [i, routine] of plan.routines.entries()) {
        // Newest first in the list, so the first session is made last.
        await persistRoutine(
          {
            name: routine.name,
            summary: routine.summary,
            session: routine.session,
            exercises: routine.exercises.map((exercise) => ({ ...exercise })),
          },
          uid,
          base + plan.routines.length - i,
          planRoutineSyncId(plan.id, i),
        );
      }
      await savePreference(key, '1');
      await refreshSavedRoutines(uid);
    }
    await respondToTrainingPlan(plan.id, 'added');
    return true;
  } finally {
    inFlight.delete(plan.id);
  }
}

/**
 * Keeps the stored plan and the routines in step, and returns the offered plan (if any) with
 * its two answers. Mount it once on a screen that's open after sign-in.
 */
export function useTrainingPlan() {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;
  const plan = storedPlanFrom(profile);
  const latest = useRef(plan);
  useEffect(() => {
    latest.current = plan;
  });
  const autoAdd = plan?.status === 'pending' && plan.recommendation === 'add' ? plan.id : null;

  useEffect(() => {
    const current = latest.current;
    if (!uid || !autoAdd || !current) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    // Keeps trying while mounted: the data may open late, or the backend may be unreachable.
    // Every step is safe to repeat, so a retry never adds a routine twice.
    const again = () => {
      if (cancelled) return;
      timer = setTimeout(attempt, ++tries < QUICK_TRIES ? QUICK_RETRY_MS : SLOW_RETRY_MS);
    };
    const attempt = () => {
      addPlanRoutines(uid, current)
        .then((done) => {
          if (!done) again();
        })
        .catch((error) => {
          console.warn('Could not add your plan’s routines', error);
          tries = QUICK_TRIES;
          again();
        });
    };
    attempt();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [uid, autoAdd]);

  // Hidden straight away when answered; the profile catches up a moment later.
  const [answered, setAnswered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const offered =
    plan?.status === 'pending' && plan.recommendation === 'suggest' && answered !== plan.id ? plan : null;

  const accept = async () => {
    if (!uid || !offered || busy) return false;
    setBusy(true);
    try {
      const done = await addPlanRoutines(uid, offered);
      if (done) setAnswered(offered.id);
      return done;
    } catch (error) {
      console.warn('Could not add your plan’s routines', error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => {
    if (!offered) return;
    setAnswered(offered.id);
    respondToTrainingPlan(offered.id, 'dismissed').catch((error) =>
      console.warn('Could not save your answer to the plan', error),
    );
  };

  return { offered, accept, dismiss, busy };
}
