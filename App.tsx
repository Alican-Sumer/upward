import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_900Black_Italic } from '@expo-google-fonts/inter/900Black_Italic';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { BlurTargetView } from 'expo-blur';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { HomeScreen } from './src/HomeScreen';
import { LeaderboardScreen } from './src/LeaderboardScreen';
import { StartWorkoutMenu } from './src/StartWorkoutMenu';
import { TabBar, tabBarBottomOffset, type TabName } from './src/TabBar';

SplashScreen.preventAutoHideAsync();

export default function App() {
  const [loaded, error] = useFonts({
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_900Black_Italic,
  });
  const ready = loaded || error !== null;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Tabs />
    </SafeAreaProvider>
  );
}

function Tabs() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<TabName>('Workout');
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        {/* Discover has no screen yet, so it keeps showing the workout home. */}
        {tab === 'Rankings' ? (
          <LeaderboardScreen />
        ) : (
          <HomeScreen onStartWorkout={() => setStartMenuOpen(true)} />
        )}
        <TabBar
          bottom={tabBarBottomOffset(insets.bottom)}
          active={tab}
          onChange={(next) => {
            if (next !== 'Discover') setTab(next);
          }}
        />
      </BlurTargetView>
      <StartWorkoutMenu
        visible={startMenuOpen}
        onClose={() => setStartMenuOpen(false)}
        blurTarget={blurTarget}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
