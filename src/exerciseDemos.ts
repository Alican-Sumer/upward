// How-to demos for the live workout. Free Exercise DB (public domain, Unlicense) has a start and
// an end photo for almost every exercise in the library; the app loops between them. A YouTube
// search covers everything, including the few exercises without photos.

import { EXERCISES } from './exerciseLibrary';

const IMAGE_ROOT = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises';

// Library exercises that Free Exercise DB has no photos for.
const NO_PHOTOS = new Set([
  'Aqua_Jogging',
  'Burpees',
  'Fan_Bike',
  'Jumping_Jacks',
  'Kettlebell_Halo',
  'Kettlebell_Halo_With_Overhead_Extension',
  'Kettlebell_Overhead_Triceps_Extension',
  'Kickboard_Swimming',
  'Rowing_On_Water',
  'Shadow_Boxing',
  'Swimming_Backstroke',
  'Swimming_Breaststroke',
  'Swimming_Butterfly',
  'Swimming_Freestyle',
]);

// The starter routines use everyday names; these point them at the matching library exercise.
const ALIASES: Record<string, string> = {
  'back squat': 'Barbell_Squat',
  'barbell row': 'Bent_Over_Barbell_Row',
  'bench press': 'Barbell_Bench_Press_-_Medium_Grip',
  'bulgarian split squat': 'Split_Squats',
  'cable fly': 'Cable_Crossover',
  deadlift: 'Barbell_Deadlift',
  'dumbbell pullover': 'Bent-Arm_Dumbbell_Pullover',
  'hammer curl': 'Hammer_Curls',
  'incline bench press': 'Barbell_Incline_Bench_Press_-_Medium_Grip',
  'lat pulldown': 'Wide-Grip_Lat_Pulldown',
  'lateral raise': 'Side_Lateral_Raise',
  'leg curl': 'Lying_Leg_Curls',
  'overhead press': 'Standing_Military_Press',
  'pull-up': 'Pullups',
  'push-up': 'Pushups',
  'single-leg romanian deadlift': 'Kettlebell_One-Legged_Deadlift',
  'skull crusher': 'EZ-Bar_Skullcrusher',
  'standing calf raise': 'Standing_Calf_Raises',
  'walking lunge': 'Bodyweight_Walking_Lunge',
  'weighted dip': 'Dips_-_Chest_Version',
  'weighted pull-up': 'Weighted_Pull_Ups',
};

const BY_NAME = new Map(EXERCISES.map((exercise) => [exercise.name.toLowerCase(), exercise.id]));

/** Drops program labels like "(T1)" or "(BBB)" from a routine's exercise name. */
function baseName(name: string) {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

/** The start and end photos for an exercise, or null when there are none. */
export function demoPhotos(name: string): [string, string] | null {
  const key = baseName(name).toLowerCase();
  const id = BY_NAME.get(key) ?? ALIASES[key];
  if (!id || NO_PHOTOS.has(id)) return null;
  return [`${IMAGE_ROOT}/${id}/0.jpg`, `${IMAGE_ROOT}/${id}/1.jpg`];
}

/** A YouTube search for a how-to video of the exercise. */
export function demoVideoUrl(name: string) {
  const query = encodeURIComponent(`how to do ${baseName(name)} exercise proper form`);
  return `https://www.youtube.com/results?search_query=${query}`;
}
