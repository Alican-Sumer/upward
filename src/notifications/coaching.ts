// Coaching notifications (Settings → "Coaching"), from the Progression board. Pure.
//
// "At most one coaching notification a day, never on rest days unless noted." Each note is a
// candidate with a day and a priority; pickCoaching keeps at most one per day (counting days a
// coaching note already went out), drops rest-day candidates unless the board allows them, and
// returns what to schedule. The engine functions live in shared/progression.ts.
//
// - Recharge week: evaluateSystemicFatigue (loadDeloadCheck) after a saved workout, sent the
//   next training-day morning at 7:30. At most once per 3 weeks.
// - Sleep shield morning: evaluateSleepReadiness on a training day; it replaces that morning's
//   workout reminder rather than adding one (see planWorkoutReminders' overrides).
// - Welcome back: 6:45 PM on the first training day more than 14 days after the last workout
//   (evaluateLayoffEasing's threshold). Once per layoff.
// - Calibration set: shouldPromptRirCalibration for a lift in the routine up next, at the
//   reminder time on a training day. Every 28+ days.
// - Weekly progress: Sunday 6 PM, the lift whose e1RM moved most this month (buildExerciseTrend)
//   and this week's sets for the most-trained muscle against weeklyVolumeBand. Skipped if
//   nothing moved. Allowed on a rest day (the board times it on Sunday regardless).
// - Graduated: evaluateTierGraduation. Planned here, but see GRADUATION_ENABLED.
// - Import finished: right after a CSV import. Exempt from the daily cap: it answers something
//   the person just did.

import type { Weekday } from '../../shared/contracts';
import {
  evaluateLayoffEasing,
  evaluateSleepReadiness,
  type ActiveDeloadRecommendation,
  type ExperienceTier,
  type TrendPoint,
  type VolumeBand,
} from '../../shared/progression';
import { addDays, atLocal, daysBetween, isTrainingDay, localDayKey, weekOf } from './dates';
import { LOCAL_IDS, THREADS, type Level, type LocalNote } from './ids';

/**
 * Nothing in the app keeps a graduated tier yet: targets still follow the tier from onboarding
 * (profile.experienceLevel). Telling someone "your targets now move in smaller steps" would be
 * untrue until a graduated tier is stored and used, so this note stays off until then.
 */
export const GRADUATION_ENABLED = false;

export const RECHARGE_EVERY_DAYS = 21;
export const LAYOFF_DAYS = 14;
export const CALIBRATION_EVERY_DAYS = 28;

export type CoachingKind =
  | 'recharge'
  | 'sleepShield'
  | 'welcomeBack'
  | 'graduated'
  | 'calibration'
  | 'weeklyProgress'
  | 'importFinished';

const PRIORITY: Record<CoachingKind, number> = {
  importFinished: 7,
  graduated: 6,
  recharge: 5,
  welcomeBack: 4,
  sleepShield: 3,
  calibration: 2,
  weeklyProgress: 1,
};

const ALLOWED_ON_REST_DAYS = new Set<CoachingKind>(['weeklyProgress', 'importFinished', 'graduated']);
const UNCAPPED = new Set<CoachingKind>(['importFinished']);

const LEVEL: Record<CoachingKind, Level> = {
  recharge: 'active',
  sleepShield: 'passive',
  welcomeBack: 'active',
  graduated: 'active',
  calibration: 'passive',
  weeklyProgress: 'passive',
  importFinished: 'active',
};

export type CoachingCandidate = {
  coaching: CoachingKind;
  /** The local day it goes out. */
  day: string;
  note: LocalNote;
};

/** What's been sent, kept between runs (AsyncStorage). */
export type CoachingState = {
  /** Days a coaching note went out (or is scheduled to). Kept for two weeks. */
  sentDays: string[];
  lastRechargeAt: number | null;
  /** The last workout day of the layoff already welcomed back. */
  welcomedAfter: string | null;
  lastCalibrationAt: number | null;
  /** Mondays of weeks whose progress note went out. */
  progressWeeks: string[];
  graduatedTiers: ExperienceTier[];
  /** Scheduled, not yet delivered: they become sent once their time passes. */
  scheduled: { id: string; coaching: CoachingKind; day: string; fireAt: number; key?: string }[];
};

