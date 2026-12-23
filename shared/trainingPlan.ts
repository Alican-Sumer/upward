// The training plan built from the onboarding answers, shared by the app (the preview, and the
// routines it adds) and the backend (completeOnboarding stores the plan on the account).
//
// Every answer feeds it:
// - goal: the rep scheme and how long the rest is (so how much fits in a session);
// - experience: the sets per exercise;
// - training location and equipment: which variation of each movement;
// - days a week and training days: the split and which sessions land on which days;
// - focus muscles: those exercises move up the order and get an extra set;
// - session length, less any cardio: how many exercises fit;
// - workout style (with experience): whether the plan is added, suggested or left out.

import {
  type CardioPlacement,
  isRecord,
  MUSCLE_GROUPS,
  type OnboardingAnswers,
  SESSION_MINUTES,
  WEEKDAYS,
  type Weekday,
} from './contracts';

export type PlanGoal = OnboardingAnswers['goal'];
export type PlanExperience = OnboardingAnswers['experienceLevel'];
export type PlanStyle = OnboardingAnswers['workoutStyle'];
export type PlanLocation = OnboardingAnswers['trainingLocation'];
export type PlanMuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** Minutes the cardio timer can run for. */
export const CARDIO_MINUTES = [5, 10, 15, 20, 30] as const;
/** What onboarding promised: a 10 minute warm-up, or a 10–15 minute finisher. */
export const DEFAULT_CARDIO_MINUTES: Record<Exclude<CardioPlacement, 'none'>, number> = {
  start: 10,
  end: 15,
};

/** What each place usually has, before the user fine-tunes it. */
export const LOCATION_EQUIPMENT: Record<PlanLocation, string[]> = {
  commercialGym: [
    'bodyweight',
    'barbell',
    'dumbbell',
    'kettlebell',
    'bands',
    'ezBar',
    'cable',
    'machine',
    'medicineBall',
    'stabilityBall',
    'foamRoller',
    'specialty',
  ],
  smallGym: ['bodyweight', 'barbell', 'dumbbell', 'ezBar', 'cable', 'machine', 'bands'],
  homeGym: ['bodyweight', 'barbell', 'dumbbell', 'kettlebell', 'bands', 'ezBar', 'foamRoller'],
  bodyweightOnly: ['bodyweight'],
};

const GOALS: readonly PlanGoal[] = ['buildMuscle', 'loseFat', 'buildStrength'];
const EXPERIENCE: readonly PlanExperience[] = ['beginner', 'intermediate', 'advanced'];
const STYLES: readonly PlanStyle[] = ['guided', 'buildYourOwn'];
const LOCATIONS: readonly PlanLocation[] = ['commercialGym', 'smallGym', 'homeGym', 'bodyweightOnly'];

/** Everything the plan, the live workout and coaching read from the account. */
export type TrainingPreferences = {
  goal: PlanGoal;
  experienceLevel: PlanExperience;
  workoutStyle: PlanStyle;
  trainingLocation: PlanLocation;
  sessionsPerWeek: number;
  trainingDays: Weekday[];
  /** Where the cardio timer goes in every workout. */
  cardioPlacement: CardioPlacement;
  cardioMinutes: number;
  /** Empty means a balanced program. */
  focus: PlanMuscleGroup[];
  targetSessionMinutes: number;
  equipmentIds: string[];
};

export const DEFAULT_TRAINING_PREFERENCES: TrainingPreferences = {
  goal: 'buildMuscle',
  experienceLevel: 'beginner',
  workoutStyle: 'guided',
  trainingLocation: 'commercialGym',
  sessionsPerWeek: 3,
  trainingDays: [],
  cardioPlacement: 'none',
  cardioMinutes: DEFAULT_CARDIO_MINUTES.start,
  focus: [],
  targetSessionMinutes: 60,
  equipmentIds: LOCATION_EQUIPMENT.commercialGym,
};

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

export function isCardioPlacement(value: unknown): value is CardioPlacement {
  return value === 'none' || value === 'start' || value === 'end';
}

