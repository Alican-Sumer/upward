// Mock history for the My Workouts screens. Replace with saved sessions from workoutHistory
// once finished workouts keep their per-set detail.

export type PastSet = { weight: number; reps: number; pr?: boolean };

export type PastExercise = {
  name: string;
  /** Timed exercises log seconds in `reps`. */
  timed?: boolean;
  sets: PastSet[];
};

export type PastWorkout = {
  id: string;
  routine: string;
  session: string;
  /** Days before today it was done. */
  daysAgo: number;
  /** 24h start time, e.g. "07:40". */
  startTime: string;
  durationSec: number;
  exercises: PastExercise[];
  /** Friends it was done with, for a Party Queue workout. */
  party?: string[];
};

const sets = (weight: number, ...reps: number[]): PastSet[] =>
  reps.map((count) => ({ weight, reps: count }));

const withPr = (list: PastSet[], index: number): PastSet[] =>
  list.map((set, i) => (i === index ? { ...set, pr: true } : set));

export const MY_WORKOUTS: PastWorkout[] = [
  {
    id: 'w1',
    routine: 'Push Pull Legs',
    session: 'Push Day',
    daysAgo: 0,
    startTime: '07:40',
    durationSec: 3852,
    exercises: [
      { name: 'Barbell Bench Press', sets: withPr(sets(80, 8, 8, 7, 6), 0) },
      { name: 'Seated Dumbbell Press', sets: sets(24, 10, 10, 9) },
      { name: 'Incline Dumbbell Press', sets: sets(26, 10, 9, 8) },
      { name: 'Cable Lateral Raise', sets: sets(8, 15, 14, 12) },
      { name: 'Triceps Pushdown', sets: sets(30, 12, 12, 11) },
    ],
  },
  {
    id: 'w2',
    routine: 'Push Pull Legs',
    session: 'Leg Day',
    daysAgo: 2,
    startTime: '18:15',
    durationSec: 4410,
    exercises: [
      { name: 'Barbell Squat', sets: withPr(sets(110, 5, 5, 5, 5, 4), 0) },
      { name: 'Romanian Deadlift', sets: sets(90, 8, 8, 8) },
      { name: 'Leg Press', sets: sets(180, 12, 12, 10) },
      { name: 'Walking Lunge', sets: sets(20, 12, 12) },
      { name: 'Standing Calf Raise', sets: sets(60, 15, 15, 15) },
    ],
  },
  {
    id: 'w3',
    routine: 'Push Pull Legs',
    session: 'Pull Day',
    daysAgo: 3,
    startTime: '07:05',
    durationSec: 3310,
    exercises: [
      { name: 'Pull-Up', sets: withPr(sets(0, 10, 9, 8, 8), 0) },
      { name: 'Barbell Row', sets: sets(70, 8, 8, 8) },
      { name: 'Lat Pulldown', sets: sets(55, 12, 10, 10) },
      { name: 'Face Pull', sets: sets(20, 15, 15) },
      { name: 'Hammer Curl', sets: sets(16, 12, 10, 10) },
    ],
  },
  {
    id: 'w4',
    routine: 'Freestyle',
    session: 'Core & Conditioning',
    daysAgo: 5,
    startTime: '12:30',
    durationSec: 1920,
    exercises: [
      { name: 'Plank', timed: true, sets: sets(0, 60, 60, 45) },
      { name: 'Hanging Leg Raise', sets: sets(0, 12, 10, 10) },
      { name: 'Kettlebell Swing', sets: sets(24, 20, 20, 20) },
      { name: 'Cable Crunch', sets: sets(35, 15, 15) },
    ],
  },
  {
    id: 'w5',
    routine: 'Upper Lower',
    session: 'Upper Body',
    daysAgo: 8,
    startTime: '17:50',
    durationSec: 4020,
    exercises: [
      { name: 'Overhead Press', sets: withPr(sets(50, 6, 6, 5, 5), 1) },
      { name: 'Weighted Dip', sets: sets(15, 8, 8, 7) },
      { name: 'Chest Supported Row', sets: sets(30, 10, 10, 10) },
      { name: 'Barbell Curl', sets: sets(30, 10, 9, 8) },
    ],
  },
  {
    id: 'w6',
    routine: 'Upper Lower',
    session: 'Lower Body',
    daysAgo: 10,
    startTime: '08:20',
    durationSec: 3720,
    exercises: [
      { name: 'Deadlift', sets: withPr(sets(140, 5, 5, 3), 2) },
      { name: 'Bulgarian Split Squat', sets: sets(18, 10, 10, 10) },
      { name: 'Leg Curl', sets: sets(40, 12, 12, 10) },
      { name: 'Hip Thrust', sets: sets(100, 10, 10) },
    ],
  },
  {
    id: 'w7',
    routine: 'Full Body',
    session: 'Full Body A',
    daysAgo: 15,
    startTime: '19:10',
    durationSec: 3180,
    exercises: [
      { name: 'Goblet Squat', sets: sets(28, 12, 12, 10) },
      { name: 'Dumbbell Bench Press', sets: sets(30, 10, 10, 9) },
      { name: 'One Arm Dumbbell Row', sets: sets(32, 10, 10, 10) },
      { name: 'Plank', timed: true, sets: sets(0, 45, 45) },
    ],
  },
  {
    id: 'w8',
    routine: 'Push Pull Legs',
    session: 'Push Day',
    daysAgo: 33,
    startTime: '07:30',
    durationSec: 3640,
    exercises: [
      { name: 'Barbell Bench Press', sets: sets(77.5, 8, 7, 6, 6) },
      { name: 'Seated Dumbbell Press', sets: sets(22, 10, 10, 10) },
      { name: 'Cable Lateral Raise', sets: sets(8, 15, 12, 12) },
      { name: 'Triceps Pushdown', sets: sets(27.5, 12, 12, 12) },
    ],
  },
];

export function workoutDate(workout: PastWorkout) {
  const [hours, minutes] = workout.startTime.split(':').map(Number);
  const date = new Date();
  date.setDate(date.getDate() - workout.daysAgo);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

export function workoutTotals(workout: PastWorkout) {
  let sets = 0;
  let volume = 0;
  let prs = 0;
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      sets += 1;
      if (!exercise.timed) volume += set.weight * set.reps;
      if (set.pr) prs += 1;
    }
  }
  return { sets, volume, prs, exercises: workout.exercises.length };
}
