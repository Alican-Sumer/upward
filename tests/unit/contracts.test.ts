import { describe, expect, it } from 'vitest';

import {
  isWorkoutShareField,
  normalizeHandle,
  validateOnboardingAnswers,
} from '../../shared/contracts';

const validAnswers = {
  displayName: '  Alex  ',
  gender: 'preferNotToSay',
  ageYears: 30,
  heightCm: 170,
  heightDisplayUnit: 'cm',
  bodyWeightValue: 70,
  bodyWeightUnit: 'kg',
  goal: 'buildMuscle',
  experienceLevel: 'beginner',
  workoutStyle: 'guided',
  sessionsPerWeek: 3,
  includeCardio: false,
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

  it('normalizes social handles and validates the per-post field allowlist', () => {
    expect(normalizeHandle('@Alex_1')).toBe('alex_1');
    expect(isWorkoutShareField('exerciseDetails')).toBe(true);
    expect(isWorkoutShareField('email')).toBe(false);
  });
});
