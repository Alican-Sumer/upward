import { spendRequestBudget } from './requestBudget';
// Levels and XP, kept by the server (the maths is shared/xp.ts).
//
// Data:
//   users/{uid}/xpWorkouts/{workoutId}  one summary per finished workout, written by the app
//   users/{uid}/xpAwards/{workoutId}    what that workout earned (the ledger), server only
//   users/{uid}/xpState/current         streaks, bests and the daily cap, server only
//   profiles/{uid}.xp / .level          the public total, server only
//
// The ledger makes awarding idempotent: a workout earns once (its award exists) and is taken
// back once (the award is marked revoked), however often an event is delivered. Profiles from
// before XP have no `xp` until their first award or a `recountXp` call fills it in.

import { getApps, initializeApp } from 'firebase-admin/app';
import {
  type DocumentReference,
  type DocumentSnapshot,
  FieldValue,
  getFirestore,
  Timestamp,
  type Transaction,
} from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  awardWorkout,
  levelForXp,
  readXpState,
  replayHistory,
  revokeAward,
  sanitizeXpWorkout,
  type XpAward,
  type XpState,
  type XpWorkout,
} from '../../shared/xp';
import { levelUpTo, notifyLevelUp } from './notifications';

const REGION = 'us-east4';
/** Most workouts a recount takes from the app in one call. */
const MAX_BACKFILL = 3000;
/** How far in the future a workout may claim to have ended (clock drift). */
const FUTURE_SLACK_MS = 10 * 60_000;
/** Live awards one member can earn per server day, whatever days their workouts claim. */
const LIVE_AWARDS_PER_DAY = 4;

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);

const refs = (uid: string) => ({
  profile: db.doc(`profiles/${uid}`),
  state: db.doc(`users/${uid}/xpState/current`),
  deleting: db.doc(`deletingAccounts/${uid}`) as DocumentReference,
  award: (id: string) => db.doc(`users/${uid}/xpAwards/${id}`),
  workouts: db.collection(`users/${uid}/xpWorkouts`),
  awards: db.collection(`users/${uid}/xpAwards`),
});

type StoredState = XpState & { liveDay?: number; liveAwards?: number };

function storedAward(award: XpAward) {
  return {
    xp: award.xp,
    day: award.day,
    prCount: award.prCount,
    breakdown: award.breakdown,
    ...(award.reason ? { reason: award.reason } : {}),
    revoked: false,
    awardedAt: FieldValue.serverTimestamp(),
  };
}

function profileFields(xp: number) {
  return { xp, level: levelForXp(xp).level };
}

/**
 * Replays a member's whole history inside `tx`: every summary on the server plus `extra` (from
 * the app), from scratch. Writes the summaries in `extra` that are missing, every award, the state
 * and the profile total. Returns the new total.
 */
async function replayInto(
  tx: Transaction,
  uid: string,
  profile: DocumentSnapshot,
  extra: XpWorkout[] = [],
) {
  const r = refs(uid);
  const [stored, awards] = await Promise.all([tx.get(r.workouts), tx.get(r.awards)]);
  const byId = new Map<string, XpWorkout>();
  for (const doc of stored.docs) {
    const workout = sanitizeXpWorkout({ ...doc.data(), id: doc.id });
    if (workout) byId.set(doc.id, workout);
  }
  const added: XpWorkout[] = [];
  for (const workout of extra) {
    if (byId.has(workout.id)) continue;
    byId.set(workout.id, workout);
    added.push(workout);
  }
  const result = replayHistory([...byId.values()]);

  for (const workout of added) {
    tx.set(r.workouts.doc(workout.id), {
      ...workout,
      startedAt: Timestamp.fromMillis(workout.startedAt),
      endedAt: Timestamp.fromMillis(workout.endedAt),
      createdAt: FieldValue.serverTimestamp(),
      backfilled: true,
    });
  }
  for (const [id, award] of result.awards) tx.set(r.award(id), storedAward(award));
  // Awards for workouts that are gone stay as revoked, so a late event can't bring them back.
  for (const doc of awards.docs) {
    if (!result.awards.has(doc.id) && doc.get('revoked') !== true) tx.update(doc.ref, { revoked: true });
  }
  tx.set(r.state, { ...result.state, updatedAt: FieldValue.serverTimestamp() });
  if (profile.exists) tx.update(profile.ref, profileFields(result.xp));
  return result.xp;
}

/**
 * Awards a workout's XP when its summary is created and takes it back when the summary is
 * deleted. A member with no XP state yet (from before XP) gets a full replay instead.
 */
