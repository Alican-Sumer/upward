// Pure builders from Party Queue Firestore snapshots (useParty) to the Party Live Activity's props.
// Members only publish setsDone/finished, so a friend's exercise and set are worked out from the
// shared routine; there are no weights or PRs to show (see the README note in controller.ts).

import type { Party, PartyMember } from '../backend/party';
import type { ActivityControl, PartyActivityProps, PartyRow } from './types';

/** Lock Screen room: you plus the two friends with the newest moments. */
export const PARTY_MAX_ROWS = 3;
export const PARTY_CHEER_TARGET_PREFIX = 'cheer:';

const FRIEND_COLORS = ['#FF2D55', '#007BF5', '#12B5F5', '#8E5CFF'];
const YOU_COLOR = '#0045F5';

type RoutineExercises = { name: string; sets: number }[];

export type PartyMoment = { at: number; lead: string; bold: string };

/** What we last saw of each friend, to turn snapshot changes into "just finished" moments. */
export type PartyMomentState = {
  sets: Record<string, number>;
  finished: Record<string, boolean>;
  moments: Record<string, PartyMoment>;
};

export const EMPTY_MOMENTS: PartyMomentState = { sets: {}, finished: {}, moments: {} };

export function firstNameOf(name: string) {
  return name.trim().split(/\s+/)[0] || 'Friend';
}

/** The exercise and set of the `index`-th set (0-based) in the routine, or null past the end. */
export function setAt(exercises: RoutineExercises, index: number) {
  let left = index;
  for (const exercise of exercises) {
    if (left < exercise.sets) return { exercise: exercise.name, set: left + 1, of: exercise.sets };
    left -= exercise.sets;
  }
  return null;
}

const totalOf = (exercises: RoutineExercises) => exercises.reduce((sum, e) => sum + e.sets, 0);

/** The friends shown: everyone who started the party workout with you, including who's since left. */
function friendsOf(members: PartyMember[], myUid: string) {
  return members.filter(
    (member) => member.uid !== myUid && (member.state === 'joined' || member.state === 'left'),
  );
}

/**
 * Folds a members snapshot into the moment state. The first sighting of a friend records their
 * progress without a moment, so opening the activity mid-party doesn't announce old sets.
 */
export function trackPartyMoments(
  previous: PartyMomentState,
  members: PartyMember[],
  myUid: string,
  exercises: RoutineExercises,
  now: number,
): PartyMomentState {
  const next: PartyMomentState = {
    sets: { ...previous.sets },
    finished: { ...previous.finished },
    moments: { ...previous.moments },
  };
  for (const friend of friendsOf(members, myUid)) {
    const seen = previous.sets[friend.uid];
    const first = firstNameOf(friend.name);
    if (seen !== undefined && friend.finished && !previous.finished[friend.uid]) {
      next.moments[friend.uid] = { at: now, lead: `${first} finished`, bold: 'the workout' };
    } else if (seen !== undefined && friend.setsDone > seen) {
      const done = setAt(exercises, friend.setsDone - 1);
      next.moments[friend.uid] = done
        ? { at: now, lead: `${first} just finished`, bold: `${done.exercise} · set ${done.set} of ${done.of}` }
        : { at: now, lead: `${first} just finished`, bold: `set ${friend.setsDone}` };
    }
    next.sets[friend.uid] = friend.setsDone;
    next.finished[friend.uid] = friend.finished;
  }
  return next;
}

function shortExercise(name: string) {
  // "Barbell Bench Press" → "Bench Press" keeps rows on one line; the full name is in the app.
  return name.replace(/^(barbell|dumbbell|cable|machine)\s+/i, '');
}

function whereOf(exercises: RoutineExercises, setsDone: number) {
  if (exercises.length === 0) return setsDone > 0 ? `${setsDone} sets` : '';
  const next = setAt(exercises, setsDone);
  if (!next) return 'All sets done';
  return `${shortExercise(next.exercise)} · set ${next.set} of ${next.of}`;
}

export type PartySnapshot = {
  party: Party;
  members: PartyMember[];
  myUid: string;
  /** Your own progress, from the workout screen (Firestore lags behind it). */
  mySetsDone: number;
  myRest: { startedAt: number; endsAt: number } | null;
  moments: PartyMomentState;
  /** Party start (ms), e.g. when your workout started. */
  startedAt: number;
  /** Whether a cheer can be sent (a cheer handler is registered). */
  canCheer: boolean;
  img: string;
  /** uid → profile photo file in `img` (src/widgets/avatarFiles.ts); missing ones show initials. */
  photos?: Record<string, string>;
};