export function cleanCardioMinutes(value: unknown, placement: CardioPlacement): number {
  if (typeof value === 'number' && (CARDIO_MINUTES as readonly number[]).includes(value)) return value;
  return placement === 'end' ? DEFAULT_CARDIO_MINUTES.end : DEFAULT_CARDIO_MINUTES.start;
}

/** Focus groups as stored ("every group" is how a balanced program is sent), or none. */
export function focusFrom(value: unknown): PlanMuscleGroup[] {
  if (!Array.isArray(value)) return [];
  const groups = MUSCLE_GROUPS.filter((group) => value.includes(group));
  return groups.length === MUSCLE_GROUPS.length ? [] : groups;
}

/**
 * The training preferences on an account (users/{uid}.trainingPreferences), with safe fallbacks.
 *
 * Cardio only counts once it's been chosen with the cardio timer in place
 * (`cardioPlacement`): accounts from before it answered a question that did nothing, so they
 * start with no cardio until they turn it on in Settings.
 */
export function trainingPreferencesFrom(account: unknown): TrainingPreferences {
  const prefs = isRecord(account) && isRecord(account.trainingPreferences) ? account.trainingPreferences : {};
  const location = oneOf(prefs.trainingLocation, LOCATIONS, DEFAULT_TRAINING_PREFERENCES.trainingLocation);
  const sessions =
    typeof prefs.sessionsPerWeek === 'number' && prefs.sessionsPerWeek >= 1 && prefs.sessionsPerWeek <= 7
      ? Math.round(prefs.sessionsPerWeek)
      : DEFAULT_TRAINING_PREFERENCES.sessionsPerWeek;
  const days = Array.isArray(prefs.trainingDays) ? (prefs.trainingDays as unknown[]) : [];
  const cardioPlacement = isCardioPlacement(prefs.cardioPlacement) ? prefs.cardioPlacement : 'none';
  const minutes = (SESSION_MINUTES as readonly number[]).includes(prefs.targetSessionMinutes as number)
    ? (prefs.targetSessionMinutes as number)
    : DEFAULT_TRAINING_PREFERENCES.targetSessionMinutes;
  const equipment = Array.isArray(prefs.equipmentIds)
    ? (prefs.equipmentIds as unknown[]).filter((id): id is string => typeof id === 'string')
    : [];
  return {
    goal: oneOf(prefs.goal, GOALS, DEFAULT_TRAINING_PREFERENCES.goal),
    experienceLevel: oneOf(prefs.experienceLevel, EXPERIENCE, DEFAULT_TRAINING_PREFERENCES.experienceLevel),
    workoutStyle: oneOf(prefs.workoutStyle, STYLES, DEFAULT_TRAINING_PREFERENCES.workoutStyle),
    trainingLocation: location,
    sessionsPerWeek: sessions,
    trainingDays: WEEKDAYS.filter((day) => days.includes(day)),
    cardioPlacement,
    cardioMinutes: cleanCardioMinutes(prefs.cardioMinutes, cardioPlacement),
    focus: focusFrom(prefs.muscleGroupEmphasis),
    targetSessionMinutes: minutes,
    equipmentIds: equipment.length ? equipment : LOCATION_EQUIPMENT[location],
  };
}

// --- Exercises -------------------------------------------------------------------------------

type Variation = [string[], string];

/** The first exercise whose equipment the user has. The last option should be bodyweight. */
function choose(kit: string[], options: Variation[]) {
  return (options.find(([needs]) => needs.every((id) => kit.includes(id))) ?? options.at(-1)!)[1];
}

export type SessionKind = 'push' | 'pull' | 'legs' | 'upper' | 'lower' | 'full';

const SESSION_TITLES: Record<SessionKind, string> = {
  push: 'Push Day',
  pull: 'Pull Day',
  legs: 'Leg Day',
  upper: 'Upper Body',
  lower: 'Lower Body',
  full: 'Full Body',
};

const SESSION_MUSCLES: Record<SessionKind, string> = {
  push: 'Chest, shoulders & triceps',
  pull: 'Back, rear delts & biceps',
  legs: 'Quads, hamstrings, glutes & calves',
  upper: 'Chest, back, shoulders & arms',
  lower: 'Legs, glutes & core',
  full: 'Every major muscle group',
};

