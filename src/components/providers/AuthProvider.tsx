import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import {
  getIdTokenResult,
  onIdTokenChanged,
  type User,
  type IdTokenResult,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc, onSnapshot, type DocumentData } from 'firebase/firestore';
import * as Network from 'expo-network';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { needsEmailConfirmation } from '../../backend/auth';
import { getFirebaseServices, SPARK_PREVIEW, type FirebaseServices } from '../../backend/firebase';
import { clearMemberPhotos } from '../../backend/profile';
import { syncWorkoutData } from '../../backend/workoutSync';
import { syncXp } from '../../backend/xpSync';
import { clearSavedRoutines, refreshSavedRoutines } from '../../savedRoutines';
import {
  claimWorkoutDataForUser,
  clearWorkoutDataUser,
  getWorkoutDataUser,
  setWorkoutDataUser,
  subscribeWorkoutDataChanges,
} from '../../workoutHistory';

/**
 * Development builds (and builds made with EXPO_PUBLIC_ALLOW_PAYWALL_SKIP=true) can step
 * past the paywall to test the app. Store builds never can.
 */
export const PAYWALL_SKIP_ALLOWED =
  process.env.EXPO_PUBLIC_UPWARD_ENV !== 'production' &&
  (__DEV__ || process.env.EXPO_PUBLIC_ALLOW_PAYWALL_SKIP === 'true');

const paywallSkipKey = (uid: string) => `upward:paywallSkipped:${uid}`;

type AuthContextValue = {
  user: User | null;
  profile: DocumentData | null;
  hasPremium: boolean;
  emailConfirmationRequired: boolean;
  /** Premium, or a testing skip past the paywall. What the app's screens are gated on. */
  hasAccess: boolean;
  paywallSkipped: boolean;
  skipPaywall: () => void;
  loading: boolean;
  profileLoading: boolean;
  initialized: boolean;
  initializationError: string | null;
  profileError: string | null;
  workoutSyncError: string | null;
  workoutSyncing: boolean;
  workoutSyncRevision: number;
  reloadProfile: () => Promise<void>;
  refreshEntitlements: (waitForDelivery?: boolean) => Promise<boolean>;
  retryWorkoutSync: () => Promise<void>;
};

const production = process.env.EXPO_PUBLIC_UPWARD_ENV === 'production';

async function paidAccessDeadline(services: FirebaseServices, user: User, token: IdTokenResult) {
  const claims = token.claims.revenueCatEntitlements;
  if (!Array.isArray(claims) || !claims.includes('premium')) return 0;

  const tokenDeadline = Date.parse(token.expirationTime);
  if (!production) return tokenDeadline;
  if (services.auth.currentUser !== user) return 0;
  const result = await httpsCallable<void, { expiresAt: number | null; active: boolean }>(
    services.functions, 'getMembershipStatus',
  )();
  if (!result.data.active) return 0;
  return Math.min(tokenDeadline, result.data.expiresAt ?? tokenDeadline);
}

const ENTITLEMENT_REFRESH_ATTEMPTS = 6;
const ENTITLEMENT_REFRESH_DELAY_MS = 2_000;

const syncByUser = new Map<string, Promise<void>>();

