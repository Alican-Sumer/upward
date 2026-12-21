import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_900Black_Italic } from '@expo-google-fonts/inter/900Black_Italic';
import { Stack, usePathname } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SPARK_PREVIEW } from '../backend/firebase';
import { AuthProvider, useAuth } from '../components/providers/AuthProvider';
import { ThemeProvider, useTheme } from '../components/providers/ThemeProvider';
import { loadThemePreference } from '../workoutHistory';
import type { ThemePreference } from '../theme';

SplashScreen.preventAutoHideAsync().catch((error) => {
  console.warn('Could not keep the splash screen visible', error);
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_900Black_Italic,
  });
  const [preference, setPreference] = useState<ThemePreference | null>(null);

  useEffect(() => {
    let active = true;
    loadThemePreference()
      .then((storedPreference) => {
        if (active) setPreference(storedPreference);
      })
      .catch((error) => {
        console.warn('Could not load theme preference', error);
        if (active) setPreference('system');
      });
    return () => {
      active = false;
    };
  }, []);

  const ready = (fontsLoaded || fontError !== null) && preference !== null;

  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch((error) => {
      console.warn('Could not hide the splash screen', error);
    });
  }, [ready]);

  if (!ready || preference === null) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider initialPreference={preference}>
        <AuthProvider>
          <AppNavigator />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function AppNavigator() {
  const pathname = usePathname();
  const { colors, isDark } = useTheme();
  const { user, profile, hasPremium, loading, profileLoading, initializationError, profileError } = useAuth();
  const ready = !loading && !profileLoading && !initializationError && !profileError;
  const onboarded = !SPARK_PREVIEW && ready && !!user && profile?.onboarding?.status === 'complete';
  const [startedNavigator, setStartedNavigator] = useState(false);
  const startupSettled = !loading && !profileLoading;
  if (startupSettled && !startedNavigator) setStartedNavigator(true);

  if (!startedNavigator && !startupSettled) {
    return (
      <View style={[styles.startup, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark || pathname !== '/settings' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={ready && !user} redirectTo="index">
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={!SPARK_PREVIEW && ready && !!user} redirectTo="index">
          <Stack.Screen name="account" />
        </Stack.Protected>
        <Stack.Protected guard={!SPARK_PREVIEW && ready && !!user && !onboarded} redirectTo="index">
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded} redirectTo="index">
          <Stack.Screen name="settings" />
          <Stack.Screen name="my-workouts/index" />
          <Stack.Screen name="my-workouts/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && !hasPremium} redirectTo="index">
          <Stack.Screen name="paywall" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && hasPremium} redirectTo="index">
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  startup: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
