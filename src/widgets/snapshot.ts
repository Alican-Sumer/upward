/**
 * Builds what the widgets show from the app's data. Pure (no React Native), so it's unit tested
 * in tests/unit/widgets-*.test.ts and can precompute future timeline entries: the streak and the
 * week strip change at midnight and on Monday without the app running.
 */
import { WEEKDAYS, type Weekday } from '../../shared/contracts';
import { summarizeStreak, type WeeklyGoalPlan } from '../../shared/streak';
import type { PastWorkout } from '../myWorkoutsData';
import { localDayKey } from '../workoutDays';
import type {
  UpwardWidgetProps,
  WidgetDay,
  WidgetFriend,
  WidgetPlan,
  WidgetPr,
  WidgetTimelineEntry,
  WidgetWeekStatus,
} from './types';

export type WidgetWorkout = Pick<PastWorkout, 'id' | 'routine' | 'startedAt' | 'localDayKey' | 'exercises'>;
export type WidgetRoutineInput = { id: string; name: string; exercises: { name: string; sets: number }[] };
export type WidgetFriendInput = {
  uid: string;
  name: string;
  doing: string;
  /** Their photo's file name in the images folder (./avatarFiles.ts), when written. */
  photo?: string;
};

export type WidgetInput = {
  /** `loading`: signed in, history not loaded yet. */
  account: 'signedOut' | 'loading' | 'ready';
  /** Finished workouts, any order (loadWorkoutHistory gives newest first). */
  workouts: readonly WidgetWorkout[];
  plan: WeeklyGoalPlan;
  /** Reminder days, Monday first. They only drive the strip's dots and "next" day. */
  trainingDays: readonly Weekday[];
  /** The member's own routines, in their order. */
  routines: readonly WidgetRoutineInput[];
  /** Followed people training right now. */
  friends: readonly WidgetFriendInput[];
  unit: 'kg' | 'lb';
  /** The shared widgets directory URL, or ''. */
  images: string;
  /** The workout open in the app right now, if any (./activeWorkout.ts). */
  activeWorkout?: { name: string; startedAt: number } | null;
};

/** What the sync provider has gathered, each piece tagged with the account it was loaded for. */
export type WidgetSources = {
  /** The signed-in account, or null. */
  uid: string | null;
  /** Workout history and the account it belongs to (null until loaded). */
  history: { uid: string; workouts: readonly WidgetWorkout[] } | null;
  /** Saved routines and their account (null when unknown). */
  routines: { uid: string; routines: readonly WidgetRoutineInput[] } | null;
  /** People training now and the account whose follows they came from. */
  friends: { uid: string; people: readonly WidgetFriendInput[] } | null;
  plan: WeeklyGoalPlan;
  trainingDays: readonly Weekday[];
  unit: 'kg' | 'lb';
  images: string;
  activeWorkout?: { name: string; startedAt: number } | null;
};

/**
 * The widget input for the current account. Anything loaded for another account is dropped, so
 * a widget never shows the previous account's data while the new one loads, or after sign-out.
 */
export function resolveWidgetInput(sources: WidgetSources): WidgetInput {
  const { uid } = sources;
  const base = {
    plan: sources.plan,
    trainingDays: sources.trainingDays,
    unit: sources.unit,
    images: sources.images,
  };
  if (!uid) return { ...base, account: 'signedOut', workouts: [], routines: [], friends: [] };
  if (sources.history?.uid !== uid) return { ...base, account: 'loading', workouts: [], routines: [], friends: [] };
  return {
    ...base,
    account: 'ready',
    workouts: sources.history.workouts,
    routines: sources.routines?.uid === uid ? sources.routines.routines : [],
    friends: sources.friends?.uid === uid ? sources.friends.people : [],
    activeWorkout: sources.activeWorkout ?? null,
  };
}

