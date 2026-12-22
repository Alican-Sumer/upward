// Levels and XP, shared by the app (display) and the Cloud Functions (awarding). Pure maths: no
// Firebase here.
//
// Where XP comes from: each finished workout uploads a small summary to
// `users/{uid}/xpWorkouts/{workoutId}` (see XpWorkout). Free and premium members both do this.
// The `onXpWorkoutWritten` trigger runs `awardWorkout` on it, and `recountXp` replays a member's
// whole history with `replayHistory`. The client writes the summaries, so `sanitizeXpWorkout`
// clamps every field and the caps below hold on the server whatever the summary says.
//
// ── The numbers ──────────────────────────────────────────────────────────────────────────────
// Per workout (nothing for fewer than 3 sets or under 6 minutes):
//   base 60 + effort: 2/set (up to 24 sets, at most 1 set a minute)
//                   + 1 per 2 min past 10 min (up to 25, so 60 min)
//                   + 1 per 500 kg volume (up to 15)
//   × week streak:  +4% for each week in a row with ≥2 workouts, up to +40% (10 weeks)
//   + PRs:          25 for each exercise whose top set beats its best, up to 3 (75)
//   + day streak:   +10 for each day in a row trained before today, up to +30
//   + party:        +20 with a friend, +5 per extra friend (up to +35)
//   capped at 300 per workout. Only the first 2 workouts of a day earn XP.
//   + milestones (on the Nth workout that earns XP): 1st 100, 10th 200, 25th 300, 50th 500,
//     100th 750, 150th 750, 200th 1000, 250th 1000, then 1000 every 100 more.
// A typical hour (18 sets, ~7 t) earns ~130 before bonuses, ~180 with a running streak.
//
// Levels: going from level L to L+1 costs 200 + 6·(L−1) XP (200 for level 2, 788 for level 100).
// Level 100 takes 48,906 XP in all. The first workout (with its milestone) reaches level 2 and
// a first week of training about level 4.
//
// Simulated (tests/unit/xp.test.ts): a dedicated lifter (~4.5 workouts a week, two holiday
// weeks, PRs often early and rarely later) reaches level 100 after about a year. A 2x-a-week
// member is around level 50 after a year.

export const XP_RULES = {
  minSets: 3,
  minDurationMs: 6 * 60_000,
  base: 60,
  perSet: 2,
  maxEffortSets: 24,
  /** One XP per this many minutes past `freeMinutes`, up to `maxDurationXp`. */
  minutesPerXp: 2,
  freeMinutes: 10,
  maxDurationXp: 25,
  kgPerXp: 500,
  maxVolumeXp: 15,
  weekGoal: 2,
  weekStreakStep: 0.04,
  maxStreakWeeks: 10,
  perPr: 25,
  maxPrs: 3,
  perStreakDay: 10,
  maxDayStreakXp: 30,
  partyXp: 20,
  partyExtraXp: 5,
  maxPartyXp: 35,
  maxWorkoutXp: 300,
  workoutsPerDay: 2,
  /** Longest workout that counts; longer ones count as this long. */
  maxDurationMs: 4 * 60 * 60_000,
} as const;

export const LEVEL_BASE = 200;
export const LEVEL_STEP = 6;
/** Bounds for what a summary may claim. Rules check the same ones; anything past them is clamped. */
export const XP_LIMITS = {
  sets: 500,
  reps: 20_000,
  volumeKg: 200_000,
  partySize: 4,
  tops: 40,
  keyLength: 80,
  /** Top-set score: kg for weighted sets, reps / 1000 for bodyweight ones. */
  score: 1000,
} as const;

// ── Levels ───────────────────────────────────────────────────────────────────────────────────

/** XP it takes to go from `level` to `level + 1`. */
export function levelCost(level: number) {
  return LEVEL_BASE + LEVEL_STEP * (Math.max(1, Math.floor(level)) - 1);
}

/** Total XP at which `level` is reached (0 for level 1). */
export function xpForLevel(level: number) {
  const n = Math.max(1, Math.floor(level)) - 1;
  return LEVEL_BASE * n + (LEVEL_STEP * n * (n - 1)) / 2;
}

export type LevelProgress = {
  level: number;
  /** XP earned since reaching this level. */
  into: number;
  /** XP this level takes in all (into + still needed). */
  span: number;
  /** XP still needed for the next level. */
  toNext: number;
};

export function levelForXp(xp: number): LevelProgress {
  const total = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  // Solve xpForLevel(L) <= total, then step to fix rounding.
  const a = LEVEL_STEP / 2;
  const b = LEVEL_BASE - LEVEL_STEP / 2;
  let n = Math.floor((-b + Math.sqrt(b * b + 4 * a * total)) / (2 * a));
  while (n > 0 && xpForLevel(n + 1) > total) n -= 1;
  while (xpForLevel(n + 2) <= total) n += 1;
  const level = n + 1;
  const into = total - xpForLevel(level);
  const span = levelCost(level);
  return { level, into, span, toNext: span - into };
}

