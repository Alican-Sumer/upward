// When to schedule or cancel the rest-over notification: only while resting with no Live
// Activity showing (unsupported device, Live Activities off, failed to start, or swiped away).

export type RestNotice = {
  endsAt: number;
  exercise: string;
  setNumber: number;
  setCount: number;
  nextTarget?: string;
};

export type RestNoticeDecision =
  | { type: 'schedule'; notice: RestNotice }
  | { type: 'cancel' }
  /** The scheduled rest ran out on its own: leave the delivered notification alone. */
  | { type: 'forget' }
  | { type: 'none' };

/**
 * @param notice the rest running now (null when there's none: skipped, set done with no rest, ended)
 * @param showing whether the Live Activity is showing
 * @param scheduledFor the `endsAt` of the notification already scheduled, or null
 */
export function restNoticeDecision(
  notice: RestNotice | null,
  showing: boolean,
  scheduledFor: number | null,
  now: number,
): RestNoticeDecision {
  const running = notice !== null && notice.endsAt > now;
  if (running && !showing) {
    return scheduledFor === notice.endsAt ? { type: 'none' } : { type: 'schedule', notice };
  }
  if (scheduledFor === null) return { type: 'none' };
  if (notice !== null && !running && notice.endsAt === scheduledFor && !showing) return { type: 'forget' };
  return { type: 'cancel' };
}
