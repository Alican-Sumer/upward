import { router, useLocalSearchParams } from 'expo-router';
import { doc, getDoc } from 'firebase/firestore';
import { useEffect } from 'react';

import { getFirebaseServices } from '../../backend/firebase';
import { joinParty } from '../../backend/party';
import { useAuth } from '../../components/providers/AuthProvider';
import { HomeScreen } from '../../components/screens/HomeScreen';
import { useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';
import { POPULAR_ROUTINES } from '../../routines';
import { useSavedRoutines } from '../../savedRoutines';
import { useTrainingPlan } from '../../trainingPlanSetup';

/** Joins `partyId` if this member is still invited (or said Not now before); never re-joins one they left. */
async function answerInvite(partyId: string, uid: string) {
  try {
    const member = await getDoc(doc(getFirebaseServices().db, 'parties', partyId, 'members', uid));
    const state = member.get('state');
    if (state === 'invited' || state === 'declined') await joinParty(partyId, uid);
  } catch (error) {
    console.warn('Could not join the party', error);
  }
}

export default function WorkoutRoute() {
  const { openStartMenu, openPartyQueue, startRoutine } = useWorkoutOverlays();
  const savedRoutines = useSavedRoutines();
  // A guided member's plan from onboarding goes into their routines as soon as it's here.
  useTrainingPlan();
  // A party invite notification links here with ?party=<id>: open that party's lobby.
  // A widget's Start links here with ?start=<routineId>: start that routine.
  const { party, start } = useLocalSearchParams<{ party?: string; start?: string }>();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!party || !uid) return;
    router.setParams({ party: undefined });
    // Joining from a notification answers the invite, like Join Party on the in-app card does;
    // otherwise the lobby opens but friends never see you join (and "party live" skips you).
    void answerInvite(party, uid).finally(() => openPartyQueue(party));
  }, [party, uid, openPartyQueue]);

  useEffect(() => {
    if (!start) return;
    const routine = [...savedRoutines, ...POPULAR_ROUTINES].find((candidate) => candidate.id === start);
    // Saved routines load after launch; wait for them before giving up on the id.
    if (!routine && savedRoutines.length === 0) return;
    router.setParams({ start: undefined });
    // An unknown routine, or a workout already open: show the start menu or leave it be.
    if (!routine) openStartMenu();
    else startRoutine(routine);
  }, [start, savedRoutines, openStartMenu, startRoutine]);

  return <HomeScreen onStartWorkout={openStartMenu} onPartyQueue={() => openPartyQueue()} />;
}
