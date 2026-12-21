import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseError, getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';
import { Platform } from 'react-native';

export const SPARK_PREVIEW = process.env.EXPO_PUBLIC_UPWARD_SPARK_PREVIEW === 'true';

export const FUNCTIONS_REGION = 'us-east4';

export type FirebaseServices = {
  auth: Auth;
  db: Firestore;
  functions: Functions;
};

export class FirebaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirebaseConfigurationError';
  }
}

let services: FirebaseServices | null = null;
let emulatorsConnected = false;

export function getFirebaseServices(): FirebaseServices {
  if (services) return services;

  const config = readFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  const auth = initializeFirebaseAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, FUNCTIONS_REGION);

  if (process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === 'true' && !emulatorsConnected) {
    const host =
      process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST ??
      (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1');
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8180);
    connectFunctionsEmulator(functions, host, 5001);
    emulatorsConnected = true;
  }

  services = { auth, db, functions };
  return services;
}

function readFirebaseConfig(): FirebaseOptions {
  const required = {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new FirebaseConfigurationError(
      `Firebase is not configured. Set these public app values: ${missing.join(', ')}.`,
    );
  }

  const usesEmulators = process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === 'true';
  if (usesEmulators && process.env.EXPO_PUBLIC_UPWARD_ENV === 'production') {
    throw new FirebaseConfigurationError('Production builds cannot use Firebase emulators.');
  }
  if (SPARK_PREVIEW && (usesEmulators || required.projectId !== 'upward-dev-1259d'
    || process.env.EXPO_PUBLIC_UPWARD_ENV !== 'development')) {
    throw new FirebaseConfigurationError('Spark preview requires the Upward Dev cloud project and development mode.');
  }
  if (usesEmulators !== !!required.projectId?.startsWith('demo-')) {
    throw new FirebaseConfigurationError('Use a demo Firebase project for emulators and an Upward cloud project for live services.');
  }

  return {
    apiKey: required.apiKey,
    authDomain: required.authDomain,
    projectId: required.projectId,
    appId: required.appId,
    messagingSenderId: required.messagingSenderId,
  };
}

function initializeFirebaseAuth(app: ReturnType<typeof initializeApp>): Auth {
  if (Platform.OS === 'web') return getAuth(app);

  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (error instanceof FirebaseError && error.code === 'auth/already-initialized') {
      return getAuth(app);
    }
    throw error;
  }
}