// ── Workout summaries ────────────────────────────────────────────────────────────────────────

/** What one finished workout reports for XP. Times are epoch ms. */
export type XpWorkout = {
  id: string;
  startedAt: number;
  endedAt: number;
  /** The device's yyyy-mm-dd when it ended; checked against endedAt. */
  localDayKey: string | null;
  sets: number;
  reps: number;
  volumeKg: number;
  /** Friends trained with (Party Queue), not counting the member. */
  partySize: number;
  /** Each exercise's top set, for PRs. */
  tops: { key: string; score: number }[];
};

const LB = 0.45359237;

/** The key PRs are tracked under: an exercise's name, trimmed and lowercased. */
export function exerciseKey(name: string) {
  // Firestore reserves map keys like __name__, so leading and trailing underscores go.
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/^_+|_+$/g, '')
    .slice(0, XP_LIMITS.keyLength);
}

/** A top set's score, as the app's PR marker ranks them: kg lifted, or reps/1000 unweighted. */
export function setScore(set: { weight: number; weightUnit?: 'kg' | 'lb'; reps: number }) {
  return set.weight > 0 ? set.weight * (set.weightUnit === 'lb' ? LB : 1) : set.reps / 1000;
}

/** Builds a summary from a finished workout as the app keeps it. */
export function summarizeWorkout(workout: {
  id: string;
  startedAt: number;
  durationSec: number;
  localDayKey: string | null;
  partySize: number;
  exercises: {
    name: string;
    timed?: boolean;
    sets: { weight: number; weightUnit?: 'kg' | 'lb'; reps: number }[];
  }[];
}): XpWorkout {
  let sets = 0;
  let reps = 0;
  let volumeKg = 0;
  const tops = new Map<string, number>();
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      sets += 1;
      if (exercise.timed) continue;
      reps += set.reps;
      volumeKg += set.weight * (set.weightUnit === 'lb' ? LB : 1) * set.reps;
    }
    if (exercise.timed || exercise.sets.length === 0) continue;
    const key = exerciseKey(exercise.name);
    if (!key) continue;
    const best = Math.max(...exercise.sets.map(setScore));
    tops.set(key, Math.max(tops.get(key) ?? 0, best));
  }
  return sanitizeXpWorkout({
    id: workout.id,
    startedAt: workout.startedAt,
    endedAt: workout.startedAt + workout.durationSec * 1000,
    localDayKey: workout.localDayKey,
    sets,
    reps,
    volumeKg,
    partySize: workout.partySize,
    tops: [...tops].map(([key, score]) => ({ key, score })),
  })!;
}

function clampNumber(value: unknown, max: number, integer = false) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const clamped = Math.min(max, Math.max(0, n));
  return integer ? Math.floor(clamped) : Math.round(clamped * 1000) / 1000;
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a yyyy-mm-dd, or null when it isn't one. */
export function dayNumber(key: string): number | null {
  const match = DAY_KEY.exec(key);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!Number.isFinite(ms)) return null;
  const n = Math.round(ms / DAY_MS);
  return dayKeyOf(n) === key ? n : null;
}

function dayKeyOf(day: number) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The day a workout counts on: its local day when that fits its end time (time zones run from
 * UTC−12 to UTC+14), otherwise the UTC day it ended.
 */
export function workoutDay(workout: Pick<XpWorkout, 'endedAt' | 'localDayKey'>) {
  const utcDay = Math.floor(workout.endedAt / DAY_MS);
  const local = workout.localDayKey ? dayNumber(workout.localDayKey) : null;
  if (local === null) return utcDay;
  const start = local * DAY_MS - 14 * 3_600_000;
  const end = (local + 1) * DAY_MS + 12 * 3_600_000;
  return workout.endedAt >= start && workout.endedAt < end ? local : utcDay;
}

/**
 * A summary with every field checked and clamped to XP_LIMITS, or null when it isn't usable
 * (no id, or no valid times). Times may be numbers (ms) or anything with toMillis().
 */
