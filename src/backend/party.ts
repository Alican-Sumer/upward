// Party Queue's backend: a party document for the plan, and one member document per person
// for joining, readiness and progress. Rules-only Firestore, like Discover.
//
//   parties/{partyId}           leader, who's invited, the routine, and where the party is
//   parties/{partyId}/members/{uid}   each person's state, readiness and sets done

import {
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  type Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import type { Routine } from '../routines';
import { cleanRestSeconds } from '../restTimer';
import { censorText } from '../../shared/moderation';
import { getFirebaseServices } from './firebase';

/** How many friends can join one party, besides the leader. */
export const MAX_PARTY_FRIENDS = 4;
/** Everyone ever invited counts towards the cap, including who declined, left or was removed. */
export const MAX_PARTY_SIZE = MAX_PARTY_FRIENDS + 1;
/** Invites older than this are treated as expired. */
const INVITE_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export type PartyStatus = 'lobby' | 'live' | 'ended';

export type PartyRoutine = Pick<Routine, 'id' | 'name' | 'session' | 'summary' | 'exercises'>;

export type Party = {
  id: string;
  leaderUid: string;
  memberUids: string[];
  names: Record<string, string>;
  status: PartyStatus;
  routine: PartyRoutine | null;
  /** Bumped each time the leader confirms a routine; members ready up for one version. */
  routineVersion: number;
  createdAt: Date;
};

/** `removed`: the leader took them out of the lobby. They can't change it back. */
export type MemberState = 'invited' | 'joined' | 'declined' | 'left' | 'removed';

export type PartyMember = {
  uid: string;
  name: string;
  state: MemberState;
  /** The routine version this member is ready for, or 0. */
  readyFor: number;
  setsDone: number;
  finished: boolean;
};

function db() {
  return getFirebaseServices().db;
}

function toDate(value: unknown) {
  return value && typeof (value as Timestamp).toDate === 'function'
    ? (value as Timestamp).toDate()
    : new Date();
}

/** A per-exercise rest the leader set, if any and usable; none means the advised rest. */
function withRest(value: unknown) {
  const restSeconds = cleanRestSeconds(value);
  return restSeconds === undefined ? {} : { restSeconds };
}

/** The leader's routine as sent; cleaned up so one bad field can't crash a member's workout. */
function readRoutine(value: unknown): PartyRoutine | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const exercises = Array.isArray(data.exercises) ? data.exercises : [];
  return {
    id: String(data.id ?? ''),
    name: String(data.name ?? 'Workout'),
    session: String(data.session ?? ''),
    summary: String(data.summary ?? ''),
    exercises: exercises
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        ...(typeof item.id === 'string' ? { id: item.id } : {}),
        name: String(item.name ?? 'Exercise'),
        sets: Math.max(1, Math.min(20, Math.round(Number(item.sets) || 1))),
        reps: String(item.reps ?? ''),
        ...withRest(item.restSeconds),
      })),
  } as PartyRoutine;
}

function readParty(id: string, data: Record<string, unknown>): Party {
  return {
    id,
    leaderUid: String(data.leaderUid),
    memberUids: Array.isArray(data.memberUids) ? data.memberUids.map(String) : [],
    names: (data.names as Record<string, string>) ?? {},
    status: data.status === 'live' || data.status === 'ended' ? data.status : 'lobby',
    routine: readRoutine(data.routine),
    routineVersion: Number(data.routineVersion ?? 0),
    createdAt: toDate(data.createdAt),
  };
}

function readMember(data: Record<string, unknown>): PartyMember {
  const state = data.state;
  return {
    uid: String(data.uid),
    name: String(data.name ?? ''),
    state:
      state === 'joined' || state === 'declined' || state === 'left' || state === 'removed'
        ? state
        : 'invited',
    readyFor: Number(data.readyFor ?? 0),
    setsDone: Number(data.setsDone ?? 0),
    finished: data.finished === true,
  };
}