/** A movement slot: its group and whether it's a big compound lift (heavier, longer rest). */
type Move = { group: PlanMuscleGroup; name: string; compound: boolean; timed?: boolean };

function movesFor(kind: SessionKind, kit: string[]): Move[] {
  const squat = choose(kit, [
    [['barbell'], 'Barbell Squat'],
    [['dumbbell'], 'Goblet Squat'],
    [['kettlebell'], 'Goblet Squat'],
    [['bodyweight'], 'Bodyweight Squat'],
  ]);
  const hinge = choose(kit, [
    [['barbell'], 'Romanian Deadlift'],
    [['dumbbell'], 'Dumbbell Romanian Deadlift'],
    [['kettlebell'], 'Kettlebell Swing'],
    [['bodyweight'], 'Glute Bridge'],
  ]);
  const press = choose(kit, [
    [['barbell'], 'Barbell Bench Press'],
    [['dumbbell'], 'Dumbbell Bench Press'],
    [['machine'], 'Machine Chest Press'],
    [['bodyweight'], 'Push-Up'],
  ]);
  const incline = choose(kit, [
    [['dumbbell'], 'Incline Dumbbell Press'],
    [['machine'], 'Machine Chest Press'],
    [['bodyweight'], 'Decline Push-Up'],
  ]);
  const fly = choose(kit, [
    [['cable'], 'Cable Fly'],
    [['machine'], 'Pec Deck'],
    [['dumbbell'], 'Dumbbell Fly'],
    [['bands'], 'Band Chest Fly'],
    [['bodyweight'], 'Wide Push-Up'],
  ]);
  const overhead = choose(kit, [
    [['barbell'], 'Overhead Press'],
    [['dumbbell'], 'Seated Dumbbell Press'],
    [['kettlebell'], 'Kettlebell Press'],
    [['bodyweight'], 'Pike Push-Up'],
  ]);
  const row = choose(kit, [
    [['barbell'], 'Barbell Row'],
    [['dumbbell'], 'One Arm Dumbbell Row'],
    [['cable'], 'Seated Cable Row'],
    [['bands'], 'Band Row'],
    [['bodyweight'], 'Inverted Row'],
  ]);
  const vertical = choose(kit, [
    [['cable'], 'Lat Pulldown'],
    [['machine'], 'Assisted Pull-Up'],
    [['bodyweight'], 'Pull-Up'],
    [['bands'], 'Band Pulldown'],
  ]);
  const lateral = choose(kit, [
    [['cable'], 'Cable Lateral Raise'],
    [['dumbbell'], 'Dumbbell Lateral Raise'],
    [['bands'], 'Band Lateral Raise'],
    [['bodyweight'], 'Plank Shoulder Tap'],
  ]);
  const rearDelt = choose(kit, [
    [['cable'], 'Face Pull'],
    [['dumbbell'], 'Rear Delt Fly'],
    [['bands'], 'Band Pull-Apart'],
    [['bodyweight'], 'Superman'],
  ]);
  const curl = choose(kit, [
    [['ezBar'], 'EZ Bar Curl'],
    [['dumbbell'], 'Hammer Curl'],
    [['cable'], 'Cable Curl'],
    [['bands'], 'Band Curl'],
    [['bodyweight'], 'Towel Curl'],
  ]);
  const triceps = choose(kit, [
    [['cable'], 'Triceps Pushdown'],
    [['dumbbell'], 'Overhead Triceps Extension'],
    [['bands'], 'Band Triceps Extension'],
    [['bodyweight'], 'Bench Dip'],
  ]);
  const lunge = choose(kit, [
    [['dumbbell'], 'Walking Lunge'],
    [['bodyweight'], 'Reverse Lunge'],
  ]);
  const legAccessory = choose(kit, [
    [['machine'], 'Leg Press'],
    [['dumbbell'], 'Bulgarian Split Squat'],
    [['bodyweight'], 'Step-Up'],
  ]);
  const hamstring = choose(kit, [
    [['machine'], 'Leg Curl'],
    [['stabilityBall'], 'Stability Ball Leg Curl'],
    [['bodyweight'], 'Single Leg Glute Bridge'],
  ]);
  const calf = choose(kit, [
    [['machine'], 'Standing Calf Raise'],
    [['bodyweight'], 'Single Leg Calf Raise'],
  ]);
  const core = choose(kit, [
    [['cable'], 'Cable Crunch'],
    [['bodyweight'], 'Hanging Leg Raise'],
  ]);

  const move = (group: PlanMuscleGroup, name: string, compound = false): Move => ({ group, name, compound });
  const plank: Move = { group: 'core', name: 'Plank', compound: false, timed: true };

  // In priority order: what a short session keeps comes first.
  const list: Record<SessionKind, Move[]> = {
    push: [
      move('chest', press, true),
      move('shoulders', overhead, true),
      move('chest', incline),
      move('shoulders', lateral),
      move('arms', triceps),
      move('chest', fly),
      plank,
    ],
    pull: [
      move('back', vertical, true),
      move('back', row, true),
      move('shoulders', rearDelt),
      move('arms', curl),
      move('shoulders', lateral),
      move('core', core),
    ],
    legs: [
      move('legs', squat, true),
      move('legs', hinge, true),
      move('legs', legAccessory),
      move('legs', lunge),
      move('legs', hamstring),
      move('legs', calf),
      move('core', core),
    ],
    upper: [
      move('chest', press, true),
      move('back', row, true),
      move('shoulders', overhead),
      move('back', vertical),
      move('arms', curl),
      move('arms', triceps),
      move('shoulders', lateral),
    ],
    lower: [
      move('legs', squat, true),
      move('legs', hinge, true),
      move('legs', lunge),
      move('legs', legAccessory),
      move('legs', calf),
      move('core', core),
      plank,
    ],
    full: [
      move('legs', squat, true),
      move('chest', press, true),
      move('back', row, true),
      move('legs', hinge),
      move('shoulders', overhead),
      move('arms', curl),
      move('arms', triceps),
      plank,
    ],
  };
  // The same variation can fill two slots on a small kit (e.g. Goblet Squat): keep the first.
  const seen = new Set<string>();
  return list[kind].filter((item) => !seen.has(item.name) && Boolean(seen.add(item.name)));
}

