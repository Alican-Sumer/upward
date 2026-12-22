import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/workoutHistory', () => ({ savePreference: vi.fn() }));

import { MUSCLE_GROUPS, validateOnboardingAnswers } from '../../shared/contracts';
import {
  type Answers,
  DEFAULT_ANSWERS,
  DURATIONS,
  GENDERS,
  GOALS,
  LOCATIONS,
  toBackendAnswers,
  typedUsername,
} from '../../src/onboarding/answers';

const filled: Answers = {
  ...DEFAULT_ANSWERS,
  goal: 'buildMuscle',
  experience: 'beginner',
  workoutStyle: 'guided',
  username: 'SamRivera',
  gender: 'preferNotToSay',
  birthday: '1998-06-02',
  location: 'commercialGym',
  cardio: 'end',
  minutes: 60,
};

describe('onboarding answers to the backend', () => {
  it('sends every choice the UI offers in a shape completeOnboarding accepts', () => {
    for (const goal of GOALS) {
      for (const gender of GENDERS) {
        for (const location of LOCATIONS) {
          for (const minutes of DURATIONS) {
            const answers: Answers = {
              ...filled,
              goal: goal.id,
              gender: gender.id,
              genderSelfDescription: 'Two-spirit',
              location: location.id,
              minutes: minutes.id,
            };
            expect(() => validateOnboardingAnswers(toBackendAnswers(answers))).not.toThrow();
          }
        }
      }
    }
  });

  it('stores a balanced program as every muscle group', () => {
    const sent = validateOnboardingAnswers(toBackendAnswers(filled));
    expect([...sent.muscleGroupEmphasis].sort()).toEqual([...MUSCLE_GROUPS].sort());
  });

  it('keeps training days, cardio, birthday and the username as the name', () => {
    const sent = validateOnboardingAnswers(
      toBackendAnswers({
        ...filled,
        daysPerWeek: 4,
        trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'],
        focus: ['chest', 'arms'],
        weightUnit: 'kg',
        heightUnit: 'cm',
        referral: 'friend',
      }),
    );
    expect(sent).toMatchObject({
      displayName: 'SamRivera',
      birthDate: '1998-06-02',
      sessionsPerWeek: 4,
      trainingDays: ['Mon', 'Tue', 'Thu', 'Sat'],
      cardio: 'end',
      muscleGroupEmphasis: ['chest', 'arms'],
      referralSource: 'friend',
    });
  });
});

describe('the onboarding username', () => {
  it('drops spaces and a typed @ but keeps capitals', () => {
    expect(typedUsername('  @JnnyFitness ')).toBe('JnnyFitness');
    expect(typedUsername('Jnny Fitness')).toBe('JnnyFitness');
    expect(typedUsername('')).toBe('');
    expect(toBackendAnswers({ ...filled, username: '@Sam_R' }).displayName).toBe('Sam_R');
  });
});
