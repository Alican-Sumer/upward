// The app must load and run without the ExpoWidgets native module (Expo Go, Android, web, and
// iOS builds made before expo-widgets was added): every Live Activity call is a quiet no-op.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.doUnmock('react-native');
  vi.doUnmock('expo-widgets');
});

async function load(os: string) {
  vi.doMock('react-native', () => ({ Platform: { OS: os } }));
  vi.doMock('expo-widgets', () => {
    throw new Error("Cannot find native module 'ExpoWidgets'");
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return import('../../src/liveActivities/native');
}

describe('native loader without expo-widgets', () => {
  it.each(['android', 'web', 'ios'])('%s: no factories, no-op listeners, no images', async (os) => {
    const native = await load(os);
    expect(native.loadWorkoutFactory()).toBeNull();
    expect(native.loadPartyFactory()).toBeNull();
    const sub = native.addActivityInteractionListener(() => {});
    expect(() => sub.remove()).not.toThrow();
    expect(native.widgetsImageDirectory()).toBe('');
  });

  it('controllers wired to it never show and never throw', async () => {
    await load('ios');
    const { ActivityController } = await import('../../src/liveActivities/controller');
    const { loadWorkoutFactory } = await import('../../src/liveActivities/native');
    const controller = new ActivityController({ name: 'WorkoutActivity', loadFactory: loadWorkoutFactory, warn: () => {} });
    expect(controller.show({ v: 1 } as never)).toBe(false);
    await expect(controller.end('immediate')).resolves.toBeUndefined();
    await expect(controller.reconcile()).resolves.toBeUndefined();
  });
});
