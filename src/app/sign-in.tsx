import * as AppleAuthentication from 'expo-apple-authentication';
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
  authErrorMessage,
  createEmailAccount,
  requestAppleCredential,
  resetAccountPassword,
  signInWithProvider,
  signInWithEmail,
  signInWithGoogle,
} from '../backend/auth';
import { SPARK_PREVIEW } from '../backend/firebase';
import { GoogleSignInControl } from '../components/account/GoogleSignInControl';
import { LegalLinks } from '../components/account/LegalLinks';
import { TermsAgreement } from '../components/account/TermsAgreement';
import { useTheme } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

export default function SignInRoute() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (SPARK_PREVIEW || Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync()
      .then(setAppleAvailable)
      .catch((error) => {
        console.error('Could not check Apple sign-in availability', error);
        setErrorMessage('Apple sign-in is currently unavailable.');
      });
  }, []);

  const submitGoogle = useCallback(async () => {
    if (!acceptedTerms) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      setErrorMessage(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [acceptedTerms]);

  async function submitEmail() {
    if (busy || !acceptedTerms) return;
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
    if (busy || !acceptedTerms) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const result = await requestAppleCredential();
      await signInWithProvider(result.credential);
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

  async function resetPassword() {
    setErrorMessage(null);
    setNotice(null);
    try {
      await resetAccountPassword(email);
      setNotice('If an account uses that email, a password reset link will arrive shortly.');
    } catch (error) {
      setErrorMessage(authErrorMessage(error));
    }
  }

  return (
    // Padding on both platforms: Android is edge-to-edge, so the window no longer resizes
    // for the keyboard and the form would sit under it.
    <KeyboardAvoidingView
      behavior="padding"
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
          {SPARK_PREVIEW ? 'Use a test account to check Upward Dev sign-in.' : 'Create an account to start your training and free trial.'}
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
            disabled={busy || !acceptedTerms || email.trim().length === 0 || password.length === 0}
            onPress={() => void submitEmail()}
            style={[styles.primaryButton, (busy || !acceptedTerms) && styles.disabled]}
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

        {!isCreatingAccount && (
          <Pressable accessibilityRole="button" disabled={busy || !email.trim()} onPress={() => void resetPassword()}>
            <Text style={styles.switchModeText}>Reset password</Text>
          </Pressable>
        )}
        {notice && <Text accessibilityLiveRegion="polite" style={styles.subtitle}>{notice}</Text>}

        {!SPARK_PREVIEW && (<>
          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.dividerLine} />
          </View>

          {appleAvailable && (
            <View
              accessibilityElementsHidden={!acceptedTerms || busy}
              importantForAccessibility={!acceptedTerms || busy ? 'no-hide-descendants' : 'auto'}
              pointerEvents={!acceptedTerms || busy ? 'none' : 'auto'}
              style={(!acceptedTerms || busy) && styles.disabled}
            >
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
            </View>
          )}
          <GoogleSignInControl
            busy={busy || !acceptedTerms}
            onPress={() => void submitGoogle()}
            styles={styles}
          />

        </>)}

        <TermsAgreement accepted={acceptedTerms} onToggle={setAcceptedTerms} />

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
        <LegalLinks />
      </ScrollView>
    </KeyboardAvoidingView>
  );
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
    switchMode: { alignSelf: 'center', marginTop: 22, padding: 8 },
    switchModeText: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 14 },
  });
}
