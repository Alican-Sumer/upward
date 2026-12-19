import { HomeScreen } from '../../components/screens/HomeScreen';
import { useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';

export default function WorkoutRoute() {
  const { openStartMenu } = useWorkoutOverlays();
  return <HomeScreen onStartWorkout={openStartMenu} />;
}
