import { describe, expect, it } from 'vitest';

import {
  adjustRest,
  extendRestTo,
  defaultRestSeconds,
  formatRest,
  isRestOver,
  MAX_REST_SECONDS,
  restAccessibilityLabel,
  restEndsAt,
  restProgress,
  restScaleStartsAt,
  restRemainingMs,
  restSecondsFor,
  restTotalSeconds,
  startRest,
} from '../../src/restTimer';

describe('default rest', () => {
  it('rests longest after heavy, low-rep compound lifts', () => {
    expect(defaultRestSeconds({ name: 'Back Squat', reps: '5' })).toBe(180);
    expect(defaultRestSeconds({ name: 'Bench Press', reps: '3–5' })).toBe(180);
    expect(defaultRestSeconds({ name: 'Bench Press', reps: '6–8' })).toBe(150);
    expect(defaultRestSeconds({ name: 'Barbell Row', reps: '10' })).toBe(120);
  });

  it('keeps accessories to 60–90 seconds', () => {
    for (const [name, reps] of [
      ['Lateral Raise', '15'],
      ['Cable Fly', '12'],
      ['Barbell Curl', '10'],
      ['Triceps Pushdown', '12'],
      ['Standing Calf Raise', '15'],
    ]) {
      const seconds = defaultRestSeconds({ name, reps });
      expect(seconds).toBeGreaterThanOrEqual(60);
      expect(seconds).toBeLessThanOrEqual(90);
    }
  });

  it('uses the library category and timed targets', () => {
    expect(defaultRestSeconds({ id: 'Upper_Back_Stretch', name: 'Upper Back Stretch', reps: '30 s' })).toBe(30);
    expect(defaultRestSeconds({ name: 'Walking, Treadmill', reps: '10 min' })).toBe(60);
    expect(defaultRestSeconds({ name: 'Plank', reps: '45 s' })).toBe(60);
    expect(defaultRestSeconds({ name: 'Pull-Up', reps: 'AMRAP' })).toBe(150);
  });

  it('prefers the session’s adjusted rest for that exercise', () => {
    const overrides = new Map([['Bench Press', 105]]);
    expect(restSecondsFor({ name: 'Bench Press', reps: '5' }, overrides)).toBe(105);
    expect(restSecondsFor({ name: 'Back Squat', reps: '5' }, overrides)).toBe(180);
  });
});

