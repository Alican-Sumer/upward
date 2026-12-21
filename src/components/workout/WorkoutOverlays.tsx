import { BlurTargetView } from 'expo-blur';
import { router } from 'expo-router';
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';

import { ActiveWorkoutScreen } from './ActiveWorkoutScreen';
import { PartyQueueFlow } from '../party/PartyQueueFlow';
import { PartyInvites } from '../party/PartyInvites';
import { PartyStrip } from '../party/PartyStrip';
import { useAuth } from '../providers/AuthProvider';
import { finishPartyWorkout, reportProgress } from '../../backend/party';
import { PartyTheme } from '../providers/ThemeProvider';
import type { Friend } from '../../friends';
import { partyConfetti } from '../../theme';
import { CreateRoutineScreen } from './CreateRoutineScreen';
import type { Routine } from '../../routines';
import { type StartMenuStep, StartWorkoutMenu } from './StartWorkoutMenu';

type WorkoutOverlaysValue = {
  isWorkoutFlowActive: boolean;
  openStartMenu: () => void;
  openPartyQueue: (partyId?: string) => void;
};

// Long enough for the workout's page to finish sliding in.
const FINISH_HANDOFF_MS = 600;

const WorkoutOverlaysContext = createContext<WorkoutOverlaysValue | null>(null);

/** Hosts full-screen workout flows above the tab navigation. */
export function WorkoutOverlays({ children }: { children: ReactNode }) {
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  // Start Workout opens the menu at the top; saving a routine opens it on Your Routines.
  const [menuStep, setMenuStep] = useState<StartMenuStep>('options');
  const [creating, setCreating] = useState(false);
  // Sets done in the current party workout, so finishing keeps the final count for friends.
  const partySets = useRef(0);
  // The party workout this person left mid-way: their workout goes on, the party isn't told.
  const leftParty = useRef<string | null>(null);
  // A fresh Create a Routine screen (and fresh animation values) every time it opens.
  const [createKey, setCreateKey] = useState(0);
  // A party workout also carries the friends doing it with you.
  const [workout, setWorkout] = useState<{
    routine: Routine;
    id: number;
    party?: { id: string; friends: Friend[] };
  } | null>(null);
  const [partyOpen, setPartyOpen] = useState(false);
  // A fresh Party Queue (no friends picked, nobody ready) every time it opens.
  const [partyKey, setPartyKey] = useState(0);
  // Set when opening a party someone invited the user to, straight into its lobby.
  const [joinPartyId, setJoinPartyId] = useState<string | undefined>();
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  const openStartMenu = useCallback(() => {
    setMenuStep('options');
    setStartMenuOpen(true);
  }, []);
  // A finished workout opens its page in My Workouts. The page slides in over the live
  // screen, which is only removed once it's covered, so the home screen never flashes.
  const finishWorkout = useCallback((historyId?: string) => {
    if (!historyId) {
      setWorkout(null);
      return;
    }
    router.push({ pathname: '/my-workouts/[id]', params: { id: historyId } });
    setTimeout(() => setWorkout(null), FINISH_HANDOFF_MS);
  }, []);

  const openPartyQueue = useCallback((partyId?: string) => {
    setJoinPartyId(partyId);
    setPartyKey((key) => key + 1);
    setPartyOpen(true);
  }, []);
  const value = useMemo(
    () => ({
      isWorkoutFlowActive: startMenuOpen || creating || partyOpen || workout !== null,
      openStartMenu,
      openPartyQueue,
    }),
    [creating, openPartyQueue, openStartMenu, partyOpen, startMenuOpen, workout],
  );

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
          openAt={menuStep}
        />
        <CreateRoutineScreen
          key={`create-${createKey}`}
          visible={creating}
          onClose={() => setCreating(false)}
          // The new routine is first in Your Routines, ready to start.
          onSaved={() => {
            setMenuStep('mine');
            setStartMenuOpen(true);
          }}
        />
        {workout &&
          (workout.party ? (
            // The whole live screen turns Party Queue pink.
            <PartyTheme key={workout.id}>
              <ActiveWorkoutScreen
                routine={workout.routine}
                onFinish={(historyId) => {
                  const partyId = workout.party!.id;
                  if (leftParty.current !== partyId) {
                    finishPartyWorkout(partyId, uid, partySets.current).catch((error) =>
                      console.warn('Could not finish the party workout', error),
                    );
                  }
                  partySets.current = 0;
                  finishWorkout(historyId);
                }}
                onProgress={(setsDone) => {
                  partySets.current = setsDone;
                  if (leftParty.current === workout.party!.id) return;
                  void reportProgress(workout.party!.id, uid, setsDone).catch((error) =>
                    console.warn('Could not share party progress', error),
                  );
                }}
                partyWith={workout.party.friends.map((friend) => ({ uid: friend.id, name: friend.name }))}
                party={
                  <PartyStrip
                    onLeft={() => {
                      leftParty.current = workout.party!.id;
                    }}
                    partyId={workout.party.id}
                    myUid={uid}
                    totalSets={workout.routine.exercises.reduce((sum, e) => sum + e.sets, 0)}
                  />
                }
                confettiPalette={partyConfetti}
              />
            </PartyTheme>
          ) : (
            <ActiveWorkoutScreen
              key={workout.id}
              routine={workout.routine}
              onFinish={finishWorkout}
            />
          ))}
        {/* Above the workout, so the countdown can fade away over the live screen. */}
        <PartyQueueFlow
          // Prefixed: siblings need unique keys, and both counters start at 0.
          key={`party-${partyKey}`}
          visible={partyOpen}
          blurTarget={blurTarget}
          onClose={() => setPartyOpen(false)}
          joinPartyId={joinPartyId}
          onStart={(routine, partyId, friends) => {
            setWorkout({ routine, id: Date.now(), party: { id: partyId, friends } });
            setPartyOpen(false);
          }}
        />
        {/* Invites from friends, over the tabs while nothing else is open. */}
        <PartyInvites
          hidden={startMenuOpen || creating || partyOpen || workout !== null}
          onJoin={openPartyQueue}
        />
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
