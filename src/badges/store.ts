import { useEffect, useSyncExternalStore } from 'react';

import { BADGES, type BadgeDef, type BadgeMetric } from './definitions';
import { evaluateBadges } from './evaluate';
import { loadGoalPlan } from '../backend/trainingPlan';
import { useAuth } from '../components/providers/AuthProvider';
import {
  loadPreference,
  loadWorkoutHistory,
  savePreference,
  subscribeWorkoutDataChanges,
} from '../workoutHistory';

/**
 * Awards badges automatically. Whenever the workout data changes (a workout finished, a sync
 * landed, a workout deleted) the history is replayed, and anything newly earned is saved with
 * the time it was earned. Saved awards stay, even if the workouts behind them are deleted.
 */

export type BadgeStatus = {
  badge: BadgeDef;
  /** When it was earned, or null while it's still locked. */
  earnedAt: number | null;
  /** The stat it tracks, right now. */
  value: number;
};

type Snapshot = {
  uid: string | null;
  loaded: boolean;
  badges: BadgeStatus[];
  earnedCount: number;
  /** Earned but not celebrated yet, oldest first. */
  unseen: BadgeDef[];
};

type Stored = { earned: Record<string, number>; seen: string[] };

// Awards older than this (a sync bringing in old workouts, a reinstall) are added quietly
// instead of celebrated: only what was just earned gets the unlock moment.
const CELEBRATE_WITHIN_MS = 2 * 86_400_000;

const EMPTY: Snapshot = { uid: null, loaded: false, badges: [], earnedCount: 0, unseen: [] };

let snapshot: Snapshot = EMPTY;
let stored: Stored = { earned: {}, seen: [] };
let currentUid: string | null = null;
let running = false;
let rerun = false;
const listeners = new Set<() => void>();

const keyFor = (uid: string) => `badges:v1:${uid}`;

function emit(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function buildSnapshot(uid: string, stats: Record<BadgeMetric, number> | null): Snapshot {
  const badges = BADGES.map((badge) => ({
    badge,
    earnedAt: stored.earned[badge.id] ?? null,
    value: stats?.[badge.metric] ?? 0,
  }));
  const seen = new Set(stored.seen);
  const unseen = badges
    .filter((status) => status.earnedAt !== null && !seen.has(status.badge.id))
    .sort((a, b) => a.earnedAt! - b.earnedAt!)
    .map((status) => status.badge);
  return {
    uid,
    loaded: true,
    badges,
    earnedCount: badges.filter((status) => status.earnedAt !== null).length,
    unseen,
  };
}

function parseStored(raw: string | null): Stored {
  if (!raw) return { earned: {}, seen: [] };
  try {
    const value = JSON.parse(raw) as Partial<Stored>;
    return { earned: value.earned ?? {}, seen: value.seen ?? [] };
  } catch {
    return { earned: {}, seen: [] };
  }
}

async function evaluate(uid: string) {
  const [raw, history, plan] = await Promise.all([
    loadPreference(keyFor(uid)),
    loadWorkoutHistory(uid),
    loadGoalPlan(uid),
  ]);
  if (uid !== currentUid) return;
  // Keep anything marked in memory that hasn't reached the database yet.
  const saved = parseStored(raw);
  stored = {
    earned: { ...stored.earned, ...saved.earned },
    seen: [...new Set([...saved.seen, ...stored.seen])],
  };
  const now = Date.now();
  const { earned, stats } = evaluateBadges(history, now, plan);

  let changed = false;
  for (const [id, at] of earned) {
    if (stored.earned[id] !== undefined) continue;
    stored.earned[id] = at;
    // The very first check (a fresh install, or the update that added badges) takes in the
    // whole past quietly; from then on only new awards are celebrated.
    if (raw === null || now - at > CELEBRATE_WITHIN_MS) stored.seen.push(id);
    changed = true;
  }
  if (changed || raw === null) await savePreference(keyFor(uid), JSON.stringify(stored));
  if (uid === currentUid) emit(buildSnapshot(uid, stats));
}

/** Runs one evaluation at a time; a change that lands mid-run queues exactly one more. */
function refresh() {
  if (!currentUid) return;
  if (running) {
    rerun = true;
    return;
  }
  running = true;
  const uid = currentUid;
  evaluate(uid)
    .catch((error) => console.warn('Could not check badges', error))
    .finally(() => {
      running = false;
      if (rerun) {
        rerun = false;
        refresh();
      }
    });
}

let unsubscribeData: (() => void) | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!unsubscribeData) {
    const unsubscribe = subscribeWorkoutDataChanges(refresh);
    unsubscribeData = () => void unsubscribe();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeData) {
      unsubscribeData();
      unsubscribeData = null;
    }
  };
}

function useBadgeSnapshot() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Every badge with its state, kept current as workouts come and go. */
export function useBadges() {
  const { user, workoutSyncRevision } = useAuth();
  const uid = user?.uid ?? null;
  const current = useBadgeSnapshot();

  useEffect(() => {
    if (currentUid !== uid) {
      currentUid = uid;
      stored = { earned: {}, seen: [] };
      emit(EMPTY);
    }
    refresh();
  }, [uid, workoutSyncRevision]);

  return current.uid === uid ? current : EMPTY;
}

/** Marks badges as celebrated, so the unlock doesn't show them again. */
export async function markBadgesSeen(ids: readonly string[]) {
  const uid = currentUid;
  if (!uid || ids.length === 0) return;
  const seen = new Set(stored.seen);
  for (const id of ids) seen.add(id);
  stored = { ...stored, seen: [...seen] };
  emit({
    ...snapshot,
    unseen: snapshot.unseen.filter((badge) => !seen.has(badge.id)),
  });
  try {
    await savePreference(keyFor(uid), JSON.stringify(stored));
  } catch (error) {
    console.warn('Could not save seen badges', error);
  }
}
