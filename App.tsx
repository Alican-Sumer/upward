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

import { ActiveWorkoutScreen } from './src/components/workout/ActiveWorkoutScreen';
import { CreateRoutineScreen } from './src/components/workout/CreateRoutineScreen';
import { HomeScreen } from './src/components/screens/HomeScreen';
import { LeaderboardScreen } from './src/components/screens/LeaderboardScreen';
import type { Routine } from './src/routines';
import { StartWorkoutMenu } from './src/components/workout/StartWorkoutMenu';
import { TabBar, tabBarBottomOffset, type TabName } from './src/components/navigation/TabBar';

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
  const [creating, setCreating] = useState(false);
  // A fresh Create a Routine screen (and fresh animation values) every time it opens.
  const [createKey, setCreateKey] = useState(0);
  const [workout, setWorkout] = useState<{ routine: Routine; id: number } | null>(null);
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
        onStartRoutine={(routine) => {
          setWorkout({ routine, id: Date.now() });
          setStartMenuOpen(false);
        }}
        onCreateRoutine={() => {
          setStartMenuOpen(false);
          setCreateKey((key) => key + 1);
          setCreating(true);
        }}
        blurTarget={blurTarget}
      />
      <CreateRoutineScreen
        key={createKey}
        visible={creating}
        onClose={() => setCreating(false)}
      />
      {workout && (
        <ActiveWorkoutScreen
          key={workout.id}
          routine={workout.routine}
          onFinish={() => setWorkout(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
