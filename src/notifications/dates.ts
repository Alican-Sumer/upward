// Local calendar helpers for scheduling. Everything here works in the device's own time zone
// (local notifications are scheduled on the device for exactly that reason). Pure.

import { WEEKDAYS, type Weekday } from '../../shared/contracts';
import { dayKeyOf, dayNumber, weekStartOf } from '../../shared/streak';
import { localDayKey } from '../workoutDays';

export { localDayKey };

/** 'Mon'…'Sun' for a local date. */
export function weekdayOf(date: Date): Weekday {
  // getDay(): 0 = Sunday.
  return WEEKDAYS[(date.getDay() + 6) % 7];
}

/** The local Date for `dayKey` at `hour:minute`. */
export function atLocal(dayKey: string, hour: number, minute = 0): Date {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

/** `dayKey` moved by `days` calendar days. */
export function addDays(dayKey: string, days: number): string {
  return dayKeyOf(dayNumber(dayKey) + days);
}

/** The Monday and Sunday of the week holding `dayKey` (weeks run Monday to Sunday). */
export function weekOf(dayKey: string): { monday: string; sunday: string } {
  const start = weekStartOf(dayNumber(dayKey));
  return { monday: dayKeyOf(start), sunday: dayKeyOf(start + 6) };
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** The ms timestamp of the end of the local day holding `now` (23:59:59.999). */
export function endOfLocalDay(now: Date): number {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end.getTime();
}

/** Whether `day` is one of the training days; with none chosen, every day counts. */
export function isTrainingDay(dayKey: string, trainingDays: readonly Weekday[]): boolean {
  if (trainingDays.length === 0) return true;
  return trainingDays.includes(weekdayOf(atLocal(dayKey, 12)));
}