export function sanitizeXpWorkout(raw: unknown): XpWorkout | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Record<string, unknown>;
  const millis = (value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    return null;
  };
  const id = typeof data.id === 'string' && data.id.length > 0 && data.id.length <= 128 ? data.id : null;
  const startedAt = millis(data.startedAt);
  const endedAt = millis(data.endedAt);
  if (!id || startedAt === null || endedAt === null || endedAt < startedAt) return null;
  const tops = new Map<string, number>();
  if (Array.isArray(data.tops)) {
    for (const top of data.tops.slice(0, XP_LIMITS.tops)) {
      if (typeof top !== 'object' || top === null) continue;
      const key = typeof (top as { key?: unknown }).key === 'string' ? exerciseKey((top as { key: string }).key) : '';
      if (!key) continue;
      const score = clampNumber((top as { score?: unknown }).score, XP_LIMITS.score);
      if (score > 0) tops.set(key, Math.max(tops.get(key) ?? 0, score));
    }
  }
  const sets = clampNumber(data.sets, XP_LIMITS.sets, true);
  return {
    id,
    startedAt,
    endedAt,
    localDayKey:
      typeof data.localDayKey === 'string' && dayNumber(data.localDayKey) !== null ? data.localDayKey : null,
    sets,
    reps: clampNumber(data.reps, XP_LIMITS.reps, true),
    // No set moves more than a tonne in this sense; more is a typo or made up.
    volumeKg: Math.min(clampNumber(data.volumeKg, XP_LIMITS.volumeKg), sets * 1000),
    partySize: clampNumber(data.partySize, XP_LIMITS.partySize, true),
    tops: [...tops].map(([key, score]) => ({ key, score })),
  };
}

// ── Awarding ─────────────────────────────────────────────────────────────────────────────────

/** What the server keeps between awards. Plain JSON so it can be stored as-is. */
export type XpState = {
  xp: number;
  /** Workouts that earned XP, ever: milestones go by this and it never goes down. */
  earned: number;
  /** Best top-set score per exercise key. */
  bests: Record<string, number>;
  /** Workouts per day number, for the last few weeks (the daily cap). */
  days: Record<string, number>;
  lastDay: number | null;
  dayStreak: number;
  week: number | null;
  weekWorkouts: number;
  /** Last week that reached the weekly goal, and how many in a row up to it. */
  goalWeek: number | null;
  streakWeeks: number;
};

export type XpBreakdown = {
  base: number;
  effort: number;
  weekStreak: number;
  prs: number;
  dayStreak: number;
  party: number;
  milestone: number;
};

export type XpAward = {
  xp: number;
  day: number;
  prCount: number;
  breakdown: XpBreakdown;
  /** Why it earned nothing, when it didn't. */
  reason?: 'tooShort' | 'dailyCap';
};

/** How many recent days of counts the state keeps for the daily cap. */
const KEEP_DAYS = 45;
const MAX_BESTS = 500;

export function emptyXpState(): XpState {
  return {
    xp: 0,
    earned: 0,
    bests: {},
    days: {},
    lastDay: null,
    dayStreak: 0,
    week: null,
    weekWorkouts: 0,
    goalWeek: null,
    streakWeeks: 0,
  };
}

/** Weeks run Monday to Sunday; day 0 (1970-01-01) was a Thursday. */
function weekOf(day: number) {
  return Math.floor((day + 3) / 7);
}

export function milestoneXp(count: number) {
  const fixed: Record<number, number> = {
    1: 100,
    10: 200,
    25: 300,
    50: 500,
    100: 750,
    150: 750,
    200: 1000,
    250: 1000,
  };
  if (fixed[count]) return fixed[count];
  return count > 250 && count % 100 === 0 ? 1000 : 0;
}

const ZERO: XpBreakdown = { base: 0, effort: 0, weekStreak: 0, prs: 0, dayStreak: 0, party: 0, milestone: 0 };

/**
 * The XP one workout earns given what came before, and the state after it. Doesn't change
 * `state`. Workouts should arrive in the order they ended; one that arrives late still earns
 * its base and effort but doesn't move the streaks back.
 */
