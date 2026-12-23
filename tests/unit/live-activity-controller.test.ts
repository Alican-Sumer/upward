import { describe, expect, it, vi } from 'vitest';

import {
  ActivityController,
  type DismissalPolicy,
  type NativeActivity,
  type NativeActivityFactory,
} from '../../src/liveActivities/controller';
import { restNoticeDecision, type RestNotice } from '../../src/liveActivities/restNotice';

type Props = { n: number };

/** A fake ActivityKit: activities live until ended. */
function fakeKit() {
  let next = 1;
  const live = new Map<string, FakeActivity>();
  const ended: { id: string; policy?: DismissalPolicy; props?: Props }[] = [];
  // Ended but still on the Lock Screen until their dismissal time (like ActivityKit, these are
  // no longer listed by getInstances, but can be ended again to take them down now).
  const onScreen = new Set<string>();
  class FakeActivity implements NativeActivity<Props> {
    updates: { props: Props; stale?: number }[] = [];
    failUpdates = false;
    constructor(public id: string, public props: Props) {}
    getId() {
      return this.id;
    }
    async update(props: Props, staleDate?: Date) {
      if (this.failUpdates || !live.has(this.id)) throw new Error('Activity not found');
      this.props = props;
      this.updates.push({ props, stale: staleDate?.getTime() });
    }
    async end(policy?: DismissalPolicy, props?: Props) {
      if (!live.has(this.id) && !onScreen.has(this.id)) throw new Error('Activity not found');
      live.delete(this.id);
      if (policy === 'immediate' || policy === undefined) onScreen.delete(this.id);
      else onScreen.add(this.id);
      ended.push({ id: this.id, policy, props });
    }
    async getPushToken() {
      return null;
    }
    addPushTokenListener() {
      return { remove() {} };
    }
  }
  const factory: NativeActivityFactory<Props> & { starts: { props: Props; url?: string }[]; failStart: boolean } = {
    starts: [],
    failStart: false,
    start(props, url) {
      if (this.failStart) throw new Error('Live Activities are disabled');
      const activity = new FakeActivity(`act-${next++}`, props);
      live.set(activity.id, activity);
      this.starts.push({ props, url });
      return activity;
    },
    getInstances() {
      return [...live.values()];
    },
  };
  return { factory, live, ended, onScreen, FakeActivity };
}

const quiet = () => {};