/**
 * Whether to push `input` given the account last pushed this session (null before any push).
 * "Loading" is only worth pushing on an account switch, to take the previous account's data off
 * the widgets at once; on a cold start it would just blank widgets that already show this account.
 */
export function shouldPushWidgets(lastPushedUid: string | null | undefined, input: WidgetInput, uid: string | null) {
  if (input.account !== 'loading') return true;
  return lastPushedUid !== undefined && lastPushedUid !== uid;
}

export const WIDGET_URLS = {
  app: 'upward://',
  home: 'upward://workout',
  profileWeek: 'upward://profile?focus=week',
  start: (routineId: string) => `upward://workout?start=${encodeURIComponent(routineId)}`,
  user: (uid: string) => `upward://user/${encodeURIComponent(uid)}`,
  workout: (historyId: string) => `upward://my-workouts/${encodeURIComponent(historyId)}`,
} as const;

const KG_PER_LB = 0.45359237;
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FRIEND_COLORS = ['#FF2D55', '#007BF5', '#0B1530'];
/** How long a "training now" friend stays on the widget without the app refreshing it. */
export const FRIENDS_TTL_MS = 90 * 60 * 1000;
/**
 * How long an open workout shows as "Training now" without the app refreshing the widgets. A
 * finished workout refreshes them at once; this only bounds one the app never closed (killed).
 */
export const ACTIVE_WORKOUT_TTL_MS = 3 * 60 * 60 * 1000;
/** Days of midnight entries scheduled ahead. */
export const TIMELINE_DAYS = 7;

/** Monday = 0 … Sunday = 6. */
function weekdayIndex(date: Date) {
  return (date.getDay() + 6) % 7;
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatNumber(value: number) {
  return String(Math.round(value * 10) / 10);
}

function toUnit(weight: number, from: 'kg' | 'lb', to: 'kg' | 'lb') {
  if (from === to) return weight;
  return to === 'kg' ? weight * KG_PER_LB : weight / KG_PER_LB;
}

type LoggedSet = WidgetWorkout['exercises'][number]['sets'][number];

/** The same ranking markPersonalRecords uses: heaviest (in kg), or most reps for bodyweight. */
function setScore(set: LoggedSet) {
  return set.weight > 0 ? toUnit(set.weight, set.weightUnit, 'kg') : set.reps / 1000;
}

function topSet(sets: readonly LoggedSet[]) {
  return sets.reduce((a, b) => (setScore(b) > setScore(a) ? b : a));
}

function describeSet(name: string, set: LoggedSet, unit: 'kg' | 'lb') {
  return set.weight > 0
    ? `${name} ${formatNumber(toUnit(set.weight, set.weightUnit, unit))} ${unit} × ${set.reps}`
    : `${name} × ${set.reps}`;
}

function chronological(workouts: readonly WidgetWorkout[]) {
  return [...workouts].sort((a, b) => a.startedAt - b.startedAt);
}

function dayKeyOfWorkout(workout: WidgetWorkout) {
  return workout.localDayKey ?? localDayKey(new Date(workout.startedAt));
}

/** "6 exercises · about 55 min": about 2.5 minutes a set (work and rest) plus a warm-up. */
export function routineDetail(exercises: readonly { sets: number }[]) {
  const sets = exercises.reduce((sum, exercise) => sum + Math.max(0, exercise.sets), 0);
  const minutes = Math.max(10, Math.round((sets * 2.5 + 5) / 5) * 5);
  const count = exercises.length;
  return `${count} ${count === 1 ? 'exercise' : 'exercises'} · about ${minutes} min`;
}

/**
 * The routine to do next. Upward has no routine-per-day plan, so this is the member's rotation:
 * the routine they did least recently (never-done ones first, in their order). With no routines
 * of their own, it repeats their last workout. Null when there's nothing to offer.
 */
export function nextRoutine(
  routines: readonly WidgetRoutineInput[],
  workouts: readonly WidgetWorkout[],
): { routine: WidgetRoutineInput; startable: boolean } | null {
  if (routines.length > 0) {
    const lastDone = new Map<string, number>();
    for (const workout of workouts) {
      const key = workout.routine.trim().toLowerCase();
      lastDone.set(key, Math.max(lastDone.get(key) ?? -Infinity, workout.startedAt));
    }
    let best = routines[0];
    let bestAt = lastDone.get(best.name.trim().toLowerCase()) ?? -Infinity;
    for (const routine of routines.slice(1)) {
      const at = lastDone.get(routine.name.trim().toLowerCase()) ?? -Infinity;
      if (at < bestAt) {
        best = routine;
        bestAt = at;
      }
    }
    return { routine: best, startable: true };
  }
  const last = chronological(workouts).at(-1);
  if (!last || !last.routine.trim()) return null;
  return {
    routine: {
      id: '',
      name: last.routine.trim(),
      exercises: last.exercises.map((exercise) => ({ name: exercise.name, sets: exercise.sets.length })),
    },
    startable: false,
  };
}

/** The routine's first exercise as last logged: "Bench Press 82.5 kg × 8", or "". */
export function headlineSet(routine: WidgetRoutineInput, workouts: readonly WidgetWorkout[], unit: 'kg' | 'lb') {
  const first = routine.exercises[0]?.name.trim();
  if (!first) return '';
  const key = first.toLowerCase();
  const history = chronological(workouts);
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const exercise = history[i].exercises.find((item) => item.name.trim().toLowerCase() === key);
    if (exercise && !exercise.timed && exercise.sets.length > 0) {
      return describeSet(exercise.name.trim(), topSet(exercise.sets), unit);
    }
  }
  return '';
}

