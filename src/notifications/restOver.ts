// Rest over (Time Sensitive): a local notification for when the rest timer ends while the phone
// is locked. The workout screen calls these only when no Live Activity is showing.
//
//   scheduleRestOver({ endsAt, exercise, setNumber, setCount, nextTarget })  // replaces any
//   cancelRestOver()                                                        // set started early
//   addRestOverActionListener(({ action, endsAt }) => …)                    // its buttons
//
// Buttons: "Start set" (opens the app; listeners get `start-set`) and "+30 s rest" (runs in
// the background: reschedules 30 s later, and listeners get `add-30` with the new `endsAt`).
// Gated by Settings → Notifications → Rest timer (and the master switch).

import { LOCAL_IDS } from './ids';
import { cancelIds, dismissPresented, scheduleNote } from './local';
import { localAllowed } from './prefsGate';
import { extendRest, restInputFromData, restOverNote, type RestOverInput } from './restOverPlan';
import { emitRestOverAction } from './store';

export { addRestOverActionListener, type RestOverAction, type RestOverEvent } from './store';
export type { RestOverInput } from './restOverPlan';

export async function scheduleRestOver(input: {
  endsAt: number;
  exercise: string;
  setNumber: number;
  setCount: number;
  nextTarget?: string;
}): Promise<void> {
  if (!localAllowed('restTimer')) return;
  if (!(input.endsAt > Date.now())) return;
  try {
    await scheduleNote(restOverNote(input));
  } catch (error) {
    console.warn('Could not schedule the rest timer notification', error);
  }
}

export async function cancelRestOver(): Promise<void> {
  try {
    await cancelIds([LOCAL_IDS.restOver]);
    await dismissPresented(LOCAL_IDS.restOver);
  } catch (error) {
    console.warn('Could not cancel the rest timer notification', error);
  }
}

/** The notification's "+30 s rest": reschedules from its own data and tells the workout screen. */
export async function handleAddRest(data: Record<string, unknown> | null | undefined) {
  const input: RestOverInput | null = restInputFromData(data);
  if (!input) return;
  const endsAt = extendRest(input.endsAt, Date.now());
  await dismissPresented(LOCAL_IDS.restOver);
  await scheduleRestOver({ ...input, endsAt });
  emitRestOverAction({ action: 'add-30', endsAt });
}

/** The notification's "Start set". */
export async function handleStartSet() {
  await dismissPresented(LOCAL_IDS.restOver);
  emitRestOverAction({ action: 'start-set' });
}
