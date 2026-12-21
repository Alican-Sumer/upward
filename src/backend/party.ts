// Party Queue's backend: a party document for the plan, and one member document per person
// for joining, readiness and progress. Rules-only Firestore, like Discover.
//
//   parties/{partyId}           leader, who's invited, the routine, and where the party is
//   parties/{partyId}/members/{uid}   each person's state, readiness and sets done

import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  type Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import type { Routine } from '../routines';
import { getFirebaseServices } from './firebase';

/** How many friends can join one party, besides the leader. */
export const MAX_PARTY_FRIENDS = 4;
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

export type MemberState = 'invited' | 'joined' | 'declined' | 'left';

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

function readParty(id: string, data: Record<string, unknown>): Party {
  return {
    id,
    leaderUid: String(data.leaderUid),
    memberUids: Array.isArray(data.memberUids) ? data.memberUids.map(String) : [],
    names: (data.names as Record<string, string>) ?? {},
    status: data.status === 'live' || data.status === 'ended' ? data.status : 'lobby',
    routine: (data.routine as PartyRoutine | null) ?? null,
    routineVersion: Number(data.routineVersion ?? 0),
    createdAt: toDate(data.createdAt),
  };
}

function readMember(data: Record<string, unknown>): PartyMember {
  const state = data.state;
  return {
    uid: String(data.uid),
    name: String(data.name ?? ''),
    state: state === 'joined' || state === 'declined' || state === 'left' ? state : 'invited',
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
      name: routine.name,
      session: routine.session,
      summary: routine.summary,
      exercises: routine.exercises.map((exercise) => ({
        name: exercise.name,
        sets: exercise.sets,
        reps: exercise.reps,
        ...(exercise.id ? { id: exercise.id } : {}),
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