export const accountCacheKey = (uid: string) => `upward:account:${uid}`;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const servicesRef = useRef<FirebaseServices | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [emailConfirmationRequired, setEmailConfirmationRequired] = useState(false);
  const [profile, setProfile] = useState<DocumentData | null>(null);
  const [hasPremium, setHasPremium] = useState(false);
  const [skippedFor, setSkippedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [initializationError, setInitializationError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [workoutSyncError, setWorkoutSyncError] = useState<string | null>(null);
  const [workoutSyncing, setWorkoutSyncing] = useState(false);
  const [workoutSyncRevision, setWorkoutSyncRevision] = useState(0);
  const syncRunRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let active = true;
    let stopProfile: (() => void) | null = null;
    let stopAuth: (() => void) | null = null;
    let identityGeneration = 0;
    let cachedProfile: DocumentData | null = null;
    let verifiedUntil = 0;
    let entitlementRevision = 0;
    let expirationTimer: ReturnType<typeof setTimeout> | undefined;

    void Promise.resolve()
      .then(getFirebaseServices)
      .then((firebase) => {
        if (!active) return;
        servicesRef.current = firebase;
        stopAuth = onIdTokenChanged(firebase.auth, async (currentUser) => {
          if (!active) return;
          setEmailConfirmationRequired(needsEmailConfirmation(currentUser));
          setInitialized(true);
          setLoading(false);
          const uid = currentUser?.uid ?? null;
          const changed = activeUidRef.current !== uid;
          const generation = changed ? ++identityGeneration : identityGeneration;
          const current = () => active && identityGeneration === generation;
          if (changed) {
            activeUidRef.current = uid;
            cachedProfile = null;
            verifiedUntil = 0;
            clearTimeout(expirationTimer);
            stopProfile?.();
            stopProfile = null;
            clearWorkoutDataUser();
            clearSavedRoutines();
            setUser(currentUser);
            setProfile(null);
            setHasPremium(false);
            setProfileError(null);
            setProfileLoading(uid !== null);
          }
          if (!currentUser) return;

          const cacheKey = accountCacheKey(currentUser.uid);
          const saveCache = () => AsyncStorage.setItem(cacheKey, JSON.stringify({
            profile: cachedProfile,
            verifiedUntil,
          })).catch(() => {});
          const revision = ++entitlementRevision;
          const applyPremium = () => {
            setHasPremium(verifiedUntil > Date.now());
            clearTimeout(expirationTimer);
            if (verifiedUntil > Date.now()) {
              expirationTimer = setTimeout(() => {
                if (!current()) return;
                setHasPremium(false);
                void getIdTokenResult(currentUser, true).catch(() => {});
              }, verifiedUntil - Date.now());
            }
          };

          if (changed) {
            try {
              const raw = await AsyncStorage.getItem(cacheKey);
              if (!current()) return;
              if (raw) {
                const cached = JSON.parse(raw);
                cachedProfile = cached.profile ?? null;
                verifiedUntil = !production && typeof cached.verifiedUntil === 'number' ? cached.verifiedUntil : 0;
              }
            } catch {
              // A corrupt or inaccessible cache is handled like a fresh installation.
            }
            try {
              await claimWorkoutDataForUser(currentUser.uid);
              if (!current()) return;
              setWorkoutDataUser(currentUser.uid);
              await refreshSavedRoutines(currentUser.uid);
              if (!current()) return;
            } catch (error) {
              if (!current()) return;
              setProfileError(error instanceof Error ? error.message : 'Could not open local workout data.');
              setProfileLoading(false);
              return;
            }
            setProfile(cachedProfile);
            if (revision === entitlementRevision) applyPremium();
            if (cachedProfile) setProfileLoading(false);

            stopProfile = onSnapshot(
              doc(firebase.db, 'users', currentUser.uid),
              { includeMetadataChanges: true },
              (snapshot) => {
                if (!current()) return;
                if (snapshot.metadata.fromCache && !snapshot.exists()) return;
                const data = snapshot.data();
                cachedProfile = data ? {
                  displayName: data.displayName,
                  weightUnit: data.weightUnit,
                  onboarding: { status: data.onboarding?.status },
                } : null;
                setProfile(data ?? null);
                setProfileError(null);
                setProfileLoading(false);
                void saveCache();
              },
              () => {
                if (!current()) return;
                if (!cachedProfile) setProfileError('Your account profile could not be loaded. Check your connection and try again.');
                setProfileLoading(false);
              },
            );

            if (!cachedProfile) {
              void Network.getNetworkStateAsync().then((network) => {
                if (!current() || cachedProfile) return;
                if (network.isConnected === false || network.isInternetReachable === false) {
                  setProfileError('Connect to the internet to set up this account on this device.');
                  setProfileLoading(false);
                }
              }).catch(() => {});
            }
          }

          try {
            const token = await getIdTokenResult(currentUser);
            if (!current() || revision !== entitlementRevision) return;
            const deadline = await paidAccessDeadline(firebase, currentUser, token);
            if (!current() || revision !== entitlementRevision) return;
            verifiedUntil = deadline;
            applyPremium();
            void saveCache();
          } catch {
            if (current() && revision === entitlementRevision) applyPremium();
          }
        });
      })
      .catch((initializationError: unknown) => {
        if (!active) return;
        console.error('Firebase initialization failed', initializationError);
        setLoading(false);
        setInitializationError(
          initializationError instanceof Error
            ? initializationError.message
            : 'Firebase could not be initialized.',
        );
      });

    return () => {
      active = false;
      clearTimeout(expirationTimer);
      stopProfile?.();
      stopAuth?.();
    };
  }, []);

  // Cached member profiles (photos, names, counts) belong to who was signed in: forget them, and
  // drop reads still in flight, whenever that changes, whichever screen signed out.
  const authUid = user?.uid ?? null;
  const cacheUidRef = useRef(authUid);
  useEffect(() => {
    if (cacheUidRef.current === authUid) return;
    cacheUidRef.current = authUid;
    clearMemberPhotos();
  }, [authUid]);

  const hasProfile = profile !== null;
  useEffect(() => {
    if (SPARK_PREVIEW || !user || !hasProfile || !servicesRef.current) {
      syncRunRef.current = null;
      setWorkoutSyncing(false);
      return;
    }

    let active = true;
    let requested = false;
    let wantsPull = false;
    let wantsRun = false;
    const services = servicesRef.current;
    const uid = user.uid;
    const current = () => active && services.auth.currentUser?.uid === uid && getWorkoutDataUser() === uid;
    const sync = async (pull: boolean) => {
      wantsPull ||= pull;
      wantsRun = true;
      if (requested) return;
      requested = true;
      const previous = syncByUser.get(uid);
      const task = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
        if (!current()) return;
        setWorkoutSyncing(true);
        setWorkoutSyncError(null);
        do {
          const fetchRemote = wantsPull;
          wantsPull = false;
          wantsRun = false;
          const network = await Network.getNetworkStateAsync();
          if (network.isConnected === false || network.isInternetReachable === false || !current()) return;
          // XP goes up for every member, premium or not; a failure there never blocks workout sync.
          await syncXp(services.db, services.functions, uid, current).catch((error) =>
            console.warn('Could not sync XP', error),
          );
          await syncWorkoutData(services.db, uid, hasPremium, fetchRemote, current);
          if (current()) await refreshSavedRoutines(uid);
        } while (wantsRun && current());
      }).catch((error) => {
        if (current()) setWorkoutSyncError(
          error instanceof Error ? error.message : 'Workout synchronization failed. Your changes are saved on this device.',
        );
      }).finally(() => {
        requested = false;
        if (syncByUser.get(uid) === task) syncByUser.delete(uid);
        if (current()) {
          setWorkoutSyncRevision((revision) => revision + 1);
          setWorkoutSyncing(false);
        }
      });
      syncByUser.set(uid, task);
      await task;
    };
    syncRunRef.current = () => sync(true);
    void sync(true);
    const subscription = Network.addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void sync(true);
    });
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void getIdTokenResult(user, true).catch(() => {});
        void sync(true);
      }
    });
    const unsubscribeChanges = subscribeWorkoutDataChanges(() => void sync(false));

    return () => {
      active = false;
      syncRunRef.current = null;
      subscription.remove();
      foreground.remove();
      unsubscribeChanges();
    };
  }, [hasProfile, hasPremium, user]);

  const reloadProfile = useCallback(async () => {
    const services = servicesRef.current;
    if (!services || !user) return;
    // With a profile already loaded this is a quiet refresh (after saving a profile edit or a
    // setting). Flagging it as loading would flip every navigation guard off for a moment and
    // throw the user back to the start of the app.
    const quiet = hasProfile;
    if (!quiet) setProfileLoading(true);
    setProfileError(null);
    try {
      await claimWorkoutDataForUser(user.uid);
      if (activeUidRef.current !== user.uid) return;
      setWorkoutDataUser(user.uid);
      const snapshot = await getDoc(doc(services.db, 'users', user.uid));
      if (activeUidRef.current !== user.uid) return;
      setProfile(snapshot.exists() ? snapshot.data() : null);
    } catch (loadError) {
      if (activeUidRef.current !== user.uid) return;
      console.error('Could not reload the signed-in user profile', loadError);
      // A failed quiet refresh keeps the profile already on screen.
      if (!quiet) {
        setProfileError('Your account profile could not be loaded. Check your connection and try again.');
      }
    } finally {
      if (activeUidRef.current === user.uid) setProfileLoading(false);
    }
  }, [hasProfile, user]);

  // Remember a testing skip per account, so it survives a relaunch.
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!uid || !PAYWALL_SKIP_ALLOWED) return;
    let active = true;
    AsyncStorage.getItem(paywallSkipKey(uid))
      .then((value) => {
        if (active && value === '1') setSkippedFor(uid);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [uid]);

  const skipPaywall = useCallback(() => {
    if (!uid || !PAYWALL_SKIP_ALLOWED) return;
    setSkippedFor(uid);
    AsyncStorage.setItem(paywallSkipKey(uid), '1').catch(() => {});
  }, [uid]);

  const paywallSkipped = PAYWALL_SKIP_ALLOWED && !!uid && skippedFor === uid;
  const hasAccess = !emailConfirmationRequired && (hasPremium || paywallSkipped);

  const retryWorkoutSync = useCallback(async () => {
    await syncRunRef.current?.();
  }, []);

  const refreshEntitlements = useCallback(async (waitForDelivery = true) => {
    const services = servicesRef.current;
    const currentUser = services?.auth.currentUser;
    if (!services || !currentUser) throw new Error('Sign in before refreshing subscription access.');

    const attempts = waitForDelivery ? ENTITLEMENT_REFRESH_ATTEMPTS : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const tokenResult = await getIdTokenResult(currentUser, true);
      const deadline = await paidAccessDeadline(services, currentUser, tokenResult);
      const isPremium = deadline > Date.now();
      if (servicesRef.current?.auth.currentUser !== currentUser) return false;
      setHasPremium(isPremium);
      if (isPremium) return true;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, ENTITLEMENT_REFRESH_DELAY_MS));
      }
    }

    return false;
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      hasPremium,
      hasAccess,
      paywallSkipped,
      emailConfirmationRequired,
      skipPaywall,
      loading,
      profileLoading,
      initialized,
      initializationError,
      profileError,
      workoutSyncError,
      workoutSyncing,
      workoutSyncRevision,
      reloadProfile,
      refreshEntitlements,
      retryWorkoutSync,
    }),
    [
      user,
      profile,
      hasPremium,
      hasAccess,
      paywallSkipped,
      emailConfirmationRequired,
      skipPaywall,
      loading,
      profileLoading,
      initialized,
      initializationError,
      profileError,
      workoutSyncError,
      workoutSyncing,
      workoutSyncRevision,
      reloadProfile,
      refreshEntitlements,
      retryWorkoutSync,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
