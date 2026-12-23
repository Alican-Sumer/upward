import { beforeEach, describe, expect, it } from 'vitest';

import { advance, bannerFor, EMPTY_QUEUE, enqueue, showsDuringWorkout, type Banner } from '../../src/notifications/foreground';
import {
  dismissBanner,
  getBannerQueue,
  pushBanner,
  requestOpen,
  resetBanners,
  setWorkoutActive,
  subscribeOpen,
} from '../../src/notifications/store';

// pushUrlToPath's behaviour for the links used here.
const toPath = (url: unknown) =>
  typeof url === 'string' && url.startsWith('upward://') ? `/${url.slice('upward://'.length)}` : null;

const banner = (id: string, kind: string): Banner => ({
  id,
  kind,
  title: id,
  body: '',
  avatar: null,
  path: null,
  action: null,
});

describe('banner content', () => {
  it('a person’s alert leads with their initial and its first action', () => {
    const b = bannerFor(
      {
        id: 'n1',
        title: 'Priya',
        body: 'wants to follow you.',
        data: { kind: 'followRequest', followerUid: 'p1', url: 'upward://friends?tab=requests' },
      },
      toPath,
    );
    expect(b?.avatar?.initial).toBe('P');
    expect(b?.action).toEqual({ label: 'Accept', intent: { type: 'acceptFollow', uid: 'p1', path: '/friends?tab=requests' } });
    expect(b?.path).toBe('/friends?tab=requests');
  });

  it('Upward’s own alerts use the U tile', () => {
    const b = bannerFor(
      { id: 'n2', title: 'Week done', body: '3 of 3.', data: { kind: 'weekDone', path: '/profile?focus=week', actionLabel: 'See week' } },
      toPath,
    );
    expect(b?.avatar).toBeNull();
    expect(b?.action).toEqual({ label: 'See week', intent: { type: 'open', path: '/profile?focus=week' } });
  });

  it('party alerts join the party; rest over starts the set', () => {
    const party = bannerFor({ id: 'n3', title: 'Party is live', body: 'Go', data: { kind: 'partyLive', partyId: 'x1' } }, toPath);
    expect(party?.action?.intent).toEqual({ type: 'open', path: '/workout?party=x1' });
    const rest = bannerFor({ id: 'rest-over', title: 'Rest’s over', body: 'Set 3 of 5', data: { kind: 'restOver', path: '/workout' } }, toPath);
    expect(rest?.action).toEqual({ label: 'Start set', intent: { type: 'restStartSet' } });
  });

  it('nothing to show for an empty notification', () => {
    expect(bannerFor({ id: 'n4', title: null, body: null, data: {} }, toPath)).toBeNull();
  });
});

describe('during a workout', () => {
  it('only rest-over and party alerts show', () => {
    expect(showsDuringWorkout('restOver')).toBe(true);
    expect(showsDuringWorkout('partyInvite')).toBe(true);
    expect(showsDuringWorkout('partyLive')).toBe(true);
    for (const kind of ['comment', 'kudos', 'followRequest', 'friendTraining', 'newPr', 'weekDone', 'workoutReminder']) {
      expect(showsDuringWorkout(kind)).toBe(false);
    }
  });

  it('the rest wait, in order, and show after the workout ends', () => {
    let queue = enqueue(enqueue(enqueue(EMPTY_QUEUE, banner('c', 'comment')), banner('k', 'kudos')), banner('r', 'restOver'));
    queue = advance(queue, true);
    expect(queue.current?.id).toBe('r');
    queue = advance({ ...queue, current: null }, true);
    expect(queue.current).toBeNull();
    queue = advance(queue, false);
    expect(queue.current?.id).toBe('c');
    expect(queue.waiting.map((b) => b.id)).toEqual(['k']);
  });

  it('never queues the same notification twice', () => {
    const queue = enqueue(enqueue(EMPTY_QUEUE, banner('a', 'comment')), banner('a', 'comment'));
    expect(queue.waiting).toHaveLength(1);
  });
});

describe('banner store', () => {
  beforeEach(() => resetBanners());

  it('shows one at a time, holds non-workout ones during a workout, and releases them after', () => {
    setWorkoutActive(true);
    pushBanner(banner('c', 'comment'));
    expect(getBannerQueue().current).toBeNull();
    pushBanner(banner('p', 'partyInvite'));
    expect(getBannerQueue().current?.id).toBe('p');
    // A stale dismiss (another banner's) is ignored.
    dismissBanner('c');
    expect(getBannerQueue().current?.id).toBe('p');
    dismissBanner('p');
    expect(getBannerQueue().current).toBeNull();
    setWorkoutActive(false);
    expect(getBannerQueue().current?.id).toBe('c');
  });

  it('keeps an open request until someone can open it', () => {
    requestOpen('/badges');
    const opened: string[] = [];
    const stop = subscribeOpen((path) => opened.push(path));
    requestOpen('/workout');
    stop();
    expect(opened).toEqual(['/badges', '/workout']);
  });
});
