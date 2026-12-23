// Routines offered in the Choose a Routine step. Popular programs use their usual first
// session; "Your Routines" is mock data until saved routines exist.

export type Exercise = {
  id?: string;
  name: string;
  sets: number;
  /** Target per set, as lifters write it: "5", "8–12", "AMRAP", "45 s". */
  reps: string;
  /**
   * Rest between sets in seconds, as the user set it in the routine editor. Unset means the
   * advised rest for the exercise (`defaultRestSeconds` in restTimer.ts), so built-in and older
   * routines follow the advice without storing a number.
   */
  restSeconds?: number;
};

export type CategoryId = 'strength' | 'muscle' | 'balanced' | 'bodyweight';

export type Category = { id: CategoryId; name: string; description: string };

export const CATEGORIES: Category[] = [
  {
    id: 'strength',
    name: 'Strength',
    description: 'Low reps and steady progression on the big barbell lifts.',
  },
  {
    id: 'muscle',
    name: 'Muscle Building',
    description: 'Higher-volume splits built for size.',
  },
  {
    id: 'balanced',
    name: 'Full Body & Upper / Lower',
    description: 'Hit everything a few times a week. Great for starting out.',
  },
  {
    id: 'bodyweight',
    name: 'Bodyweight',
    description: 'No gym needed: just you, the floor and a pull-up bar.',
  },
];

export type Routine = {
  id: string;
  /** Which shelf a popular routine belongs on. Your own routines have none. */
  category?: CategoryId;
  name: string;
  /** Short line under the name, e.g. how often and for whom. */
  summary: string;
  /** The session the routine starts with. */
  session: string;
  exercises: Exercise[];
};

export const MY_ROUTINES: Routine[] = [
  {
    id: 'mine-push',
    name: 'Morning Push',
    summary: 'Last done 2 days ago',
    session: 'Chest, shoulders & triceps',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '8' },
      { name: 'Seated Dumbbell Press', sets: 3, reps: '10' },
      { name: 'Cable Fly', sets: 3, reps: '12' },
      { name: 'Lateral Raise', sets: 3, reps: '15' },
      { name: 'Triceps Pushdown', sets: 3, reps: '12' },
    ],
  },
  {
    id: 'mine-legs',
    name: 'Leg Day',
    summary: 'Last done 5 days ago',
    session: 'Quads, hamstrings & calves',
    exercises: [
      { name: 'Back Squat', sets: 4, reps: '6' },
      { name: 'Romanian Deadlift', sets: 3, reps: '8' },
      { name: 'Walking Lunge', sets: 3, reps: '12' },
      { name: 'Leg Curl', sets: 3, reps: '12' },
      { name: 'Standing Calf Raise', sets: 4, reps: '15' },
    ],
  },
  {
    id: 'mine-arms',
    name: 'Arms & Core',
    summary: 'Last done last week',
    session: 'Biceps, triceps & abs',
    exercises: [
      { name: 'Barbell Curl', sets: 3, reps: '10' },
      { name: 'Skull Crusher', sets: 3, reps: '10' },
      { name: 'Hammer Curl', sets: 3, reps: '12' },
      { name: 'Hanging Leg Raise', sets: 3, reps: '12' },
      { name: 'Plank', sets: 3, reps: '45 s' },
    ],
  },
];

