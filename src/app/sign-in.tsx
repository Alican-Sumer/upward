import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Google from 'expo-auth-session/providers/google';
import { FirebaseError } from 'firebase/app';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  createEmailAccount,
  signInWithAppleIdentityToken,
  signInWithEmail,
  signInWithGoogleIdToken,
} from '../backend/auth';
import { useTheme } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
const ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '';

export default function SignInRoute() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync()
      .then(setAppleAvailable)
      .catch((error) => {
        console.error('Could not check Apple sign-in availability', error);
        setErrorMessage('Apple sign-in is currently unavailable.');
      });
  }, []);

  const finishGoogleSignIn = useCallback(async (idToken: string) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await signInWithGoogleIdToken(idToken);
    } catch (error) {
      setErrorMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, []);

  async function submitEmail() {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      if (isCreatingAccount) await createEmailAccount(email, password);
      else await signInWithEmail(email, password);
    } catch (error) {
      setErrorMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitApple() {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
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
      await signInWithAppleIdentityToken(result.identityToken, rawNonce);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ERR_REQUEST_CANCELED'
      ) {
        return;
      }
      setErrorMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.screen, { paddingTop: insets.top + 24 }]}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.eyebrow}>UPWARD</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {isCreatingAccount ? 'Create your account' : 'Welcome back'}
        </Text>
        <Text style={styles.subtitle}>
          Create an account to start your training and free trial.
        </Text>

        <View style={styles.form}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.icon}
            style={styles.input}
            textContentType="emailAddress"
            value={email}
          />
          <Text style={styles.label}>Password</Text>
          <TextInput
            accessibilityLabel="Password"
            autoCapitalize="none"
            autoComplete={isCreatingAccount ? 'new-password' : 'current-password'}
            onChangeText={setPassword}
            placeholder={isCreatingAccount ? 'At least 8 characters' : 'Your password'}
            placeholderTextColor={colors.icon}
            secureTextEntry
            style={styles.input}
            textContentType={isCreatingAccount ? 'newPassword' : 'password'}
            value={password}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy || email.trim().length === 0 || password.length === 0}
            onPress={() => void submitEmail()}
            style={[styles.primaryButton, busy && styles.disabled]}
          >
            {busy ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryButtonText}>
                {isCreatingAccount ? 'Create account' : 'Sign in with email'}
              </Text>
            )}
          </Pressable>
        </View>

        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>or continue with</Text>
          <View style={styles.dividerLine} />
        </View>

        {appleAvailable && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonStyle={
              colors.background === '#FFFFFF'
                ? AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                : AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
            }
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            cornerRadius={16}
            onPress={() => void submitApple()}
            style={styles.appleButton}
          />
        )}
        <GoogleSignInControl
          busy={busy}
          onError={setErrorMessage}
          onIdToken={finishGoogleSignIn}
          styles={styles}
        />

        {errorMessage && (
          <Text accessibilityRole="alert" style={styles.error}>
            {errorMessage}
          </Text>
        )}

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => {
            setIsCreatingAccount((current) => !current);
            setErrorMessage(null);
          }}
          style={styles.switchMode}
        >
          <Text style={styles.switchModeText}>
            {isCreatingAccount ? 'Already have an account? Sign in' : 'New to Upward? Create account'}
          </Text>
        </Pressable>
        <Text style={styles.legal}>
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type SignInStyles = ReturnType<typeof createStyles>;

type GoogleSignInControlProps = {
  busy: boolean;
  onError: (message: string | null) => void;
  onIdToken: (idToken: string) => Promise<void>;
  styles: SignInStyles;
};

