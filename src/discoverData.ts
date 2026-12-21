// The shapes Discover's cards draw. Real posts come from src/backend/social.ts.

import type { PostCard } from './backend/social';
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
  /** The poster's uid, for their profile photo. Absent on sample posts. */
  ownerUid?: string;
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
  /** Posted as its workout card: drawn in place of the stats. */
  card?: PostCard;
};

export type MilestonePost = {
  kind: 'milestone';
  id: string;
  ownerUid?: string;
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
