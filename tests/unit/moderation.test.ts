import { describe, expect, it } from 'vitest';

import { censorText, handleProblem, nameProblem, textProblem } from '../../shared/moderation';
import { displayNameProblem } from '../../shared/profile';

describe('textProblem', () => {
  it('blocks profanity, sexual terms and slurs, including look-alike spellings', () => {
    for (const text of [
      'what the fuck',
      'sh1t day',
      'fvck',
      'b1tch',
      'f u c k this',
      'f.u.c.k',
      'kys',
      'kill yourself',
    ]) {
      expect(textProblem(text), text).not.toBeNull();
    }
  });

  it('lets ordinary gym talk through', () => {
    for (const text of [
      'Great session, beast mode',
      'Leg day sucks',
      'assassin squats',
      'Push Day A',
      'Scunthorpe',
      'shiitake',
      'cocktail',
      'I ate a b c',
    ]) {
      expect(textProblem(text), text).toBeNull();
    }
  });
});

describe('censorText', () => {
  it('masks only the blocked words', () => {
    expect(censorText('what the fuck dude')).toBe('what the **** dude');
    expect(censorText('f u c k off')).toBe('* * * * off');
    expect(censorText('Nice lift')).toBe('Nice lift');
  });
});

describe('handleProblem', () => {
  it('refuses blocked words, hidden in a username too', () => {
    for (const handle of ['big_dick', 'fuckboy99', 'sexy_lifter', 'f_u_c_k']) {
      expect(handleProblem(handle), handle).not.toBeNull();
    }
  });

  it('refuses names that pass for staff or the app', () => {
    for (const handle of [
      'admin',
      'admin_1',
      'moderator2',
      'upward',
      'upward_official',
      'support',
    ]) {
      expect(handleProblem(handle), handle).not.toBeNull();
    }
  });

  it('allows normal usernames', () => {
    for (const handle of [
      'jnnyfitness',
      'testpal',
      'strangersam',
      'teamjenny',
      'classact',
      'helpme',
    ]) {
      expect(handleProblem(handle), handle).toBeNull();
    }
  });
});

describe('display names', () => {
  it('are refused for blocked words or links', () => {
    expect(nameProblem('Shit Head')).not.toBeNull();
    expect(nameProblem('visit www.spam.com')).not.toBeNull();
    expect(displayNameProblem('Big Cunt')).not.toBeNull();
    expect(displayNameProblem('Stranger Sam')).toBeNull();
  });
});
