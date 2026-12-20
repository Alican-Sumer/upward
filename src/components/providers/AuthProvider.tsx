import {
  getIdTokenResult,
  onIdTokenChanged,
  type User,
} from 'firebase/auth';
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

import { getFirebaseServices, type FirebaseServices } from '../../backend/firebase';
import { syncWorkoutData } from '../../backend/workoutSync';
import { refreshSavedRoutines } from '../../savedRoutines';
import {
  claimWorkoutDataForUser,
  clearWorkoutDataUser,
  setWorkoutDataUser,
  subscribeWorkoutDataChanges,
} from '../../workoutHistory';

type AuthContextValue = {
  user: User | null;
  profile: DocumentData | null;
  hasPremium: boolean;
  loading: boolean;
  profileLoading: boolean;
  initialized: boolean;
  initializationError: string | null;
  profileError: string | null;
  workoutSyncError: string | null;
  workoutSyncing: boolean;
  workoutSyncRevision: number;
  reloadProfile: () => Promise<void>;
  refreshEntitlements: () => Promise<boolean>;
  retryWorkoutSync: () => Promise<void>;
};

const ENTITLEMENT_REFRESH_ATTEMPTS = 6;
const ENTITLEMENT_REFRESH_DELAY_MS = 2_000;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const servicesRef = useRef<FirebaseServices | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<DocumentData | null>(null);
  const [hasPremium, setHasPremium] = useState(false);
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
    void Promise.resolve()
      .then(getFirebaseServices)
      .then((firebase) => {
        if (!active) return;
        servicesRef.current = firebase;
        stopAuth = onIdTokenChanged(firebase.auth, async (currentUser) => {
          const previousUid = activeUidRef.current;
          activeUidRef.current = currentUser?.uid ?? null;
          if (!currentUser || (previousUid && previousUid !== currentUser.uid)) {
            clearWorkoutDataUser();
          }
          const generation = ++identityGeneration;
          stopProfile?.();
          stopProfile = null;
          if (!active) return;
          setUser(currentUser);
          setProfile(null);
          setHasPremium(false);
          setProfileError(null);
          setInitialized(true);
          setLoading(false);

          if (!currentUser) {
            clearWorkoutDataUser();
            setProfileLoading(false);
            return;
          }

          setProfileLoading(true);
          try {
            await claimWorkoutDataForUser(currentUser.uid);
            if (!active || generation !== identityGeneration) return;
            setWorkoutDataUser(currentUser.uid);
          } catch (ownershipError) {
            if (active && generation === identityGeneration) {
              console.error('Could not link local workout data to the signed-in account', ownershipError);
              setProfileError(
                ownershipError instanceof Error
                  ? ownershipError.message
                  : 'Workout data could not be linked to this account.',
              );
              setProfileLoading(false);
            }
            return;
          }
          try {
            const tokenResult = await getIdTokenResult(currentUser);
            if (!active || generation !== identityGeneration) return;
            const entitlements = tokenResult.claims.revenueCatEntitlements;
            setHasPremium(Array.isArray(entitlements) && entitlements.includes('premium'));
          } catch (tokenError) {
            if (active && generation === identityGeneration) {
              setProfileError(
                tokenError instanceof Error
                  ? `Could not read subscription status: ${tokenError.message}`
                  : 'Could not read subscription status.',
              );
            }
          }

          stopProfile = onSnapshot(
            doc(firebase.db, 'users', currentUser.uid),
            (snapshot) => {
              if (!active || generation !== identityGeneration) return;
              setProfile(snapshot.exists() ? snapshot.data() : null);
              setProfileLoading(false);
            },
            (profileError) => {
              if (!active || generation !== identityGeneration) return;
              console.error('Could not load the signed-in user profile', profileError);
              setProfileError('Your account profile could not be loaded. Check your connection and try again.');
              setProfileLoading(false);
            },
          );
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
      stopProfile?.();
      stopAuth?.();
    };
  }, []);

  const hasProfile = profile !== null;
  useEffect(() => {
    if (!user || !hasProfile || !servicesRef.current) {
      syncRunRef.current = null;
      setWorkoutSyncing(false);
      return;
    }

    let active = true;
    let running = false;
    let rerunAfterCurrent = false;
    const services = servicesRef.current;
    const sync = async () => {
      if (running) {
        rerunAfterCurrent = true;
        return;
      }
      running = true;
      rerunAfterCurrent = false;
      setWorkoutSyncing(true);
      setWorkoutSyncError(null);
      try {
        const network = await Network.getNetworkStateAsync();
        if (network.isConnected === false || network.isInternetReachable === false) return;
        await syncWorkoutData(services.db, user.uid, hasPremium);
        await refreshSavedRoutines(user.uid);
      } catch (syncError) {
        console.error('Workout data synchronization failed', syncError);
        if (active) {
          setWorkoutSyncError(
            syncError instanceof Error
              ? syncError.message
              : 'Workout data could not be synchronized. It remains saved on this device.',
          );
        }
      } finally {
        running = false;
        if (active) {
          setWorkoutSyncRevision((revision) => revision + 1);
          setWorkoutSyncing(false);
          if (rerunAfterCurrent) void sync();
        }
      }
    };
    syncRunRef.current = sync;
    void sync();
    const subscription = Network.addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void sync();
    });
    const unsubscribeChanges = subscribeWorkoutDataChanges(() => void sync());

    return () => {
      active = false;
      syncRunRef.current = null;
      subscription.remove();
      unsubscribeChanges();
    };
  }, [hasProfile, hasPremium, user]);

  const reloadProfile = useCallback(async () => {
    const services = servicesRef.current;
    if (!services || !user) return;
    setProfileLoading(true);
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
      setProfileError('Your account profile could not be loaded. Check your connection and try again.');
    } finally {
      if (activeUidRef.current === user.uid) setProfileLoading(false);
    }
  }, [user]);

  const retryWorkoutSync = useCallback(async () => {
    await syncRunRef.current?.();
  }, []);

  const refreshEntitlements = useCallback(async () => {
    const currentUser = servicesRef.current?.auth.currentUser;
    if (!currentUser) throw new Error('Sign in before refreshing subscription access.');

    for (let attempt = 0; attempt < ENTITLEMENT_REFRESH_ATTEMPTS; attempt += 1) {
      const tokenResult = await getIdTokenResult(currentUser, true);
      const entitlements = tokenResult.claims.revenueCatEntitlements;
      const isPremium = Array.isArray(entitlements) && entitlements.includes('premium');
      setHasPremium(isPremium);
      if (isPremium) return true;
      if (attempt < ENTITLEMENT_REFRESH_ATTEMPTS - 1) {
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
