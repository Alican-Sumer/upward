// Mock Discover feed until real posts come from a backend.

import type { MuscleGroup } from './exerciseLibrary';

export type FeedExercise = {
  name: string;
  /** e.g. "4 × 6 · 100 kg" */
  detail: string;
  /** A personal record was set on this exercise. */
  pr?: boolean;
};

export type WorkoutPost = {
  kind: 'workout';
  id: string;
  name: string;
  /** Minutes since the workout was posted. */
  minutesAgo: number;
  place: string;
  title: string;
  caption?: string;
  durationMin: number;
  volumeKg: number;
  sets: number;
  /** Share of the session's sets per muscle group, adding up to roughly 1. */
  split: Partial<Record<MuscleGroup, number>>;
  exercises: FeedExercise[];
  kudos: number;
  comments: number;
  streak?: number;
  following: boolean;
};

export type MilestonePost = {
  kind: 'milestone';
  id: string;
  name: string;
  minutesAgo: number;
  headline: string;
  detail: string;
  kudos: number;
  comments: number;
  following: boolean;
};

export type FeedPost = WorkoutPost | MilestonePost;

export type ActiveFriend = { id: string; name: string; doing: string };

/** Friends with a workout in progress right now. */
export const TRAINING_NOW: ActiveFriend[] = [
  { id: 'a1', name: 'Maya Chen', doing: 'Legs' },
  { id: 'a2', name: 'Jordan Ellis', doing: 'Push' },
  { id: 'a3', name: 'Priya Raman', doing: 'Run' },
  { id: 'a4', name: 'Leo Martins', doing: 'Back' },
  { id: 'a5', name: 'Sofia Novak', doing: 'Yoga' },
  { id: 'a6', name: 'Kai Okafor', doing: 'Arms' },
];

export const FEED: FeedPost[] = [
  {
    kind: 'workout',
    id: 'p1',
    name: 'Maya Chen',
    minutesAgo: 18,
    place: 'Iron Works Gym',
    title: 'Heavy Leg Day',
    caption: 'Squats felt like butter today. Finally broke 100! 🦵',
    durationMin: 72,
    volumeKg: 9840,
    sets: 21,
    split: { legs: 0.8, core: 0.2 },
    exercises: [
      { name: 'Back Squat', detail: '5 × 5 · 102.5 kg', pr: true },
      { name: 'Romanian Deadlift', detail: '4 × 8 · 80 kg' },
      { name: 'Walking Lunge', detail: '3 × 12 · 20 kg' },
    ],
    kudos: 24,
    comments: 5,
    streak: 12,
    following: true,
  },
  {
    kind: 'workout',
    id: 'p2',
    name: 'Jordan Ellis',
    minutesAgo: 54,
    place: 'Home / Garage Gym',
    title: 'Push Day',
    caption: 'Garage gym hits different at 6 am ☕',
    durationMin: 58,
    volumeKg: 6420,
    sets: 18,
    split: { chest: 0.5, shoulders: 0.3, arms: 0.2 },
    exercises: [
      { name: 'Bench Press', detail: '4 × 6 · 85 kg' },
      { name: 'Overhead Press', detail: '3 × 8 · 50 kg', pr: true },
      { name: 'Triceps Pushdown', detail: '3 × 12 · 30 kg' },
    ],
    kudos: 17,
    comments: 2,
    following: true,
  },
  {
    kind: 'milestone',
    id: 'm1',
    name: 'Priya Raman',
    minutesAgo: 95,
    headline: '100 workouts!',
    detail: 'Priya just logged her 100th workout on Upward. Triple digits!',
    kudos: 61,
    comments: 14,
    following: true,
  },
  {
    kind: 'workout',
    id: 'p3',
    name: 'Leo Martins',
    minutesAgo: 140,
    place: 'Downtown Fitness',
    title: 'Pull & Core',
    durationMin: 49,
    volumeKg: 5210,
    sets: 16,
    split: { back: 0.6, arms: 0.2, core: 0.2 },
    exercises: [
      { name: 'Weighted Pull-Up', detail: '4 × 5 · +15 kg', pr: true },
      { name: 'Barbell Row', detail: '4 × 8 · 70 kg' },
      { name: 'Hanging Leg Raise', detail: '3 × 12' },
    ],
    kudos: 9,
    comments: 1,
    streak: 5,
    following: true,
  },
  {
    kind: 'workout',
    id: 'p4',
    name: 'Ava Thompson',
    minutesAgo: 210,
    place: 'Bodyweight Only',
    title: 'Park Calisthenics',
    caption: 'Sun out, bars out. Who wants to join next week? 🌤️',
    durationMin: 41,
    volumeKg: 0,
    sets: 15,
    split: { chest: 0.35, back: 0.35, core: 0.3 },
    exercises: [
      { name: 'Pull-Up', detail: '5 × 8' },
      { name: 'Parallel Bar Dip', detail: '4 × 10' },
      { name: 'Plank', detail: '3 × 60 s' },
    ],
    kudos: 32,
    comments: 7,
    following: false,
  },
  {
    kind: 'milestone',
    id: 'm2',
    name: 'Kai Okafor',
    minutesAgo: 300,
    headline: '30-day streak',
    detail: 'Kai has trained 30 days in a row. Unstoppable.',
    kudos: 44,
    comments: 9,
    following: true,
  },
  {
    kind: 'workout',
    id: 'p5',
    name: 'Sofia Novak',
    minutesAgo: 420,
    place: 'Iron Works Gym',
    title: 'Arm Pump',
    caption: 'Sleeves are officially too tight 💪',
    durationMin: 38,
    volumeKg: 3150,
    sets: 14,
    split: { arms: 0.85, shoulders: 0.15 },
    exercises: [
      { name: 'Barbell Curl', detail: '4 × 10 · 30 kg' },
      { name: 'Skull Crusher', detail: '4 × 10 · 25 kg', pr: true },
      { name: 'Hammer Curl', detail: '3 × 12 · 14 kg' },
    ],
    kudos: 13,
    comments: 3,
    following: true,
  },
  {
    kind: 'workout',
    id: 'p6',
    name: 'Marcus Lee',
    minutesAgo: 600,
    place: 'Commercial Gym',
    title: 'Upper Body Power',
    durationMin: 66,
    volumeKg: 8730,
    sets: 20,
    split: { chest: 0.35, back: 0.35, shoulders: 0.2, arms: 0.1 },
    exercises: [
      { name: 'Bench Press', detail: '5 × 3 · 110 kg', pr: true },
      { name: 'Barbell Row', detail: '5 × 5 · 90 kg' },
      { name: 'Lateral Raise', detail: '3 × 15 · 10 kg' },
    ],
    kudos: 28,
    comments: 6,
    streak: 21,
    following: false,
  },
];
