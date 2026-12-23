/**
 * Turns raw sleep samples (Apple Health's sleep analysis) into hours slept per night, for the
 * progression sleep shield. Pure, so it's testable without HealthKit.
 *
 * A "night" runs 18:00 to 18:00 local time and is named by the morning it ends on, so last
 * night is the one ending at 18:00 today, even while it's still today. Only 18:00 to noon
 * counts, so an afternoon nap is never mistaken for a whole (short) night.
 */

/** Apple Health sleep values that count as asleep: unspecified, core, deep and REM. */
const ASLEEP_VALUES = new Set([1, 3, 4, 5]);
const NIGHT_EDGE_HOUR = 18;
/** Only sleep from 18:00 to noon counts toward a night: afternoon naps are left out. */
const NIGHT_HOURS = 18;
const HOUR_MS = 3_600_000;

export type SleepSample = { start: Date | number; end: Date | number; value: number };

/** 18:00 today (local): where the most recent night ends. */
function lastNightEnd(now: Date): Date {
  const edge = new Date(now);
  edge.setHours(NIGHT_EDGE_HOUR, 0, 0, 0);
  return edge;
}

/** Where the oldest of `nights` nights begins: the start of the window to query. */
export function sleepWindowStart(now: Date, nights = 3): Date {
  const start = lastNightEnd(now);
  start.setDate(start.getDate() - nights);
  return start;
}

/**
 * Hours asleep for each of the last `nights` nights, oldest first. A night with no sleep
 * recorded at all (no watch on, no data) is left out rather than counted as 0 hours, so a
 * missing night can't look like a short one. Null when no night has any sleep.
 */
export function nightlySleepHours(samples: readonly SleepSample[], now: Date, nights = 3): number[] | null {
  const windowStart = sleepWindowStart(now, nights).getTime();
  const windowEnd = Math.min(lastNightEnd(now).getTime(), now.getTime());

  // Only asleep stages, clipped to the window.
  const spans = samples
    .filter((sample) => ASLEEP_VALUES.has(sample.value))
    .map((sample) => [
      Math.max(+sample.start, windowStart),
      Math.min(+sample.end, windowEnd),
    ])
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start)
    .sort((a, b) => a[0] - b[0]);

  // An iPhone and an Apple Watch often record the same sleep: merge overlaps so it counts once.
  const merged: number[][] = [];
  for (const [start, end] of spans) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const hours: number[] = [];
  for (let night = 0; night < nights; night++) {
    const nightStart = new Date(windowStart);
    nightStart.setDate(nightStart.getDate() + night);
    // 18:00 to 12:00 the next day (setHours keeps DST nights right).
    const nightEnd = new Date(nightStart);
    nightEnd.setHours(nightEnd.getHours() + NIGHT_HOURS);
    let asleepMs = 0;
    for (const [start, end] of merged) {
      asleepMs += Math.max(0, Math.min(end, +nightEnd) - Math.max(start, +nightStart));
    }
    if (asleepMs > 0) hours.push(Math.round((asleepMs / HOUR_MS) * 100) / 100);
  }
  return hours.length > 0 ? hours : null;
}
