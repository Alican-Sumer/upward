// The account's notification switches, as last seen by PushProvider, for code outside React
// (the rest-over scheduler) to check. Local notifications only go out when the OS allows them,
// the master switch is on, and their own switch is on. Pure.

export type LocalType = 'restTimer' | 'achievements' | 'weeklyGoal' | 'weeklyRecap' | 'coaching';

type Gate = { granted: boolean; prefs: ({ enabled: boolean } & Partial<Record<LocalType, boolean>>) | null };

let gate: Gate = { granted: false, prefs: null };

export function setNotificationGate(next: Gate) {
  gate = next;
}

/** Whether a local notification of `type` may go out right now. */
export function localAllowed(type: LocalType): boolean {
  return gate.granted && gate.prefs?.enabled === true && gate.prefs[type] === true;
}