export const POPULAR_ROUTINES: Routine[] = [
  {
    id: 'ppl',
    category: 'muscle',
    name: 'Push / Pull / Legs',
    summary: '6 days a week · Intermediate',
    session: 'Push Day',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '6–8' },
      { name: 'Overhead Press', sets: 3, reps: '8–10' },
      { name: 'Incline Dumbbell Press', sets: 3, reps: '10' },
      { name: 'Lateral Raise', sets: 3, reps: '12–15' },
      { name: 'Triceps Pushdown', sets: 3, reps: '12' },
    ],
  },
  {
    id: 'upper-lower',
    category: 'balanced',
    name: 'Upper / Lower',
    summary: '4 days a week · All levels',
    session: 'Upper A',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '6' },
      { name: 'Barbell Row', sets: 4, reps: '6' },
      { name: 'Overhead Press', sets: 3, reps: '8' },
      { name: 'Lat Pulldown', sets: 3, reps: '10' },
      { name: 'Barbell Curl', sets: 2, reps: '12' },
      { name: 'Skull Crusher', sets: 2, reps: '12' },
    ],
  },
  {
    id: 'full-body',
    category: 'balanced',
    name: 'Full Body',
    summary: '3 days a week · Beginner',
    session: 'Day A',
    exercises: [
      { name: 'Back Squat', sets: 3, reps: '8' },
      { name: 'Bench Press', sets: 3, reps: '8' },
      { name: 'Barbell Row', sets: 3, reps: '8' },
      { name: 'Romanian Deadlift', sets: 2, reps: '10' },
      { name: 'Plank', sets: 3, reps: '45 s' },
    ],
  },
  {
    id: 'stronglifts',
    category: 'strength',
    name: 'StrongLifts 5×5',
    summary: '3 days a week · Beginner strength',
    session: 'Workout A',
    exercises: [
      { name: 'Back Squat', sets: 5, reps: '5' },
      { name: 'Bench Press', sets: 5, reps: '5' },
      { name: 'Barbell Row', sets: 5, reps: '5' },
    ],
  },
  {
    id: 'starting-strength',
    category: 'strength',
    name: 'Starting Strength',
    summary: '3 days a week · Beginner strength',
    session: 'Workout A',
    exercises: [
      { name: 'Back Squat', sets: 3, reps: '5' },
      { name: 'Bench Press', sets: 3, reps: '5' },
      { name: 'Deadlift', sets: 1, reps: '5' },
    ],
  },
  {
    id: '531',
    category: 'strength',
    name: '5/3/1 Boring But Big',
    summary: '4 days a week · Intermediate strength',
    session: 'Squat Day',
    exercises: [
      { name: 'Back Squat', sets: 3, reps: '5 / 5 / 5+' },
      { name: 'Back Squat (BBB)', sets: 5, reps: '10' },
      { name: 'Leg Curl', sets: 3, reps: '10' },
      { name: 'Hanging Leg Raise', sets: 3, reps: '10' },
    ],
  },
  {
    id: 'phul',
    category: 'balanced',
    name: 'PHUL',
    summary: '4 days a week · Power + hypertrophy',
    session: 'Upper Power',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '3–5' },
      { name: 'Incline Dumbbell Press', sets: 4, reps: '6–10' },
      { name: 'Barbell Row', sets: 4, reps: '3–5' },
      { name: 'Lat Pulldown', sets: 4, reps: '6–10' },
      { name: 'Overhead Press', sets: 3, reps: '5–8' },
      { name: 'Barbell Curl', sets: 3, reps: '6–10' },
      { name: 'Skull Crusher', sets: 3, reps: '6–10' },
    ],
  },
  {
    id: 'bro-split',
    category: 'muscle',
    name: 'Bro Split',
    summary: '5 days a week · One muscle group a day',
    session: 'Chest Day',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '8' },
      { name: 'Incline Dumbbell Press', sets: 4, reps: '10' },
      { name: 'Cable Fly', sets: 3, reps: '12' },
      { name: 'Weighted Dip', sets: 3, reps: '8–10' },
    ],
  },
  {
    id: 'arnold',
    category: 'muscle',
    name: 'Arnold Split',
    summary: '6 days a week · Advanced',
    session: 'Chest & Back',
    exercises: [
      { name: 'Bench Press', sets: 4, reps: '8–12' },
      { name: 'Incline Bench Press', sets: 4, reps: '8–12' },
      { name: 'Pull-Up', sets: 4, reps: 'AMRAP' },
      { name: 'Barbell Row', sets: 4, reps: '8–12' },
      { name: 'Dumbbell Pullover', sets: 3, reps: '12' },
    ],
  },
  {
    id: 'gzclp',
    category: 'strength',
    name: 'GZCLP',
    summary: '3–4 days a week · Beginner strength',
    session: 'Day 1',
    exercises: [
      { name: 'Back Squat (T1)', sets: 5, reps: '3+' },
      { name: 'Bench Press (T2)', sets: 3, reps: '10' },
      { name: 'Lat Pulldown (T3)', sets: 3, reps: '15+' },
    ],
  },
  {
    id: 'texas-method',
    category: 'strength',
    name: 'Texas Method',
    summary: '3 days a week · Intermediate strength',
    session: 'Volume Day',
    exercises: [
      { name: 'Back Squat', sets: 5, reps: '5' },
      { name: 'Bench Press', sets: 5, reps: '5' },
      { name: 'Deadlift', sets: 1, reps: '5' },
    ],
  },
  {
    id: 'phat',
    category: 'muscle',
    name: 'PHAT',
    summary: '5 days a week · Advanced power + size',
    session: 'Upper Power',
    exercises: [
      { name: 'Barbell Row', sets: 3, reps: '3–5' },
      { name: 'Weighted Pull-Up', sets: 2, reps: '6–10' },
      { name: 'Dumbbell Bench Press', sets: 3, reps: '3–5' },
      { name: 'Weighted Dip', sets: 2, reps: '6–10' },
      { name: 'Seated Dumbbell Press', sets: 3, reps: '6–10' },
      { name: 'Barbell Curl', sets: 3, reps: '6–10' },
      { name: 'Skull Crusher', sets: 3, reps: '6–10' },
    ],
  },
  {
    id: 'bwf-rr',
    category: 'bodyweight',
    name: 'Recommended Routine',
    summary: '3 days a week · Bodyweight Fitness classic',
    session: 'Strength Work',
    exercises: [
      { name: 'Pull-Up', sets: 3, reps: '5–8' },
      { name: 'Bulgarian Split Squat', sets: 3, reps: '5–8' },
      { name: 'Parallel Bar Dip', sets: 3, reps: '5–8' },
      { name: 'Single-Leg Romanian Deadlift', sets: 3, reps: '5–8' },
      { name: 'Inverted Row', sets: 3, reps: '5–8' },
      { name: 'Push-Up', sets: 3, reps: '5–8' },
    ],
  },
  {
    id: 'convict-conditioning',
    category: 'bodyweight',
    name: 'Convict Conditioning',
    summary: '2 days a week · Progressive calisthenics',
    session: 'Big Six: Day 1',
    exercises: [
      { name: 'Push-Up', sets: 3, reps: '10' },
      { name: 'Hanging Leg Raise', sets: 3, reps: '10' },
      { name: 'Pull-Up', sets: 2, reps: '8' },
      { name: 'Bodyweight Squat', sets: 2, reps: '15' },
    ],
  },
];

export function routinesIn(category: CategoryId) {
  return POPULAR_ROUTINES.filter((routine) => routine.category === category);
}

/** "Start Empty Workout": no plan, exercises are added as the user goes. */
export const FREESTYLE: Routine = {
  id: 'freestyle',
  name: 'Empty Workout',
  summary: '',
  session: 'Freestyle',
  exercises: [],
};

/** The stored row behind one of the user's own routines (`saved-<row>`), or null for any other. */
export function savedRoutineRow(id: string): number | null {
  const match = /^saved-(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

/** Moves the item at `from` one place up (-1) or down (+1), returning a new list. */
export function moveItem<T>(list: readonly T[], from: number, direction: -1 | 1): T[] {
  const to = from + direction;
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