describe('rest countdown', () => {
  const start = 1_000_000;

  it('counts down from timestamps, so time in the background still counts', () => {
    const rest = startRest('Bench Press', 90, start);
    expect(restRemainingMs(rest, start)).toBe(90_000);
    expect(restRemainingMs(rest, start + 30_000)).toBe(60_000);
    expect(restProgress(rest, start + 45_000)).toBe(0.5);
    expect(isRestOver(rest, start + 89_999)).toBe(false);
    // Backgrounded for ten minutes: over, not negative.
    expect(restRemainingMs(rest, start + 600_000)).toBe(0);
    expect(isRestOver(rest, start + 600_000)).toBe(true);
    expect(restProgress(rest, start + 600_000)).toBe(1);
  });

  it('adds and takes away 15 seconds within limits', () => {
    const rest = startRest('Bench Press', 90, start);
    const longer = adjustRest(rest, 15, start + 10_000);
    expect(restRemainingMs(longer, start + 10_000)).toBe(95_000);
    expect(restTotalSeconds(longer)).toBe(105);
    const shorter = adjustRest(rest, -15, start + 10_000);
    expect(restTotalSeconds(shorter)).toBe(75);
    // The remembered length stays within limits.
    expect(restTotalSeconds(adjustRest(startRest('x', MAX_REST_SECONDS, start), 15, start)))
      .toBe(MAX_REST_SECONDS);
  });

  it('always moves the time left by exactly 15 seconds, even on a short rest', () => {
    // A 15 s rest with 10 s left: −15 ends it (it used to be stuck at the 15 s minimum).
    const short = startRest('Plank', 15, start);
    expect(restRemainingMs(adjustRest(short, -15, start + 5_000), start + 5_000)).toBe(0);
    // 20 s rest, 18 s left: −15 leaves 3 s, not 13 s.
    const twenty = startRest('Curl', 20, start);
    expect(restRemainingMs(adjustRest(twenty, -15, start + 2_000), start + 2_000)).toBe(3_000);
    // +15 on 3 s left leaves 18 s.
    const cut = adjustRest(twenty, -15, start + 2_000);
    expect(restRemainingMs(adjustRest(cut, 15, start + 2_000), start + 2_000)).toBe(18_000);
  });

  it('applies quick taps one after another', () => {
    let rest = startRest('Bench Press', 60, start);
    for (let i = 0; i < 3; i++) rest = adjustRest(rest, 15, start + 1_000);
    expect(restRemainingMs(rest, start + 1_000)).toBe(104_000);
    for (let i = 0; i < 4; i++) rest = adjustRest(rest, -15, start + 1_000);
    expect(restRemainingMs(rest, start + 1_000)).toBe(44_000);
  });

  it('caps the time left at the maximum and keeps the ring consistent', () => {
    const rest = startRest('Squat', 60, start);
    const huge = adjustRest(rest, MAX_REST_SECONDS + 300, start + 30_000);
    expect(restRemainingMs(huge, start + 30_000)).toBe(MAX_REST_SECONDS * 1000);
    // More left than a full ring: the ring's scale grows to it, so the ring shows full.
    expect(restProgress(huge, start + 30_000)).toBe(0);
    expect(restScaleStartsAt(huge)).toBe(start + 30_000);
    // Taking time away moves the ring forward; adding moves it back, against the fixed scale.
    const half = startRest('Row', 60, start);
    expect(restProgress(adjustRest(half, -15, start + 30_000), start + 30_000)).toBeCloseTo(45 / 60);
    expect(restProgress(adjustRest(half, 15, start + 30_000), start + 30_000)).toBeCloseTo(15 / 60);
  });

  it('moves the ring by the same amount for every step, wherever it is tapped', () => {
    const rest = startRest('Bench Press', 120, start);
    const steps = [30_000, 60_000, 100_000].map((at) => {
      const before = restProgress(rest, start + at);
      const after = restProgress(adjustRest(rest, 15, start + at), start + at);
      return before - after;
    });
    for (const step of steps) expect(step).toBeCloseTo(15 / 120);
    // Several taps in a row add up evenly too.
    let tapped = rest;
    const ring = [restProgress(tapped, start + 60_000)];
    for (let i = 0; i < 3; i++) {
      tapped = adjustRest(tapped, -15, start + 60_000);
      ring.push(restProgress(tapped, start + 60_000));
    }
    for (let i = 1; i < ring.length; i++) expect(ring[i] - ring[i - 1]).toBeCloseTo(15 / 120);
  });

  it('extends to a new end from the notification, keeping the ring scale', () => {
    const rest = startRest('Row', 60, start);
    const later = extendRestTo(rest, start + 90_000, start + 50_000);
    expect(restEndsAt(later)).toBe(start + 90_000);
    expect(restProgress(later, start + 50_000)).toBeCloseTo(1 - 40 / 60);
    // Never shortens.
    expect(restEndsAt(extendRestTo(rest, start + 30_000, start + 10_000))).toBe(start + 60_000);
  });

  it('ends the rest when more is taken away than is left', () => {
    const rest = startRest('Bench Press', 60, start);
    const cut = adjustRest(rest, -15, start + 50_000);
    expect(restRemainingMs(cut, start + 50_000)).toBe(0);
    expect(isRestOver(cut, start + 50_000)).toBe(true);
  });

  it('formats the clock and the accessibility label', () => {
    expect(formatRest(90_000)).toBe('1:30');
    expect(formatRest(89_001)).toBe('1:30');
    expect(formatRest(500)).toBe('0:01');
    expect(formatRest(0)).toBe('0:00');
    expect(restAccessibilityLabel(90_000)).toBe('Rest timer, 1 minute 30 seconds left');
    expect(restAccessibilityLabel(120_000)).toBe('Rest timer, 2 minutes left');
    expect(restAccessibilityLabel(1_000)).toBe('Rest timer, 1 second left');
    expect(restAccessibilityLabel(0)).toBe('Rest timer, rest is over');
  });
});
