import { describe, expect, it } from 'vitest';

import { toHealthProfile } from '../../src/onboarding/healthProfile';

const today = new Date(2026, 11, 22);

describe('toHealthProfile', () => {
  it('maps every reading Apple Health has', () => {
    expect(
      toHealthProfile(
        { biologicalSex: 1, dateOfBirth: new Date(1995, 5, 15), weightKg: 61.234, heightCm: 168.04 },
        today,
      ),
    ).toEqual({ gender: 'woman', birthday: '1995-06-15', weightKg: 61.2, heightCm: 168 });
  });

  it('maps male, and leaves other or unset sex for the person to answer', () => {
    expect(toHealthProfile({ biologicalSex: 2 }, today)).toEqual({ gender: 'man' });
    expect(toHealthProfile({ biologicalSex: 3, weightKg: 80 }, today)).toEqual({ weightKg: 80 });
    expect(toHealthProfile({ biologicalSex: 0, heightCm: 180 }, today)).toEqual({ heightCm: 180 });
  });

  it('keeps the birth date’s calendar day whether it comes as local or UTC midnight', () => {
    expect(toHealthProfile({ dateOfBirth: new Date(1990, 0, 1) }, today)?.birthday).toBe('1990-01-01');
    const utc = new Date(Date.UTC(1990, 0, 1));
    const offsetHours = -utc.getTimezoneOffset() / 60;
    // UTC midnight only reads back correctly in zones within 12 hours of UTC.
    if (Math.abs(offsetHours) < 12) {
      expect(toHealthProfile({ dateOfBirth: utc }, today)?.birthday).toBe('1990-01-01');
    }
  });

  it('drops values the onboarding pickers can’t show', () => {
    expect(
      toHealthProfile(
        { weightKg: 12, heightCm: 300, dateOfBirth: new Date(2020, 0, 1) },
        today,
      ),
    ).toBeNull();
    expect(toHealthProfile({ dateOfBirth: new Date(1900, 0, 1) }, today)).toBeNull();
    expect(toHealthProfile({ weightKg: Number.NaN, dateOfBirth: new Date('nope') }, today)).toBeNull();
  });

  it('counts age by whether the birthday has passed this year', () => {
    // Turns 13 on Dec 23 2026: not yet 13 on the 22nd, so it's left out.
    expect(toHealthProfile({ dateOfBirth: new Date(2013, 11, 23) }, today)).toBeNull();
    expect(toHealthProfile({ dateOfBirth: new Date(2013, 11, 22) }, today)?.birthday).toBe('2013-12-22');
  });

  it('returns null when nothing was shared', () => {
    expect(toHealthProfile({}, today)).toBeNull();
    expect(
      toHealthProfile({ biologicalSex: null, dateOfBirth: null, weightKg: null, heightCm: null }, today),
    ).toBeNull();
  });
});
