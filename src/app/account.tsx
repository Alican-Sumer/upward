import AsyncStorage from '@react-native-async-storage/async-storage';
import { BlurTargetView } from 'expo-blur';
import { Link, Redirect, router } from 'expo-router';
import { EmailAuthProvider, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { type ComponentRef, type ReactNode, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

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
import { googleConfigured } from '../backend/googleCredential';
import { clearMemberPhotos } from '../backend/profile';
import { manageSubscriptionForAccount } from '../backend/revenuecat';
import { LegalLinks } from '../components/account/LegalLinks';
import { BrandFill } from '../components/common/BrandFill';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { HapticPressable } from '../components/common/HapticPressable';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, TrashIcon } from '../components/common/icons';
import { MemberAvatar } from '../components/common/MemberAvatar';
import { accountCacheKey, useAuth } from '../components/providers/AuthProvider';
import { useTheme, useThemedStyles } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';
import { clearDeletedAccountData, clearWorkoutDataUser } from '../workoutHistory';

type Styles = ReturnType<typeof createStyles>;

export default function AccountRoute() {
  const { user, profile } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  /** The email-and-password form under its row, opened with Connect. */
  const [addingPassword, setAddingPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const actionRunning = useRef(false);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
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
      clearMemberPhotos();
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

  const signOut = () => void perform(async () => {
    // signOutAccount also takes this device off the account's push alerts first.
    await signOutAccount();
    clearMemberPhotos();
    router.replace('/start');
  });

  const cancelDelete = () => {
    setDeleting(false);
    setPassword('');
    setError('');
  };

  // Signed out (or the account was just deleted): back to the start screen. The route guard
  // alone doesn't always move off this screen, which left a blank page.
  if (!user) return <Redirect href="/start" />;

  const appleAvailable = Platform.OS === 'ios' || (deleting && Platform.OS === 'web');
  const canManage = !SPARK_PREVIEW && Platform.OS !== 'web' && profile?.onboarding?.status === 'complete';
  const name: string = profile?.displayName || user.displayName || 'You';
  const handle = typeof profile?.handle === 'string' && profile.handle ? profile.handle : null;
  const methodCount = providers.filter((id) => ['apple.com', 'google.com', 'password'].includes(id)).length;

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={styles.screen}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }}
          >
            <View style={styles.header}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                disabled={busy}
                onPress={() => (deleting ? cancelDelete() : router.canGoBack() ? router.back() : router.replace('/'))}
                style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
              >
                <ChevronLeftIcon color={colors.text} />
              </HapticPressable>
              <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.2}>
                {deleting ? 'Delete account' : 'Account'}
              </Text>
              <View style={styles.headerSpacer}>{busy && <ActivityIndicator color={colors.icon} />}</View>
            </View>

            <View style={styles.identity}>
              <View style={styles.identityRing}>
                <MemberAvatar uid={user.uid} name={name} size={60} tone="light" accessible={false} />
              </View>
              <View style={styles.identityCopy}>
                <Text style={styles.identityName} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Text>
                {!!handle && <Text style={styles.identityHandle} numberOfLines={1} maxFontSizeMultiplier={1.2}>@{handle}</Text>}
                {!!user.email && <Text style={styles.identityEmail} numberOfLines={1} maxFontSizeMultiplier={1.2}>{user.email}</Text>}
              </View>
            </View>

            {deleting ? (
              <View style={[styles.card, styles.dangerCard]}>
                <View style={styles.dangerHeader}>
                  <View style={styles.dangerBadge}><TrashIcon color={colors.onPrimary} size={20} /></View>
                  <View style={styles.dangerHeaderCopy}>
                    <Text style={styles.dangerTitle} maxFontSizeMultiplier={1.2}>This can’t be undone</Text>
                    <Text style={styles.dangerSubtitle} maxFontSizeMultiplier={1.2}>Your account, workouts and posts go for good.</Text>
                  </View>
                </View>
                <Text style={styles.body} maxFontSizeMultiplier={1.3}>
                  Confirm with your sign-in method to delete your Upward account and data. Manage any
                  recurring subscription in the store separately.
                </Text>
                {profile?.onboarding?.status === 'complete' && (
                  <Link href="/my-workouts" style={styles.link}>Export your workout history first</Link>
                )}

                <View style={styles.dangerActions}>
                  {apple && appleAvailable && (
                    <DangerButton title="Confirm with Apple and delete" styles={styles} disabled={busy}
                      onPress={() => void perform(async () => {
                        await reauthenticateAndRevokeApple(user);
                        await removeAccount(user);
                      })} />
                  )}
                  {apple && !appleAvailable && (
                    <Text style={styles.body}>
                      To revoke Apple sign-in and delete this account, open Upward on iOS or the web.
                    </Text>
                  )}
                  {!apple && hasPassword && (
                    <>
                      <Text style={styles.fieldLabel} maxFontSizeMultiplier={1.2}>Current password</Text>
                      <TextInput accessibilityLabel="Current password" autoComplete="current-password" secureTextEntry
                        value={password} onChangeText={setPassword} placeholder="Enter your password"
                        placeholderTextColor={colors.iconFaint} style={styles.input} editable={!busy}
                        returnKeyType="done" maxFontSizeMultiplier={1.3} />
                      <DangerButton title="Confirm password and delete" styles={styles} disabled={busy || !password}
                        onPress={() => void perform(async () => {
                          await reauthenticateWithPassword(user, password);
                          await removeAccount(user);
                        })} />
                    </>
                  )}
                  {!apple && google && (
                    <DangerButton
                      title={googleConfigured ? 'Confirm with Google and delete' : 'Google sign-in unavailable in this build'}
                      styles={styles} disabled={busy || !googleConfigured} onPress={googleAction} />
                  )}
                  <HapticPressable accessibilityRole="button" disabled={busy} onPress={cancelDelete}
                    style={({ pressed }) => [styles.plainButton, pressed && styles.plainButtonPressed, busy && styles.disabled]}>
                    <Text style={styles.plainButtonText} maxFontSizeMultiplier={1.2}>Keep my account</Text>
                  </HapticPressable>
                </View>
              </View>
            ) : (
              <>
                <Section title="Sign-in" detail={`${methodCount} of ${appleAvailable || apple ? 3 : 2} connected`} styles={styles}>
                  <MethodRow icon={<MailGlyph color={colors.brandAccent} />} label="Email and password"
                    connected={hasPassword} styles={styles} colors={colors}
                    action={!hasPassword ? {
                      title: addingPassword ? 'Cancel' : 'Connect',
                      accessibilityLabel: addingPassword ? 'Cancel connecting email and password' : 'Connect email and password sign-in',
                      disabled: busy,
                      onPress: () => { setAddingPassword((open) => !open); setPassword(''); setError(''); },
                    } : undefined} />
                  {!hasPassword && addingPassword && (
                    <View style={styles.connectForm}>
                      {!user.email && <TextInput accessibilityLabel="Email for password sign-in" autoComplete="email"
                        autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail}
                        placeholder="Email" placeholderTextColor={colors.iconFaint} style={styles.input} editable={!busy}
                        maxFontSizeMultiplier={1.3} />}
                      <TextInput accessibilityLabel="New password" autoComplete="new-password" secureTextEntry
                        value={password} onChangeText={setPassword} placeholder="New password (8+ characters)"
                        placeholderTextColor={colors.iconFaint} style={styles.input} editable={!busy}
                        maxFontSizeMultiplier={1.3} />
                      <PrimaryButton title="Connect email and password" styles={styles}
                        disabled={busy || (!user.email && !email.trim()) || password.length < 8}
                        onPress={() => void perform(async () => {
                          await linkProviderCredential(user, EmailAuthProvider.credential(user.email ?? email.trim(), password));
                          setPassword('');
                          setAddingPassword(false);
                          setMessage('Email and password connected.');
                        })} />
                    </View>
                  )}
                  <View style={styles.divider} />
                  <MethodRow icon={<GoogleGlyph />} label="Google" connected={google} styles={styles} colors={colors}
                    action={!google ? {
                      title: googleConfigured ? 'Connect' : 'Unavailable',
                      accessibilityLabel: 'Connect Google sign-in',
                      disabled: busy || !googleConfigured,
                      onPress: googleAction,
                    } : undefined} />
                  {(apple || appleAvailable) && (
                    <>
                      <View style={styles.divider} />
                      <MethodRow icon={<AppleGlyph color={colors.text} />} label="Apple" connected={apple}
                        styles={styles} colors={colors}
                        action={!apple ? {
                          title: 'Connect',
                          accessibilityLabel: 'Connect Apple sign-in',
                          disabled: busy,
                          onPress: () => void perform(async () => {
                            const { credential } = await requestAppleCredential();
                            await linkProviderCredential(user, credential);
                            setMessage('Apple sign-in connected.');
                          }),
                        } : undefined} />
                    </>
                  )}
                </Section>

                {canManage && (
                  <Section title="Subscription" styles={styles}>
                    <NavRow icon={<CardGlyph color={colors.brandAccent} />} title="Manage subscription"
                      detail="Plan, billing and renewals" styles={styles} colors={colors} disabled={busy}
                      onPress={() => void perform(async () => {
                        await manageSubscriptionForAccount(user.uid);
                      })} />
                  </Section>
                )}

                <Section title="Account" styles={styles}>
                  <NavRow icon={<SignOutGlyph color={colors.brandAccent} />} title="Sign out" styles={styles}
                    colors={colors} disabled={busy} onPress={() => setConfirmingSignOut(true)} />
                  {!SPARK_PREVIEW && (
                    <>
                      <View style={styles.divider} />
                      <NavRow icon={<TrashIcon color={colors.danger} size={18} />} title="Delete account"
                        detail="Permanently remove your account and data" danger styles={styles} colors={colors}
                        disabled={busy}
                        onPress={() => { setDeleting(true); setPassword(''); setError(''); setMessage(''); }} />
                    </>
                  )}
                </Section>
              </>
            )}
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
            <View style={styles.legal}><LegalLinks color={colors.icon} /></View>
          </ScrollView>
        </KeyboardAvoidingView>
      </BlurTargetView>
      <ConfirmDialog
        visible={confirmingSignOut}
        title="Sign out?"
        detail="You can sign back in anytime."
        confirmLabel="Sign Out"
        blurTarget={blurTarget}
        onCancel={() => setConfirmingSignOut(false)}
        onConfirm={() => {
          setConfirmingSignOut(false);
          signOut();
        }}
      />
    </View>
  );
}

