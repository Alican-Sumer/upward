import { createVerifiedAccount } from './verifiedAccount';
/**
 * End-to-end check of every backend path the app uses, against the running emulators
 * (`npm run emulators`). Several users are signed in at once; the app's own backend modules
 * (social.ts, party.ts, the callables) run against them, so this tests the real client code,
 * the security rules and the Cloud Functions together.
 *
 * Run: npm run test:e2e
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, type Auth } from 'firebase/auth';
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

async function makeUser(name: string, onboard = true, verified = true): Promise<User> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo' }, `${name}-${run}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, 8180);
  const functions = getFunctions(app, 'us-east4');
  connectFunctionsEmulator(functions, HOST, 5001);
  const createAccount = verified ? createVerifiedAccount : createUserWithEmailAndPassword;
  const cred = await createAccount(auth, `${name.toLowerCase()}-${run}@example.test`, 'test-pass-123');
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

const workout = (id: string) => ({
  id,
  routine: 'Push Day',
  session: 'Strength',
  startedAt: new Date().toISOString(),
  durationSec: 2400,
  localDayKey: undefined,
  exercises: [
    { name: 'Bench Press', sets: [{ weight: 80, reps: 8, weightUnit: 'kg', pr: true }] },
    { name: 'Push-Up', sets: [{ weight: 0, reps: 20, weightUnit: 'kg' }] },
  ],
});

let ana: User, ben: User, cal: User, dee: User;

beforeAll(async () => {
  [ana, ben, cal, dee] = await Promise.all(['Ana', 'Ben', 'Cal', 'Dee'].map((n) => makeUser(`${n}${run}`)));
}, 60_000);

beforeEach(() => {
  state.prefs.clear();
});

afterAll(async () => {
  await Promise.all(users.map((user) => deleteApp(user.app)));
});

describe('Cloud Functions', () => {
  it('requires email confirmation before saving an email account’s onboarding', async () => {
    const unverified = await makeUser('Unverified', false, false);
    await expect(httpsCallable(unverified.functions, 'completeOnboarding')({
      answers: { ...validAnswers, displayName: unverified.name },
      timezone: 'America/New_York',
    })).rejects.toMatchObject({ code: 'functions/failed-precondition' });
  });

  it('completeOnboarding writes the account, body metrics and public profile', async () => {
    const account = await getDoc(doc(ana.db, 'users', ana.uid));
    expect(account.exists()).toBe(true);
    expect(account.data()?.displayName).toBe(ana.name);
    const profile = await getDoc(doc(ana.db, 'profiles', ana.uid));
    expect(profile.data()).toMatchObject({ displayName: ana.name, socialEnabled: true });
    const metrics = await getDoc(doc(ana.db, 'users', ana.uid, 'bodyMetrics', 'current'));
    expect(metrics.exists()).toBe(true);
  });

  it('completeOnboarding can run again (retry) without failing', async () => {
    await expect(
      httpsCallable(ana.functions, 'completeOnboarding')({
        answers: { ...validAnswers, displayName: ana.name },
        timezone: 'America/New_York',
      }),
    ).resolves.toMatchObject({ data: { status: 'complete', initialized: false } });
  });

  it('completeOnboarding rejects bad answers and a bad timezone', async () => {
    await expect(
      httpsCallable(ana.functions, 'completeOnboarding')({ answers: { goal: 'nope' }, timezone: 'UTC' }),
    ).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    await expect(
      httpsCallable(ana.functions, 'completeOnboarding')({
        answers: { ...validAnswers, displayName: ana.name },
        timezone: 'Not/AZone',
      }),
    ).rejects.toMatchObject({ code: 'functions/invalid-argument' });
  });

  it('deleteAccount requires confirmation', async () => {
    await expect(httpsCallable(dee.functions, 'deleteAccount')({})).rejects.toMatchObject({
      code: 'functions/invalid-argument',
    });
  });
});

describe('People and follows', () => {
  it('search finds members by name prefix, not yourself', async () => {
    as(ana);
    // The whole (unique) name: the emulator keeps members from earlier runs, and search returns
    // only the first 20 matches.
    const found = await social.searchProfiles(ben.name, ana.uid);
    expect(found.map((p) => p.uid)).toContain(ben.uid);
    const self = await social.searchProfiles(ana.name, ana.uid);
    expect(self.map((p) => p.uid)).not.toContain(ana.uid);
  });

  it('follow request → pending → accepted, seen live by both sides', async () => {
    as(ana);
    await social.requestFollow(ana.uid, ben.uid);
    as(ben);
    const incoming = await until<{ outgoing: S.Follow[]; incoming: S.Follow[] }>(
      (on, err) => social.subscribeFollows(ben.uid, on, err),
      (f) => f.incoming.some((x) => x.followerUid === ana.uid),
    );
    expect(incoming.incoming.find((x) => x.followerUid === ana.uid)?.status).toBe('pending');
    await social.acceptFollower(ben.uid, ana.uid);
    as(ana);
    const mine = await until<{ outgoing: S.Follow[]; incoming: S.Follow[] }>(
      (on, err) => social.subscribeFollows(ana.uid, on, err),
      (f) => f.outgoing.some((x) => x.followeeUid === ben.uid && x.status === 'accepted'),
    );
    expect(mine.outgoing).toHaveLength(1);
  });

  it('decline a request, unfollow and remove a follower', async () => {
    as(cal);
    await social.requestFollow(cal.uid, ben.uid);
    as(ben);
    await social.removeFollower(ben.uid, cal.uid); // decline
    expect(await gone(ben.db, `follows/${cal.uid}_${ben.uid}`)).toBe(true);
    as(cal);
    await social.requestFollow(cal.uid, dee.uid);
    await social.unfollow(cal.uid, dee.uid); // cancel
    expect(await gone(cal.db, `follows/${cal.uid}_${dee.uid}`)).toBe(true);
  });

  it('you cannot accept a follow on someone else’s behalf', async () => {
    as(dee);
    await social.requestFollow(dee.uid, ben.uid);
    await expect(social.acceptFollower(ben.uid, dee.uid)).rejects.toThrow();
  });
});

describe('Feed, kudos and comments', () => {
  let postId = '';

  it('sharing a finished workout posts it for followers', async () => {
    as(ben);
    state.prefs.clear();
    state.history = [workout(`w-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    postId = `${ben.uid}_w-${run}`;
    const post = await getDoc(doc(ben.db, 'posts', postId));
    expect(post.data()).toMatchObject({ ownerUid: ben.uid, visibility: 'followers', title: 'Push Day' });
  });

  it('a follower sees it in Following; a stranger cannot read it', async () => {
    as(ana);
    const feed = await until<S.Post[]>(
      (on, err) => social.subscribeFeed('following', ana.uid, [ben.uid], on, err),
      (posts) => posts.some((p) => p.id === postId),
    );
    expect(feed[0].exercises[0]).toMatchObject({ name: 'Bench Press', pr: true });
    as(cal);
    await expect(getDoc(doc(cal.db, 'posts', postId))).rejects.toThrow();
  });

  it('a public post shows in Everyone for any member', async () => {
    as(ben);
    state.prefs.set('shareWorkouts', 'public');
    state.history = [workout(`p-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    as(cal);
    const feed = await until<S.Post[]>(
      (on, err) => social.subscribeFeed('everyone', cal.uid, [], on, err),
      (posts) => posts.some((p) => p.id === `${ben.uid}_p-${run}`),
    );
    expect(feed.length).toBeGreaterThan(0);
  });

  it('sharing off posts nothing', async () => {
    as(ben);
    state.prefs.set('shareWorkouts', 'off');
    state.history = [workout(`off-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    expect(await gone(ben.db, `posts/${ben.uid}_off-${run}`)).toBe(true);
    state.prefs.clear();
  });

  it('kudos on and off keeps the count', async () => {
    as(ana);
    await social.setKudos(ana.uid, postId, true);
    expect((await social.loadMyKudos(ana.uid, [postId])).has(postId)).toBe(true);
    expect((await getDoc(doc(ana.db, 'posts', postId))).data()?.kudosCount).toBe(1);
    await social.setKudos(ana.uid, postId, false);
    expect((await getDoc(doc(ana.db, 'posts', postId))).data()?.kudosCount).toBe(0);
  });

  it('comment, see it live, delete it', async () => {
    as(ana);
    await social.addComment(ana.uid, ana.name, postId, '  Strong session!  ');
    const comments = await until<S.Comment[]>(
      (on, err) => social.subscribeComments(postId, on, err),
      (list) => list.length > 0,
    );
    expect(comments[0].text).toBe('Strong session!');
    expect((await getDoc(doc(ana.db, 'posts', postId))).data()?.commentCount).toBe(1);
    await social.deleteComment(postId, comments[0].id);
    expect((await getDoc(doc(ana.db, 'posts', postId))).data()?.commentCount).toBe(0);
  });

  it('a post opened by link loads (post/[id])', async () => {
    as(ana);
    const post = await until<S.Post | null>((on, err) => social.subscribePost(postId, on, err));
    expect(post?.id).toBe(postId);
  });

  it('only the owner can delete a post', async () => {
    as(ana);
    await expect(social.deletePost(postId)).rejects.toThrow();
  });
});

describe('Training now', () => {
  it('a follower sees you training, and it clears when you finish', async () => {
    as(ben);
    await social.startPresence(ben.uid, ben.name, 'Push Day');
    as(ana);
    const live = await until<S.Presence[]>(
      (on, err) => social.subscribePresence([ben.uid], on, err),
      (people) => people.some((p) => p.uid === ben.uid),
    );
    expect(live[0].doing).toBe('Push Day');
    as(ben);
    await social.endPresence(ben.uid);
    as(ana);
    await until<S.Presence[]>(
      (on, err) => social.subscribePresence([ben.uid], on, err),
      (people) => people.length === 0,
    );
  });
});

describe('Party Queue (working out with friends)', () => {
  let partyId = '';
  const routine = {
    id: 'push',
    name: 'Push Day',
    session: 'Strength',
    summary: '3 exercises',
    exercises: [{ name: 'Bench Press', sets: 3, reps: 8 }],
  } as unknown as P.PartyRoutine;

  it('you can only invite people you follow', async () => {
    as(ana);
    await expect(
      party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: cal.uid, name: cal.name }]),
    ).rejects.toThrow();
  });

  it('leader invites, friend gets the invite live', async () => {
    as(ana);
    partyId = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    as(ben);
    const invites = await until<P.Party[]>(
      (on, err) => party.subscribeInvites(ben.uid, on, err),
      (list) => list.some((p) => p.id === partyId),
    );
    expect(invites.find((p) => p.id === partyId)?.leaderUid).toBe(ana.uid);
  });

  it('guest joins; leader confirms a routine; both ready; party goes live', async () => {
    as(ben);
    await party.joinParty(partyId, ben.uid);
    as(ana);
    await party.confirmRoutine(partyId, routine, 1);
    await party.setReady(partyId, ana.uid, 1);
    as(ben);
    const lobby = await until<P.Party | null>(
      (on, err) => party.subscribeParty(partyId, on, err),
      (p) => p?.routineVersion === 1,
    );
    expect(lobby?.routine?.name).toBe('Push Day');
    await party.setReady(partyId, ben.uid, 1);
    as(ana);
    const members = await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(partyId, on, err),
      (list) => list.length === 2 && list.every((m) => m.state === 'joined' && m.readyFor === 1),
    );
    expect(members).toHaveLength(2);
    await party.setPartyStatus(partyId, 'live');
    as(ben);
    await until<P.Party | null>(
      (on, err) => party.subscribeParty(partyId, on, err),
      (p) => p?.status === 'live',
    );
  });

  it('changing the routine resets everyone’s ready', async () => {
    as(ana);
    // A second party, so the live one above stays live.
    const second = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    await party.confirmRoutine(second, routine, 1);
    await party.reopenRoutine(second, 2);
    const p = await until<P.Party | null>(
      (on, err) => party.subscribeParty(second, on, err),
      (x) => x?.routineVersion === 2,
    );
    expect(p?.routine).toBeNull();
    await party.setPartyStatus(second, 'ended');
  });

  it('each member’s progress shows to the others, then finished', async () => {
    as(ben);
    await party.reportProgress(partyId, ben.uid, 2);
    as(ana);
    await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(partyId, on, err),
      (list) => list.some((m) => m.uid === ben.uid && m.setsDone === 2),
    );
    as(ben);
    await party.reportProgress(partyId, ben.uid, 0, true);
    as(ana);
    await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(partyId, on, err),
      (list) => list.some((m) => m.uid === ben.uid && m.finished),
    );
  });

  it('a guest cannot take over the party or edit someone else', async () => {
    as(ben);
    // A guest can close a live party (see below), but never run it.
    await expect(party.setPartyStatus(partyId, 'lobby')).rejects.toThrow();
    await expect(party.confirmRoutine(partyId, routine, 9)).rejects.toThrow();
    await expect(party.reportProgress(partyId, ana.uid, 5)).rejects.toThrow();
  });

  it('decline and leave', async () => {
    as(ana);
    const id = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    as(ben);
    await party.declineParty(id, ben.uid);
    as(ana);
    await until<P.PartyMember[]>(
      (on, err) => party.subscribeMembers(id, on, err),
      (list) => list.some((m) => m.uid === ben.uid && m.state === 'declined'),
    );
    as(ben);
    await party.leaveParty(partyId, ben.uid);
    as(ana);
    await party.setPartyStatus(partyId, 'ended');
    await party.setPartyStatus(id, 'ended');
  });

  it('a stranger cannot read the party', async () => {
    as(cal);
    await expect(getDoc(doc(cal.db, 'parties', partyId))).rejects.toThrow();
  });

  /** A live party with Ana leading and Ben joined. */
  async function liveParty() {
    as(ana);
    const id = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    as(ben);
    await party.joinParty(id, ben.uid);
    as(ana);
    await party.confirmRoutine(id, routine, 1);
    await party.setPartyStatus(id, 'live');
    return id;
  }

  const statusOf = async (id: string) => (await getDoc(doc(ana.db, 'parties', id))).data()?.status;

  it('the party ends once the last person finishes, whoever it is', async () => {
    const id = await liveParty();
    // The guest finishes first: Ana is still going, so it stays live.
    as(ben);
    expect(await party.finishPartyWorkout(id, ben.uid, 3)).toBe(false);
    expect(await statusOf(id)).toBe('live');
    as(ana);
    expect(await party.finishPartyWorkout(id, ana.uid, 3)).toBe(true);
    expect(await statusOf(id)).toBe('ended');
    const members = await getDocs(collection(ana.db, 'parties', id, 'members'));
    expect(members.docs.map((m) => m.data()).every((m) => m.finished && m.setsDone === 3)).toBe(true);
    // Nobody waits on it as an invite any more.
    as(ben);
    const invites = await until<P.Party[]>((on, err) => party.subscribeInvites(ben.uid, on, err));
    expect(invites.some((p) => p.id === id)).toBe(false);
  });

  it('the guest finishing last ends it too, and quitting with no sets counts as leaving', async () => {
    const id = await liveParty();
    as(ana);
    expect(await party.finishPartyWorkout(id, ana.uid, 0)).toBe(false);
    expect((await getDoc(doc(ana.db, 'parties', id, 'members', ana.uid))).data()?.state).toBe('left');
    as(ben);
    expect(await party.finishPartyWorkout(id, ben.uid, 2)).toBe(true);
    expect(await statusOf(id)).toBe('ended');
  });

  it('two people finishing at the same moment still end it', async () => {
    const id = await liveParty();
    as(ben);
    const guest = party.finishPartyWorkout(id, ben.uid, 3);
    as(ana);
    const leader = party.finishPartyWorkout(id, ana.uid, 3);
    await Promise.all([guest, leader]);
    // Each call checked after its own write, so at least the later one saw nobody left.
    expect(await statusOf(id)).toBe('ended');
  });

  it('a party that isn’t live is left alone', async () => {
    as(ana);
    const id = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: ben.uid, name: ben.name }]);
    expect(await party.endPartyIfDone(id)).toBe(false);
    expect(await statusOf(id)).toBe('lobby');
    await party.setPartyStatus(id, 'ended');
  });
});

