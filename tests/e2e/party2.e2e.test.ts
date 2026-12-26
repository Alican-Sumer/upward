import { createVerifiedAccount } from './verifiedAccount';
/**
 * Party Queue controls end to end against the running emulators: inviting more from the
 * lobby, removing someone, handing off leadership, ending for everyone, and a guest leaving
 * mid-workout. Same harness as backend.e2e.test.ts.
 *
 * Run: npx vitest run tests/e2e/party2.e2e.test.ts
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import type * as P from '../../src/backend/party';
import type * as S from '../../src/backend/social';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PROJECT = 'demo-upward';
const HOST = '127.0.0.1';

type Services = { auth: Auth; db: Firestore; functions: Functions };

// Which signed-in user the app modules act as. Switched with `as(user)`.
const state = vi.hoisted(() => ({
  current: null as Services | null,
  prefs: new Map<string, string>(),
  history: [] as unknown[],
}));

vi.mock('../../src/backend/firebase', () => ({
  FUNCTIONS_REGION: 'us-east4',
  SPARK_PREVIEW: false,
  getFirebaseServices: () => {
    if (!state.current) throw new Error('No user selected');
    return state.current;
  },
}));

// social.ts reads preferences and history from SQLite on the device; keep them in memory here.
vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async (key: string) => state.prefs.get(key) ?? null,
  savePreference: async (key: string, value: string) => void state.prefs.set(key, value),
  loadWorkoutHistory: async () => state.history,
}));

const social = await import('../../src/backend/social');
const party = await import('../../src/backend/party');

type User = Services & { uid: string; name: string; app: FirebaseApp };
const users: User[] = [];

const run = Date.now().toString(36);
const validAnswers = {
  displayName: 'x',
  gender: 'preferNotToSay',
  birthDate: '1996-04-12',
  heightCm: 170,
  heightDisplayUnit: 'cm',
  bodyWeightValue: 70,
  bodyWeightUnit: 'kg',
  goal: 'buildMuscle',
  experienceLevel: 'beginner',
  workoutStyle: 'guided',
  sessionsPerWeek: 3,
  cardio: 'end',
  muscleGroupEmphasis: ['legs', 'chest'],
  targetSessionMinutes: 45,
  trainingLocation: 'commercialGym',
};

async function makeUser(name: string, onboard = true): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const cred = await createVerifiedAccount(auth, `${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
  const user = { app, auth, db, functions, uid: cred.user.uid, name };
  users.push(user);
  if (onboard) {
    await httpsCallable(functions, 'completeOnboarding')({
      answers: { ...validAnswers, displayName: name },
      timezone: 'America/New_York',
    });
  }
  return user;
}

/**
 * Whether a document is gone. The rules check a follow's or post's owner fields to allow a
 * read, so reading one that doesn't exist is denied rather than returning empty.
 */
async function gone(db: Firestore, path: string) {
  try {
    return !(await getDoc(doc(db, path))).exists();
  } catch (error) {
    if ((error as { code?: string }).code === 'permission-denied') return true;
    throw error;
  }
}

function as(user: User) {
  state.current = user;
}