export const EMPTY_COACHING: CoachingState = {
  sentDays: [],
  lastRechargeAt: null,
  welcomedAfter: null,
  lastCalibrationAt: null,
  progressWeeks: [],
  graduatedTiers: [],
  scheduled: [],
};

/** Records what a delivered note means for the limits. */
export function markSent(
  state: CoachingState,
  sent: { coaching: CoachingKind; day: string; fireAt: number; key?: string },
): CoachingState {
  const next: CoachingState = {
    ...state,
    sentDays: UNCAPPED.has(sent.coaching) ? state.sentDays : [...new Set([...state.sentDays, sent.day])],
  };
  if (sent.coaching === 'recharge') next.lastRechargeAt = sent.fireAt;
  if (sent.coaching === 'welcomeBack' && sent.key) next.welcomedAfter = sent.key;
  if (sent.coaching === 'calibration') next.lastCalibrationAt = sent.fireAt;
  if (sent.coaching === 'weeklyProgress') next.progressWeeks = [...new Set([...state.progressWeeks, weekOf(sent.day).monday])];
  if (sent.coaching === 'graduated' && sent.key) {
    next.graduatedTiers = [...new Set([...state.graduatedTiers, sent.key as ExperienceTier])];
  }
  return next;
}

/** Moves scheduled notes whose time has passed into the sent records, and trims old days. */
export function reconcileCoaching(state: CoachingState | null, now: Date): CoachingState {
  let next = { ...EMPTY_COACHING, ...(state ?? {}) };
  const due = next.scheduled.filter((entry) => entry.fireAt <= now.getTime());
  next = { ...next, scheduled: next.scheduled.filter((entry) => entry.fireAt > now.getTime()) };
  for (const entry of due) next = markSent(next, entry);
  const cutoff = addDays(localDayKey(now), -14);
  return {
    ...next,
    sentDays: next.sentDays.filter((day) => day >= cutoff),
    progressWeeks: next.progressWeeks.slice(-8),
  };
}

/**
 * At most one per day: the highest-priority candidate on each day that's free, dropping rest-day
 * candidates the board doesn't allow there. Import finished is never capped.
 */
export function pickCoaching(
  candidates: readonly CoachingCandidate[],
  input: { trainingDays: readonly Weekday[]; sentDays: readonly string[] },
): CoachingCandidate[] {
  const taken = new Set(input.sentDays);
  const picked: CoachingCandidate[] = [];
  const sorted = [...candidates].sort(
    (a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : PRIORITY[b.coaching] - PRIORITY[a.coaching]),
  );
  for (const candidate of sorted) {
    if (UNCAPPED.has(candidate.coaching)) {
      picked.push(candidate);
      continue;
    }
    if (!ALLOWED_ON_REST_DAYS.has(candidate.coaching) && !isTrainingDay(candidate.day, input.trainingDays)) continue;
    if (taken.has(candidate.day)) continue;
    taken.add(candidate.day);
    picked.push(candidate);
  }
  return picked;
}

const note = (
  coaching: CoachingKind,
  day: string,
  fireAt: number | null,
  title: string,
  body: string,
  path: string,
  actionLabel: string,
  key = day,
): CoachingCandidate => ({
  coaching,
  day,
  note: {
    id: `${LOCAL_IDS.coaching}${coaching}-${key}`,
    kind: coaching === 'importFinished' ? 'importFinished' : 'coaching',
    title,
    body,
    path,
    fireAt,
    threadId: THREADS.coaching,
    level: LEVEL[coaching],
    actionLabel,
    extra: { coaching, key },
  },
});

/** The first training day from `from` (inclusive) within two weeks, or null. */
export function nextTrainingDay(from: string, trainingDays: readonly Weekday[]): string | null {
  for (let i = 0; i < 14; i += 1) {
    const day = addDays(from, i);
    if (isTrainingDay(day, trainingDays)) return day;
  }
  return null;
}

