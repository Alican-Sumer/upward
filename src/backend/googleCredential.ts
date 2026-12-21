import type { AuthCredential } from 'firebase/auth';

export const googleConfigured = !!process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

// Browser flows use Firebase Auth's popup resolver.
export async function getNativeGoogleCredential(): Promise<AuthCredential | null> {
  return null;
}