export const onXpWorkoutWritten = onDocumentWritten(
  { document: 'users/{uid}/xpWorkouts/{workoutId}', region: REGION },
  async (event) => {
    const { uid, workoutId } = event.params;
    const before = event.data?.before;
    const after = event.data?.after;
    const created = !before?.exists && !!after?.exists;
    const deleted = !!before?.exists && !after?.exists;
    if (!created && !deleted) return;
    const r = refs(uid);
    // Set when this workout's own award (not a replay or a revoke) crosses a level.
    let reached: number | null = null;

    await db.runTransaction(async (tx) => {
      reached = null;
      const [awardSnap, stateSnap, profile, deleting, current] = await tx.getAll(
        r.award(workoutId),
        r.state,
        r.profile,
        r.deleting,
        r.workouts.doc(workoutId),
      );
      if (deleting.exists) return;
      const state = stateSnap.exists ? (readXpState(stateSnap.data()) as StoredState | null) : null;

      if (deleted) {
        // Already taken back, never awarded, or re-created since: nothing to do.
        if (!awardSnap.exists || awardSnap.get('revoked') === true || current.exists) return;
        if (!state) {
          await replayInto(tx, uid, profile);
          return;
        }
        const xp = Number(awardSnap.get('xp')) || 0;
        const next = revokeAward(state, { xp, day: Number(awardSnap.get('day')) || 0 });
        tx.update(awardSnap.ref, { revoked: true, revokedAt: FieldValue.serverTimestamp() });
        tx.set(r.state, { ...stateSnap.data(), ...next, updatedAt: FieldValue.serverTimestamp() });
        if (profile.exists) tx.update(profile.ref, profileFields(next.xp));
        return;
      }

      // Created. Awarded already (a repeat event or a recount got here first), or gone again.
      if (awardSnap.exists || !current.exists) return;
      if (!state) {
        await replayInto(tx, uid, profile);
        return;
      }
      const workout = sanitizeXpWorkout({ ...current.data(), id: workoutId });
      const now = Date.now();
      let award: XpAward;
      let next: StoredState;
      const today = Math.floor(now / 86_400_000);
      const liveAwards = (stateSnap.get('liveDay') === today ? Number(stateSnap.get('liveAwards')) : 0) || 0;
      if (!workout || workout.endedAt > now + FUTURE_SLACK_MS) {
        award = { xp: 0, day: today, prCount: 0, breakdown: zeroBreakdown(), reason: 'tooShort' };
        next = state;
      } else if (liveAwards >= LIVE_AWARDS_PER_DAY) {
        // Backdated workouts can't dodge the daily cap: only so many awards land per real day.
        award = { xp: 0, day: today, prCount: 0, breakdown: zeroBreakdown(), reason: 'dailyCap' };
        next = state;
      } else {
        ({ award, state: next } = awardWorkout(state, workout));
      }
      tx.set(r.award(workoutId), storedAward(award));
      tx.set(r.state, {
        ...next,
        liveDay: today,
        liveAwards: liveAwards + (award.xp > 0 ? 1 : 0),
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (profile.exists) tx.update(profile.ref, profileFields(next.xp));
      if (award.xp > 0) reached = levelUpTo(levelForXp(state.xp).level, levelForXp(next.xp).level);
    });

    // Level-up push (pref `achievements`), once per workout. Replays (a member's first award
    // after XP launched, recounts) never announce: they'd jump several levels at once.
    if (reached !== null) await notifyLevelUp(uid, reached, workoutId);
  },
);

function zeroBreakdown(): XpAward['breakdown'] {
  return { base: 0, effort: 0, weekStreak: 0, prs: 0, dayStreak: 0, party: 0, milestone: 0 };
}

/**
 * Recounts XP from scratch. By default the caller's own, from their summaries on the server plus
 * `{ workouts }`: the app's local history, sent once to backfill members who trained before XP.
 * Running it again recomputes the same total; it never adds twice. With `{ uid }`, fills in
 * another member's XP, but only while their profile has none yet, so viewing someone can't be
 * used to rewrite XP that's already kept.
 */
export const recountXp = onCall({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const caller = request.auth?.uid;
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  await spendRequestBudget(db, 'recountXp', { uid: caller }, 8);
  const data = (request.data ?? {}) as { uid?: unknown; workouts?: unknown };
  const asked = data.uid;
  if (asked !== undefined && (typeof asked !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(asked))) {
    throw new HttpsError('invalid-argument', 'That member could not be found.');
  }
  if (data.workouts !== undefined && !Array.isArray(data.workouts)) {
    throw new HttpsError('invalid-argument', 'Workouts must be a list.');
  }
  const uid = asked ?? caller;
  const now = Date.now();
  const extra =
    uid === caller && Array.isArray(data.workouts)
      ? data.workouts
          .slice(0, MAX_BACKFILL)
          .map(sanitizeXpWorkout)
          .filter((w): w is XpWorkout => !!w && w.endedAt <= now + FUTURE_SLACK_MS)
      : [];
  try {
    return await db.runTransaction(async (tx) => {
      const r = refs(uid);
      const [profile, deleting, user] = await tx.getAll(r.profile, r.deleting, db.doc(`users/${uid}`));
      if (deleting.exists || !user.exists) return { xp: Number(profile.get('xp')) || 0 };
      if (uid !== caller && (!profile.exists || typeof profile.get('xp') === 'number')) {
        return { xp: Number(profile.get('xp')) || 0 };
      }
      const xp = await replayInto(tx, uid, profile, extra);
      return { xp, level: levelForXp(xp).level };
    });
  } catch (error) {
    console.error('Callable recountXp failed', error);
    throw new HttpsError('internal', 'The request could not be completed. Please try again.');
  }
});
