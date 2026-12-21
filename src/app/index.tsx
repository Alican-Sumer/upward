import { Redirect } from 'expo-router';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';

import { SPARK_PREVIEW } from '../backend/firebase';
import { signOutAccount } from '../backend/auth';
import { useAuth } from '../components/providers/AuthProvider';
import { useTheme } from '../components/providers/ThemeProvider';

export default function IndexRoute() {
  const { user, profile, hasPremium, loading, profileLoading, initializationError, profileError, reloadProfile } = useAuth();
  const { colors } = useTheme();
  const error = initializationError ?? profileError;

  if (error || loading || profileLoading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        {error ? (
          <>
            <Text accessibilityRole="alert" style={{ color: colors.text }}>{error}</Text>
            {profileError && <Button title="Try again" onPress={() => void reloadProfile()} />}
            {profileError && <Button title="Sign out" onPress={() => void signOutAccount()} />}
          </>
        ) : <ActivityIndicator color={colors.primary} />}
      </View>
    );
  }

  if (!user) return <Redirect href="/sign-in" />;
  if (SPARK_PREVIEW) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Upward Dev connected</Text>
        <Text style={{ color: colors.text }}>{user.email}</Text>
        <Text style={[styles.detail, { color: colors.icon }]}>
          This preview uses live Firebase Auth and Firestore on Spark. Use the local emulator build for onboarding,
          workout sync, and account deletion.
        </Text>
        <Button title="Sign out" onPress={() => void signOutAccount()} />
      </View>
    );
  }
  if (profile?.onboarding?.status !== 'complete') return <Redirect href="/onboarding" />;
  return <Redirect href={hasPremium ? '/workout' : '/paywall'} />;
}

const styles = StyleSheet.create({
  title: { fontSize: 25, fontWeight: '700' },
  detail: { maxWidth: 360, textAlign: 'center', lineHeight: 22 },
  screen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 12 },
});
