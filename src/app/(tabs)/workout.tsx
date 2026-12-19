import { HomeScreen } from '../../HomeScreen';
import { useWorkoutOverlays } from '../../WorkoutOverlays';

export default function WorkoutRoute() {
  const { openStartMenu } = useWorkoutOverlays();
  return <HomeScreen onStartWorkout={openStartMenu} />;
}
