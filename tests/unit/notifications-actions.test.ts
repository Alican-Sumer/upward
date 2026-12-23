import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Linking: { openSettings: vi.fn() }, Platform: { OS: 'ios' }, AppState: { currentState: 'active' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('../../src/backend/firebase', () => ({ getFirebaseServices: () => ({ db: {}, functions: {}, auth: {} }) }));
const scheduled: unknown[] = [];
const cancelled: string[][] = [];
vi.mock('../../src/notifications/local', () => ({
  scheduleNote: vi.fn(async (note: unknown) => {
    scheduled.push(note);
  }),
  cancelIds: vi.fn(async (ids: string[]) => {
    cancelled.push(ids);
  }),
  dismissPresented: vi.fn(async () => {}),
}));

const { PUSH_CATEGORIES, pushUrlToPath } = await import('../../src/backend/push');
const { ACTION_SPECS, DEFAULT_ACTION, replyPlaceholder, resolveResponse } = await import('../../src/notifications/actions');
const { LOCAL_ACTIONS, LOCAL_CATEGORIES, localPathOf } = await import('../../src/notifications/ids');
const { addRestOverActionListener, cancelRestOver, handleAddRest, scheduleRestOver } = await import(
  '../../src/notifications/restOver'
);
const { extendRest, restInputFromData, restOverNote } = await import('../../src/notifications/restOverPlan');
const { setNotificationGate } = await import('../../src/notifications/prefsGate');

const respond = (actionIdentifier: string, data: Record<string, unknown>, userText?: string) =>
  resolveResponse({ actionIdentifier, data, userText }, pushUrlToPath);

describe('categories', () => {
  it('covers every action in the push contract with a title, and nothing more', () => {
    for (const [category, actions] of Object.entries(PUSH_CATEGORIES)) {
      const specs = ACTION_SPECS[category as keyof typeof ACTION_SPECS];
      expect(specs, category).toBeTruthy();
      expect(Object.keys(specs).sort()).toEqual([...actions].sort());
      for (const spec of Object.values(specs)) expect(spec.title).toBeTruthy();
    }
  });

  it('uses no hyphens or colons in category ids (expo-notifications warns against them)', () => {
    for (const id of Object.keys(ACTION_SPECS)) expect(id).not.toMatch(/[-:]/);
  });

  it('has the local workout reminder and rest-over categories', () => {
    expect(Object.keys(ACTION_SPECS[LOCAL_CATEGORIES.workoutReminder])).toEqual(['start', 'snooze']);
    expect(Object.keys(ACTION_SPECS[LOCAL_CATEGORIES.restOver])).toEqual(['start_set', 'add_30']);
    expect(ACTION_SPECS.comment.reply.input).toBeTruthy();
    expect(replyPlaceholder('Diego')).toBe('Reply to Diego…');
    expect(replyPlaceholder('')).toBe('Reply…');
  });
});

describe('responses', () => {
  it('a tap opens the url (remote) or path (local), and nothing unknown', () => {
    expect(respond(DEFAULT_ACTION, { url: 'upward://post/p1?comment=c1' })).toEqual({ type: 'open', path: '/post/p1?comment=c1' });
    expect(respond(DEFAULT_ACTION, { path: '/profile?focus=week' })).toEqual({ type: 'open', path: '/profile?focus=week' });
    expect(respond(DEFAULT_ACTION, { url: 'https://evil.example' })).toEqual({ type: 'none' });
    expect(localPathOf('/settings')).toBeNull();
  });

  it('follow requests: accept and decline the follower', () => {
    const data = { kind: 'followRequest', followerUid: 'u1', url: 'upward://friends?tab=requests' };
    expect(respond('accept', data)).toEqual({ type: 'acceptFollow', uid: 'u1', path: '/friends?tab=requests' });
    expect(respond('decline', data)).toEqual({ type: 'declineFollow', uid: 'u1' });
  });

  it('request accepted and new follower', () => {
    expect(respond('view_profile', { uid: 'u2' })).toEqual({ type: 'open', path: '/user/u2' });
    expect(respond('follow_back', { uid: 'u3', followerUid: 'u3' })).toEqual({ type: 'followBack', uid: 'u3', path: '/user/u3' });
  });

  it('comments: an inline reply posts, an empty one opens the post; kudos opens the comment', () => {
    const data = { kind: 'comment', postId: 'p1', commentId: 'c1', url: 'upward://post/p1?comment=c1' };
    expect(respond('reply', data, '  Thanks!  ')).toEqual({ type: 'reply', postId: 'p1', text: 'Thanks!', path: '/post/p1?comment=c1' });
    expect(respond('reply', data, '')).toEqual({ type: 'open', path: '/post/p1?comment=c1' });
    expect(respond('kudos_comment', data)).toEqual({ type: 'open', path: '/post/p1?comment=c1' });
  });

  it('parties and friends training', () => {
    expect(respond('join', { partyId: 'party 1' })).toEqual({ type: 'open', path: '/workout?party=party%201' });
    expect(respond('not_now', { partyId: 'x' })).toEqual({ type: 'none' });
    expect(respond('join', { friendUid: 'f1' })).toEqual({ type: 'open', path: '/user/f1' });
    expect(respond('mute_today', { friendUid: 'f1' })).toEqual({ type: 'muteFriend', uid: 'f1' });
  });

  it('workout reminder: start opens today’s workout; snooze once', () => {
    expect(respond(LOCAL_ACTIONS.start, { path: '/workout' })).toEqual({ type: 'open', path: '/workout' });
    expect(respond(LOCAL_ACTIONS.snooze, {})).toEqual({ type: 'snooze' });
    expect(respond(LOCAL_ACTIONS.snooze, { snoozed: 1 })).toEqual({ type: 'open', path: '/workout' });
  });

  it('rest over: start set and +30 s', () => {
    expect(respond(LOCAL_ACTIONS.startSet, {})).toEqual({ type: 'restStartSet' });
    expect(respond(LOCAL_ACTIONS.add30, {})).toEqual({ type: 'restAdd30' });
  });
});

describe('rest over', () => {
  const input = { endsAt: Date.now() + 90_000, exercise: 'Bench press', setNumber: 3, setCount: 5, nextTarget: '80 kg × 8' };

  beforeEach(() => {
    scheduled.length = 0;
    cancelled.length = 0;
  });

  it('reads like the board and is Time Sensitive', () => {
    expect(restOverNote(input)).toMatchObject({
      id: 'rest-over',
      title: 'Rest’s over',
      body: 'Set 3 of 5 is ready. Bench press, 80 kg × 8.',
      fireAt: input.endsAt,
      level: 'timeSensitive',
      categoryId: 'rest_over',
      threadId: 'upward.rest',
    });
  });

  it('leaves out the set count for freestyle workouts', () => {
    expect(restOverNote({ ...input, setCount: 0, nextTarget: undefined }).body).toBe('Set 3 is ready. Bench press.');
  });

  it('+30 s counts from now once rest is over, from the end before that', () => {
    expect(extendRest(1_000, 5_000)).toBe(35_000);
    expect(extendRest(10_000, 5_000)).toBe(40_000);
  });

  it('respects the Rest timer switch and the master switch', async () => {
    setNotificationGate({ granted: true, prefs: { enabled: true, restTimer: false } });
    await scheduleRestOver(input);
    setNotificationGate({ granted: true, prefs: { enabled: false, restTimer: true } });
    await scheduleRestOver(input);
    setNotificationGate({ granted: false, prefs: { enabled: true, restTimer: true } });
    await scheduleRestOver(input);
    expect(scheduled).toHaveLength(0);
    setNotificationGate({ granted: true, prefs: { enabled: true, restTimer: true } });
    await scheduleRestOver(input);
    expect(scheduled).toHaveLength(1);
    // A rest that's already over isn't scheduled.
    await scheduleRestOver({ ...input, endsAt: Date.now() - 1 });
    expect(scheduled).toHaveLength(1);
  });

  it('cancels by its id', async () => {
    await cancelRestOver();
    expect(cancelled).toEqual([['rest-over']]);
  });

  it('+30 s from the notification reschedules and tells the workout screen', async () => {
    setNotificationGate({ granted: true, prefs: { enabled: true, restTimer: true } });
    const events: unknown[] = [];
    const stop = addRestOverActionListener((event) => events.push(event));
    const data = restOverNote({ ...input, endsAt: Date.now() - 5_000 }).extra!;
    expect(restInputFromData(data)).toMatchObject({ exercise: 'Bench press', setNumber: 3, setCount: 5 });
    const before = Date.now();
    await handleAddRest(data);
    stop();
    expect(scheduled).toHaveLength(1);
    const next = scheduled[0] as { fireAt: number };
    expect(next.fireAt).toBeGreaterThanOrEqual(before + 30_000);
    expect(events).toEqual([{ action: 'add-30', endsAt: next.fireAt }]);
  });
});

describe('reminder Start', () => {
  it('starts the routine the reminder names, or opens the Workout tab', () => {
    expect(respond(LOCAL_ACTIONS.start, { path: '/workout', routineId: 'leg-day' })).toEqual({
      type: 'open',
      path: '/workout?start=leg-day',
    });
    expect(respond(LOCAL_ACTIONS.start, { path: '/workout' })).toEqual({ type: 'open', path: '/workout' });
    expect(localPathOf('/workout?start=leg-day')).toBe('/workout?start=leg-day');
    expect(localPathOf('/workout?start=a/b')).toBeNull();
  });
});
