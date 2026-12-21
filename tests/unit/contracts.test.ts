import { describe, expect, it } from 'vitest';

import {
  ageFromBirthDate,
  isWorkoutShareField,
  normalizeHandle,
  validateOnboardingAnswers,
} from '../../shared/contracts';

const validAnswers = {
  displayName: '  Alex  ',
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
  muscleGroupEmphasis: ['legs', 'legs', 'chest'],
  targetSessionMinutes: 45,
  trainingLocation: 'commercialGym',
} as const;

describe('shared contracts', () => {
  it('validates required onboarding answers and normalizes user-provided strings', () => {
    expect(validateOnboardingAnswers(validAnswers)).toMatchObject({
      displayName: 'Alex',
      muscleGroupEmphasis: ['legs', 'chest'],
      sessionsPerWeek: 3,
    });
  });

  it('rejects invalid numbers and malformed optional equipment values', () => {
    expect(() =>
      validateOnboardingAnswers({ ...validAnswers, sessionsPerWeek: '3' }),
    ).toThrow('Choose 1 to 7 training days per week.');
    expect(() =>
      validateOnboardingAnswers({ ...validAnswers, equipmentIds: ['dumbbells', 4] }),
    ).toThrow('Equipment selection is invalid.');
  });

  it('checks the birthday, training days, cardio and referral answers', () => {
    expect(ageFromBirthDate('2000-06-15', new Date(2026, 5, 14))).toBe(25);
    expect(ageFromBirthDate('2000-06-15', new Date(2026, 5, 15))).toBe(26);
    expect(() => validateOnboardingAnswers({ ...validAnswers, birthDate: '2001-02-30' })).toThrow(
      'Enter your birthday.',
    );
    const tooYoung = `${new Date().getFullYear() - 10}-01-01`;
    expect(() => validateOnboardingAnswers({ ...validAnswers, birthDate: tooYoung })).toThrow(
      'at least 13',
    );
    expect(
      validateOnboardingAnswers({
        ...validAnswers,
        trainingDays: ['Fri', 'Mon', 'Wed'],
        referralSource: ' TikTok ',
      }),
    ).toMatchObject({ trainingDays: ['Mon', 'Wed', 'Fri'], referralSource: 'TikTok', cardio: 'end' });
    expect(() =>
      validateOnboardingAnswers({ ...validAnswers, trainingDays: ['Mon', 'Tue'] }),
    ).toThrow('one training day for each session');
    expect(() => validateOnboardingAnswers({ ...validAnswers, cardio: true })).toThrow(
      'Choose a cardio preference.',
    );
  });

  it('normalizes social handles and validates the per-post field allowlist', () => {
    expect(normalizeHandle('@Alex_1')).toBe('alex_1');
    expect(isWorkoutShareField('exerciseDetails')).toBe(true);
    expect(isWorkoutShareField('email')).toBe(false);
  });
});
