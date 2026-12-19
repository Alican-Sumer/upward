import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  linkWithCredential,
  OAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
  type AuthCredential,
} from 'firebase/auth';

import { getFirebaseServices } from './firebase';

export async function createEmailAccount(email: string, password: string) {
  const { auth } = getFirebaseServices();
  return createUserWithEmailAndPassword(auth, email.trim(), password);
}

export async function signInWithEmail(email: string, password: string) {
  const { auth } = getFirebaseServices();
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signInWithGoogleIdToken(idToken: string) {
  const { auth } = getFirebaseServices();
  return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}

export async function signInWithAppleIdentityToken(identityToken: string, rawNonce: string) {
  const { auth } = getFirebaseServices();
  const provider = new OAuthProvider('apple.com');
  return signInWithCredential(auth, provider.credential({ idToken: identityToken, rawNonce }));
}

export async function linkProviderCredential(credential: AuthCredential) {
  const { auth } = getFirebaseServices();
  if (!auth.currentUser) throw new Error('Sign in before linking an account provider.');
  return linkWithCredential(auth.currentUser, credential);
}

export async function signOutAccount() {
  const { auth } = getFirebaseServices();
  await signOut(auth);
}
