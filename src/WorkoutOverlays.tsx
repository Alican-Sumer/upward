import { BlurTargetView } from 'expo-blur';
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';

import { ActiveWorkoutScreen } from './ActiveWorkoutScreen';
import { CreateRoutineScreen } from './CreateRoutineScreen';
import type { Routine } from './routines';
import { StartWorkoutMenu } from './StartWorkoutMenu';

type WorkoutOverlaysValue = { openStartMenu: () => void };

const WorkoutOverlaysContext = createContext<WorkoutOverlaysValue | null>(null);

/**
 * Hosts the full-screen workout flows (Start Workout menu, Create a Routine, the live workout)
 * above everything passed as children, the tab bar included. The children are the blur target,
 * so the Start Workout menu frosts the tab bar along with the screen.
 */
export function WorkoutOverlays({ children }: { children: ReactNode }) {
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // A fresh Create a Routine screen (and fresh animation values) every time it opens.
  const [createKey, setCreateKey] = useState(0);
  const [workout, setWorkout] = useState<{ routine: Routine; id: number } | null>(null);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  const value = useMemo(() => ({ openStartMenu: () => setStartMenuOpen(true) }), []);

  return (
    <WorkoutOverlaysContext.Provider value={value}>
      <View style={styles.root}>
        <BlurTargetView ref={blurTarget} style={styles.root}>
          {children}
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
    </WorkoutOverlaysContext.Provider>
  );
}

export function useWorkoutOverlays() {
  const context = useContext(WorkoutOverlaysContext);
  if (!context) throw new Error('useWorkoutOverlays must be used within WorkoutOverlays');
  return context;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
