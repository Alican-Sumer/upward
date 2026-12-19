import { useLocalSearchParams } from 'expo-router';

import { WorkoutDetailScreen } from '../../components/screens/MyWorkoutsScreens';

export default function WorkoutDetailRoute() {
  const { id, party } = useLocalSearchParams<{ id: string; party?: string }>();
  return <WorkoutDetailScreen id={id} partyHint={party === '1'} />;
}