// --- Splits ----------------------------------------------------------------------------------

/** Which sessions run on which days, for each number of days a week. */
const SPLITS: Record<number, { name: string; days: [Weekday, SessionKind][] }> = {
  1: { name: 'Full Body', days: [['Wed', 'full']] },
  2: { name: 'Full Body', days: [['Mon', 'full'], ['Thu', 'full']] },
  3: { name: 'Push Pull Legs', days: [['Mon', 'push'], ['Wed', 'pull'], ['Fri', 'legs']] },
  4: {
    name: 'Upper Lower',
    days: [['Mon', 'upper'], ['Tue', 'lower'], ['Thu', 'upper'], ['Fri', 'lower']],
  },
  5: {
    name: 'Push Pull Legs + Upper Lower',
    days: [['Mon', 'push'], ['Tue', 'pull'], ['Wed', 'legs'], ['Fri', 'upper'], ['Sat', 'lower']],
  },
  6: {
    name: 'Push Pull Legs ×2',
    days: [['Mon', 'push'], ['Tue', 'pull'], ['Wed', 'legs'], ['Thu', 'push'], ['Fri', 'pull'], ['Sat', 'legs']],
  },
  7: {
    name: 'Push Pull Legs ×2 + Full Body',
    days: [
      ['Mon', 'push'],
      ['Tue', 'pull'],
      ['Wed', 'legs'],
      ['Thu', 'push'],
      ['Fri', 'pull'],
      ['Sat', 'legs'],
      ['Sun', 'full'],
    ],
  },
};

export function defaultTrainingDays(count: number): Weekday[] {
  return SPLITS[Math.min(7, Math.max(1, Math.round(count)))].days.map(([day]) => day);
}