/**
 * The newest personal record: a workout's top set on an exercise beating every earlier workout's
 * (the rule markPersonalRecords uses), with how much it beat it by.
 */
export function latestPr(workouts: readonly WidgetWorkout[], unit: 'kg' | 'lb'): WidgetPr | null {
  const best = new Map<string, LoggedSet>();
  let latest: WidgetPr | null = null;
  for (const workout of chronological(workouts)) {
    for (const exercise of workout.exercises) {
      if (exercise.timed || exercise.sets.length === 0) continue;
      const key = exercise.name.trim().toLowerCase();
      const top = topSet(exercise.sets);
      const previous = best.get(key);
      if (previous && setScore(top) > setScore(previous)) {
        let delta = '';
        if (top.weight > 0 && previous.weight > 0) {
          const gain =
            toUnit(top.weight, top.weightUnit, unit) - toUnit(previous.weight, previous.weightUnit, unit);
          // Only a heavier top set is a weighted PR, so the gain is in weight.
          if (gain >= 0.05) delta = `+${formatNumber(gain)} ${unit}`;
        } else if (top.weight === 0 && previous.weight === 0) {
          delta = `+${top.reps - previous.reps} reps`;
        }
        latest = {
          text: describeSet(exercise.name.trim(), top, unit),
          delta,
          url: WIDGET_URLS.workout(workout.id),
        };
      }
      if (!previous || setScore(top) > setScore(previous)) best.set(key, top);
    }
  }
  return latest;
}

function weekStrip(date: Date, days: ReadonlySet<string>, trainingDays: readonly Weekday[]): WidgetDay[] {
  const monday = addDays(date, -weekdayIndex(date));
  const today = localDayKey(date);
  return DAY_LETTERS.map((l, i) => {
    const day = addDays(monday, i);
    const key = localDayKey(day);
    return {
      l,
      n: day.getDate(),
      done: key <= today && days.has(key),
      today: key === today,
      reminder: trainingDays.includes(WEEKDAYS[i]),
    };
  });
}

