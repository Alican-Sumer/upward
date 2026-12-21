import AsyncStorage from '@react-native-async-storage/async-storage';
import { Link, router } from 'expo-router';
import { EmailAuthProvider, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  authErrorMessage,
  linkGoogleAccount,
  linkProviderCredential,
  reauthenticateAndRevokeApple,
  reauthenticateWithGoogle,
  reauthenticateWithPassword,
  requestAppleCredential,
  signOutAccount,
} from '../backend/auth';
import { getFirebaseServices, SPARK_PREVIEW } from '../backend/firebase';
import { manageSubscriptionForAccount } from '../backend/revenuecat';
import { GoogleSignInControl } from '../components/account/GoogleSignInControl';
import { LegalLinks } from '../components/account/LegalLinks';
import { accountCacheKey, useAuth } from '../components/providers/AuthProvider';
import { useTheme } from '../components/providers/ThemeProvider';
import type { ThemeColors } from '../theme';
import { clearDeletedAccountData, clearWorkoutDataUser } from '../workoutHistory';

export default function AccountRoute() {
  const { user, profile } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = createStyles(colors);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const actionRunning = useRef(false);
  const providers = user?.providerData.map((provider) => provider.providerId) ?? [];
  const apple = providers.includes('apple.com');
  const google = providers.includes('google.com');
  const hasPassword = providers.includes('password');

  const perform = useCallback(async (action: () => Promise<void>) => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await action();
    } catch (actionError) {
      setError(authErrorMessage(actionError));
    } finally {
      actionRunning.current = false;
      setBusy(false);
    }
  }, []);

  const removeAccount = useCallback(async (account: User) => {
    const { auth, functions } = getFirebaseServices();
    if (auth.currentUser !== account) throw new Error('The signed-in account changed.');
    await account.getIdToken(true);
    await httpsCallable(functions, 'deleteAccount', { timeout: 300_000 })({ confirmation: true });
    if (auth.currentUser === account) clearWorkoutDataUser();
    try {
      await clearDeletedAccountData(account.uid);
      await AsyncStorage.multiRemove([accountCacheKey(account.uid), `upward:onboarding:${account.uid}`]);
    } finally {
      if (auth.currentUser === account) await signOutAccount();
    }
  }, []);

  const googleAction = () => void perform(async () => {
    if (!user) return;
    if (deleting) {
      if (await reauthenticateWithGoogle(user)) await removeAccount(user);
    } else {
      if (await linkGoogleAccount(user)) setMessage('Google sign-in connected.');
    }
  });

  if (!user) return null;

  const appleAvailable = Platform.OS === 'ios' || (deleting && Platform.OS === 'web');
  const canManage = !SPARK_PREVIEW && Platform.OS !== 'web' && profile?.onboarding?.status === 'complete';
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 24 }]}>
      <Action title="Back" styles={styles} disabled={busy}
        onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
      <Text accessibilityRole="header" style={styles.title}>{deleting ? 'Delete account' : 'Account'}</Text>
      {user.email && <Text style={styles.body}>{user.email}</Text>}
      {deleting ? (
        <>
          <Text style={styles.body}>This permanently deletes your Upward account and data. Confirm with your sign-in method. Manage any recurring subscription in the store separately.</Text>
          {profile?.onboarding?.status === 'complete' && (
            <Link href="/my-workouts" style={styles.link}>Export your workout history</Link>
          )}
          {apple && appleAvailable && <Action title="Confirm with Apple and delete" styles={styles} disabled={busy}
            onPress={() => void perform(async () => {
            await reauthenticateAndRevokeApple(user);
            await removeAccount(user);
          })} />}
          {apple && !appleAvailable && <Text style={styles.body}>To revoke Apple sign-in and delete this account, open Upward on iOS or the web.</Text>}
          {!apple && hasPassword && (
            <>
              <TextInput accessibilityLabel="Current password" autoComplete="current-password" secureTextEntry
                value={password} onChangeText={setPassword} placeholder="Current password"
                placeholderTextColor={colors.icon} style={styles.input} />
              <Action title="Confirm password and delete" styles={styles} disabled={busy || !password}
                onPress={() => void perform(async () => {
                await reauthenticateWithPassword(user, password);
                await removeAccount(user);
              })} />
            </>
          )}
          {!apple && google && <GoogleSignInControl busy={busy} label="Confirm with Google and delete"
            onPress={googleAction} styles={styles} />}
          <Action title="Cancel" styles={styles} disabled={busy}
            onPress={() => { setDeleting(false); setPassword(''); setError(''); }} />
        </>
      ) : (
        <>
          <Text style={styles.body}>Connected sign-in methods: {providers.map((provider) => ({
            'apple.com': 'Apple', 'google.com': 'Google', password: 'Email and password',
          })[provider] ?? provider).join(', ')}</Text>
          {!google && <GoogleSignInControl busy={busy} label="Connect Google sign-in"
            onPress={googleAction} styles={styles} />}
          {!apple && appleAvailable && <Action title="Connect Apple sign-in" styles={styles} disabled={busy}
            onPress={() => void perform(async () => {
            const { credential } = await requestAppleCredential();
            await linkProviderCredential(user, credential);
            setMessage('Apple sign-in connected.');
          })} />}
          {!hasPassword && (
            <>
              {!user.email && <TextInput accessibilityLabel="Email for password sign-in" autoComplete="email"
                autoCapitalize="none" value={email} onChangeText={setEmail} placeholder="Email"
                placeholderTextColor={colors.icon} style={styles.input} />}
              <TextInput accessibilityLabel="New password" autoComplete="new-password" secureTextEntry
                value={password} onChangeText={setPassword} placeholder="New password"
                placeholderTextColor={colors.icon} style={styles.input} />
              <Action title="Connect email and password" styles={styles}
                disabled={busy || (!user.email && !email.trim()) || password.length < 8}
                onPress={() => void perform(async () => {
                await linkProviderCredential(user, EmailAuthProvider.credential(user.email ?? email.trim(), password));
                setPassword('');
                setMessage('Email and password connected.');
              })} />
            </>
          )}
          {canManage && <Action title="Manage subscription" styles={styles} disabled={busy}
            onPress={() => void perform(async () => {
            await manageSubscriptionForAccount(user.uid);
          })} />}
          <Action title="Sign out" styles={styles} disabled={busy} onPress={() => void perform(signOutAccount)} />
          {!SPARK_PREVIEW && <Action title="Delete account" styles={styles} disabled={busy}
            onPress={() => { setDeleting(true); setPassword(''); setError(''); }} />}
        </>
      )}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}
      <LegalLinks />
    </ScrollView>
  );
}

function Action({ title, onPress, disabled, styles }: {
  title: string;
  onPress: () => void;
  disabled: boolean;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.secondaryButton, disabled && styles.disabled]}>
      <Text style={styles.secondaryButtonText}>{title}</Text>
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 24, gap: 14 },
    title: { color: colors.text, fontSize: 30, fontWeight: '700' },
    body: { color: colors.icon, fontSize: 15, lineHeight: 22 },
    secondaryButton: { backgroundColor: colors.surface, padding: 14, borderRadius: 12 },
    secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
    configurationHint: { color: colors.icon, fontSize: 13 },
    input: { color: colors.text, padding: 14, borderWidth: 1, borderColor: colors.surfaceBorder, borderRadius: 12 },
    disabled: { opacity: 0.5 },
    link: { color: colors.primary },
    error: { color: colors.text, fontSize: 15 },
  });
}
