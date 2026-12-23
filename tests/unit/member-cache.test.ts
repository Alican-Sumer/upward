import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDoc } from 'firebase/firestore';

import {
  clearMembers,
  getMember,
  markMemberFailed,
  memberGeneration,
  primeMember,
  primeMemberDoc,
  subscribeMember,
} from '../../src/backend/memberCache';
import type { PublicProfile } from '../../src/backend/social';

// For the Firestore wiring in src/backend/profile.ts: one fake listener per onSnapshot call.
type SnapshotHandler = (snapshot: { exists: () => boolean; data: () => Record<string, unknown> | undefined }) => void;
const snapshots: { path: string; next: SnapshotHandler; error: (error: Error) => void; stopped: boolean }[] = [];
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: vi.fn(),
  onSnapshot: (ref: { path: string }, next: SnapshotHandler, error: (error: Error) => void) => {
    const entry = { path: ref.path, next, error, stopped: false };
    snapshots.push(entry);
    return () => {
      entry.stopped = true;
    };
  },
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/backend/firebase', () => ({ getFirebaseServices: () => ({ db: {}, functions: {} }) }));
vi.mock('../../src/workoutHistory', () => ({
  loadPreference: async () => null,
  savePreference: async () => {},
  loadWorkoutHistory: async () => [],
}));

const { clearMemberPhotos, loadMemberPhoto, primeMemberSnapshot, watchMember } = await import(
  '../../src/backend/profile'
);

function docSnapshot(data: Record<string, unknown> | undefined) {
  return { exists: () => data !== undefined, data: () => data };
}

function profile(uid: string, overrides: Partial<PublicProfile> = {}): PublicProfile {
  return {
    uid,
    displayName: 'Jonyy',
    socialEnabled: true,
    followerCount: 3,
    followingCount: 5,
    hasCounts: true,
    joinedAt: new Date('2025-01-02T00:00:00Z'),
    xp: 1200,
    hasXp: true,
    ...overrides,
  };
}

beforeEach(() => {
  clearMemberPhotos();
  snapshots.length = 0;
  vi.useRealTimers();
});

describe('member cache', () => {
  it('primes a whole profile doc with its counts, level, handle and photo', () => {
    primeMemberDoc('a', profile('a'), { handle: 'Jonyy', photo: 'data:image/png;base64,xx' });
    expect(getMember('a')).toMatchObject({
      uid: 'a',
      complete: true,
      missing: false,
      displayName: 'Jonyy',
      followerCount: 3,
      followingCount: 5,
      xp: 1200,
      handle: 'jonyy',
      photo: 'data:image/png;base64,xx',
    });
  });

  it('keeps fields a partial prime leaves out', () => {
    primeMemberDoc('a', profile('a'), { handle: 'jonyy' });
    primeMember('a', { photo: 'data:image/png;base64,yy' });
    expect(getMember('a')).toMatchObject({ complete: true, followerCount: 3, handle: 'jonyy', photo: 'data:image/png;base64,yy' });
  });

  it('fill only sets fields not known yet', () => {
    primeMember('a', { displayName: 'Old name', handle: 'old' }, { fill: true });
    expect(getMember('a')).toMatchObject({ displayName: 'Old name', complete: false });
    primeMemberDoc('a', profile('a', { displayName: 'New name' }), { handle: 'new' });
    primeMember('a', { displayName: 'Old name', handle: 'old' }, { fill: true });
    expect(getMember('a')).toMatchObject({ displayName: 'New name', handle: 'new' });
  });

  it('a later doc replaces the counts, e.g. after a follow', () => {
    primeMemberDoc('a', profile('a'), {});
    primeMemberDoc('a', profile('a', { followerCount: 4 }), {});
    expect(getMember('a')?.followerCount).toBe(4);
  });

  it('marks a missing profile and a failed read', () => {
    primeMemberDoc('gone', null);
    expect(getMember('gone')).toMatchObject({ complete: true, missing: true });
    primeMember('b', { displayName: 'B' });
    markMemberFailed('b');
    expect(getMember('b')).toMatchObject({ displayName: 'B', failed: true, complete: false });
  });

  it('notifies only that member’s subscribers, and only on a real change', () => {
    const a = vi.fn();
    const b = vi.fn();
    const stopA = subscribeMember('a', a);
    subscribeMember('b', b);
    primeMemberDoc('a', profile('a'), {});
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    // Same data again (a fresh Date with the same time included): no new render.
    primeMemberDoc('a', profile('a', { joinedAt: new Date('2025-01-02T00:00:00Z') }), {});
    expect(a).toHaveBeenCalledTimes(1);
    const before = getMember('a');
    primeMember('a', { followerCount: 9 });
    expect(a).toHaveBeenCalledTimes(2);
    // A new object per change, as useSyncExternalStore needs.
    expect(getMember('a')).not.toBe(before);
    stopA();
    primeMember('a', { followerCount: 10 });
    expect(a).toHaveBeenCalledTimes(2);
  });

  it('drops a prime from before a clear (a read in flight at sign out)', () => {
    const since = memberGeneration();
    clearMembers();
    primeMemberDoc('a', profile('a'), {}, { since });
    primeMember('a', { displayName: 'A' }, { since });
    expect(getMember('a')).toBeUndefined();
    primeMemberDoc('a', profile('a'), {}, { since: memberGeneration() });
    expect(getMember('a')?.complete).toBe(true);
  });

  it('clearing forgets everyone and tells their subscribers', () => {
    const a = vi.fn();
    subscribeMember('a', a);
    primeMember('a', { displayName: 'A' });
    clearMembers();
    expect(getMember('a')).toBeUndefined();
    expect(a).toHaveBeenCalledTimes(2);
  });
});

