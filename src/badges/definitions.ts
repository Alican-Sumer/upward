/**
 * Every badge in the app. Each one is a threshold on a single long-term stat that only ever
 * goes up (totals and best-ever runs), so once earned a badge stays earned, and the moment it
 * was earned can be worked out from the workout history alone.
 */

export type BadgeShape =
  'hexagon' | 'shield' | 'circle' | 'octagon' | 'squircle' | 'diamond' | 'pentagon' | 'seal';

/** Four steps up the brand blue, from a pale tint to deep elite navy. */
export type BadgeTier = 1 | 2 | 3 | 4;

export type BadgeMetric =
  | 'workouts'
  | 'dayStreak'
  | 'weekStreak'
  | 'volumeKg'
  | 'reps'
  | 'prs'
  | 'partyWorkouts'
  | 'partyFriends'
  | 'earlyWorkouts'
  | 'lateWorkouts'
  | 'hoursTrained'
  | 'longSessions'
  | 'heaviestKg'
  | 'exercises'
  | 'bigMonths'
  | 'daysSinceFirst'
  | 'comebacks'
  | 'weekendWorkouts'
  | 'bigWeeks';

export type BadgeCategory = {
  id: BadgeMetric;
  title: string;
  shape: BadgeShape;
  /** Turns a stat value into the short text on the medal and in progress lines. */
  unit: (value: number) => string;
};

export type BadgeDef = {
  id: string;
  metric: BadgeMetric;
  threshold: number;
  tier: BadgeTier;
  name: string;
  /** What it takes, in a few words. */
  detail: string;
  /** The text on the medal itself. */
  mark: string;
};

const count = (value: number) => compact(value);
const plural = (word: string) => (value: number) =>
  `${compact(value)} ${word}${value === 1 ? '' : 's'}`;

export function compact(value: number) {
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 10_000) return `${trim(value / 1000)}K`;
  return Math.floor(value).toLocaleString('en-US');
}

function trim(value: number) {
  return (Math.floor(value * 10) / 10).toString();
}

export const BADGE_CATEGORIES: BadgeCategory[] = [
  { id: 'workouts', title: 'Workouts', shape: 'hexagon', unit: plural('workout') },
  { id: 'dayStreak', title: 'Day streaks', shape: 'shield', unit: plural('day') },
  { id: 'weekStreak', title: 'Weekly streaks', shape: 'shield', unit: plural('week') },
  { id: 'bigWeeks', title: 'Big weeks', shape: 'squircle', unit: plural('week') },
  { id: 'bigMonths', title: 'Consistency', shape: 'squircle', unit: plural('month') },
  { id: 'prs', title: 'Personal records', shape: 'diamond', unit: plural('PR') },
  { id: 'heaviestKg', title: 'Heavy lifts', shape: 'circle', unit: (v) => `${count(v)} kg` },
  { id: 'volumeKg', title: 'Volume lifted', shape: 'octagon', unit: (v) => `${count(v)} kg` },
  { id: 'reps', title: 'Reps', shape: 'octagon', unit: plural('rep') },
  { id: 'hoursTrained', title: 'Time trained', shape: 'circle', unit: plural('hour') },
  { id: 'longSessions', title: 'Long sessions', shape: 'circle', unit: plural('session') },
  { id: 'partyWorkouts', title: 'Party Queue', shape: 'pentagon', unit: plural('party') },
  { id: 'partyFriends', title: 'Training partners', shape: 'pentagon', unit: plural('friend') },
  { id: 'earlyWorkouts', title: 'Early bird', shape: 'squircle', unit: plural('workout') },
  { id: 'lateWorkouts', title: 'Night owl', shape: 'squircle', unit: plural('workout') },
  { id: 'weekendWorkouts', title: 'Weekends', shape: 'squircle', unit: plural('day') },
  { id: 'exercises', title: 'Variety', shape: 'hexagon', unit: plural('exercise') },
  { id: 'comebacks', title: 'Comebacks', shape: 'shield', unit: plural('comeback') },
  { id: 'daysSinceFirst', title: 'Anniversaries', shape: 'seal', unit: plural('day') },
];

// [id, metric, threshold, tier, name, detail, mark]
type Row = [string, BadgeMetric, number, BadgeTier, string, string, string];