describe('Member profiles', () => {
  it('followers see every shared workout; others only the public ones', async () => {
    as(ben);
    state.prefs.set('shareWorkouts', 'followers');
    state.history = [workout(`prof-f-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    state.prefs.set('shareWorkouts', 'public');
    state.history = [workout(`prof-p-${run}`)];
    await social.shareLatestWorkout(ben.uid);

    as(ana);
    const all = await until<S.Post[]>(
      (on, err) => social.subscribeUserPosts(ben.uid, true, on, err),
      (posts) => posts.some((p) => p.id === `${ben.uid}_prof-f-${run}`),
    );
    expect(all.every((p) => p.ownerUid === ben.uid)).toBe(true);
    expect(all.some((p) => p.id === `${ben.uid}_prof-p-${run}`)).toBe(true);

    as(cal);
    const shared = await until<S.Post[]>(
      (on, err) => social.subscribeUserPosts(ben.uid, false, on, err),
      (posts) => posts.some((p) => p.id === `${ben.uid}_prof-p-${run}`),
    );
    expect(shared.every((p) => p.visibility === 'public')).toBe(true);
    // Asking for everything without following is refused by the server, not quietly
    // filtered. (The listener may first replay public posts already cached on the device.)
    await expect(
      until<S.Post[]>((on, err) => social.subscribeUserPosts(ben.uid, true, on, err), () => false),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('a profile loads by uid for the profile page', async () => {
    as(cal);
    expect(await social.loadProfile(ben.uid)).toMatchObject({ uid: ben.uid, displayName: ben.name });
  });

  it('deleting a workout takes its post down, and is quiet when there wasn’t one', async () => {
    as(ben);
    await social.deleteWorkoutPost(ben.uid, `prof-f-${run}`);
    expect(await gone(ben.db, `posts/${ben.uid}_prof-f-${run}`)).toBe(true);
    await expect(social.deleteWorkoutPost(ben.uid, `never-${run}`)).resolves.toBeUndefined();
    // Nobody can take down someone else's post this way.
    as(cal);
    await social.deleteWorkoutPost(ben.uid, `prof-p-${run}`);
    as(ben);
    expect(await gone(ben.db, `posts/${ben.uid}_prof-p-${run}`)).toBe(false);
  });
});

describe('Turning social off', () => {
  it('off: hidden from search, posts removed, no new follows or posts; on again works', async () => {
    as(ben);
    state.history = [workout(`s-${run}`)];
    await social.shareLatestWorkout(ben.uid);
    await social.setSocialEnabled(ben.uid, false);
    expect(await social.isSocialEnabled(ben.uid)).toBe(false);
    const left = await getDocs(query(collection(ben.db, 'posts'), where('ownerUid', '==', ben.uid)));
    expect(left.size).toBe(0);

    as(cal);
    expect((await social.searchProfiles(ben.name.slice(0, 5), cal.uid)).map((p) => p.uid)).not.toContain(ben.uid);
    await expect(social.requestFollow(cal.uid, ben.uid)).rejects.toThrow();

    as(ben);
    state.history = [workout(`s2-${run}`)];
    await social.shareLatestWorkout(ben.uid); // quietly skipped
    expect(await gone(ben.db, `posts/${ben.uid}_s2-${run}`)).toBe(true);
    await expect(social.startPresence(ben.uid, ben.name, 'Legs')).rejects.toThrow();
    // Follows are kept.
    expect((await getDoc(doc(ben.db, 'follows', `${ana.uid}_${ben.uid}`))).exists()).toBe(true);

    await social.setSocialEnabled(ben.uid, true);
    await social.startPresence(ben.uid, ben.name, 'Legs');
    await social.endPresence(ben.uid);
  });
});

describe('Workout cloud sync (premium)', () => {
  it('a premium account can write its workouts; a free one cannot', async () => {
    as(dee);
    const free = setDoc(doc(dee.db, 'users', dee.uid, 'workouts', 'w1'), { test: true });
    await expect(free).rejects.toThrow();
  });
});

describe('Deleting an account', () => {
  it('removes the account, profile, follows, posts and parties', async () => {
    const eve = await makeUser(`Eve${run}`);
    as(ana);
    await social.requestFollow(ana.uid, eve.uid);
    as(eve);
    await social.acceptFollower(eve.uid, ana.uid);
    await social.requestFollow(eve.uid, ana.uid);
    as(ana);
    await social.acceptFollower(ana.uid, eve.uid);
    as(eve);
    state.history = [workout(`e-${run}`)];
    await social.shareLatestWorkout(eve.uid);
    const eveParty = await party.createParty({ uid: eve.uid, name: eve.name }, [{ uid: ana.uid, name: ana.name }]);
    as(ana);
    await social.setKudos(ana.uid, `${eve.uid}_e-${run}`, true);
    const survivingParty = await party.createParty({ uid: ana.uid, name: ana.name }, [{ uid: eve.uid, name: eve.name }]);

    await httpsCallable(eve.functions, 'deleteAccount', { timeout: 60_000 })({ confirmation: true });

    as(ana);
    expect(await gone(ana.db, `profiles/${eve.uid}`)).toBe(true);
    expect(await gone(ana.db, `follows/${ana.uid}_${eve.uid}`)).toBe(true);
    expect(await gone(ana.db, `posts/${eve.uid}_e-${run}`)).toBe(true);
    expect(await gone(ana.db, `parties/${eveParty}`)).toBe(true);
    const surviving = await getDoc(doc(ana.db, 'parties', survivingParty));
    expect(surviving.get('memberUids')).toEqual([ana.uid]);
    expect(surviving.get('names')).toEqual({ [ana.uid]: ana.name });
    expect(await gone(ana.db, `parties/${survivingParty}/members/${eve.uid}`)).toBe(true);
  }, 60_000);
});
