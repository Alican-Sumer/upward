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
import { BadgeWatcher } from '../components/badges/BadgeWatcher';
import { AuthProvider, useAuth } from '../components/providers/AuthProvider';
import { PushProvider } from '../components/providers/PushProvider';
import { ThemeProvider, useTheme } from '../components/providers/ThemeProvider';
import { InAppBannerHost } from '../notifications/InAppBannerHost';
import { loadThemePreference } from '../workoutHistory';
import type { ThemePreference } from '../theme';
import { WidgetSyncProvider } from '../widgets/WidgetSyncProvider';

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
          <PushProvider>
            <AppNavigator />
            <BadgeWatcher />
            <WidgetSyncProvider />
            <InAppBannerHost />
          </PushProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

// Screens on the plain background, which need dark status bar text in light mode.
const LIGHT_SCREENS = /^\/(settings|friends|follows\/|post\/)/;

function AppNavigator() {
  const pathname = usePathname();
  const { colors, isDark } = useTheme();
  const { user, profile, loading, profileLoading, initializationError, profileError, hasAccess, emailConfirmationRequired } = useAuth();
  const ready = !loading && !profileLoading && !initializationError && !profileError;
  const onboarded = !SPARK_PREVIEW && ready && !!user && !emailConfirmationRequired && profile?.onboarding?.status === 'complete';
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
      <StatusBar style={isDark || !LIGHT_SCREENS.test(pathname) ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        {/*
          New users answer the questions first and create their account at the end, so the
          start flow is open to anyone who hasn't finished onboarding. It's also open to the
          signed-in when they replay it from Settings.
        */}
        <Stack.Protected guard={!SPARK_PREVIEW} redirectTo="index">
          <Stack.Screen name="start" options={{ gestureEnabled: false, animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={SPARK_PREVIEW && ready && !user} redirectTo="index">
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={!SPARK_PREVIEW && ready && !!user} redirectTo="index">
          <Stack.Screen name="account" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && hasAccess} redirectTo="index">
          <Stack.Screen name="settings" />
          <Stack.Screen name="my-workouts/index" />
          <Stack.Screen name="my-workouts/[id]" />
          <Stack.Screen name="my-workouts/day/[key]" />
        </Stack.Protected>
        <Stack.Protected guard={onboarded && hasAccess} redirectTo="index">
          <Stack.Screen name="edit-profile" />
          <Stack.Screen name="badges" />
          <Stack.Screen name="records" />
          <Stack.Screen name="friends" />
          <Stack.Screen name="follows/[uid]" />
          <Stack.Screen name="post/[id]" />
          <Stack.Screen name="user/[uid]" />
        </Stack.Protected>
        {/*
          Both stay open once onboarded; the paywall and the tabs move the user between
          themselves when access changes. Guarding them on access itself would swap both
          guards in one render (skip, purchase) and strand the navigator on a blank screen.
        */}
        <Stack.Protected guard={onboarded} redirectTo="index">
          <Stack.Screen name="paywall" options={{ gestureEnabled: false, animation: 'fade' }} />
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
