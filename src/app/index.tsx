import { Redirect } from 'expo-router';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';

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
  if (profile?.onboarding?.status !== 'complete') return <Redirect href="/onboarding" />;
  return <Redirect href={hasPremium ? '/workout' : '/paywall'} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 12 },
});