function Section({ title, detail, children, styles }: {
  title: string;
  detail?: string;
  children: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle} maxFontSizeMultiplier={1.2}>{title}</Text>
        {!!detail && <Text style={styles.sectionDetail} maxFontSizeMultiplier={1.2}>{detail}</Text>}
      </View>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function IconTile({ children, danger, styles }: { children: ReactNode; danger?: boolean; styles: Styles }) {
  return <View style={[styles.iconTile, danger && styles.iconTileDanger]}>{children}</View>;
}

function MethodRow({ icon, label, connected, action, styles, colors }: {
  icon: ReactNode;
  label: string;
  connected: boolean;
  action?: { title: string; accessibilityLabel: string; disabled: boolean; onPress: () => void };
  styles: Styles;
  colors: ThemeColors;
}) {
  return (
    <View style={styles.row} accessible={!action}
      accessibilityLabel={!action ? `${label}, ${connected ? 'connected' : 'not connected'}` : undefined}>
      <IconTile styles={styles}>{icon}</IconTile>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle} maxFontSizeMultiplier={1.25}>{label}</Text>
        {!connected && !action && <Text style={styles.rowDetail}>Not connected</Text>}
      </View>
      {connected ? (
        <View style={styles.connected}>
          <View style={styles.connectedDot}><CheckIcon color={colors.onPrimary} size={10} /></View>
          <Text style={styles.connectedText} maxFontSizeMultiplier={1.2}>Connected</Text>
        </View>
      ) : action ? (
        <HapticPressable accessibilityRole="button" accessibilityLabel={action.accessibilityLabel}
          disabled={action.disabled} onPress={action.onPress} hitSlop={6}
          style={({ pressed }) => [styles.connectButton, pressed && styles.connectButtonPressed, action.disabled && styles.disabled]}>
          <Text style={styles.connectText} maxFontSizeMultiplier={1.2}>{action.title}</Text>
        </HapticPressable>
      ) : null}
    </View>
  );
}