const ROWS: Row[] = [
  ['first-workout', 'workouts', 1, 1, 'First Rep', 'Finish your first workout', '1'],
  ['workouts-10', 'workouts', 10, 1, 'Warmed Up', 'Finish 10 workouts', '10'],
  ['workouts-25', 'workouts', 25, 2, 'Regular', 'Finish 25 workouts', '25'],
  ['workouts-50', 'workouts', 50, 2, 'Committed', 'Finish 50 workouts', '50'],
  ['workouts-100', 'workouts', 100, 3, 'Centurion', 'Finish 100 workouts', '100'],
  ['workouts-250', 'workouts', 250, 3, 'Iron Habit', 'Finish 250 workouts', '250'],
  ['workouts-500', 'workouts', 500, 4, 'Lifer', 'Finish 500 workouts', '500'],
  ['workouts-1000', 'workouts', 1000, 4, 'One Thousand', 'Finish 1,000 workouts', '1K'],

  ['streak-3', 'dayStreak', 3, 1, 'On a Roll', 'Keep a 3-day streak', '3'],
  ['streak-7', 'dayStreak', 7, 2, 'Full Week', 'Keep a 7-day streak', '7'],
  ['streak-14', 'dayStreak', 14, 3, 'Fortnight', 'Keep a 14-day streak', '14'],
  ['streak-30', 'dayStreak', 30, 4, 'Unbroken', 'Keep a 30-day streak', '30'],

  ['weeks-4', 'weekStreak', 4, 1, 'Month Strong', 'Hit your weekly goal 4 weeks in a row', '4W'],
  ['weeks-12', 'weekStreak', 12, 2, 'Quarter Strong', 'Hit your weekly goal 12 weeks in a row', '12W'],
  ['weeks-26', 'weekStreak', 26, 3, 'Half-Year Hero', 'Hit your weekly goal 26 weeks in a row', '26W'],
  ['weeks-52', 'weekStreak', 52, 4, 'Year-Round', 'Hit your weekly goal every week for a year', '52W'],
  ['weeks-104', 'weekStreak', 104, 4, 'Two-Year Titan', 'Hit your weekly goal every week for two years', '104'],

  ['big-week-1', 'bigWeeks', 1, 1, 'Five-a-Week', 'Train 5 times in one week', '5X'],
  ['big-week-10', 'bigWeeks', 10, 2, 'Workhorse', 'Have 10 weeks of 5+ workouts', '10'],
  ['big-week-25', 'bigWeeks', 25, 3, 'Machine', 'Have 25 weeks of 5+ workouts', '25'],

  ['month-1', 'bigMonths', 1, 1, 'Solid Month', 'Train 12 times in one month', '12'],
  ['month-3', 'bigMonths', 3, 2, 'Season Pass', 'Have 3 months of 12+ workouts', '3M'],
  ['month-6', 'bigMonths', 6, 3, 'Half Marathon', 'Have 6 months of 12+ workouts', '6M'],
  ['month-12', 'bigMonths', 12, 4, 'Dozen Months', 'Have 12 months of 12+ workouts', '12M'],

  ['pr-1', 'prs', 1, 1, 'New Best', 'Set your first personal record', 'PR'],
  ['pr-10', 'prs', 10, 1, 'Climbing', 'Set 10 personal records', '10'],
  ['pr-25', 'prs', 25, 2, 'Record Breaker', 'Set 25 personal records', '25'],
  ['pr-50', 'prs', 50, 3, 'Limitless', 'Set 50 personal records', '50'],
  ['pr-100', 'prs', 100, 3, 'Unstoppable', 'Set 100 personal records', '100'],
  ['pr-250', 'prs', 250, 4, 'Legend', 'Set 250 personal records', '250'],

  ['lift-60', 'heaviestKg', 60, 1, 'One Plate', 'Lift 60 kg (135 lb) in a set', '60'],
  ['lift-100', 'heaviestKg', 100, 2, 'Two Plates', 'Lift 100 kg (225 lb) in a set', '100'],
  ['lift-140', 'heaviestKg', 140, 3, 'Three Plates', 'Lift 140 kg (315 lb) in a set', '140'],
  ['lift-180', 'heaviestKg', 180, 4, 'Four Plates', 'Lift 180 kg (405 lb) in a set', '180'],

  ['volume-10k', 'volumeKg', 10_000, 1, 'Ten Tonnes', 'Lift 10,000 kg in total', '10T'],
  ['volume-100k', 'volumeKg', 100_000, 2, 'Heavy Mover', 'Lift 100,000 kg in total', '100T'],
  ['volume-500k', 'volumeKg', 500_000, 3, 'Freight Train', 'Lift 500,000 kg in total', '500T'],
  ['volume-1m', 'volumeKg', 1_000_000, 4, 'Megaton', 'Lift 1,000,000 kg in total', '1KT'],

  ['reps-1k', 'reps', 1000, 1, 'Rep Counter', 'Do 1,000 reps', '1K'],
  ['reps-10k', 'reps', 10_000, 2, 'Rep Machine', 'Do 10,000 reps', '10K'],
  ['reps-50k', 'reps', 50_000, 3, 'Rep Legend', 'Do 50,000 reps', '50K'],
  ['reps-100k', 'reps', 100_000, 4, 'Six Figures', 'Do 100,000 reps', '100K'],

  ['hours-10', 'hoursTrained', 10, 1, 'Clocked In', 'Train for 10 hours in total', '10H'],
  ['hours-50', 'hoursTrained', 50, 2, 'Time Served', 'Train for 50 hours in total', '50H'],
  ['hours-100', 'hoursTrained', 100, 3, 'Hundred Hours', 'Train for 100 hours in total', '100'],
  ['hours-500', 'hoursTrained', 500, 4, 'Mastery', 'Train for 500 hours in total', '500'],

  ['long-1', 'longSessions', 1, 1, 'Long Haul', 'Train for 90 minutes in one go', '90'],
  ['long-10', 'longSessions', 10, 2, 'Endurance', 'Do 10 sessions of 90+ minutes', '10'],

  ['party-1', 'partyWorkouts', 1, 1, 'Party Starter', 'Finish a Party Queue workout', '1'],
  ['party-10', 'partyWorkouts', 10, 2, 'Crew', 'Finish 10 Party Queue workouts', '10'],
  ['party-50', 'partyWorkouts', 50, 3, 'Life of the Party', 'Finish 50 Party Queue workouts', '50'],
  ['partners-5', 'partyFriends', 5, 2, 'Squad', 'Train with 5 different friends', '5'],
  ['partners-15', 'partyFriends', 15, 3, 'Gym Famous', 'Train with 15 different friends', '15'],

  ['early-1', 'earlyWorkouts', 1, 1, 'Early Bird', 'Start a workout before 7 am', 'AM'],
  ['early-25', 'earlyWorkouts', 25, 3, 'Sunrise Club', 'Start 25 workouts before 7 am', '25'],
  ['late-1', 'lateWorkouts', 1, 1, 'Night Owl', 'Start a workout after 9 pm', 'PM'],
  ['late-25', 'lateWorkouts', 25, 3, 'Midnight Oil', 'Start 25 workouts after 9 pm', '25'],

  ['weekend-10', 'weekendWorkouts', 10, 1, 'Weekend Warrior', 'Train on 10 weekend days', '10'],
  ['weekend-50', 'weekendWorkouts', 50, 3, 'No Days Off', 'Train on 50 weekend days', '50'],

  ['variety-10', 'exercises', 10, 1, 'Explorer', 'Try 10 different exercises', '10'],
  ['variety-25', 'exercises', 25, 2, 'Well Rounded', 'Try 25 different exercises', '25'],
  ['variety-50', 'exercises', 50, 3, 'Encyclopedia', 'Try 50 different exercises', '50'],

  ['comeback-1', 'comebacks', 1, 2, 'Comeback', 'Return after 30 days away', 'BK'],

  ['year-1', 'daysSinceFirst', 365, 3, 'One Year In', 'One year since your first workout', '1Y'],
  ['year-2', 'daysSinceFirst', 730, 4, 'Two Years In', 'Two years since your first workout', '2Y'],
];

export const BADGES: BadgeDef[] = ROWS.map(([id, metric, threshold, tier, name, detail, mark]) => ({
  id,
  metric,
  threshold,
  tier,
  name,
  detail,
  mark,
}));

const categories = new Map(BADGE_CATEGORIES.map((category) => [category.id, category]));

export function badgeCategory(badge: BadgeDef): BadgeCategory {
  return categories.get(badge.metric)!;
}

export function badgeShape(badge: BadgeDef): BadgeShape {
  return badgeCategory(badge).shape;
}
