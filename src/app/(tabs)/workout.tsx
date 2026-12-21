import { HomeScreen } from '../../components/screens/HomeScreen';
import { useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';

export default function WorkoutRoute() {
  const { openStartMenu, openPartyQueue } = useWorkoutOverlays();
  return <HomeScreen onStartWorkout={openStartMenu} onPartyQueue={() => openPartyQueue()} />;
}