function NavRow({ icon, title, detail, onPress, disabled, danger, styles, colors }: {
  icon: ReactNode;
  title: string;
  detail?: string;
  onPress: () => void;
  disabled: boolean;
  danger?: boolean;
  styles: Styles;
  colors: ThemeColors;
}) {
  return (
    <HapticPressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && (danger ? styles.rowPressedDanger : styles.rowPressed), disabled && styles.disabled]}>
      <IconTile danger={danger} styles={styles}>{icon}</IconTile>
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, danger && styles.dangerText]} maxFontSizeMultiplier={1.25}>{title}</Text>
        {!!detail && <Text style={styles.rowDetail} maxFontSizeMultiplier={1.2}>{detail}</Text>}
      </View>
      <ChevronRightIcon color={danger ? colors.danger : colors.iconFaint} />
    </HapticPressable>
  );
}

function PrimaryButton({ title, onPress, disabled, styles }: {
  title: string;
  onPress: () => void;
  disabled: boolean;
  styles: Styles;
}) {
  return (
    <HapticPressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed, disabled && styles.disabled]}>
      {!disabled && <BrandFill style={StyleSheet.absoluteFill} />}
      <Text style={[styles.primaryButtonText, disabled && styles.primaryButtonTextDisabled]} maxFontSizeMultiplier={1.2}>{title}</Text>
    </HapticPressable>
  );
}