/** The rep scheme and rest (seconds) for each goal, for compound lifts and the rest. */
const GOAL_SCHEME: Record<
  PlanGoal,
  {
    name: string;
    scheme: string;
    detail: string;
    compound: { reps: string; beginnerReps: string; rest: number };
    accessory: { reps: string; rest: number };
  }
> = {
  buildStrength: {
    name: 'Strength Builder',
    scheme: '4–6 reps',
    detail: 'Heavy compound lifts first, 2–3 minutes rest, and a little more weight each week.',
    compound: { reps: '4–6', beginnerReps: '5', rest: 180 },
    accessory: { reps: '8–10', rest: 90 },
  },
  buildMuscle: {
    name: 'Muscle Builder',
    scheme: '8–12 reps',
    detail: 'Moderate weights close to failure with 60–90 seconds rest for steady growth.',
    compound: { reps: '6–10', beginnerReps: '8–10', rest: 120 },
    accessory: { reps: '10–12', rest: 75 },
  },
  loseFat: {
    name: 'Lean & Defined',
    scheme: '10–15 reps',
    detail: 'Short rest keeps the pace up so you hold your muscle and burn more.',
    compound: { reps: '10–12', beginnerReps: '10–12', rest: 75 },
    accessory: { reps: '12–15', rest: 45 },
  },
};

export type PlanExercise = { name: string; sets: number; reps: string };

export type PlanSession = {
  kind: SessionKind;
  title: string;
  /** What it trains, e.g. "Chest, shoulders & triceps". */
  muscles: string;
  /** The days it's on, Monday first. */
  days: Weekday[];
  exercises: PlanExercise[];
};

/** add: put the routines in My Workouts. suggest: offer them. none: leave routines empty. */
export type PlanRecommendation = 'add' | 'suggest' | 'none';

export type TrainingPlan = {
  name: string;
  split: string;
  scheme: string;
  schemeDetail: string;
  /** Sets on most exercises (focus exercises get one more). */
  sets: number;
  /** The whole session, cardio included. */
  minutes: number;
  /** Each training day and its session, in week order. */
  days: { day: Weekday; kind: SessionKind; title: string }[];
  /** One per distinct session: these become the routines. */
  sessions: PlanSession[];
  cardio: { placement: Exclude<CardioPlacement, 'none'>; minutes: number } | null;
  focus: PlanMuscleGroup[];
  recommendation: PlanRecommendation;
};

/** Guided members get the plan added; new lifters building their own get it offered. */
export function planRecommendation(prefs: Pick<TrainingPreferences, 'workoutStyle' | 'experienceLevel'>): PlanRecommendation {
  if (prefs.workoutStyle === 'guided') return 'add';
  return prefs.experienceLevel === 'beginner' ? 'suggest' : 'none';
}

/** Minutes for getting going, outside the exercises themselves. */
const SESSION_OVERHEAD_MINUTES = 2;
/** Most sets on one exercise when spare time tops a session up. */
const MAX_SETS: Record<PlanExperience, number> = { beginner: 4, intermediate: 5, advanced: 5 };
/** Spare minutes worth topping up with extra sets; less is just breathing room. */
const TOP_UP_MINUTES = 10;
/** Minutes a working set takes, before the rest. */
const SET_MINUTES = 0.75;
/** Minutes to set up an exercise; big lifts also take a few warm-up sets. */
const SETUP_MINUTES = { compound: 3, accessory: 2 };
const MIN_EXERCISES = 3;
/** Beginners recover best from fewer exercises done well. */
const MAX_EXERCISES: Record<PlanExperience, number> = { beginner: 6, intermediate: 8, advanced: 8 };
/** Bodyweight moves are too light for low reps, so they keep the accessory range. */
const BODYWEIGHT_MOVE = /^(push-up|decline push-up|pike push-up|wide push-up|bodyweight squat|glute bridge|single leg glute bridge|inverted row|reverse lunge|step-up)$/i;

function setsFor(experience: PlanExperience, compound: boolean) {
  if (experience === 'advanced') return compound ? 4 : 3;
  if (experience === 'intermediate') return compound ? 4 : 3;
  return 3;
}