export function awardWorkout(state: XpState, workout: XpWorkout): { award: XpAward; state: XpState } {
  const R = XP_RULES;
  const day = workoutDay(workout);
  const duration = Math.min(R.maxDurationMs, Math.max(0, workout.endedAt - workout.startedAt));
  const next: XpState = {
    ...state,
    bests: { ...state.bests },
    days: { ...state.days },
  };

  // PRs move the bests even on workouts that earn nothing, so a new best is only a PR once.
  let prCount = 0;
  for (const top of workout.tops) {
    const previous = next.bests[top.key];
    if (previous !== undefined && top.score > previous) prCount += 1;
    if (previous === undefined || top.score > previous) {
      if (previous !== undefined || Object.keys(next.bests).length < MAX_BESTS) next.bests[top.key] = top.score;
    }
  }

  if (workout.sets < R.minSets || duration < R.minDurationMs) {
    return { award: { xp: 0, day, prCount: 0, breakdown: ZERO, reason: 'tooShort' }, state: next };
  }
  const today = next.days[day] ?? 0;
  if (today >= R.workoutsPerDay) {
    return { award: { xp: 0, day, prCount: 0, breakdown: ZERO, reason: 'dailyCap' }, state: next };
  }
  next.days[day] = today + 1;
  for (const key of Object.keys(next.days)) if (Number(key) < day - KEEP_DAYS) delete next.days[key];

  // Streaks only move forward in time.
  const inOrder = next.lastDay === null || day >= next.lastDay;
  let dayStreakBefore = 0;
  if (inOrder) {
    if (next.lastDay !== null && day === next.lastDay + 1) next.dayStreak += 1;
    else if (next.lastDay === null || day > next.lastDay + 1) next.dayStreak = 1;
    dayStreakBefore = next.dayStreak - 1;
    next.lastDay = day;

    const week = weekOf(day);
    if (next.week !== week) {
      next.week = week;
      next.weekWorkouts = 0;
    }
    next.weekWorkouts += 1;
    if (next.weekWorkouts === R.weekGoal) {
      next.streakWeeks = next.goalWeek === week - 1 ? next.streakWeeks + 1 : 1;
      next.goalWeek = week;
    }
  }
  // The streak a workout is boosted by: weeks in a row up to last week (or this one).
  const week = weekOf(day);
  const liveWeeks = next.goalWeek !== null && next.goalWeek >= week - 1 ? next.streakWeeks : 0;

  const minutes = duration / 60_000;
  const effortSets = Math.min(workout.sets, R.maxEffortSets, Math.floor(minutes));
  const effort =
    effortSets * R.perSet +
    Math.min(R.maxDurationXp, Math.max(0, Math.floor((minutes - R.freeMinutes) / R.minutesPerXp))) +
    Math.min(R.maxVolumeXp, Math.floor(workout.volumeKg / R.kgPerXp));
  const core = R.base + effort;
  const weekStreak = Math.round(core * R.weekStreakStep * Math.min(R.maxStreakWeeks, liveWeeks));
  const prs = Math.min(R.maxPrs, prCount) * R.perPr;
  const dayStreak = Math.min(R.maxDayStreakXp, dayStreakBefore * R.perStreakDay);
  const party =
    workout.partySize > 0 ? Math.min(R.maxPartyXp, R.partyXp + (workout.partySize - 1) * R.partyExtraXp) : 0;
  const capped = Math.min(R.maxWorkoutXp, core + weekStreak + prs + dayStreak + party);

  next.earned += 1;
  const milestone = milestoneXp(next.earned);
  const xp = capped + milestone;
  next.xp += xp;
  return {
    award: {
      xp,
      day,
      prCount: Math.min(R.maxPrs, prCount),
      breakdown: { base: R.base, effort, weekStreak, prs, dayStreak, party, milestone },
    },
    state: next,
  };
}

/** Takes back a workout's XP (it was deleted). Streaks, bests and milestones stay. */
export function revokeAward(state: XpState, award: Pick<XpAward, 'xp' | 'day'>): XpState {
  const days = { ...state.days };
  if (award.xp > 0 && days[award.day]) days[award.day] -= 1;
  return { ...state, days, xp: Math.max(0, state.xp - award.xp) };
}

/** Oldest first, ties by id, so replaying the same workouts always gives the same XP. */
export function chronological(workouts: XpWorkout[]) {
  return [...workouts].sort((a, b) => a.endedAt - b.endedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Replays a whole history from scratch: the total, each workout's award and the final state. */
export function replayHistory(workouts: XpWorkout[]) {
  let state = emptyXpState();
  const awards = new Map<string, XpAward>();
  const seen = new Set<string>();
  for (const workout of chronological(workouts)) {
    if (seen.has(workout.id)) continue;
    seen.add(workout.id);
    const result = awardWorkout(state, workout);
    state = result.state;
    awards.set(workout.id, result.award);
  }
  return { state, awards, xp: state.xp };
}

/** A stored state read back, with anything missing or malformed reset. */
export function readXpState(value: unknown): XpState | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const record = (v: unknown) => {
    const out: Record<string, number> = {};
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      for (const [key, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n)) out[key] = n;
    }
    return out;
  };
  if (num(data.xp) === null) return null;
  return {
    xp: Math.max(0, num(data.xp)!),
    earned: Math.max(0, num(data.earned) ?? 0),
    bests: record(data.bests),
    days: record(data.days),
    lastDay: num(data.lastDay),
    dayStreak: num(data.dayStreak) ?? 0,
    week: num(data.week),
    weekWorkouts: num(data.weekWorkouts) ?? 0,
    goalWeek: num(data.goalWeek),
    streakWeeks: num(data.streakWeeks) ?? 0,
  };
}