function DangerButton({ title, onPress, disabled, styles }: {
  title: string;
  onPress: () => void;
  disabled: boolean;
  styles: Styles;
}) {
  return (
    <HapticPressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.dangerButton, pressed && styles.dangerButtonPressed, disabled && styles.disabled]}>
      <Text style={styles.dangerButtonText} maxFontSizeMultiplier={1.2}>{title}</Text>
    </HapticPressable>
  );
}

// --- Row glyphs ------------------------------------------------------------------------------

function MailGlyph({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 20 20" fill="none">
      <Rect x={2.2} y={4.2} width={15.6} height={11.6} rx={2.6} stroke={color} strokeWidth={1.6} />
      <Path d="M3 5.6l7 5 7-5" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Google's four-colour G. */
function GoogleGlyph() {
  return (
    <Svg width={18} height={18} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

function AppleGlyph({ color }: { color: string }) {
  return (
    <Svg width={17} height={18} viewBox="0 0 17 20">
      <Path
        fill={color}
        d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM11.6 3c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.3 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z"
      />
    </Svg>
  );
}

function CardGlyph({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 20 20" fill="none">
      <Rect x={2} y={4.2} width={16} height={11.6} rx={2.4} stroke={color} strokeWidth={1.6} />
      <Path d="M2 8h16M5.5 12.4h3" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
    </Svg>
  );
}

function SignOutGlyph({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 20 20" fill="none">
      <Path d="M8 3.5H5.2A2.2 2.2 0 0 0 3 5.7v8.6a2.2 2.2 0 0 0 2.2 2.2H8" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <Path d="M12.5 6.5L16 10l-3.5 3.5M16 10H7.5" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    screen: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background },
    header: {
      height: 48,
      marginBottom: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    backButtonPressed: { backgroundColor: colors.tilePressed },
    title: { fontFamily: fonts.semiBold, fontSize: 21, letterSpacing: -0.4, color: colors.text },
    headerSpacer: { width: 42, alignItems: 'center' },

    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: 8,
      padding: 16,
      borderRadius: 24,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    identityRing: {
      padding: 2,
      borderRadius: 34,
      borderWidth: 2,
      borderColor: colors.brandBorder,
    },
    identityCopy: { flex: 1, gap: 2 },
    identityName: { fontFamily: fonts.semiBold, fontSize: 19, letterSpacing: -0.4, color: colors.text },
    identityHandle: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.brandAccent },
    identityEmail: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },

    section: { marginTop: 24 },
    sectionHeader: {
      marginBottom: 10,
      paddingHorizontal: 4,
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
    },
    sectionTitle: { fontFamily: fonts.semiBold, fontSize: 18, letterSpacing: -0.4, color: colors.text },
    sectionDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    card: {
      overflow: 'hidden',
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    row: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    rowPressed: { backgroundColor: colors.tilePressed },
    rowPressedDanger: { backgroundColor: colors.brandTint },
    rowCopy: { flex: 1, gap: 2 },
    rowTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
    rowDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    iconTile: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    iconTileDanger: { backgroundColor: 'rgba(255, 59, 78, 0.12)' },
    divider: { height: StyleSheet.hairlineWidth, marginLeft: 62, backgroundColor: colors.surfaceBorder },
    connected: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    connectedDot: {
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      backgroundColor: colors.success,
    },
    connectedText: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },
    connectButton: {
      height: 34,
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: 17,
      borderWidth: 1,
      borderColor: colors.brandBorder,
      backgroundColor: colors.brandTint,
    },
    connectButtonPressed: { backgroundColor: colors.tilePressed },
    connectText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.brandAccent },
    connectForm: { gap: 10, paddingLeft: 62, paddingRight: 14, paddingBottom: 16 },

    fieldLabel: { marginTop: 4, fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.text },
    input: {
      minHeight: 52,
      paddingHorizontal: 14,
      borderRadius: 16,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.tile,
      fontFamily: fonts.medium,
      fontSize: 16,
      color: colors.text,
    },
    primaryButton: {
      height: 50,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 25,
      backgroundColor: colors.tile,
    },
    primaryButtonText: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.onPrimary },
    primaryButtonTextDisabled: { color: colors.iconFaint },
    buttonPressed: { transform: [{ scale: 0.98 }] },

    dangerCard: { marginTop: 24, padding: 18, gap: 12, borderColor: colors.danger },
    dangerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    dangerBadge: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
      backgroundColor: colors.danger,
      boxShadow: `0 8px 20px ${colors.dangerShadow}`,
    },
    dangerHeaderCopy: { flex: 1, gap: 2 },
    dangerTitle: { fontFamily: fonts.semiBold, fontSize: 18, letterSpacing: -0.3, color: colors.danger },
    dangerSubtitle: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },
    dangerText: { color: colors.danger },
    dangerActions: { marginTop: 4, gap: 12 },
    dangerButton: {
      minHeight: 56,
      paddingHorizontal: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 28,
      borderCurve: 'continuous',
      backgroundColor: colors.danger,
      boxShadow: `0 10px 26px ${colors.dangerShadow}`,
    },
    dangerButtonPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.dangerPressed },
    dangerButtonText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary, textAlign: 'center' },
    plainButton: {
      height: 52,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 26,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    plainButtonPressed: { backgroundColor: colors.tilePressed },
    plainButtonText: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },

    body: { fontFamily: fonts.medium, color: colors.icon, fontSize: 14.5, lineHeight: 21 },
    link: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.brandAccent },
    disabled: { opacity: 0.5 },
    error: { marginTop: 16, fontFamily: fonts.medium, fontSize: 14.5, color: colors.danger, textAlign: 'center' },
    message: { marginTop: 16, fontFamily: fonts.medium, fontSize: 14.5, color: colors.icon, textAlign: 'center' },
    legal: { marginTop: 12, alignItems: 'center' },
  });
}