/** Starts a party with the leader in it and the friends invited. Returns its id. */
export async function createParty(
  leader: { uid: string; name: string },
  friends: { uid: string; name: string }[],
) {
  const invited = friends.slice(0, MAX_PARTY_FRIENDS);
  const party = doc(collection(db(), 'parties'));
  const batch = writeBatch(db());
  batch.set(party, {
    leaderUid: leader.uid,
    memberUids: [leader.uid, ...invited.map((friend) => friend.uid)],
    names: Object.fromEntries(
      [leader, ...invited].map((person) => [person.uid, person.name.slice(0, 80)]),
    ),
    status: 'lobby',
    routine: null,
    routineVersion: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const person of [leader, ...invited]) {
    batch.set(doc(party, 'members', person.uid), {
      uid: person.uid,
      name: person.name.slice(0, 80),
      state: person.uid === leader.uid ? 'joined' : 'invited',
      readyFor: 0,
      setsDone: 0,
      finished: false,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return party.id;
}

export function subscribeParty(
  partyId: string,
  onChange: (party: Party | null) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    doc(db(), 'parties', partyId),
    (snapshot) => onChange(snapshot.exists() ? readParty(snapshot.id, snapshot.data()) : null),
    onError,
  );
}

export function subscribeMembers(
  partyId: string,
  onChange: (members: PartyMember[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    collection(db(), 'parties', partyId, 'members'),
    (snapshot) => onChange(snapshot.docs.map((item) => readMember(item.data()))),
    onError,
  );
}

/** Parties other people invited the user to that haven't started yet. */
export function subscribeInvites(
  myUid: string,
  onChange: (parties: Party[]) => void,
  onError: (error: Error) => void,
) {
  return onSnapshot(
    query(
      collection(db(), 'parties'),
      where('memberUids', 'array-contains', myUid),
      where('status', '==', 'lobby'),
    ),
    (snapshot) => {
      const cutoff = Date.now() - INVITE_MAX_AGE_MS;
      onChange(
        snapshot.docs
          .map((item) => readParty(item.id, item.data()))
          .filter((party) => party.leaderUid !== myUid && party.createdAt.getTime() > cutoff),
      );
    },
    onError,
  );
}

/** The leader picks (or changes) the routine. Confirming bumps the version everyone readies for. */
export function confirmRoutine(partyId: string, routine: PartyRoutine, version: number) {
  return updateDoc(doc(db(), 'parties', partyId), {
    routine: {
      id: routine.id,
      name: censorText(routine.name),
      session: routine.session,
      summary: routine.summary,
      exercises: routine.exercises.map((exercise) => ({
        name: exercise.name,
        sets: exercise.sets,
        reps: exercise.reps,
        ...(exercise.id ? { id: exercise.id } : {}),
        ...(exercise.restSeconds !== undefined ? { restSeconds: exercise.restSeconds } : {}),
      })),
    },
    routineVersion: version,
    updatedAt: serverTimestamp(),
  });
}

/** Unconfirms the routine, which puts everyone back to Not Ready. */
export function reopenRoutine(partyId: string, version: number) {
  return updateDoc(doc(db(), 'parties', partyId), {
    routineVersion: version,
    routine: null,
    updatedAt: serverTimestamp(),
  });
}

export function setPartyStatus(partyId: string, status: PartyStatus) {
  return updateDoc(doc(db(), 'parties', partyId), { status, updatedAt: serverTimestamp() });
}

/** Room left for more invites: everyone ever invited counts, so the cap stays at four friends. */
export const invitesLeft = (party: Pick<Party, 'memberUids'>) =>
  Math.max(0, MAX_PARTY_SIZE - party.memberUids.length);

/**
 * The leader invites more friends from the lobby. Only people not already on the list, up to
 * the cap. Each friend is one write (the party's list and name, plus their member doc), since
 * the rules check one new invitee at a time. Returns who was invited; if one fails partway,
 * the ones before it stay invited and the error is thrown.
 */
export async function inviteMore(
  party: Pick<Party, 'id' | 'memberUids'>,
  friends: { uid: string; name: string }[],
) {
  const added = friends
    .filter(
      (friend, index) =>
        !party.memberUids.includes(friend.uid) &&
        friends.findIndex((other) => other.uid === friend.uid) === index,
    )
    .slice(0, invitesLeft(party));
  const partyRef = doc(db(), 'parties', party.id);
  for (const friend of added) {
    const name = friend.name.slice(0, 80);
    const batch = writeBatch(db());
    batch.update(partyRef, {
      memberUids: arrayUnion(friend.uid),
      [`names.${friend.uid}`]: name,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(partyRef, 'members', friend.uid), {
      uid: friend.uid,
      name,
      state: 'invited',
      readyFor: 0,
      setsDone: 0,
      finished: false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }
  return added;
}

/**
 * The leader takes someone out of the lobby. The party doc is touched too, so anyone holding
 * the invite re-checks it and the card goes away.
 */
export function removeMember(partyId: string, uid: string) {
  const partyRef = doc(db(), 'parties', partyId);
  const batch = writeBatch(db());
  batch.update(doc(partyRef, 'members', uid), { state: 'removed', updatedAt: serverTimestamp() });
  batch.update(partyRef, { updatedAt: serverTimestamp() });
  return batch.commit();
}

/** The leader leaves the lobby, handing the party to someone who has joined. */
export function handOffAndLeave(partyId: string, myUid: string, newLeaderUid: string) {
  const partyRef = doc(db(), 'parties', partyId);
  const batch = writeBatch(db());
  batch.update(partyRef, { leaderUid: newLeaderUid, updatedAt: serverTimestamp() });
  batch.update(doc(partyRef, 'members', myUid), { state: 'left', updatedAt: serverTimestamp() });
  return batch.commit();
}

/** The leader ends the party for everyone, from the lobby or mid-workout. */
export const endParty = (partyId: string) => setPartyStatus(partyId, 'ended');

function updateMember(partyId: string, uid: string, patch: Partial<PartyMember>) {
  return updateDoc(doc(db(), 'parties', partyId, 'members', uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export const joinParty = (partyId: string, uid: string) => updateMember(partyId, uid, { state: 'joined' });
export const declineParty = (partyId: string, uid: string) =>
  updateMember(partyId, uid, { state: 'declined' });
export const leaveParty = (partyId: string, uid: string) => updateMember(partyId, uid, { state: 'left' });
export const setReady = (partyId: string, uid: string, version: number) =>
  updateMember(partyId, uid, { readyFor: version });
export const reportProgress = (partyId: string, uid: string, setsDone: number, finished = false) =>
  updateMember(partyId, uid, { setsDone, finished });

/** Someone still working out: they joined and haven't finished or left. */
const stillGoing = (member: PartyMember) => member.state === 'joined' && !member.finished;

/**
 * Called when a member finishes (or bails on) a live party workout. If nobody is still
 * going, the party ends. Runs as a transaction over every member, so two people finishing
 * at once can't both miss that the other was the last one.
 */
export async function endPartyIfDone(partyId: string) {
  const store = db();
  const partyRef = doc(store, 'parties', partyId);
  return runTransaction(store, async (transaction) => {
    const party = await transaction.get(partyRef);
    if (!party.exists() || party.data().status !== 'live') return false;
    const uids = readParty(party.id, party.data()).memberUids;
    const members = await Promise.all(
      uids.map((uid) => transaction.get(doc(partyRef, 'members', uid))),
    );
    if (members.some((member) => member.exists() && stillGoing(readMember(member.data())))) {
      return false;
    }
    transaction.update(partyRef, { status: 'ended', updatedAt: serverTimestamp() });
    return true;
  });
}

/** Leaving a live party workout but carrying on solo: marked left, and the party may end. */
export async function leaveLiveParty(partyId: string, uid: string) {
  await leaveParty(partyId, uid);
  return endPartyIfDone(partyId);
}

/** Finishing a party workout: report the final count, then end the party if it was the last. */
export async function finishPartyWorkout(partyId: string, uid: string, setsDone: number) {
  // No sets means the workout was thrown away, which counts as leaving.
  if (setsDone > 0) await reportProgress(partyId, uid, setsDone, true);
  else await leaveParty(partyId, uid);
  return endPartyIfDone(partyId);
}
