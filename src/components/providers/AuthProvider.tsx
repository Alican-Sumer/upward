import {
  getIdTokenResult,
  onIdTokenChanged,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, type DocumentData } from 'firebase/firestore';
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

type AuthContextValue = {
  user: User | null;
  profile: DocumentData | null;
  hasPremium: boolean;
  loading: boolean;
  profileLoading: boolean;
  initialized: boolean;
  initializationError: string | null;
  profileError: string | null;
  reloadProfile: () => Promise<void>;
  refreshEntitlements: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const servicesRef = useRef<FirebaseServices | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<DocumentData | null>(null);
  const [hasPremium, setHasPremium] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [initializationError, setInitializationError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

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
            setProfileLoading(false);
            return;
          }

          setProfileLoading(true);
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

  const reloadProfile = useCallback(async () => {
    const services = servicesRef.current;
    if (!services || !user) return;
    setProfileLoading(true);
    setProfileError(null);
    try {
      const snapshot = await getDoc(doc(services.db, 'users', user.uid));
      setProfile(snapshot.exists() ? snapshot.data() : null);
    } catch (loadError) {
      console.error('Could not reload the signed-in user profile', loadError);
      setProfileError('Your account profile could not be loaded. Check your connection and try again.');
    } finally {
      setProfileLoading(false);
    }
  }, [user]);

  const refreshEntitlements = useCallback(async () => {
    const currentUser = servicesRef.current?.auth.currentUser;
    if (!currentUser) return;
    const tokenResult = await getIdTokenResult(currentUser, true);
    const entitlements = tokenResult.claims.revenueCatEntitlements;
    setHasPremium(Array.isArray(entitlements) && entitlements.includes('premium'));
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
      reloadProfile,
      refreshEntitlements,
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
      reloadProfile,
      refreshEntitlements,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
