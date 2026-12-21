import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { HomeScreen } from '../../components/screens/HomeScreen';
import { useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';

export default function WorkoutRoute() {
  const { openStartMenu, openPartyQueue } = useWorkoutOverlays();
  // A party invite notification links here with ?party=<id>: open that party's lobby.
  const { party } = useLocalSearchParams<{ party?: string }>();
  useEffect(() => {
    if (!party) return;
    openPartyQueue(party);
    router.setParams({ party: undefined });
  }, [party, openPartyQueue]);

  return <HomeScreen onStartWorkout={openStartMenu} onPartyQueue={() => openPartyQueue()} />;
}
