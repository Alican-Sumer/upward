import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { goalPlanOf, useTrainingSchedule } from '../backend/trainingSchedule';
import { useFollows, usePresence, useSocialEnabled } from '../backend/useSocial';
import { useAuth } from '../components/providers/AuthProvider';
import { useSavedRoutines } from '../savedRoutines';
import { getWorkoutDataUser, loadWorkoutHistory, subscribeWorkoutDataChanges } from '../workoutHistory';
import { buildTimeline, resolveWidgetInput, shouldPushWidgets, type WidgetWorkout } from './snapshot';
import { pushWidgetTimeline, widgetImagesUrl } from './sync';
import { useActiveWorkout } from './activeWorkout';
import { useAvatarFiles } from './useAvatarFiles';

/**
 * Keeps the Home Screen and Lock Screen widgets in step with the signed-in account (iOS). Mount
 * it inside AuthProvider, with or without children.
 */
export function WidgetSyncProvider({ children }: { children?: ReactNode }) {
  return (
    <>
      {children}
      {Platform.OS === 'ios' ? <WidgetSync /> : null}
    </>
  );
}

const CHANGE_DEBOUNCE_MS = 800;

function WidgetSync() {
  const { user, profile, initialized, loading, workoutSyncRevision } = useAuth();
  const uid = user?.uid ?? null;
  const schedule = useTrainingSchedule();
  const plan = useMemo(() => goalPlanOf(profile), [profile]);
  const unit = profile?.weightUnit === 'lb' ? 'lb' : 'kg';
  const routines = useSavedRoutines();
  const activeWorkout = useActiveWorkout();
  const socialEnabled = useSocialEnabled();
  const { following, loaded: followsLoaded } = useFollows();
  const present = usePresence(socialEnabled === false ? NO_UIDS : following);
  // Real faces for the friends the widget shows (snapshot.ts keeps the first three with a name).
  const shownUids = useMemo(
    () => present.filter((person) => person.uid && person.name.trim()).slice(0, 3).map((person) => person.uid),
    [present],
  );
  const avatarFiles = useAvatarFiles('widgets', shownUids);
  const people = useMemo(
    () => present.map((person) => (avatarFiles[person.uid] ? { ...person, photo: avatarFiles[person.uid] } : person)),
    [present, avatarFiles],
  );

  const [images, setImages] = useState('');
  const [history, setHistory] = useState<{ uid: string; workouts: WidgetWorkout[] } | null>(null);
  // Bumped when workouts change locally and when the app comes back, to rebuild from "now".
  const [tick, setTick] = useState(0);
  const lastPushedUid = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void widgetImagesUrl().then((url) => {
      if (active) setImages(url);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeWorkoutDataChanges(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setTick((value) => value + 1), CHANGE_DEBOUNCE_MS);
    });
    const appState = AppState.addEventListener('change', (state) => {
      // Coming back may be a new day; going away is the last chance to refresh "now".
      if (state === 'active' || state === 'background') setTick((value) => value + 1);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    loadWorkoutHistory(uid)
      .then((workouts) => {
        if (active) setHistory({ uid, workouts });
      })
      .catch((error) => console.warn('Could not load workouts for the widgets', error));
    return () => {
      active = false;
    };
  }, [uid, workoutSyncRevision, tick]);

  useEffect(() => {
    // Until auth has settled, "no user" only means "not known yet".
    if (!initialized || loading) return;
    const input = resolveWidgetInput({
      uid,
      history,
      routines: uid && getWorkoutDataUser() === uid ? { uid, routines } : null,
      friends: uid && (followsLoaded || socialEnabled === false) ? { uid, people } : null,
      plan,
      trainingDays: schedule.trainingDays,
      unit,
      images,
      activeWorkout,
    });
    if (!shouldPushWidgets(lastPushedUid.current, input, uid)) return;
    lastPushedUid.current = uid;
    void pushWidgetTimeline(buildTimeline(input, new Date()));
  }, [
    initialized,
    loading,
    uid,
    history,
    routines,
    people,
    followsLoaded,
    socialEnabled,
    plan,
    schedule.trainingDays,
    unit,
    images,
    activeWorkout,
    tick,
  ]);

  return null;
}

const NO_UIDS: string[] = [];
