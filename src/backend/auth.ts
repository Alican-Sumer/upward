import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  OAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  revokeAccessToken,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type AuthCredential,
  type User,
} from 'firebase/auth';

import { getFirebaseServices } from './firebase';
import { getNativeGoogleCredential } from './googleCredential';
import { unregisterPush } from './push';
import { signOutRevenueCat } from './revenuecat';

export async function createEmailAccount(email: string, password: string) {
  const { auth } = getFirebaseServices();
  return createUserWithEmailAndPassword(auth, email.trim(), password);
}

export function needsEmailConfirmation(user: User | null | undefined) {
  return !!user && !user.emailVerified && user.providerData.some(
    ({ providerId }) => providerId === EmailAuthProvider.PROVIDER_ID,
  );
}

export function sendAccountConfirmation(user: User) {
  checkAccount(user);
  return sendEmailVerification(user);
}

export async function refreshEmailConfirmation(user: User) {
  checkAccount(user);
  await user.reload();
  checkAccount(user);
  if (!user.emailVerified) return false;
  await user.getIdToken(true);
  return true;
}

export async function signInWithEmail(email: string, password: string) {
  const { auth } = getFirebaseServices();
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signInWithGoogle() {
  const { auth } = getFirebaseServices();
  if (Platform.OS === 'web') return signInWithPopup(auth, new GoogleAuthProvider());
  const credential = await getNativeGoogleCredential();
  if (credential && !auth.currentUser) return signInWithCredential(auth, credential);
}

export async function linkGoogleAccount(user: User) {
  checkAccount(user);
  if (Platform.OS === 'web') {
    await linkWithPopup(user, new GoogleAuthProvider());
    return true;
  }
  const credential = await getNativeGoogleCredential();
  if (!credential) return false;
  await linkProviderCredential(user, credential);
  return true;
}

export async function requestAppleCredential() {
  const rawNonce = Crypto.randomUUID();
  const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const result = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
    ],
    nonce,
  });
  if (!result.identityToken) throw new Error('Apple sign-in did not return an identity token.');
  return {
    credential: new OAuthProvider('apple.com').credential({ idToken: result.identityToken, rawNonce }),
    authorizationCode: result.authorizationCode,
  };
}

export function signInWithProvider(credential: AuthCredential) {
  return signInWithCredential(getFirebaseServices().auth, credential);
}

function checkAccount(user: User) {
  if (getFirebaseServices().auth.currentUser !== user) throw new Error('The signed-in account changed.');
}

export function linkProviderCredential(user: User, credential: AuthCredential) {
  checkAccount(user);
  return linkWithCredential(user, credential);
}

export function resetAccountPassword(email: string) {
  return sendPasswordResetEmail(getFirebaseServices().auth, email.trim());
}

export function reauthenticateWithPassword(user: User, password: string) {
  checkAccount(user);
  if (!user.email) throw new Error('This account has no email address.');
  return reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
}

export async function reauthenticateWithGoogle(user: User) {
  checkAccount(user);
  if (Platform.OS === 'web') {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
    return true;
  }
  const credential = await getNativeGoogleCredential();
  if (!credential) return false;
  checkAccount(user);
  await reauthenticateWithCredential(user, credential);
  return true;
}

export async function reauthenticateAndRevokeApple(user: User) {
  checkAccount(user);
  const { auth } = getFirebaseServices();
  if (Platform.OS === 'web') {
    const result = await reauthenticateWithPopup(user, new OAuthProvider('apple.com'));
    const token = OAuthProvider.credentialFromResult(result)?.accessToken;
    if (!token) throw new Error('Apple did not return a token to revoke.');
    await revokeAccessToken(auth, token);
    return;
  }
  if (Platform.OS !== 'ios') throw new Error('Open your account on iOS or the web to confirm with Apple.');
  const { credential, authorizationCode } = await requestAppleCredential();
  checkAccount(user);
  if (!authorizationCode) throw new Error('Apple did not return an authorization code.');
  await reauthenticateWithCredential(user, credential);
  checkAccount(user);
  const idToken = await user.getIdToken();
  // Same Identity Toolkit request as Firebase Auth for iOS revokeToken(withAuthorizationCode:).
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${encodeURIComponent(auth.config.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'apple.com', tokenType: '3', token: authorizationCode, idToken }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error('Apple sign-in could not be revoked. Please try again.');
}

export async function signOutAccount() {
  const { auth } = getFirebaseServices();
  // Stop this device getting the account's notifications. Must run while still signed in.
  await unregisterPush();
  await signOut(auth);
  await signOutRevenueCat().catch(() => {});
}

export { authErrorMessage } from './authErrors';