/** Recharge week: the next training-day morning (7:30) after a fatigue signal. */
export function rechargeCandidate(input: {
  deload: ActiveDeloadRecommendation | null;
  now: Date;
  trainingDays: readonly Weekday[];
  state: CoachingState;
}): CoachingCandidate | null {
  const { deload, now, state } = input;
  if (!deload) return null;
  if (state.lastRechargeAt !== null && now.getTime() - state.lastRechargeAt < RECHARGE_EVERY_DAYS * 86_400_000) return null;
  const day = nextTrainingDay(addDays(localDayKey(now), 1), input.trainingDays);
  if (!day) return null;
  return note(
    'recharge',
    day,
    atLocal(day, 7, 30).getTime(),
    deload.headline,
    `${deload.reason} ${deload.protocol.replace(/ · keep it smooth\.?$/, '.')}`.trim(),
    '/my-workouts',
    'See plan',
  );
}

/** Sleep shield morning: two short nights out of the last three, on a training day. */
export function sleepShieldOverride(input: {
  sleepHours: number[] | null;
  now: Date;
  trainingDays: readonly Weekday[];
}): { day: string; title: string; body: string } | null {
  const day = localDayKey(input.now);
  if (!isTrainingDay(day, input.trainingDays)) return null;
  const readiness = evaluateSleepReadiness(input.sleepHours);
  if (!readiness.lowReadiness) return null;
  return {
    day,
    title: readiness.shortNights >= 3 ? 'Three short nights' : 'Two short nights',
    body: 'Today’s compound lifts will hold steady instead of jumping. Short sleep lately: holding steady protects your progress.',
  };
}

/** Welcome back: 6:45 PM on the first training day once more than 14 days have passed. */
export function welcomeBackCandidate(input: {
  lastWorkoutDay: string | null;
  now: Date;
  trainingDays: readonly Weekday[];
  state: CoachingState;
  routine?: string | null;
}): CoachingCandidate | null {
  const { lastWorkoutDay, now, state } = input;
  if (!lastWorkoutDay || state.welcomedAfter === lastWorkoutDay) return null;
  const today = localDayKey(now);
  const earliest = addDays(lastWorkoutDay, LAYOFF_DAYS + 1);
  let day = nextTrainingDay(earliest > today ? earliest : today, input.trainingDays);
  if (!day) return null;
  let fireAt = atLocal(day, 18, 45).getTime();
  if (fireAt <= now.getTime()) {
    day = nextTrainingDay(addDays(day, 1), input.trainingDays);
    if (!day) return null;
    fireAt = atLocal(day, 18, 45).getTime();
  }
  const away = daysBetween(lastWorkoutDay, day);
  const easing = evaluateLayoffEasing({
    lastCompletedAt: atLocal(lastWorkoutDay, 12).getTime(),
    nowMs: atLocal(day, 12).getTime(),
    weight: 100,
    unit: 'kg',
  });
  const eased = easing ? ` Your lifts are eased ${easing.reductionPct}% today so your return feels smooth, then progress picks up again.` : '';
  return note(
    'welcomeBack',
    day,
    fireAt,
    'Welcome back',
    `It’s been ${away} days.${eased}`,
    '/workout',
    input.routine ? `Start ${input.routine}` : 'Start',
    lastWorkoutDay,
  );
}

/** Calibration set: a lift up next qualifies (shouldPromptRirCalibration), at the reminder time. */
export function calibrationCandidate(input: {
  lift: string | null;
  now: Date;
  hour: number;
  minute: number;
  trainingDays: readonly Weekday[];
  state: CoachingState;
}): CoachingCandidate | null {
  const { lift, now, state } = input;
  if (!lift) return null;
  if (state.lastCalibrationAt !== null && now.getTime() - state.lastCalibrationAt < CALIBRATION_EVERY_DAYS * 86_400_000) {
    return null;
  }
  let day = nextTrainingDay(localDayKey(now), input.trainingDays);
  if (!day) return null;
  // A minute after the reminder, so the two never collide on the Lock Screen.
  let fireAt = atLocal(day, input.hour, input.minute).getTime() + 60_000;
  if (fireAt <= now.getTime()) {
    day = nextTrainingDay(addDays(day, 1), input.trainingDays);
    if (!day) return null;
    fireAt = atLocal(day, input.hour, input.minute).getTime() + 60_000;
  }
  return note(
    'calibration',
    day,
    fireAt,
    'Calibration set today?',
    `One all-out set on ${lift} helps Upward read your effort ratings better. Optional, and only on safe machine lifts.`,
    '/workout',
    'Open workout',
  );
}

export type LiftTrend = { exerciseName: string; points: TrendPoint[] };

