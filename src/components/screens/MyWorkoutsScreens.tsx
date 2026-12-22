import { Image } from 'expo-image';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenBackdrop } from '../common/ScreenBackdrop';
import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronLeftIcon, ChevronRightIcon, ShareIcon } from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import type { ShareStats } from '../share/ShareCards';
import { ShareSheet } from '../share/ShareSheet';
import { PostWorkoutSection } from '../social/PostWorkout';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import {
  type PartyMember,
  type PastExercise,
  type PastWorkout,
  type PastSet,
  workoutDate,
  workoutTotals,
} from '../../myWorkoutsData';
import { exportWorkoutHistoryFile } from '../../backend/workoutExport';
import { deleteWorkout, loadWorkoutHistory } from '../../workoutHistory';
import { dayKeyDate, workoutsOnDay } from '../../workoutDayLinks';
import { deleteWorkoutPost } from '../../backend/social';
import { useMemberPhoto } from '../../backend/profile';
import { nameKey, useFriendsByName } from '../../backend/useSocial';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

// Same cap as the live workout screen.
const MAX_FONT_SCALE = 1.2;
const WEIGHT_UNIT = 'kg';

function formatClock(totalSec: number) {
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = String(totalSec % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

function formatMinutes(totalSec: number) {
  const minutes = Math.round(totalSec / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** "Maya", "Maya and Jordan", "Maya, Jordan and Priya", using first names. */
function listNames(names: string[]) {
  const first = names.map((name) => name.split(/\s+/)[0]);
  return first.length < 2 ? first.join('') : `${first.slice(0, -1).join(', ')} and ${first.at(-1)}`;
}

function formatNumber(value: number) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatVolume(kg: number) {
  return kg >= 1000 ? `${(kg / 1000).toFixed(1)}k ${WEIGHT_UNIT}` : `${formatNumber(kg)} ${WEIGHT_UNIT}`;
}

function formatWeight(set: PastSet) {
  if (set.weight === 0) return 'BW';
  return `${Number.isInteger(set.weight) ? set.weight : set.weight.toFixed(1)} ${set.weightUnit}`;
}

function formatSet(exercise: PastExercise, set: PastExercise['sets'][number]) {
  if (exercise.timed) return `${set.reps}s`;
  return `${formatWeight(set)} × ${set.reps}`;
}

function dayLabel(workout: PastWorkout) {
  const date = workoutDate(workout);
  if (date.toDateString() === new Date().toDateString()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return workoutDate(workout).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function timeLabel(workout: PastWorkout) {
  // The real start time: workoutDate() is pinned to noon of the training day.
  return new Date(workout.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** The top set: heaviest weight, then most reps. */
function bestSet(exercise: PastExercise) {
  return exercise.sets.reduce((best, set) =>
    set.weight > best.weight || (set.weight === best.weight && set.reps > best.reps) ? set : best,
  );
}

function useWorkoutHistory() {
  const { user, workoutSyncRevision } = useAuth();
  const [history, setHistory] = useState<{ uid?: string; workouts: PastWorkout[] }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const userId = user?.uid;

  useEffect(() => {
    let active = true;
    const result = userId ? loadWorkoutHistory(userId) : Promise.resolve([]);
    result
      .then((saved) => {
        if (active) {
          setHistory({ uid: userId, workouts: saved });
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        console.error('Could not load workout history', loadError);
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Workout history could not be loaded.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, workoutSyncRevision]);

  return { workouts: history?.uid === userId ? history?.workouts ?? [] : [], loading, error, userId };
}

/** Content rises in as the screen opens, like the live workout screen. */
function useRise() {
  const reduced = useReducedMotion();
  const [entrance] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    Animated.timing(entrance, {
      toValue: 1,
      duration: reduced ? 0 : 380,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [entrance, reduced]);
  return {
    opacity: entrance,
    transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  };
}

function TopBar({
  eyebrow,
  title,
  right,
}: {
  eyebrow: string;
  title: string;
  /** Shown at the right end, e.g. a Share button. */
  right?: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.topBar}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={6}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
        style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
      >
        <ChevronLeftIcon color={colors.onPrimary} />
      </HapticPressable>
      <View style={styles.titles}>
        <Text style={styles.eyebrow} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {eyebrow}
        </Text>
        <Text
          accessibilityRole="header"
          style={styles.title}
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
        >
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

/** What the share card shows: each exercise's sets and volume, and the workout's length. */
function shareStatsOf(workout: PastWorkout): ShareStats {
  const minutes = Math.round(workout.durationSec / 60);
  return {
    routine: workout.routine,
    // "1:15" for an hour and a quarter, like the card's design; "42 min" under an hour.
    duration:
      minutes >= 60
        ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
        : `${minutes} min`,
    lifts: workout.exercises
      .filter((exercise) => exercise.sets.length > 0)
      .map((exercise) => {
        // In the unit the sets were logged in when they agree, otherwise in kg.
        const unit = exercise.sets.every((set) => set.weightUnit === 'lb') ? 'lb' : 'kg';
        const volume = exercise.sets.reduce(
          (sum, set) =>
            sum +
            set.weight *
              set.reps *
              (set.weightUnit === unit ? 1 : set.weightUnit === 'lb' ? 0.45359237 : 2.20462262),
          0,
        );
        const longest = `${Math.max(...exercise.sets.map((set) => set.reps))}s`;
        return {
          name: exercise.name,
          sets: exercise.sets.length,
          // The weight lifted each rep: the record set's, otherwise the heaviest set's.
          weight: exercise.timed
            ? longest
            : formatWeight(exercise.sets.find((set) => set.pr) ?? bestSet(exercise)),
          volume: exercise.timed ? longest : volume > 0 ? `${formatNumber(volume)} ${unit}` : 'BW',
          pr: exercise.sets.some((set) => set.pr),
        };
      }),
    party: workout.party?.length ? listNames(workout.party) : null,
  };
}

function StatStrip({ stats }: { stats: { label: string; value: string }[] }) {
  const styles = useStyles();
  return (
    <View style={styles.stats}>
      {stats.map((stat, i) => (
        <View key={stat.label} style={styles.statWrap}>
          {i > 0 && <View style={styles.statDivider} />}
          <View
            style={styles.stat}
            accessible
            accessibilityLabel={`${stat.label} ${stat.value}`}
          >
            <Text
              style={styles.statValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1}
            >
              {stat.value}
            </Text>
            <Text style={styles.statLabel} maxFontSizeMultiplier={1}>
              {stat.label}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}


/** Every saved workout, newest first, grouped by month. */
export function MyWorkoutsScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const rise = useRise();
  const { workouts, loading, error, userId } = useWorkoutHistory();
  const friends = useFriendsByName(needsNames(workouts));
  const { workoutSyncError, workoutSyncing, retryWorkoutSync } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const thisMonth = workouts.filter((workout) => {
    const date = workoutDate(workout);
    const now = new Date();
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  });
  const monthSeconds = thisMonth.reduce((sum, workout) => sum + workout.durationSec, 0);
  const monthVolume = thisMonth.reduce((sum, workout) => sum + workoutTotals(workout).volume, 0);

  const groups: { month: string; workouts: PastWorkout[] }[] = [];
  for (const workout of workouts) {
    const month = workoutDate(workout).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    });
    const group = groups.at(-1);
    if (group?.month === month) group.workouts.push(workout);
    else groups.push({ month, workouts: [workout] });
  }

  return (
    <View style={styles.screen}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 32 },
        ]}
      >
        <Animated.View style={rise}>
          <TopBar eyebrow="Profile" title="My Workouts" />

          <View style={styles.hero} accessible accessibilityLabel={`${workouts.length} workouts`}>
            <Text style={styles.heroLabel} maxFontSizeMultiplier={1}>
              WORKOUTS
            </Text>
            <Text style={styles.heroValue} maxFontSizeMultiplier={1}>
              {workouts.length}
            </Text>
          </View>

          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Export workout history as JSON"
            disabled={exporting || workoutSyncing || !userId}
            onPress={() => {
              if (!userId || exporting || workoutSyncing) return;
              setExporting(true);
              setExportError(null);
              exportWorkoutHistoryFile(userId)
                .catch((error: unknown) => {
                  console.error('Could not export workout history', error);
                  setExportError(
                    error instanceof Error ? error.message : 'Workout history could not be exported.',
                  );
                })
                .finally(() => setExporting(false));
            }}
            style={({ pressed }) => [styles.exportButton, pressed && styles.rowPressed]}
          >
            <Text style={styles.exportButtonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {workoutSyncing
                ? 'Loading workout history...'
                : exporting
                  ? 'Preparing export...'
                  : 'Export workout history'}
            </Text>
          </HapticPressable>

          {(workoutSyncError || workoutSyncing || error || exportError) && (
            <View style={styles.syncNotice}>
              <Text style={styles.syncNoticeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {exportError ??
                  error ??
                  workoutSyncError ??
                  'Syncing your workout history...'}
              </Text>
              {workoutSyncError && (
                <HapticPressable
                  accessibilityRole="button"
                  onPress={() => void retryWorkoutSync()}
                  style={styles.retryButton}
                >
                  <Text style={styles.retryText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Retry sync
                  </Text>
                </HapticPressable>
              )}
            </View>
          )}

          <StatStrip
            stats={[
              { label: 'This month', value: String(thisMonth.length) },
              { label: 'Time', value: formatMinutes(monthSeconds) },
              { label: 'Volume', value: formatVolume(monthVolume) },
            ]}
          />

          {!loading && !workoutSyncing && workouts.length === 0 && !error && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                No workouts yet
              </Text>
              <Text style={styles.emptyDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Completed workouts will appear here.
              </Text>
            </View>
          )}

          {groups.map((group) => (
            <View key={group.month} style={styles.section}>
              <Text
                accessibilityRole="header"
                style={styles.sectionTitle}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {group.month}
              </Text>
              {group.workouts.map((workout) => (
                <WorkoutRow key={workout.id} workout={workout} friends={friends} />
              ))}
            </View>
          ))}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

/** One workout in a list: its date, name, length and sets. Opens the workout's page. */
/**
 * A workout's party, each with their uid where it's known. Workouts saved before uids were kept
 * have only names: those are matched to the people you follow, so their photos show too.
 */
function partyOf(workout: PastWorkout, friends: Map<string, string>): PartyMember[] {
  const members = workout.partyMembers ?? (workout.party ?? []).map((name) => ({ uid: null, name }));
  return members.map((member) =>
    member.uid ? member : { ...member, uid: friends.get(nameKey(member.name)) ?? null },
  );
}

/** Whether any of these workouts has a party friend known only by name. */
function needsNames(workouts: PastWorkout[]) {
  return workouts.some(
    (workout) =>
      (workout.party?.length ?? 0) > 0 &&
      (!workout.partyMembers || workout.partyMembers.some((member) => !member.uid)),
  );
}

function WorkoutRow({ workout, friends }: { workout: PastWorkout; friends: Map<string, string> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const totals = workoutTotals(workout);
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={`${workout.session}, ${dayLabel(workout)}${
        workout.party?.length ? `, with ${listNames(workout.party)}` : ''
      }`}
      accessibilityHint="Opens this workout's stats"
      onPress={() =>
        router.push({ pathname: '/my-workouts/[id]', params: { id: workout.id } })
      }
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.dateBadge}>
        <Text style={styles.dateDay} maxFontSizeMultiplier={1}>
          {workoutDate(workout).getDate()}
        </Text>
        <Text style={styles.dateWeekday} maxFontSizeMultiplier={1}>
          {workoutDate(workout)
            .toLocaleDateString(undefined, { weekday: 'short' })
            .toUpperCase()}
        </Text>
      </View>
      <View style={styles.rowCopy}>
        <View style={styles.rowTitleLine}>
          <Text
            style={styles.rowTitle}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {workout.session}
          </Text>
          {totals.prs > 0 && (
            <View style={styles.prPill}>
              <Text style={styles.prPillText} maxFontSizeMultiplier={1}>
                {totals.prs === 1 ? 'PR' : `${totals.prs} PRs`}
              </Text>
            </View>
          )}
        </View>
        <Text
          style={styles.rowDetail}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {formatMinutes(workout.durationSec)} · {totals.sets} {totals.sets === 1 ? 'set' : 'sets'}
          {totals.volume > 0 ? ` · ${formatVolume(totals.volume)}` : ''}
        </Text>
      </View>
      {workout.party?.length ? (
        <FriendStack members={partyOf(workout, friends)} />
      ) : null}
      <ChevronRightIcon color={colors.onPrimary} />
    </HapticPressable>
  );
}

/** The workouts done on one local day ('YYYY-MM-DD'), opened from a calendar date. */
export function WorkoutDayScreen({ dayKey }: { dayKey: string }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const rise = useRise();
  const { workouts, loading, error } = useWorkoutHistory();
  const friends = useFriendsByName(needsNames(workouts));
  const { workoutSyncing } = useAuth();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(dayKey ?? '');
  const day = valid ? workoutsOnDay(workouts, dayKey) : [];
  const title = valid
    ? dayKeyDate(dayKey).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      })
    : 'Workouts';
  const seconds = day.reduce((sum, workout) => sum + workout.durationSec, 0);
  const sets = day.reduce((sum, workout) => sum + workoutTotals(workout).sets, 0);
  const volume = day.reduce((sum, workout) => sum + workoutTotals(workout).volume, 0);

  return (
    <View style={styles.screen}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 32 },
        ]}
      >
        <Animated.View style={rise}>
          <TopBar eyebrow="My Workouts" title={title} />

          {day.length > 0 && (
            <StatStrip
              stats={[
                { label: day.length === 1 ? 'Workout' : 'Workouts', value: String(day.length) },
                { label: 'Time', value: formatMinutes(seconds) },
                { label: volume > 0 ? 'Volume' : 'Sets', value: volume > 0 ? formatVolume(volume) : String(sets) },
              ]}
            />
          )}

          {error && (
            <View style={styles.syncNotice}>
              <Text style={styles.syncNoticeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {error}
              </Text>
            </View>
          )}

          {!loading && !workoutSyncing && day.length === 0 && !error && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                No workouts this day
              </Text>
              <Text style={styles.emptyDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Workouts you finish on {valid ? title : 'this day'} will appear here.
              </Text>
            </View>
          )}

          {day.length > 0 && (
            <View style={styles.section}>
              {day.map((workout) => (
                <WorkoutRow key={workout.id} workout={workout} friends={friends} />
              ))}
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

// Friend avatars in a Party Queue workout's row: a few overlapping faces, then a count.
const STACK_MAX = 3;
const FRIEND_TINTS = ['#E4ECFF', '#DDF1FD', '#E8EDF6', '#E6F6FF'];

function friendInitials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** One friend's bubble: their profile photo when their uid is known and they have one, else tinted initials. */
function FriendBubble({ member, index }: { member: PartyMember; index: number }) {
  const styles = useStyles();
  const photo = useMemberPhoto(member.uid);
  return (
    <View
      style={[
        styles.friendAvatar,
        index > 0 && styles.friendAvatarOverlap,
        { backgroundColor: FRIEND_TINTS[index % FRIEND_TINTS.length], zIndex: STACK_MAX - index },
      ]}
    >
      {photo ? (
        <Image
          source={{ uri: photo }}
          style={styles.friendAvatarPhoto}
          contentFit="cover"
          transition={120}
          accessible={false}
        />
      ) : (
        <Text style={styles.friendAvatarText} maxFontSizeMultiplier={1}>
          {friendInitials(member.name)}
        </Text>
      )}
    </View>
  );
}

function FriendStack({ members }: { members: PartyMember[] }) {
  const styles = useStyles();
  const shown = members.slice(0, members.length > STACK_MAX ? STACK_MAX - 1 : STACK_MAX);
  const extra = members.length - shown.length;
  return (
    <View style={styles.friendStack} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((member, i) => (
        <FriendBubble key={`${member.uid ?? member.name}-${i}`} member={member} index={i} />
      ))}
      {extra > 0 && (
        <View style={[styles.friendAvatar, styles.friendAvatarOverlap, styles.friendAvatarMore]}>
          <Text style={styles.friendAvatarMoreText} maxFontSizeMultiplier={1}>
            +{extra}
          </Text>
        </View>
      )}
    </View>
  );
}

/** One finished workout, laid out like the live workout screen it was logged on. */
export function WorkoutDetailScreen({ id }: { id: string }) {
  const { workouts, loading, error } = useWorkoutHistory();
  const workout = workouts.find((item) => item.id === id);

  // Still loading: just the background, rather than a "Not found" flash.
  // Every workout's page stays brand blue, Party Queue ones included.
  if (loading) return <DetailBackground />;
  return <WorkoutDetail workout={workout} error={error} />;
}

function DetailBackground() {
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <ScreenBackdrop kind="summary" />
    </View>
  );
}

function WorkoutDetail({ workout, error }: { workout: PastWorkout | undefined; error: string | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const rise = useRise();
  const { user } = useAuth();
  const [sharing, setSharing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function remove(id: string) {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteWorkout(id);
      if (user) await deleteWorkoutPost(user.uid, id);
      if (router.canGoBack()) router.back();
      else router.replace('/my-workouts');
    } catch (cause) {
      console.warn('Could not delete the workout', cause);
      setDeleteError('Couldn’t delete this workout. Please try again.');
      setDeleting(false);
    }
  }

  if (!workout) {
    return (
      <View style={styles.screen}>
        <ScreenBackdrop kind="summary" />
        <View style={[styles.content, { paddingTop: insets.top + 10 }]}>
          <TopBar eyebrow="My Workouts" title="Not found" />
          <View style={styles.empty}>
            <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Workout not found
            </Text>
            <Text style={styles.emptyDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error ?? 'It may have been removed.'}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  const totals = workoutTotals(workout);

  return (
    <View style={styles.screen}>
      <ScreenBackdrop kind="summary" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 32 },
        ]}
      >
        <Animated.View style={rise}>
          <TopBar
            eyebrow={workout.routine}
            title={workout.session}
            right={
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Share workout"
                hitSlop={6}
                onPress={() => setSharing(true)}
                style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
              >
                <ShareIcon color={colors.onPrimary} size={18} />
              </HapticPressable>
            }
          />

          <Text style={styles.when} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {dayLabel(workout)} · {timeLabel(workout)}
            {workout.party?.length ? ` · with ${listNames(workout.party)}` : ''}
          </Text>

          <View
            style={styles.clock}
            accessible
            accessibilityLabel={`Duration ${formatClock(workout.durationSec)}`}
          >
            <Text style={styles.heroLabel} maxFontSizeMultiplier={1}>
              DURATION
            </Text>
            <Text style={styles.clockTime} maxFontSizeMultiplier={1}>
              {formatClock(workout.durationSec)}
            </Text>
          </View>

          <StatStrip
            stats={[
              { label: 'Sets', value: String(totals.sets) },
              { label: 'Exercises', value: String(totals.exercises) },
              { label: 'Volume', value: totals.volume > 0 ? formatVolume(totals.volume) : 'BW' },
              { label: totals.prs === 1 ? 'PR' : 'PRs', value: String(totals.prs) },
            ]}
          />

          <PostWorkoutSection workout={workout} stats={shareStatsOf(workout)} />

          {workout.exercises.map((exercise, i) => (
            <ExerciseCard key={`${exercise.name}-${i}`} exercise={exercise} index={i} />
          ))}

          {confirmDelete ? (
            <View style={styles.deleteConfirm}>
              <Text style={styles.deleteTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Delete this workout?
              </Text>
              <Text style={styles.deleteBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                It’s removed from your history, streak and any post you shared. This can’t be
                undone.
              </Text>
              {deleteError && (
                <Text accessibilityRole="alert" style={styles.deleteError}>
                  {deleteError}
                </Text>
              )}
              <View style={styles.deleteButtons}>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel="Keep workout"
                  disabled={deleting}
                  onPress={() => setConfirmDelete(false)}
                  style={({ pressed }) => [styles.deleteCancel, pressed && styles.backPressed]}
                >
                  <Text style={styles.deleteCancelText} maxFontSizeMultiplier={1.1}>
                    Cancel
                  </Text>
                </HapticPressable>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel="Confirm delete workout"
                  disabled={deleting}
                  onPress={() => void remove(workout.id)}
                  style={({ pressed }) => [styles.deleteGo, pressed && styles.backPressed]}
                >
                  <Text style={styles.deleteGoText} maxFontSizeMultiplier={1.1}>
                    {deleting ? 'Deleting…' : 'Delete'}
                  </Text>
                </HapticPressable>
              </View>
            </View>
          ) : (
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Delete workout"
              onPress={() => setConfirmDelete(true)}
              style={({ pressed }) => [styles.deleteLink, pressed && styles.backPressed]}
            >
              <Text style={styles.deleteLinkText} maxFontSizeMultiplier={1.1}>
                Delete workout
              </Text>
            </HapticPressable>
          )}
        </Animated.View>
      </ScrollView>

      <ShareSheet
        visible={sharing}
        stats={shareStatsOf(workout)}
        onClose={() => setSharing(false)}
      />
    </View>
  );
}

function ExerciseCard({ exercise, index }: { exercise: PastExercise; index: number }) {
  const styles = useStyles();
  const best = bestSet(exercise);
  // In kg, like the workout's total, whatever unit each set was logged in.
  const volume = exercise.timed
    ? 0
    : exercise.sets.reduce(
        (sum, set) => sum + set.weight * set.reps * (set.weightUnit === 'lb' ? 0.45359237 : 1),
        0,
      );
  const count = `${exercise.sets.length} ${exercise.sets.length === 1 ? 'set' : 'sets'}`;
  const summary = exercise.timed
    ? `${count} · longest ${Math.max(...exercise.sets.map((set) => set.reps))}s`
    : `${count} · top ${formatSet(exercise, best)}${volume > 0 ? ` · ${formatVolume(volume)}` : ''}`;

  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel} maxFontSizeMultiplier={1}>
        EXERCISE {index + 1}
      </Text>
      <Text style={styles.exerciseName} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {exercise.name}
      </Text>
      <Text style={styles.exerciseTarget} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {summary}
      </Text>

      {/* Every set was done, so the whole track is filled, same as a finished live card. */}
      <View style={styles.setTrack} accessibilityElementsHidden>
        {exercise.sets.map((_, i) => (
          <View key={i} style={styles.setSegment}>
            <BrandFill style={StyleSheet.absoluteFill} />
          </View>
        ))}
      </View>

      <View style={styles.setList}>
        {exercise.sets.map((set, i) => (
          <View
            key={i}
            style={styles.setRow}
            accessible
            accessibilityLabel={`Set ${i + 1}, ${formatSet(exercise, set)}${set.pr ? ', personal record' : ''}`}
          >
            <Text style={styles.setIndex} maxFontSizeMultiplier={1}>
              {i + 1}
            </Text>
            <Text style={styles.setValue} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {formatSet(exercise, set)}
            </Text>
            {set.pr && (
              <View style={styles.prBadge}>
                <BrandFill style={StyleSheet.absoluteFill} />
                <Text style={styles.prBadgeText} maxFontSizeMultiplier={1}>
                  PR
                </Text>
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1 },
    content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 18 },

    topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
    back: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.28)',
      backgroundColor: 'rgba(255, 255, 255, 0.16)',
    },
    deleteLink: {
      marginTop: 22,
      height: 46,
      alignSelf: 'center',
      paddingHorizontal: 22,
      justifyContent: 'center',
      borderRadius: 23,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.35)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    deleteLinkText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' },
    deleteConfirm: {
      marginTop: 22,
      padding: 18,
      gap: 8,
      borderRadius: 24,
      backgroundColor: colors.surface,
      boxShadow: colors.cardShadow,
    },
    deleteTitle: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.text },
    deleteBody: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.icon },
    deleteError: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.danger },
    deleteButtons: { marginTop: 6, flexDirection: 'row', gap: 10 },
    deleteCancel: {
      flex: 1,
      height: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 23,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    deleteCancelText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
    deleteGo: {
      flex: 1,
      height: 46,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 23,
      backgroundColor: colors.danger,
    },
    deleteGoText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
    backPressed: { transform: [{ scale: 0.94 }], backgroundColor: 'rgba(255, 255, 255, 0.28)' },
    titles: { flex: 1, gap: 1 },
    eyebrow: { fontFamily: fonts.medium, fontSize: 13, color: colors.onPrimaryMuted },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      letterSpacing: -0.3,
      color: colors.onPrimary,
    },

    hero: { alignItems: 'center', marginTop: 22 },
    heroLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      letterSpacing: 1.4,
      color: colors.onPrimaryMuted,
    },
    heroValue: {
      marginTop: 2,
      // The black italic leans past its own box; padding keeps the last digit from clipping.
      paddingHorizontal: 14,
      fontFamily: fonts.display,
      fontSize: 72,
      lineHeight: 84,
      letterSpacing: -2,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    when: {
      marginTop: 14,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.onPrimaryMuted,
    },
    clock: { alignItems: 'center', marginTop: 8 },
    clockTime: {
      marginTop: 2,
      paddingHorizontal: 14,
      fontFamily: fonts.display,
      fontSize: 72,
      lineHeight: 84,
      letterSpacing: -2,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },

    stats: {
      marginTop: 14,
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    statWrap: { flex: 1, flexDirection: 'row', alignItems: 'center' },
    stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
    statValue: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      letterSpacing: -0.3,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    statLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.onPrimaryMuted },
    statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255, 255, 255, 0.24)' },

    section: { marginTop: 24, gap: 8 },
    exportButton: {
      alignSelf: 'center',
      marginTop: 12,
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: 18,
      backgroundColor: 'rgba(255, 255, 255, 0.18)',
    },
    exportButtonText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
    syncNotice: {
      marginTop: 12,
      padding: 14,
      gap: 8,
      borderRadius: 18,
      backgroundColor: 'rgba(255, 255, 255, 0.18)',
    },
    syncNoticeText: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.onPrimary },
    retryButton: { alignSelf: 'flex-start', paddingVertical: 4 },
    retryText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.onPrimary },
    sectionTitle: {
      marginLeft: 4,
      marginBottom: 2,
      fontFamily: fonts.semiBold,
      fontSize: 17,
      letterSpacing: -0.3,
      color: colors.onPrimary,
    },
    row: {
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingLeft: 10,
      paddingRight: 18,
      paddingVertical: 10,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.22)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    rowPressed: { transform: [{ scale: 0.98 }], backgroundColor: 'rgba(255, 255, 255, 0.22)' },
    dateBadge: {
      width: 50,
      height: 50,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 16,
      borderCurve: 'continuous',
      // A white tile on the brand background in both themes, like the other on-brand chips.
      backgroundColor: '#FFFFFF',
    },
    dateDay: {
      fontFamily: fonts.display,
      fontSize: 20,
      lineHeight: 23,
      paddingHorizontal: 3,
      color: colors.brandDeep,
    },
    dateWeekday: {
      fontFamily: fonts.semiBold,
      fontSize: 10,
      letterSpacing: 0.8,
      color: '#7C838E',
    },
    rowCopy: { flex: 1, gap: 3 },
    friendStack: { flexDirection: 'row', alignItems: 'center', marginRight: -2 },
    friendAvatar: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 16,
      borderWidth: 2,
      borderColor: '#FFFFFF',
    },
    friendAvatarOverlap: { marginLeft: -7 },
    friendAvatarPhoto: { width: 28, height: 28, borderRadius: 14 },
    friendAvatarText: { fontFamily: fonts.semiBold, fontSize: 10, color: '#0045F5' },
    friendAvatarMore: { backgroundColor: 'rgba(255, 255, 255, 0.24)' },
    friendAvatarMoreText: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.onPrimary },
    rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    rowTitle: { flexShrink: 1, fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },
    rowDetail: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.onPrimaryMuted },
    prPill: {
      height: 20,
      paddingHorizontal: 7,
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: colors.onPrimary,
    },
    prPillText: {
      fontFamily: fonts.semiBold,
      fontSize: 10.5,
      letterSpacing: 0.5,
      color: colors.brandDeep,
    },

    card: {
      marginTop: 18,
      padding: 18,
      borderRadius: 30,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: colors.cardShadow,
    },
    cardLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      letterSpacing: 1.2,
      color: colors.icon,
    },
    exerciseName: {
      marginTop: 12,
      fontFamily: fonts.semiBold,
      fontSize: 24,
      letterSpacing: -0.6,
      color: colors.text,
    },
    exerciseTarget: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      color: colors.icon,
    },
    setTrack: { marginTop: 16, flexDirection: 'row', gap: 6 },
    setSegment: { flex: 1, height: 8, overflow: 'hidden', borderRadius: 4 },
    setList: { marginTop: 14, gap: 6 },
    setRow: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      borderRadius: 16,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    setIndex: {
      width: 18,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
      fontVariant: ['tabular-nums'],
    },
    setValue: {
      flex: 1,
      fontFamily: fonts.semiBold,
      fontSize: 16,
      letterSpacing: -0.2,
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    prBadge: {
      height: 22,
      paddingHorizontal: 8,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 11,
    },
    prBadgeText: {
      fontFamily: fonts.semiBold,
      fontSize: 11,
      letterSpacing: 0.6,
      color: colors.onPrimary,
    },

    empty: { marginTop: 80, alignItems: 'center' },
    emptyTitle: {
      paddingHorizontal: 6,
      fontFamily: fonts.display,
      fontSize: 32,
      lineHeight: 40,
      letterSpacing: -1,
      color: colors.onPrimary,
    },
    emptyDetail: { marginTop: 6, fontFamily: fonts.medium, fontSize: 15, color: colors.onPrimaryMuted },
  });
}
