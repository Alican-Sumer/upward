/**
 * The push notification contract shared by the app (src/backend/push.ts) and the server
 * (functions/src/notifications.ts), and the server's pure helpers.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Linking: { openSettings: vi.fn() }, Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('../../src/backend/firebase', () => ({ getFirebaseServices: () => ({ db: {}, functions: {} }) }));

const client = await import('../../src/backend/push');
const server = await import('../../functions/src/notifications');

describe('client contract', () => {
  it('has every switch with the agreed defaults', () => {
    expect(client.DEFAULT_PUSH_PREFS).toEqual({
      enabled: true,
      followRequests: true,
      newFollowers: true,
      comments: true,
      kudos: true,
      partyInvites: true,
      friendTraining: false,
      restTimer: true,
      achievements: true,
      weeklyGoal: true,
      weeklyRecap: false,
      coaching: true,
    });
    expect([...client.PUSH_TYPES].sort()).toEqual(
      Object.keys(client.DEFAULT_PUSH_PREFS).filter((k) => k !== 'enabled').sort(),
    );
    for (const key of Object.keys(client.DEFAULT_PUSH_PREFS)) {
      expect(client.PUSH_LABELS[key as keyof typeof client.PUSH_LABELS].label).toBeTruthy();
    }
  });

  it('reads stored prefs over the defaults, ignoring junk', () => {
    expect(client.readPrefs(undefined)).toEqual(client.DEFAULT_PUSH_PREFS);
    expect(client.readPrefs({ kudos: false, friendTraining: true, weeklyRecap: 'yes', marketing: true })).toEqual({
      ...client.DEFAULT_PUSH_PREFS,
      kudos: false,
      friendTraining: true,
    });
  });

  it('server defaults and social types match the client', () => {
    for (const [type, value] of Object.entries(server.SERVER_PREF_DEFAULTS)) {
      expect(client.DEFAULT_PUSH_PREFS[type as keyof typeof client.DEFAULT_PUSH_PREFS]).toBe(value);
    }
    expect([...client.SERVER_PUSH_TYPES].sort()).toEqual(Object.keys(server.SERVER_PREF_DEFAULTS).sort());
    expect([...client.SOCIAL_PUSH_TYPES].sort()).toEqual([...server.SOCIAL_TYPES].sort());
  });

  it('category ids and actions are the agreed ones, on both sides', () => {
    expect(client.PUSH_CATEGORIES).toEqual({
      follow_request: ['accept', 'decline'],
      request_accepted: ['view_profile'],
      comment: ['reply', 'kudos_comment'],
      party_invite: ['join', 'not_now'],
      party_live: ['join'],
      friend_training: ['join', 'mute_today'],
      new_follower: ['follow_back'],
    });
    expect(Object.values(server.CATEGORY).sort()).toEqual(Object.keys(client.PUSH_CATEGORIES).sort());
  });

  it('maps every url the server sends to an in-app path', () => {
    const sent = [
      server.URLS.friends,
      server.URLS.user('u1'),
      server.URLS.post('p1'),
      server.URLS.comment('p1', 'c1'),
      server.URLS.postKudos('p1'),
      server.URLS.party('party1'),
      server.URLS.followers('u1'),
      server.URLS.profileLevel,
    ];
    expect(sent.map(client.pushUrlToPath)).toEqual([
      '/friends',
      '/user/u1',
      '/post/p1',
      '/post/p1?comment=c1',
      '/post/p1?focus=kudos',
      '/workout?party=party1',
      '/follows/u1?tab=followers',
      '/profile?focus=level',
    ]);
    expect(client.PUSH_URLS.profileLevel).toBe(server.URLS.profileLevel);
    expect(client.PUSH_URLS.comment('p1', 'c1')).toBe(server.URLS.comment('p1', 'c1'));
  });

  it('refuses anything else', () => {
    for (const url of [
      'https://evil.test',
      'upward://settings',
      'upward://profile?focus=evil',
      'upward://post/p1?comment=a/b',
      'upward://post/p1/../x',
      'upward://follows/u1?tab=blocked',
      42,
      null,
    ]) {
      expect(client.pushUrlToPath(url)).toBeNull();
    }
    expect(client.pushUrlToPath('upward://profile')).toBe('/profile');
    expect(client.pushUrlToPath('upward://badges?badge=full-week')).toBe('/badges?badge=full-week');
  });
});

describe('server helpers', () => {
  it('prefAllows: master switch, per type, defaults, legacy partyUpdates', () => {
    expect(server.prefAllows(undefined, 'comments')).toBe(true);
    expect(server.prefAllows(undefined, 'friendTraining')).toBe(false);
    expect(server.prefAllows({ friendTraining: true }, 'friendTraining')).toBe(true);
    expect(server.prefAllows({ enabled: false, comments: true }, 'comments')).toBe(false);
    expect(server.prefAllows({ kudos: false }, 'kudos')).toBe(false);
    expect(server.prefAllows({ kudos: false }, 'comments')).toBe(true);
    expect(server.prefAllows({ partyUpdates: false }, 'partyInvites', 'partyInvite')).toBe(true);
    expect(server.prefAllows({ partyUpdates: false }, 'partyInvites', 'partyLive')).toBe(false);
    expect(server.prefAllows({ partyInvites: false }, 'partyInvites', 'partyLive')).toBe(false);
    expect(server.prefAllows({ comments: 'no' }, 'comments')).toBe(true);
  });

  it('isTraining: active and fresh only', () => {
    const now = 10 * 3_600_000;
    expect(server.isTraining(undefined, now)).toBe(false);
    expect(server.isTraining({ active: true, updatedAt: now - 60_000 }, now)).toBe(true);
    expect(server.isTraining({ active: false, updatedAt: now - 60_000 }, now)).toBe(false);
    expect(server.isTraining({ active: true, updatedAt: now - server.PRESENCE_MAX_AGE_MS }, now)).toBe(false);
    expect(server.isTraining({ active: true }, now)).toBe(false);
    expect(server.isTraining({ active: true, updatedAt: { toMillis: () => now - 1000 } }, now)).toBe(true);
  });

  it('isMuted', () => {
    expect(server.isMuted({ a: 200 }, 'a', 100)).toBe(true);
    expect(server.isMuted({ a: 100 }, 'a', 100)).toBe(false);
    expect(server.isMuted({ a: 200 }, 'b', 100)).toBe(false);
    expect(server.isMuted(undefined, 'a', 100)).toBe(false);
    expect(server.isMuted({ a: '200' }, 'a', 100)).toBe(false);
  });

  it('andOthers and fold windows', () => {
    expect(server.andOthers('Maya', 1)).toBe('Maya');
    expect(server.andOthers('Maya', 2)).toBe('Maya and 1 other');
    expect(server.andOthers('Maya', 4)).toBe('Maya and 3 others');
    expect(server.windowOpen(1000, 1000 + server.FOLD_WINDOW_MS - 1)).toBe(true);
    expect(server.windowOpen(1000, 1000 + server.FOLD_WINDOW_MS)).toBe(false);
    expect(server.windowOpen(undefined, 1000)).toBe(false);
    expect(server.windowOpen(2000, 1000)).toBe(false);
  });

  it('local days and the end of today', () => {
    const at = Date.UTC(2026, 11, 22, 3, 30); // 22:30 on the 21st in New York
    expect(server.localDayKey(at, 'America/New_York')).toBe('2026-12-21');
    expect(server.localDayKey(at, 'UTC')).toBe('2026-12-22');
    expect(server.localDayKey(at, 'Not/AZone')).toBe('2026-12-22');
    expect(server.endOfLocalDay(at, 'America/New_York')).toBe(Date.UTC(2026, 11, 22, 5, 0));
    expect(server.endOfLocalDay(at, 'UTC')).toBe(Date.UTC(2026, 11, 23));
    expect(server.endOfLocalDay(at, undefined)).toBe(Date.UTC(2026, 11, 23));
  });

  it('level up copy and detection', () => {
    expect(server.levelUpTo(11, 12)).toBe(12);
    expect(server.levelUpTo(12, 12)).toBeNull();
    expect(server.levelUpTo(12, 11)).toBeNull();
    expect(server.levelUpCopy(12, 39)).toEqual({
      title: 'Level 12',
      body: 'That workout pushed you up a level. 39 weeks of training in.',
    });
    expect(server.levelUpCopy(2, 0).body).toBe('That workout pushed you up a level.');
    expect(server.levelUpCopy(2, null).body).toBe('That workout pushed you up a level.');
  });

  it('friends in common copy', () => {
    expect(server.commonCopy(0)).toBe('');
    expect(server.commonCopy(1)).toBe(' You have 1 friend in common.');
    expect(server.commonCopy(2)).toBe(' You have 2 friends in common.');
  });

  it('expoMessage carries the Expo fields per level', () => {
    const passive = server.expoMessage('ExponentPushToken[x]', {
      type: 'kudos', kind: 'kudos', title: 'Maya', body: 'gave you kudos.', url: 'upward://post/p',
      level: 'passive', threadId: 'kudos-p', collapseId: 'kudos-p', ids: { postId: 'p', count: 1 },
    });
    expect(passive).toEqual({
      to: 'ExponentPushToken[x]', title: 'Maya', body: 'gave you kudos.',
      data: { url: 'upward://post/p', type: 'kudos', kind: 'kudos', postId: 'p', count: 1 },
      interruptionLevel: 'passive', threadId: 'kudos-p', collapseId: 'kudos-p', tag: 'kudos-p',
    });
    const live = server.expoMessage('ExponentPushToken[x]', {
      type: 'partyInvites', kind: 'partyLive', title: 'Party is live', body: 'b', url: 'upward://workout?party=q',
      level: 'time-sensitive', categoryId: 'party_live', ids: { partyId: 'q' },
    });
    expect(live).toMatchObject({ sound: 'default', priority: 'high', interruptionLevel: 'time-sensitive', categoryId: 'party_live' });
    expect(live).not.toHaveProperty('collapseId');
  });

  it('clip and token shape', () => {
    expect(server.clip('  a   b  ', 10)).toBe('a b');
    expect(server.clip('abcdefghij', 5)).toBe('abcd…');
    expect(server.isPushToken('ExponentPushToken[abc]')).toBe(true);
    expect(server.isPushToken('ExpoPushToken[abc]')).toBe(true);
    expect(server.isPushToken('nope')).toBe(false);
  });
});
