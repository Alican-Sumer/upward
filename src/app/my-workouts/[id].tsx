import { useLocalSearchParams } from 'expo-router';

import { WorkoutDetailScreen } from '../../components/screens/MyWorkoutsScreens';

export default function WorkoutDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WorkoutDetailScreen id={id} />;
}
