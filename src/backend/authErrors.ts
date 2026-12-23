// Sign-in and account errors in plain words. Firebase's own text never reaches the screen.

import { FirebaseError } from 'firebase/app';

export function authErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    if (error.code === 'auth/invalid-email') return 'Enter a valid email address.';
    if (error.code === 'auth/weak-password') return 'Choose a stronger password.';
    // Which one depends on the project's email-enumeration protection (and the emulator).
    if (error.code === 'auth/wrong-password') return 'Incorrect password. Try again.';
    if (error.code === 'auth/invalid-credential' || error.code === 'auth/invalid-login-credentials') {
      return 'Incorrect email or password.';
    }
    if (error.code === 'auth/user-not-found') return 'No account uses this email.';
    if (error.code === 'auth/missing-password') return 'Enter your password.';
    if (error.code === 'auth/missing-email') return 'Enter your email address.';
    if (error.code === 'auth/too-many-requests') {
      return 'Too many attempts. Wait a moment, or reset your password.';
    }
    if (error.code === 'auth/user-disabled') return 'This account has been disabled.';
    if (error.code === 'auth/requires-recent-login') return 'For your security, sign in again first.';
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
      return 'Sign-in was cancelled.';
    }
    if (error.code === 'auth/email-already-in-use') return 'An account already uses this email. Sign in instead.';
    if (error.code === 'auth/account-exists-with-different-credential') {
      return 'This email uses another sign-in method. Sign in with that method to connect your account.';
    }
    if (error.code === 'auth/credential-already-in-use') return 'This sign-in method already belongs to a different account.';
    if (error.code === 'auth/user-mismatch') return 'Choose the same provider account you use for Upward.';
    if (error.code === 'auth/network-request-failed') return 'Check your internet connection and try again.';
  }
  // Firebase's own text ("Firebase: Error (auth/…)") is never shown.
  if (error instanceof FirebaseError) return 'Sign-in failed. Please try again.';
  return error instanceof Error && !/firebase/i.test(error.message)
    ? error.message
    : 'Sign-in failed. Please try again.';
}