/** Resolves with the first value from a subscription that passes `test`. */
function until<T>(
  subscribe: (onChange: (value: T) => void, onError: (error: Error) => void) => () => void,
  test: (value: T) => boolean = () => true,
  ms = 8000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    const timer = setTimeout(() => {
      done = true;
      stop?.();
      reject(new Error('Timed out waiting for a subscription'));
    }, ms);
    stop = subscribe(
      (value) => {
        if (done || !test(value)) return;
        done = true;
        clearTimeout(timer);
        queueMicrotask(() => stop?.());
        resolve(value);
      },
      (error) => {
        done = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}


let ana: User, ben: User, cal: User, dee: User, eve: User;

beforeAll(async () => {
  [ana, ben, cal, dee, eve] = await Promise.all(
    ['Ana', 'Ben', 'Cal', 'Dee', 'Eve'].map((n) => makeUser(`P2${n}${run}`)),
  );
  // Ana follows everyone; Ben follows Eve, so a new leader Ben can invite Eve.
  for (const [follower, followee] of [
    [ana, ben], [ana, cal], [ana, dee], [ana, eve], [ben, eve],
  ] as const) {
    as(follower);
    await social.requestFollow(follower.uid, followee.uid);
    as(followee);
    await social.acceptFollower(followee.uid, follower.uid);
  }
}, 90_000);

beforeEach(() => {
  state.prefs.clear();
});

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

const routine = {
  id: 'push',
  name: 'Push Day',
  session: 'Strength',
  summary: '1 exercise',
  exercises: [{ name: 'Bench Press', sets: 3, reps: '8' }],
} as unknown as P.PartyRoutine;

const who = (u: User) => ({ uid: u.uid, name: u.name });
const partyDoc = async (id: string) => (await getDoc(doc(ana.db, 'parties', id))).data();
const stateOf = async (id: string, u: User) =>
  (await getDoc(doc(ana.db, 'parties', id, 'members', u.uid))).data()?.state;

/** Ana's party with the given guests, who've all joined. */
async function lobby(guests: User[], joined: User[] = guests) {
  as(ana);
  const id = await party.createParty(who(ana), guests.map(who));
  for (const guest of joined) {
    as(guest);
    await party.joinParty(id, guest.uid);
  }
  as(ana);
  return id;
}

async function goLive(id: string, leader: User = ana) {
  as(leader);
  await party.confirmRoutine(id, routine, 1);
  await party.setPartyStatus(id, 'live');
}

describe('Party Queue: inviting more from the lobby', () => {
  it('the leader adds friends; they get the invite live', async () => {
    const id = await lobby([ben]);
    const current = await until<P.Party | null>((on, err) => party.subscribeParty(id, on, err), (p) => !!p);
    const added = await party.inviteMore(current!, [who(cal), who(dee), who(ben)]);
    expect(added.map((f) => f.uid)).toEqual([cal.uid, dee.uid]);
    const after = await partyDoc(id);
    expect(after?.memberUids).toEqual([ana.uid, ben.uid, cal.uid, dee.uid]);
    expect(after?.names[dee.uid]).toBe(dee.name);
    expect(await stateOf(id, cal)).toBe('invited');
    as(cal);
    const invites = await until<P.Party[]>(
      (on, err) => party.subscribeInvites(cal.uid, on, err),
      (list) => list.some((p) => p.id === id),
    );
    expect(invites.find((p) => p.id === id)?.leaderUid).toBe(ana.uid);
    await party.joinParty(id, cal.uid);
    as(ana);
    await party.endParty(id);
  });

  it('stops at four friends', async () => {
    const id = await lobby([ben, cal, dee], []);
    const p = { id, memberUids: [ana.uid, ben.uid, cal.uid, dee.uid] };
    expect(party.invitesLeft(p)).toBe(1);
    expect((await party.inviteMore(p, [who(eve)])).length).toBe(1);
    const full = { id, memberUids: (await partyDoc(id))?.memberUids as string[] };
    expect(party.invitesLeft(full)).toBe(0);
    expect(await party.inviteMore(full, [who(eve)])).toEqual([]);
    await party.endParty(id);
  });

  it('a guest cannot add people, and nobody can after the lobby', async () => {
    const id = await lobby([ben]);
    as(ben);
    await expect(party.inviteMore({ id, memberUids: [ana.uid, ben.uid] }, [who(eve)])).rejects.toThrow();
    await goLive(id);
    await expect(party.inviteMore({ id, memberUids: [ana.uid, ben.uid] }, [who(cal)])).rejects.toThrow();
    await party.endParty(id);
  });
});

describe('Party Queue: removing a member', () => {
  it('the leader removes a guest, who cannot rejoin or change anything', async () => {
    const id = await lobby([ben, cal], [ben, cal]);
    await party.removeMember(id, cal.uid);
    as(cal);
    const seen = await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(id, on, err),
      (list) => list.some((m) => m.uid === cal.uid && m.state === 'removed'),
    );
    expect(seen.find((m) => m.uid === cal.uid)?.state).toBe('removed');
    await expect(party.joinParty(id, cal.uid)).rejects.toThrow();
    await expect(party.setReady(id, cal.uid, 1)).rejects.toThrow();
    await expect(party.leaveParty(id, cal.uid)).rejects.toThrow();
    as(ana);
    await party.endParty(id);
  });

  it('a removed invitee’s invite stops being open', async () => {
    const id = await lobby([ben, dee], [ben]);
    await party.removeMember(id, dee.uid);
    as(dee);
    // The party is still a lobby (so subscribeInvites lists it) but the member doc says
    // removed, which is what usePartyInvites checks before showing the card.
    expect(await stateOf(id, dee)).toBe('removed');
    as(ana);
    await party.endParty(id);
    as(dee);
    const invites = await until<P.Party[]>((on, err) => party.subscribeInvites(dee.uid, on, err));
    expect(invites.some((p) => p.id === id)).toBe(false);
  });

  it('a guest cannot remove anyone; nobody is removed once live', async () => {
    const id = await lobby([ben, cal]);
    as(ben);
    await expect(party.removeMember(id, cal.uid)).rejects.toThrow();
    await goLive(id);
    await expect(party.removeMember(id, ben.uid)).rejects.toThrow();
    await party.endParty(id);
  });

  it('removed people don’t hold the party open', async () => {
    const id = await lobby([ben, cal]);
    await party.removeMember(id, cal.uid);
    await goLive(id);
    as(ben);
    expect(await party.finishPartyWorkout(id, ben.uid, 3)).toBe(false);
    as(ana);
    expect(await party.finishPartyWorkout(id, ana.uid, 3)).toBe(true);
    expect((await partyDoc(id))?.status).toBe('ended');
  });
});

describe('Party Queue: handing off leadership', () => {
  it('the leader hands off to a joined member, who then runs the party', async () => {
    const id = await lobby([ben, cal], [ben]);
    // Cal hasn't joined, so can't be handed the party.
    await expect(party.handOffAndLeave(id, ana.uid, cal.uid)).rejects.toThrow();
    await party.handOffAndLeave(id, ana.uid, ben.uid);
    expect((await partyDoc(id))?.leaderUid).toBe(ben.uid);
    expect(await stateOf(id, ana)).toBe('left');

    // The old leader runs nothing any more.
    await expect(party.confirmRoutine(id, routine, 1)).rejects.toThrow();

    as(ben);
    const p = await until<P.Party | null>(
      (on, err) => party.subscribeParty(id, on, err),
      (x) => x?.leaderUid === ben.uid,
    );
    // The new leader invites someone they follow, confirms a routine and goes live.
    await party.inviteMore(p!, [who(eve)]);
    await party.confirmRoutine(id, routine, 1);
    await party.setReady(id, ben.uid, 1);
    await party.setPartyStatus(id, 'live');
    expect((await partyDoc(id))?.status).toBe('live');
    await party.endParty(id);
  });

  it('a guest cannot take the party', async () => {
    const id = await lobby([ben]);
    as(ben);
    await expect(party.handOffAndLeave(id, ben.uid, ben.uid)).rejects.toThrow();
    as(ana);
    await party.endParty(id);
  });
});

describe('Party Queue: ending it for everyone', () => {
  it('from the lobby: guests see it end and the invite goes away', async () => {
    const id = await lobby([ben, cal], [ben]);
    await party.endParty(id);
    as(ben);
    await until<P.Party | null>((on, err) => party.subscribeParty(id, on, err), (p) => p?.status === 'ended');
    as(cal);
    const invites = await until<P.Party[]>((on, err) => party.subscribeInvites(cal.uid, on, err));
    expect(invites.some((p) => p.id === id)).toBe(false);
  });

  it('mid-workout: guests keep going and can still finish', async () => {
    const id = await lobby([ben]);
    await goLive(id);
    await party.endParty(id);
    as(ben);
    await until<P.Party | null>((on, err) => party.subscribeParty(id, on, err), (p) => p?.status === 'ended');
    await party.reportProgress(id, ben.uid, 2);
    expect(await party.finishPartyWorkout(id, ben.uid, 3)).toBe(false);
    expect((await partyDoc(id))?.status).toBe('ended');
  });
});

describe('Party Queue: a guest leaving mid-workout', () => {
  it('marks them left; the party ends when the rest finish', async () => {
    const id = await lobby([ben, cal]);
    await goLive(id);
    as(ben);
    expect(await party.leaveLiveParty(id, ben.uid)).toBe(false);
    as(ana);
    const members = await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(id, on, err),
      (list) => list.some((m) => m.uid === ben.uid && m.state === 'left'),
    );
    expect(members.find((m) => m.uid === ben.uid)?.state).toBe('left');
    as(cal);
    expect(await party.finishPartyWorkout(id, cal.uid, 3)).toBe(false);
    as(ana);
    expect(await party.finishPartyWorkout(id, ana.uid, 3)).toBe(true);
    expect((await partyDoc(id))?.status).toBe('ended');
  });

  it('the last one still going leaving ends it', async () => {
    const id = await lobby([ben]);
    await goLive(id);
    expect(await party.finishPartyWorkout(id, ana.uid, 3)).toBe(false);
    as(ben);
    expect(await party.leaveLiveParty(id, ben.uid)).toBe(true);
    expect((await partyDoc(id))?.status).toBe('ended');
  });
});