/** When the plan is for: today unless they've trained or it's not a reminder day. */
function planTiming(date: Date, trainedToday: boolean, trainingDays: readonly Weekday[]) {
  const todayIndex = weekdayIndex(date);
  if (!trainedToday && (trainingDays.length === 0 || trainingDays.includes(WEEKDAYS[todayIndex]))) {
    return { label: 'TODAY', when: 'Today' };
  }
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    if (trainingDays.includes(WEEKDAYS[(todayIndex + ahead) % 7])) {
      const when = ahead === 1 ? 'Tomorrow' : DAY_NAMES[addDays(date, ahead).getDay()];
      return { label: `NEXT · ${when.toUpperCase()}`, when };
    }
  }
  return { label: 'NEXT UP', when: '' };
}

function signedOutProps(input: Pick<WidgetInput, 'images'>, message: string): UpwardWidgetProps {
  return {
    v: 1,
    state: 'signedOut',
    img: input.images,
    url: WIDGET_URLS.app,
    streakUrl: WIDGET_URLS.app,
    message,
    streak: 0,
    streakChip: '',
    count: 0,
    target: 0,
    remaining: 0,
    status: 'onTrack',
    weekLine: '',
    chip: '',
    inline: message,
    week: [],
    plan: null,
    nextLine: '',
    friends: [],
    pr: null,
  };
}

/** What the widgets show before any account is known, and after signing out. */
export function signedOutSnapshot(images = ''): UpwardWidgetProps {
  return signedOutProps({ images }, 'Sign in to Upward');
}

function friendsOf(friends: readonly WidgetFriendInput[]): WidgetFriend[] {
  return friends
    .filter((friend) => friend.uid && friend.name.trim())
    .slice(0, 3)
    .map((friend, index) => ({
      uid: friend.uid,
      initial: friend.name.trim().charAt(0).toUpperCase(),
      photo: friend.photo ?? '',
      name: friend.name.trim().split(/\s+/)[0],
      doing: friend.doing.trim() || 'Training',
      color: FRIEND_COLORS[index % FRIEND_COLORS.length],
      url: WIDGET_URLS.user(friend.uid),
    }));
}

/** The widgets' props as of `date`. `withFriends: false` for entries past the presence's life. */
export function buildSnapshot(input: WidgetInput, date: Date, withFriends = true): UpwardWidgetProps {
  if (input.account === 'signedOut') return signedOutProps(input, 'Sign in to Upward');
  if (input.account === 'loading') {
    return { ...signedOutProps(input, 'Open Upward to see your streak'), state: 'loading' };
  }

  const today = localDayKey(date);
  const days = new Set(input.workouts.map(dayKeyOfWorkout).filter((key) => key <= today));
  const summary = summarizeStreak(days, today, input.plan);
  const { count, target, remaining, openDays, reachable } = summary.thisWeek;
  const streak = summary.current;
  const trainedToday = days.has(today);

  let status: WidgetWeekStatus = 'onTrack';
  if (remaining === 0) status = 'done';
  else if (!reachable) status = 'missed';
  else if (remaining >= openDays) status = 'atRisk';

  let weekLine = `${count} of ${target} this week`;
  if (status === 'done') weekLine = `Streak safe · ${count} of ${target}`;
  else if (status === 'missed') weekLine = 'Fresh start Monday';
  else if (status === 'atRisk') weekLine = openDays <= 1 ? `${remaining} to go today` : `${remaining} to go by Sunday`;

  const next = nextRoutine(input.routines, input.workouts);
  let plan: WidgetPlan | null = null;
  const active = input.activeWorkout;
  if (active && date.getTime() < active.startedAt + ACTIVE_WORKOUT_TTL_MS) {
    // Mid-workout: say so and go back to it, rather than offer the next routine.
    plan = {
      label: 'TRAINING NOW',
      when: 'Now',
      name: active.name,
      detail: 'Workout in progress',
      headline: '',
      url: WIDGET_URLS.home,
      cta: 'Resume',
    };
  } else if (next) {
    const timing = planTiming(date, trainedToday, input.trainingDays);
    plan = {
      ...timing,
      name: next.routine.name,
      detail: routineDetail(next.routine.exercises),
      headline: headlineSet(next.routine, input.workouts, input.unit),
      url: next.startable ? WIDGET_URLS.start(next.routine.id) : WIDGET_URLS.home,
    };
  }

  const empty = streak === 0;
  const message = input.workouts.length === 0 ? 'Log a workout to start your streak' : 'Log a workout to start a new streak';
  let inline = message;
  if (!empty) inline = `${streak}-day streak · ${remaining > 0 ? `${remaining} to go this week` : 'week done'}`;

  return {
    v: 1,
    state: empty ? 'empty' : 'ready',
    img: input.images,
    url: WIDGET_URLS.home,
    streakUrl: WIDGET_URLS.profileWeek,
    message,
    streak,
    streakChip: empty ? 'Start a streak' : `${streak} ${streak === 1 ? 'day' : 'days'}`,
    count,
    target,
    remaining,
    // A week can't be "at risk" or "missed" with no streak to lose.
    status: empty && status !== 'done' ? 'onTrack' : status,
    weekLine: empty && status !== 'done' ? `${count} of ${target} this week` : weekLine,
    chip: !empty && status === 'atRisk' ? DAY_NAMES[date.getDay()].toUpperCase() : '',
    inline,
    week: weekStrip(date, days, input.trainingDays),
    plan,
    nextLine: plan ? (plan.cta ? `Training now · ${plan.name}` : `Next: ${plan.name}${plan.when ? ` · ${plan.when}` : ''}`) : '',
    friends: withFriends ? friendsOf(input.friends) : [],
    pr: latestPr(input.workouts, input.unit),
  };
}