describe('live member profiles', () => {
  it('parses a snapshot into the cache', () => {
    primeMemberSnapshot('a', { displayName: 'Jonyy', followerCount: 1, followingCount: 2, xp: 40, handle: 'Jo' });
    expect(getMember('a')).toMatchObject({
      complete: true,
      hasCounts: true,
      followerCount: 1,
      followingCount: 2,
      hasXp: true,
      xp: 40,
      handle: 'jo',
      photo: null,
    });
  });

  it('shares one listener between hooks and closes it with the last one', () => {
    const first = watchMember('a');
    const second = watchMember('a');
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].path).toBe('profiles/a');

    const seen = vi.fn();
    subscribeMember('a', seen);
    snapshots[0].next({ exists: () => true, data: () => ({ displayName: 'A', followerCount: 1, followingCount: 0, xp: 5 }) });
    expect(getMember('a')?.followerCount).toBe(1);
    // Someone follows them: the count goes up through the same listener.
    snapshots[0].next({ exists: () => true, data: () => ({ displayName: 'A', followerCount: 2, followingCount: 0, xp: 5 }) });
    expect(getMember('a')?.followerCount).toBe(2);
    expect(seen).toHaveBeenCalledTimes(2);

    first();
    first(); // releasing twice doesn't count twice
    expect(snapshots[0].stopped).toBe(false);
    second();
    expect(snapshots[0].stopped).toBe(true);
    watchMember('a')();
    expect(snapshots).toHaveLength(2);
  });

  it('a listener error keeps what was cached and marks it failed', () => {
    primeMember('a', { displayName: 'A' });
    const release = watchMember('a');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    snapshots[0].error(new Error('permission-denied'));
    warn.mockRestore();
    expect(getMember('a')).toMatchObject({ displayName: 'A', failed: true });
    release();
  });

  it('a late one-off read after a live snapshot doesn’t put back older counts', () => {
    const release = watchMember('a');
    snapshots[0].next(docSnapshot({ displayName: 'A', followerCount: 5, followingCount: 0, xp: 50 }));
    // A search or avatar read sent before the follow lands now, with the old count.
    primeMemberSnapshot('a', { displayName: 'A', followerCount: 4, followingCount: 0, xp: 40 });
    primeMemberDoc('a', profile('a', { followerCount: 4, xp: 40 }), {});
    expect(getMember('a')).toMatchObject({ followerCount: 5, xp: 50 });
    // Once nothing keeps it live, one-off reads update it again.
    release();
    primeMemberSnapshot('a', { displayName: 'A', followerCount: 6, followingCount: 0, xp: 60 });
    expect(getMember('a')?.followerCount).toBe(6);
  });

  it('a one-off read before the first live snapshot still fills the entry', () => {
    const release = watchMember('a');
    primeMemberSnapshot('a', { displayName: 'A', followerCount: 1, followingCount: 0, xp: 1 });
    expect(getMember('a')?.followerCount).toBe(1);
    release();
  });

  it('opens an errored listener again after a short wait while still held, and not once released', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const release = watchMember('a');
    snapshots[0].next(docSnapshot({ displayName: 'A', followerCount: 1, followingCount: 0, xp: 1 }));
    snapshots[0].error(new Error('unavailable'));
    // The errored listener no longer guards the entry against one-off reads.
    primeMemberSnapshot('a', { displayName: 'A', followerCount: 2, followingCount: 0, xp: 1 });
    expect(getMember('a')?.followerCount).toBe(2);
    expect(snapshots).toHaveLength(1);
    vi.advanceTimersByTime(2_000);
    expect(snapshots).toHaveLength(2);
    // A second holder shares the reopened listener.
    const second = watchMember('a');
    expect(snapshots).toHaveLength(2);
    snapshots[1].next(docSnapshot({ displayName: 'A', followerCount: 3, followingCount: 0, xp: 1 }));
    expect(getMember('a')).toMatchObject({ followerCount: 3, failed: false });

    // Errors again, then everyone lets go before the retry: nothing reopens.
    snapshots[1].error(new Error('unavailable'));
    release();
    second();
    vi.advanceTimersByTime(60_000);
    expect(snapshots).toHaveLength(2);
    warn.mockRestore();
  });

  it('backs off between retries, up to a cap', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const release = watchMember('a');
    snapshots[0].error(new Error('unavailable'));
    vi.advanceTimersByTime(2_000);
    expect(snapshots).toHaveLength(2);
    snapshots[1].error(new Error('unavailable'));
    vi.advanceTimersByTime(3_999);
    expect(snapshots).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(snapshots).toHaveLength(3);
    release();
    warn.mockRestore();
  });

  it('a photo read in flight at sign out is dropped', async () => {
    let resolve: (value: unknown) => void = () => {};
    vi.mocked(getDoc).mockReturnValueOnce(new Promise((done) => (resolve = done)) as never);
    const pending = loadMemberPhoto('a');
    clearMemberPhotos();
    resolve(docSnapshot({ displayName: 'A', photo: 'data:image/png;base64,zz' }));
    await pending;
    expect(getMember('a')).toBeUndefined();
  });
});