const MUSCLE_NAMES: Record<string, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  legs: 'Legs',
  core: 'Core',
};

/** The lift whose e1RM rose most over the last ~30 days, if any rose by at least 1 unit. */
export function bestMonthlyGain(trends: readonly LiftTrend[], nowMs: number) {
  const since = nowMs - 30 * 86_400_000;
  let best: { exerciseName: string; from: number; to: number } | null = null;
  for (const trend of trends) {
    const recent = trend.points.filter((point) => point.completedAt >= since);
    const before = [...trend.points].reverse().find((point) => point.completedAt < since);
    const start = before ?? recent[0];
    const end = trend.points.at(-1);
    if (!start || !end || start === end) continue;
    const gain = end.rawE1rm - start.rawE1rm;
    if (gain >= 1 && (!best || gain > best.to - best.from)) {
      best = { exerciseName: trend.exerciseName, from: start.rawE1rm, to: end.rawE1rm };
    }
  }
  return best;
}

/** Weekly progress, Sunday 6 PM. Null if nothing moved or it already went out this week. */
export function weeklyProgressCandidate(input: {
  trends: readonly LiftTrend[];
  volume: Record<string, number> | null;
  band: VolumeBand | null;
  unit: 'kg' | 'lb';
  now: Date;
  state: CoachingState;
}): CoachingCandidate | null {
  const today = localDayKey(input.now);
  const { monday, sunday } = weekOf(today);
  if (input.state.progressWeeks.includes(monday)) return null;
  const fireAt = atLocal(sunday, 18).getTime();
  if (fireAt <= input.now.getTime()) return null;
  const gain = bestMonthlyGain(input.trends, input.now.getTime());
  if (!gain) return null;
  const up = Math.round(gain.to - gain.from);
  let body = `e1RM ${Math.round(gain.from)} → ${Math.round(gain.to)} ${input.unit}.`;
  if (input.volume && input.band) {
    const [muscle, sets] = Object.entries(input.volume).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (muscle && sets && sets > 0) {
      const rounded = Math.round(sets);
      const where =
        rounded < input.band.min ? 'a little under' : rounded > input.band.max ? 'above' : 'right in';
      body += ` ${MUSCLE_NAMES[muscle] ?? muscle} got ${rounded} sets this week, ${where} your sweet spot (${input.band.min}–${input.band.max}).`;
    }
  }
  return note(
    'weeklyProgress',
    sunday,
    fireAt,
    `${gain.exerciseName} up ${up} ${input.unit} this month`,
    body,
    '/my-workouts',
    'See trends',
    monday,
  );
}

/** Graduated: a higher tier than the one targets use, once per tier. */
export function graduatedCandidate(input: {
  currentTier: ExperienceTier;
  graduatedTo: ExperienceTier;
  now: Date;
  state: CoachingState;
}): CoachingCandidate | null {
  if (!GRADUATION_ENABLED) return null;
  const { currentTier, graduatedTo, now, state } = input;
  if (graduatedTo === currentTier || state.graduatedTiers.includes(graduatedTo)) return null;
  const name = graduatedTo === 'intermediate' ? 'Intermediate' : 'Advanced';
  return note(
    'graduated',
    localDayKey(now),
    null,
    `You’ve graduated to ${name}`,
    graduatedTo === 'intermediate'
      ? 'Two load jumps stalled in the last 4 weeks, so your targets now move in smaller, smarter steps.'
      : 'Slow, steady growth with great consistency: your targets now follow an advanced pace.',
    '/my-workouts',
    'What changes',
    graduatedTo,
  );
}

/** Import finished: right away, once per import. */
export function importFinishedCandidate(input: {
  workouts: number;
  sets: number;
  source?: string | null;
  now: Date;
}): CoachingCandidate | null {
  if (input.workouts <= 0) return null;
  const from = input.source ? ` from ${input.source}` : '';
  const group = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return note(
    'importFinished',
    localDayKey(input.now),
    null,
    'Your history is in',
    `${group(input.workouts)} ${input.workouts === 1 ? 'workout' : 'workouts'} and ${group(input.sets)} sets imported${from}. Trends and weekly volume are ready.`,
    '/my-workouts',
    'See your trends',
    String(input.now.getTime()),
  );
}