export function buildTrainingPlan(prefs: TrainingPreferences): TrainingPlan {
  const scheme = GOAL_SCHEME[prefs.goal];
  const count = Math.min(7, Math.max(1, prefs.sessionsPerWeek));
  // Three-day fat-loss plans work better as full-body sessions.
  const split =
    count === 3 && prefs.goal === 'loseFat'
      ? { name: 'Full Body', days: [['Mon', 'full'], ['Wed', 'full'], ['Fri', 'full']] as [Weekday, SessionKind][] }
      : SPLITS[count];
  const chosenDays =
    prefs.trainingDays.length === count ? WEEKDAYS.filter((day) => prefs.trainingDays.includes(day)) : [];
  const days = split.days.map(([fallback, kind], i) => ({
    day: chosenDays[i] ?? fallback,
    kind,
    title: SESSION_TITLES[kind],
  }));

  const cardio =
    prefs.cardioPlacement === 'none' ? null : { placement: prefs.cardioPlacement, minutes: prefs.cardioMinutes };
  // Cardio comes out of the session's time, so the lifting fits around it.
  const liftingMinutes = Math.max(
    15,
    prefs.targetSessionMinutes - SESSION_OVERHEAD_MINUTES - (cardio?.minutes ?? 0),
  );
  const kit = prefs.equipmentIds.length ? prefs.equipmentIds : LOCATION_EQUIPMENT[prefs.trainingLocation];
  const focus = prefs.focus;

  const kinds = [...new Set(days.map((day) => day.kind))];
  const sessions: PlanSession[] = kinds.map((kind) => {
    const moves = movesFor(kind, kit);
    // Compound lifts lead; focus groups come next, so they make the cut on shorter sessions.
    const ordered = focus.length
      ? [
          ...moves.filter((item) => item.compound),
          ...moves.filter((item) => !item.compound && focus.includes(item.group)),
          ...moves.filter((item) => !item.compound && !focus.includes(item.group)),
        ]
      : moves;
    const exercises: PlanExercise[] = [];
    /** Minutes one more set of each exercise would take. */
    const costs: number[] = [];
    let used = 0;
    for (const item of ordered) {
      const focused = focus.includes(item.group);
      const sets = Math.min(5, setsFor(prefs.experienceLevel, item.compound) + (focused ? 1 : 0));
      const rest = item.compound ? scheme.compound.rest : scheme.accessory.rest;
      const cost =
        sets * (SET_MINUTES + rest / 60) + (item.compound ? SETUP_MINUTES.compound : SETUP_MINUTES.accessory);
      if (exercises.length >= MIN_EXERCISES && used + cost > liftingMinutes) continue;
      if (exercises.length >= MAX_EXERCISES[prefs.experienceLevel]) break;
      used += cost;
      const reps = item.timed
        ? '45 s'
        : item.group === 'core'
          ? '12–15'
          : item.compound && !BODYWEIGHT_MOVE.test(item.name)
            ? prefs.experienceLevel === 'beginner'
              ? scheme.compound.beginnerReps
              : scheme.compound.reps
            : scheme.accessory.reps;
      exercises.push({ name: item.name, sets, reps });
      costs.push(SET_MINUTES + rest / 60);
    }
    // A long session with every exercise in: spend the spare time on extra sets, big lifts first.
    let spare = liftingMinutes - used;
    if (spare >= TOP_UP_MINUTES) {
      let added = true;
      while (added) {
        added = false;
        for (const [i, exercise] of exercises.entries()) {
          // Timed holds stay at their usual sets.
          if (exercise.reps.endsWith(' s')) continue;
          if (exercise.sets >= MAX_SETS[prefs.experienceLevel] || costs[i] > spare) continue;
          exercise.sets += 1;
          spare -= costs[i];
          added = true;
        }
      }
    }
    return {
      kind,
      title: SESSION_TITLES[kind],
      muscles: SESSION_MUSCLES[kind],
      days: WEEKDAYS.filter((day) => days.some((entry) => entry.kind === kind && entry.day === day)),
      exercises,
    };
  });

  return {
    name: scheme.name,
    split: split.name,
    scheme: scheme.scheme,
    schemeDetail: scheme.detail,
    sets: setsFor(prefs.experienceLevel, false),
    minutes: prefs.targetSessionMinutes,
    days,
    sessions,
    cardio,
    focus,
    recommendation: planRecommendation(prefs),
  };
}

