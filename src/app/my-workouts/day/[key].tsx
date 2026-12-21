import { useLocalSearchParams } from 'expo-router';

import { WorkoutDayScreen } from '../../../components/screens/MyWorkoutsScreens';

export default function WorkoutDayRoute() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return <WorkoutDayScreen dayKey={key} />;
}
