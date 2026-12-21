import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_900Black_Italic } from '@expo-google-fonts/inter/900Black_Italic';
import { Stack, usePathname } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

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
        <AppNavigator />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function AppNavigator() {
  const pathname = usePathname();
  const { colors, isDark } = useTheme();
  const neutralScreen = pathname === '/settings';

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark || !neutralScreen ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
        {/* The start flow has its own back button; a swipe shouldn't skip out of it. */}
        <Stack.Screen name="start" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="my-workouts/index" />
        <Stack.Screen name="my-workouts/[id]" />
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