function friendRow(friend: PartyMember, index: number, exercises: RoutineExercises, photo = ''): PartyRow {
  const total = totalOf(exercises);
  const finished = friend.finished || (total > 0 && friend.setsDone >= total);
  const left = friend.state === 'left';
  const [status, tone]: [string, PartyRow['tone']] = left
    ? ['Left', 'left']
    : finished
      ? ['Finished', 'done']
      : friend.setsDone === 0
        ? ['Warming up', 'warmup']
        : ['Lifting', 'lifting'];
  return {
    uid: friend.uid,
    initial: firstNameOf(friend.name).charAt(0).toUpperCase(),
    photo,
    name: firstNameOf(friend.name),
    where: left || finished ? '' : whereOf(exercises, friend.setsDone),
    status,
    tone,
    color: FRIEND_COLORS[index % FRIEND_COLORS.length],
  };
}

function withList(names: string[]) {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

export function buildPartyActivityProps(snapshot: PartySnapshot, now: number): PartyActivityProps {
  const { party, members, myUid, moments } = snapshot;
  const exercises = party.routine?.exercises ?? [];
  const friends = friendsOf(members, myUid);
  // Stable colours: by the order friends were invited.
  const order = new Map(party.memberUids.map((uid, i) => [uid, i]));
  const byInvite = [...friends].sort((a, b) => (order.get(a.uid) ?? 99) - (order.get(b.uid) ?? 99));
  const colorIndex = new Map(byInvite.map((friend, i) => [friend.uid, i]));

  // Newest moment first; friends without one keep invite order.
  const ranked = [...byInvite].sort((a, b) => {
    const at = (uid: string) => moments.moments[uid]?.at ?? 0;
    return at(b.uid) - at(a.uid);
  });

  const total = totalOf(exercises);
  const meDone = total > 0 && snapshot.mySetsDone >= total;
  const resting = snapshot.myRest !== null && now < snapshot.myRest.endsAt;
  const you: PartyRow = {
    uid: myUid,
    initial: 'Y',
    photo: snapshot.photos?.[myUid] ?? '',
    name: 'You',
    where: meDone ? '' : whereOf(exercises, snapshot.mySetsDone),
    status: meDone ? 'Finished' : resting ? 'Resting' : 'Lifting',
    tone: 'you',
    color: YOU_COLOR,
  };
  const shown = ranked.slice(0, PARTY_MAX_ROWS - 1);
  const rows = [
    you,
    ...shown.map((friend) =>
      friendRow(friend, colorIndex.get(friend.uid) ?? 0, exercises, snapshot.photos?.[friend.uid] ?? ''),
    ),
  ];
  const hidden = ranked.length - shown.length;

  const training = friends.filter((f) => f.state === 'joined' && !f.finished).length + (meDone ? 0 : 1);
  const newest = ranked.find((friend) => moments.moments[friend.uid]);
  const moment = newest ? moments.moments[newest.uid] : null;
  const cheer: ActivityControl | null =
    snapshot.canCheer && newest
      ? { label: `Cheer ${firstNameOf(newest.name)}`, target: `${PARTY_CHEER_TARGET_PREFIX}${newest.uid}` }
      : null;
  const routineName = party.routine?.name ?? 'Party workout';
  const names = withList(byInvite.map((friend) => firstNameOf(friend.name)));

  return {
    v: 1,
    img: snapshot.img,
    label: party.status === 'ended' ? 'PARTY QUEUE · ENDED' : `PARTY QUEUE · ${training} TRAINING`,
    title: names ? `${routineName} with ${names}` : routineName,
    liveCount: training,
    rows,
    more: hidden > 0 ? `+${hidden} more` : '',
    momentLead: moment?.lead ?? '',
    momentBold: moment?.bold ?? '',
    myRestEndsAt: resting && snapshot.myRest ? snapshot.myRest.endsAt : 0,
    myRestStartedAt: resting && snapshot.myRest ? snapshot.myRest.startedAt : 0,
    startedAt: snapshot.startedAt,
    cheer,
  };
}

/** The uid a Cheer button was for, or null. */
export function parseCheerTarget(target: string) {
  return target.startsWith(PARTY_CHEER_TARGET_PREFIX)
    ? target.slice(PARTY_CHEER_TARGET_PREFIX.length) || null
    : null;
}
