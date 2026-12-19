import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_900Black_Italic } from '@expo-google-fonts/inter/900Black_Italic';
import { router, Stack, usePathname, type Href } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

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
  const {
    user,
    profile,
    hasPremium,
    loading,
    profileLoading,
    initialized,
    initializationError,
    profileError,
    reloadProfile,
  } = useAuth();
  const neutralScreen = pathname === '/settings';
  const onboardingComplete = profile?.onboarding?.status === 'complete';
  const hasExpiredHistoryAccess = pathname.startsWith('/my-workouts');
  let redirectPath: Href | null = null;
  if (!loading && !initializationError && !profileLoading) {
    if (!user && pathname !== '/sign-in') redirectPath = '/sign-in';
    else if (user && !onboardingComplete && pathname !== '/onboarding') redirectPath = '/onboarding';
    else if (
      user &&
      onboardingComplete &&
      !hasPremium &&
      !hasExpiredHistoryAccess &&
      pathname !== '/paywall' &&
      pathname !== '/social-consent' &&
      pathname !== '/settings'
    ) {
      redirectPath = '/paywall';
    } else if (
      user &&
      onboardingComplete &&
      hasPremium &&
      (pathname === '/sign-in' || pathname === '/onboarding' || pathname === '/paywall')
    ) {
      redirectPath = '/workout';
    }
  }

  useEffect(() => {
    if (redirectPath) router.replace(redirectPath);
  }, [redirectPath]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark || !neutralScreen ? 'light' : 'dark'} />
      {initializationError ? (
        <View style={styles.gate}>
          <Text style={[styles.gateTitle, { color: colors.text }]}>Connect Firebase</Text>
          <Text style={[styles.gateMessage, { color: colors.icon }]}>{initializationError}</Text>
          <Text style={[styles.gateMessage, { color: colors.icon }]}>
            Copy .env.example to .env and add your Firebase app configuration to continue.
          </Text>
        </View>
      ) : profileError ? (
        <View style={styles.gate}>
          <Text style={[styles.gateTitle, { color: colors.text }]}>Could not load your account</Text>
          <Text style={[styles.gateMessage, { color: colors.icon }]}>{profileError}</Text>
          <Pressable onPress={() => void reloadProfile()} style={styles.gateButton}>
            <Text style={styles.gateButtonText}>Try again</Text>
          </Pressable>
        </View>
      ) : loading || !initialized || (user && profileLoading) || redirectPath ? (
        <View style={styles.gate}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="paywall" />
        <Stack.Screen name="social-consent" />
        <Stack.Screen name="my-workouts/index" />
        <Stack.Screen name="my-workouts/[id]" />
      </Stack>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 12 },
  gateTitle: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  gateMessage: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  gateButton: { marginTop: 8, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 18, backgroundColor: '#3F8EF8' },
  gateButtonText: { color: '#FFFFFF', fontWeight: '600' },
});