/**
 * Timeline entries from `now`: the current state, the same without friends once their presence
 * would be stale, then every local midnight for the next week, so the streak, the week strip and
 * "today" roll over (a week that ended short ends the streak on Monday) with the app closed.
 * Future entries assume no new workouts; logging one refreshes the whole timeline.
 */
export function buildTimeline(input: WidgetInput, now: Date): WidgetTimelineEntry[] {
  const first = buildSnapshot(input, now);
  if (input.account !== 'ready') return [{ date: now, props: first }];
  const entries: WidgetTimelineEntry[] = [{ date: now, props: first }];
  const nextMidnight = addDays(startOfDay(now), 1);
  const friendsGone = new Date(now.getTime() + FRIENDS_TTL_MS);
  if (first.friends.length > 0 && friendsGone < nextMidnight) {
    entries.push({ date: friendsGone, props: buildSnapshot(input, friendsGone, false) });
  }
  // An open workout the app never closed stops showing as "Training now" after a while.
  const activeEnd = input.activeWorkout ? new Date(input.activeWorkout.startedAt + ACTIVE_WORKOUT_TTL_MS) : null;
  if (activeEnd && activeEnd > now && activeEnd < nextMidnight) {
    const withFriends = activeEnd < friendsGone;
    entries.push({ date: activeEnd, props: buildSnapshot(input, activeEnd, withFriends) });
    entries.sort((a, b) => a.date.getTime() - b.date.getTime());
  }
  for (let day = 1; day <= TIMELINE_DAYS; day += 1) {
    const midnight = addDays(startOfDay(now), day);
    entries.push({ date: midnight, props: buildSnapshot(input, midnight, false) });
  }
  return entries;
}

/**
 * Drops every null, deeply. Widget props are written to the app group's UserDefaults, which
 * can't hold NSNull: a null anywhere makes the native call throw. The layout reads missing and
 * null the same way, so leaving them out changes nothing on screen.
 */
export function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.filter((item) => item !== null).map((item) => withoutNulls(item)) as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (item !== null && item !== undefined) out[key] = withoutNulls(item);
    }
    return out as T;
  }
  return value;
}
