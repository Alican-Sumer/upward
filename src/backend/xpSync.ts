// Sends finished workouts' XP summaries up (shared/xp.ts), for free and premium members alike;
// it doesn't depend on premium workout sync. The server awards the XP (functions/src/xp.ts).
//
// Each finished workout's summary goes up once. A workout deleted on this device has its summary
// deleted, which takes its XP back. The first run on a device sends its whole history to
// `recountXp` instead, which backfills members who trained before XP. Running that again
// recomputes the same total, so it can't add twice.

import {
  deleteDoc,
  doc,
  type Firestore,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { type Functions, httpsCallable } from 'firebase/functions';

import { summarizeWorkout, type XpWorkout } from '../../shared/xp';
import type { PastWorkout } from '../myWorkoutsData';
import {
  clearXpDeletions,
  finishedWorkoutIds,
  loadPreference,
  loadWorkoutHistory,
  pendingXpDeletions,
  savePreference,
} from '../workoutHistory';

const reportedKey = (uid: string) => `xpReported:${uid}`;
const backfilledKey = (uid: string) => `xpBackfilled:${uid}`;

export function xpSummary(workout: PastWorkout): XpWorkout {
  return summarizeWorkout({
    id: workout.id,
    startedAt: workout.startedAt,
    durationSec: workout.durationSec,
    localDayKey: workout.localDayKey ?? null,
    partySize: workout.partyMembers?.length ?? workout.party?.length ?? 0,
    exercises: workout.exercises,
  });
}

function summaryDoc(summary: XpWorkout) {
  return {
    ...summary,
    startedAt: Timestamp.fromMillis(summary.startedAt),
    endedAt: Timestamp.fromMillis(summary.endedAt),
    createdAt: serverTimestamp(),
  };
}

/** Recounts the signed-in member's XP, optionally sending local workouts to backfill from. */
export async function recountXp(functions: Functions, workouts?: XpWorkout[], uid?: string) {
  const result = await httpsCallable<unknown, { xp: number; level?: number }>(functions, 'recountXp')({
    ...(workouts ? { workouts } : {}),
    ...(uid ? { uid } : {}),
  });
  return result.data;
}

async function loadSet(key: string) {
  const value = await loadPreference(key);
  return new Set<string>(value ? (JSON.parse(value) as string[]) : []);
}

/** Brings the server's XP summaries in line with this device's finished workouts. */
export async function syncXp(db: Firestore, functions: Functions, uid: string, current: () => boolean) {
  const summaries = (id: string) => doc(db, 'users', uid, 'xpWorkouts', id);
  const reported = await loadSet(reportedKey(uid));

  const deleted = await pendingXpDeletions(uid);
  if (deleted.length && current()) {
    await Promise.all(deleted.map((id) => deleteDoc(summaries(id))));
    for (const id of deleted) reported.delete(id);
    await savePreference(reportedKey(uid), JSON.stringify([...reported]));
    await clearXpDeletions(uid, deleted);
  }
  if (!current()) return;

  // Once per device: everything trained so far, in one recount. Again whenever the profile has no
  // XP at all (a new profile on an old install, or server data lost): recounting is idempotent.
  const counted = typeof (await getDoc(doc(db, 'profiles', uid))).get('xp') === 'number';
  if (!current()) return;
  if (!counted || !(await loadPreference(backfilledKey(uid)))) {
    const history = await loadWorkoutHistory(uid);
    if (!current()) return;
    await recountXp(functions, history.map(xpSummary));
    await savePreference(reportedKey(uid), JSON.stringify(history.map((workout) => workout.id)));
    await savePreference(backfilledKey(uid), new Date().toISOString());
    return;
  }

  const missing = (await finishedWorkoutIds(uid)).filter((id) => !reported.has(id));
  if (missing.length === 0 || !current()) return;
  const wanted = new Set(missing);
  const history = (await loadWorkoutHistory(uid)).filter((workout) => wanted.has(workout.id));
  for (const workout of history) {
    if (!current()) break;
    try {
      await setDoc(summaries(workout.id), summaryDoc(xpSummary(workout)));
    } catch (error) {
      // Summaries can't be rewritten: one that's there already (sent from another device) counts.
      if ((error as { code?: string }).code !== 'permission-denied') throw error;
      // Anything else refused (a clock far ahead, say) won't pass on a retry either.
      if (!(await getDoc(summaries(workout.id))).exists()) console.warn('XP summary refused', workout.id, error);
    }
    reported.add(workout.id);
  }
  await savePreference(reportedKey(uid), JSON.stringify([...reported]));
}
