import { BlurTargetView } from 'expo-blur';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ActiveWorkoutScreen } from '../../components/workout/ActiveWorkoutScreen';
import { CreateRoutineScreen } from '../../components/workout/CreateRoutineScreen';
import { HomeScreen } from '../../components/screens/HomeScreen';
import { useTabBarVisibilitySetter } from '../../components/navigation/TabBarVisibilityContext';
import type { Routine } from '../../routines';
import { StartWorkoutMenu } from '../../components/workout/StartWorkoutMenu';

export default function WorkoutRoute() {
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createKey, setCreateKey] = useState(0);
  const [workout, setWorkout] = useState<{ routine: Routine; id: number } | null>(null);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const setTabBarVisible = useTabBarVisibilitySetter();
  const workoutFlowActive = startMenuOpen || creating || workout !== null;

  useEffect(() => {
    setTabBarVisible(!workoutFlowActive);
  }, [setTabBarVisible, workoutFlowActive]);

  useEffect(() => () => setTabBarVisible(true), [setTabBarVisible]);

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <HomeScreen onStartWorkout={() => setStartMenuOpen(true)} />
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
