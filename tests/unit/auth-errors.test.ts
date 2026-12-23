import { FirebaseError } from 'firebase/app';
import { describe, expect, it } from 'vitest';

import { authErrorMessage } from '../../src/backend/authErrors';

const fail = (code: string) =>
  new FirebaseError(code, `Firebase: Error (${code}).`);

describe('sign-in error messages', () => {
  it('says the password is wrong in plain words', () => {
    expect(authErrorMessage(fail('auth/wrong-password'))).toBe('Incorrect password. Try again.');
    expect(authErrorMessage(fail('auth/invalid-credential'))).toBe('Incorrect email or password.');
    expect(authErrorMessage(fail('auth/user-not-found'))).toBe('No account uses this email.');
  });

  it('never shows Firebase’s own text', () => {
    for (const error of [fail('auth/something-new'), new Error('Firebase: Error (auth/x).')]) {
      const message = authErrorMessage(error);
      expect(message).not.toMatch(/firebase|auth\//i);
      expect(message).toBe('Sign-in failed. Please try again.');
    }
  });
});