// --- Routines --------------------------------------------------------------------------------

export type PlanRoutine = {
  name: string;
  summary: string;
  session: string;
  exercises: PlanExercise[];
};

function joinDays(days: Weekday[]) {
  if (days.length <= 1) return days.join('');
  return `${days.slice(0, -1).join(', ')} & ${days.at(-1)}`;
}

/** The plan's sessions as routines for My Workouts, first session first. */
export function planRoutines(plan: TrainingPlan): PlanRoutine[] {
  return plan.sessions.map((session) => {
    const sets = session.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
    return {
      name: session.title,
      summary: `${joinDays(session.days)} · ${session.exercises.length} exercises · ${sets} sets`,
      session: session.muscles,
      exercises: session.exercises,
    };
  });
}

// --- The plan stored on the account -----------------------------------------------------------

/** pending: waiting to be added or answered. none: nothing to add. */
export type StoredPlanStatus = 'pending' | 'added' | 'dismissed' | 'none';

/** users/{uid}.trainingPlan, written by the backend. */
export type StoredTrainingPlan = {
  id: string;
  version: 1;
  recommendation: PlanRecommendation;
  status: StoredPlanStatus;
  name: string;
  split: string;
  scheme: string;
  routines: PlanRoutine[];
  createdAt: number;
};

const STATUSES: readonly StoredPlanStatus[] = ['pending', 'added', 'dismissed', 'none'];
const RECOMMENDATIONS: readonly PlanRecommendation[] = ['add', 'suggest', 'none'];

export function storedPlanFor(id: string, plan: TrainingPlan, createdAt: number): StoredTrainingPlan {
  return {
    id,
    version: 1,
    recommendation: plan.recommendation,
    status: plan.recommendation === 'none' ? 'none' : 'pending',
    name: plan.name,
    split: plan.split,
    scheme: plan.scheme,
    routines: planRoutines(plan),
    createdAt,
  };
}

function exerciseFrom(value: unknown): PlanExercise | null {
  if (!isRecord(value)) return null;
  const { name, sets, reps } = value;
  if (typeof name !== 'string' || !name || typeof reps !== 'string') return null;
  if (typeof sets !== 'number' || !Number.isInteger(sets) || sets < 1 || sets > 10) return null;
  return { name, sets, reps };
}

/** The stored plan on an account, or null when there isn't a readable one. */
export function storedPlanFrom(account: unknown): StoredTrainingPlan | null {
  const plan = isRecord(account) ? account.trainingPlan : undefined;
  if (!isRecord(plan) || typeof plan.id !== 'string' || plan.version !== 1) return null;
  if (!Array.isArray(plan.routines)) return null;
  const routines: PlanRoutine[] = [];
  for (const routine of plan.routines) {
    if (!isRecord(routine) || typeof routine.name !== 'string' || !Array.isArray(routine.exercises)) return null;
    const exercises = routine.exercises.map(exerciseFrom);
    if (exercises.some((exercise) => exercise === null)) return null;
    routines.push({
      name: routine.name,
      summary: typeof routine.summary === 'string' ? routine.summary : '',
      session: typeof routine.session === 'string' ? routine.session : '',
      exercises: exercises as PlanExercise[],
    });
  }
  return {
    id: plan.id,
    version: 1,
    recommendation: oneOf(plan.recommendation, RECOMMENDATIONS, 'none'),
    status: oneOf(plan.status, STATUSES, 'none'),
    name: typeof plan.name === 'string' ? plan.name : '',
    split: typeof plan.split === 'string' ? plan.split : '',
    scheme: typeof plan.scheme === 'string' ? plan.scheme : '',
    routines,
    createdAt: typeof plan.createdAt === 'number' ? plan.createdAt : 0,
  };
}