function GoogleSignInControl(props: GoogleSignInControlProps) {
  const clientId =
    Platform.OS === 'ios'
      ? IOS_CLIENT_ID
      : Platform.OS === 'android'
        ? ANDROID_CLIENT_ID
        : WEB_CLIENT_ID;

  if (!clientId) {
    const requiredVariable =
      Platform.OS === 'ios'
        ? 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'
        : Platform.OS === 'android'
          ? 'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID'
          : 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID';

    return (
      <>
        <Pressable
          accessibilityRole="button"
          disabled
          style={[props.styles.secondaryButton, props.styles.disabled]}
        >
          <Text style={props.styles.secondaryButtonText}>Google sign-in not configured</Text>
        </Pressable>
        <Text style={props.styles.configurationHint}>
          Set {requiredVariable} in your local environment to enable Google sign-in.
        </Text>
      </>
    );
  }

  return <ConfiguredGoogleSignInControl {...props} />;
}

function ConfiguredGoogleSignInControl({
  busy,
  onError,
  onIdToken,
  styles,
}: GoogleSignInControlProps) {
  const [request, response, promptGoogle] = Google.useAuthRequest({
    webClientId: WEB_CLIENT_ID || undefined,
    iosClientId: IOS_CLIENT_ID || undefined,
    androidClientId: ANDROID_CLIENT_ID || undefined,
  });

  useEffect(() => {
    if (response?.type !== 'success') return;
    const idToken = response.authentication?.idToken ?? response.params.id_token;
    if (!idToken) {
      onError('Google sign-in did not return an identity token. Check OAuth configuration.');
      return;
    }
    void onIdToken(idToken);
  }, [onError, onIdToken, response]);

  function startGoogle() {
    if (!request) return;
    onError(null);
    void promptGoogle().catch((error) => onError(authErrorMessage(error)));
  }

  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || !request}
      onPress={startGoogle}
      style={[styles.secondaryButton, busy && styles.disabled]}
    >
      <Text style={styles.secondaryButtonText}>
        {request ? 'Continue with Google' : 'Preparing Google sign-in…'}
      </Text>
    </Pressable>
  );
}

function authErrorMessage(error: unknown): string {
  if (error instanceof FirebaseError) {
    if (error.code === 'auth/invalid-email') return 'Enter a valid email address.';
    if (error.code === 'auth/weak-password') return 'Choose a stronger password.';
    if (error.code === 'auth/invalid-credential') return 'Email or password is incorrect.';
    if (error.code === 'auth/email-already-in-use') return 'An account already uses this email. Sign in instead.';
    if (error.code === 'auth/account-exists-with-different-credential') {
      return 'This email uses another sign-in method. Sign in with that method to connect your account.';
    }
    if (error.code === 'auth/network-request-failed') return 'Check your internet connection and try again.';
  }
  return error instanceof Error ? error.message : 'Sign-in failed. Please try again.';
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24 },
    eyebrow: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 13, letterSpacing: 2 },
    title: { marginTop: 16, color: colors.text, fontFamily: fonts.semiBold, fontSize: 30, letterSpacing: -0.8 },
    subtitle: { marginTop: 8, color: colors.icon, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
    form: { marginTop: 30, gap: 10 },
    label: { marginTop: 6, color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
    input: {
      minHeight: 52,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      paddingHorizontal: 16,
      color: colors.text,
      fontFamily: fonts.medium,
      backgroundColor: colors.surface,
    },
    primaryButton: {
      minHeight: 52,
      marginTop: 8,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 18,
      backgroundColor: colors.primary,
    },
    primaryButtonText: { color: colors.onPrimary, fontFamily: fonts.semiBold, fontSize: 15 },
    divider: { marginVertical: 22, flexDirection: 'row', alignItems: 'center', gap: 12 },
    dividerLine: { flex: 1, height: 1, backgroundColor: colors.surfaceBorder },
    dividerText: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12 },
    appleButton: { width: '100%', height: 50 },
    secondaryButton: {
      minHeight: 52,
      marginTop: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    secondaryButtonText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 15 },
    disabled: { opacity: 0.6 },
    error: { marginTop: 14, color: colors.danger, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
    configurationHint: { marginTop: 8, color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 },
    switchMode: { alignSelf: 'center', marginTop: 22, padding: 8 },
    switchModeText: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 14 },
    legal: { marginTop: 18, color: colors.icon, fontFamily: fonts.medium, fontSize: 11, lineHeight: 16, textAlign: 'center' },
  });
}