describe('ActivityController', () => {
  it('takes down the last workout’s summary as soon as a new one starts', async () => {
    const kit = fakeKit();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, warn: quiet });
    controller.show({ n: 1 });
    await controller.end({ after: new Date(Date.now() + 15 * 60_000) }, { n: 99 });
    const [summary] = [...kit.onScreen];
    expect(summary).toBe('act-1');
    // The next workout: only its own card is left on the Lock Screen.
    controller.reset();
    controller.show({ n: 2 });
    await controller.flush();
    expect(kit.onScreen.size).toBe(0);
    expect(kit.ended.at(-1)).toEqual({ id: 'act-1', policy: 'immediate', props: undefined });
    expect([...kit.live.keys()]).toEqual(['act-2']);
  });

  it('starts once, then updates in place, skipping unchanged props', async () => {
    const kit = fakeKit();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, url: 'upward://workout', warn: quiet });
    expect(controller.show({ n: 1 })).toBe(true);
    expect(controller.show({ n: 1 })).toBe(true);
    expect(controller.show({ n: 2 }, new Date(5000))).toBe(true);
    await controller.flush();
    expect(kit.factory.starts).toEqual([{ props: { n: 1 }, url: 'upward://workout' }]);
    const [activity] = kit.live.values();
    expect(activity.updates).toEqual([{ props: { n: 2 }, stale: 5000 }]);
    expect(controller.owns(activity.getId())).toBe(true);
    expect(controller.owns('someone-else')).toBe(false);
  });

  it('recovers after a relaunch without duplicates: strays are ended before a new start', async () => {
    const kit = fakeKit();
    const old = kit.factory.start({ n: 0 }); // left over from a killed session
    kit.factory.starts.length = 0;
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, warn: quiet });
    controller.show({ n: 1 });
    await controller.flush();
    expect(kit.ended.map((e) => e.id)).toEqual([old.getId()]);
    expect(kit.live.size).toBe(1);
  });

  it('reconcile ends orphans from a previous launch, but never the current activity', async () => {
    const kit = fakeKit();
    const orphan = kit.factory.start({ n: 0 });
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, warn: quiet });
    await controller.reconcile();
    expect(kit.ended).toEqual([{ id: orphan.getId(), policy: 'immediate', props: undefined }]);
    controller.show({ n: 1 });
    await controller.reconcile();
    expect(kit.live.size).toBe(1);
    expect(controller.showing).toBe(true);
  });

  it('ends with the final summary and a 15-minute dismissal', async () => {
    const kit = fakeKit();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, now: () => 1000, warn: quiet });
    controller.show({ n: 1 });
    const after = { after: new Date(1000 + 15 * 60_000) };
    await controller.end(after, { n: 99 });
    expect(kit.ended).toEqual([expect.objectContaining({ policy: after, props: { n: 99 } })]);
    expect(controller.showing).toBe(false);
    // Ending twice is harmless.
    await controller.end('immediate');
    expect(kit.ended).toHaveLength(1);
  });

  it('missing native module (Expo Go, Android, web, old build): every call is a no-op', async () => {
    for (const loadFactory of [() => null, () => { throw new Error('Cannot find native module ExpoWidgets'); }]) {
      const controller = new ActivityController<Props>({ name: 'T', loadFactory, warn: quiet });
      expect(controller.supported).toBe(false);
      expect(controller.show({ n: 1 })).toBe(false);
      expect(controller.showing).toBe(false);
      await expect(controller.end('immediate')).resolves.toBeUndefined();
      await expect(controller.reconcile()).resolves.toBeUndefined();
      expect(controller.owns('x')).toBe(false);
    }
  });

  it('Live Activities turned off: not showing, retried after a while, never throws', () => {
    const kit = fakeKit();
    kit.factory.failStart = true;
    let now = 0;
    const warn = vi.fn();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, now: () => now, retryMs: 60_000, warn });
    expect(controller.show({ n: 1 })).toBe(false);
    expect(warn).toHaveBeenCalled();
    kit.factory.failStart = false;
    now = 30_000;
    expect(controller.show({ n: 1 })).toBe(false); // still backing off
    now = 61_000;
    expect(controller.show({ n: 1 })).toBe(true);
  });

  it('a swiped-away activity is not brought back this workout, until reset', async () => {
    const kit = fakeKit();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, warn: quiet });
    controller.show({ n: 1 });
    const [activity] = kit.live.values();
    kit.live.delete(activity.getId()); // the user dismissed it
    controller.show({ n: 2 });
    await controller.flush();
    expect(controller.showing).toBe(false);
    expect(controller.show({ n: 3 })).toBe(false);
    controller.reset();
    expect(controller.show({ n: 4 })).toBe(true);
    expect(kit.factory.starts).toHaveLength(2);
  });

  it('runs native calls in order, so an end never overtakes an update', async () => {
    const kit = fakeKit();
    const controller = new ActivityController<Props>({ name: 'T', loadFactory: () => kit.factory, warn: quiet });
    controller.show({ n: 1 });
    const [activity] = kit.live.values();
    controller.show({ n: 2 });
    await controller.end('immediate', { n: 3 });
    expect(activity.updates.map((u) => u.props.n)).toEqual([2]);
    expect(kit.ended[0].props).toEqual({ n: 3 });
  });
});

describe('rest-over notification only when no Live Activity shows', () => {
  const notice: RestNotice = { endsAt: 10_000, exercise: 'Bench press', setNumber: 3, setCount: 5, nextTarget: '80 kg × 8' };

  it('schedules once while resting without an activity', () => {
    expect(restNoticeDecision(notice, false, null, 0)).toEqual({ type: 'schedule', notice });
    expect(restNoticeDecision(notice, false, 10_000, 1000)).toEqual({ type: 'none' });
  });

  it('never schedules while the activity shows, and cancels one it took over from', () => {
    expect(restNoticeDecision(notice, true, null, 0)).toEqual({ type: 'none' });
    expect(restNoticeDecision(notice, true, 10_000, 0)).toEqual({ type: 'cancel' });
  });

  it('reschedules when the rest is extended (+15 s / +30 s)', () => {
    expect(restNoticeDecision({ ...notice, endsAt: 40_000 }, false, 10_000, 5000)).toEqual({
      type: 'schedule',
      notice: { ...notice, endsAt: 40_000 },
    });
  });

  it('cancels when rest is skipped, a set is done with no rest, or the workout ends', () => {
    expect(restNoticeDecision(null, false, 10_000, 5000)).toEqual({ type: 'cancel' });
  });

  it('leaves a rest that ran out alone (the notification has fired)', () => {
    expect(restNoticeDecision(notice, false, 10_000, 10_000)).toEqual({ type: 'forget' });
    expect(restNoticeDecision(notice, false, null, 10_000)).toEqual({ type: 'none' });
  });
});
