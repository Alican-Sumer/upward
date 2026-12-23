// Posting a finished workout to Discover by hand, from its page: the "Post to Discover"
// button, the sheet that picks between the workout card and just its stats, and the
// "Posted to Discover" state with a way to view or take the post down.

import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { followKeyboard, useKeyboardChanges } from '../common/useKeyboardLift';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  deleteWorkoutPost,
  loadPostSettings,
  MAX_CAPTION,
  type Post,
  type PostCard,
  type PostMode,
  BlockedTextError,
  postFromWorkout,
  postWorkout,
  subscribeWorkoutPost,
  type Visibility,
} from '../../backend/social';
import { useSocialEnabled } from '../../backend/useSocial';
import type { PastWorkout } from '../../myWorkoutsData';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { BrandFill } from '../common/BrandFill';
import { CheckIcon } from '../common/icons';
import { deleteHaptic, HapticPressable, successHaptic } from '../common/HapticPressable';
import { useAuth } from '../providers/AuthProvider';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { WorkoutCard as FeedWorkoutCard } from '../screens/DiscoverScreen';
import {
  type CardTheme,
  isDuo,
  type ShareStats,
  useCardFonts,
  type VolumeMode,
  WorkoutCard,
} from '../share/ShareCards';
import { ScenePicker, useDuoScene } from '../share/ScenePicker';
import { useShareProfile } from '../share/ShareSheet';

const MAX_FONT_SCALE = 1.2;
const NO_ACTION = () => {};

type Kind = 'card' | 'stats';

/**
 * The workout page's Discover controls. Not posted: a "Post to Discover" button. Posted: what
 * went up, with View post and Remove post. Hidden while social features are off or the
 * workout has nothing to post.
 */
export function PostWorkoutSection({ workout, stats }: { workout: PastWorkout; stats: ShareStats }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const uid = user?.uid;
  const social = useSocialEnabled();
  const [settings, setSettings] = useState<{ mode: PostMode; visibility: Visibility } | null>(null);
  const [watched, setWatched] = useState<{ key: string; post: Post | null } | null>(null);
  const [composing, setComposing] = useState(false);
  // A fresh sheet each time it opens: the settings' visibility, and nothing left over.
  const [sheetKey, setSheetKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = `${uid}_${workout.id}`;
  const hasSets = workout.exercises.some((exercise) => exercise.sets.length > 0);

  useEffect(() => {
    let active = true;
    loadPostSettings()
      .then((value) => active && setSettings(value))
      .catch(() => active && setSettings({ mode: 'auto', visibility: 'followers' }));
    return () => {
      active = false;
    };
    // Read again each time the sheet closes, in case settings changed meanwhile.
  }, [composing]);

  useEffect(() => {
    if (!uid || social !== true) return;
    try {
      return subscribeWorkoutPost(
        uid,
        workout.id,
        (post) => setWatched({ key: `${uid}_${workout.id}`, post }),
        (cause) => {
          console.warn('Could not check whether the workout is posted', cause);
          setWatched({ key: `${uid}_${workout.id}`, post: null });
        },
      );
    } catch (cause) {
      console.warn('Could not check whether the workout is posted', cause);
    }
  }, [uid, workout.id, social]);

  if (!uid || social !== true || !hasSets) return null;
  // Only what belongs to this workout and account.
  const post = watched?.key === key ? watched.post : undefined;
  if (post === undefined || settings === null) {
    return (
      <View style={[styles.panel, styles.loadingPanel]}>
        <ActivityIndicator color={colors.onPrimary} />
      </View>
    );
  }

  async function remove() {
    if (!uid) return;
    setRemoving(true);
    setError(null);
    try {
      await deleteWorkoutPost(uid, workout.id);
      deleteHaptic();
      setConfirming(false);
    } catch (cause) {
      console.warn('Could not remove the post', cause);
      setError('Couldn’t remove the post. Please try again.');
    } finally {
      setRemoving(false);
    }
  }

  if (post) {
    const what = post.card ? 'Workout card' : 'Stats';
    const who = post.visibility === 'public' ? 'Everyone' : 'Followers';
    return (
      <View style={styles.panel}>
        <View style={styles.postedRow}>
          <View style={styles.postedMark}>
            <CheckIcon color={colors.brandDeep} size={14} />
          </View>
          <View style={styles.postedCopy}>
            <Text style={styles.postedTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Posted to Discover
            </Text>
            <Text style={styles.postedDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {what} · {who}
            </Text>
          </View>
        </View>
        {error && (
          <Text accessibilityRole="alert" style={styles.panelError} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {error}
          </Text>
        )}
        {confirming ? (
          <View style={styles.confirm}>
            <Text style={styles.confirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Take this post off Discover? Its kudos and comments go with it. The workout stays
              in your history.
            </Text>
            <View style={styles.buttons}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Keep post"
                disabled={removing}
                onPress={() => setConfirming(false)}
                style={({ pressed }) => [styles.glassButton, pressed && styles.pressed]}
              >
                <Text style={styles.glassButtonText} maxFontSizeMultiplier={1.1}>
                  Keep post
                </Text>
              </HapticPressable>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Confirm remove post"
                accessibilityState={{ busy: removing }}
                disabled={removing}
                onPress={() => void remove()}
                style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed]}
              >
                <Text style={styles.dangerButtonText} maxFontSizeMultiplier={1.1}>
                  {removing ? 'Removing…' : 'Remove'}
                </Text>
              </HapticPressable>
            </View>
          </View>
        ) : (
          <View style={styles.buttons}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="View post"
              onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
              style={({ pressed }) => [styles.whiteButton, pressed && styles.pressed]}
            >
              <Text style={styles.whiteButtonText} maxFontSizeMultiplier={1.1}>
                View post
              </Text>
            </HapticPressable>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Remove post"
              onPress={() => {
                setError(null);
                setConfirming(true);
              }}
              style={({ pressed }) => [styles.glassButton, pressed && styles.pressed]}
            >
              <Text style={styles.glassButtonText} maxFontSizeMultiplier={1.1}>
                Remove post
              </Text>
            </HapticPressable>
          </View>
        )}
      </View>
    );
  }

  const hint =
    settings.mode === 'off'
      ? 'Posting is off in Settings, but you can still post this one.'
      : settings.mode === 'manual'
        ? 'Share it as your workout card, or just the stats.'
        : 'Not on Discover. Post it as your workout card, or just the stats.';

  return (
    <View style={styles.panel}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel="Post workout"
        accessibilityHint="Choose how it looks on Discover"
        onPress={() => {
          setSheetKey((current) => current + 1);
          setComposing(true);
        }}
        style={({ pressed }) => [styles.postButton, pressed && styles.pressed]}
      >
        <Text style={styles.postButtonText} maxFontSizeMultiplier={1.1}>
          Post to Discover
        </Text>
      </HapticPressable>
      <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {hint}
      </Text>
      <PostWorkoutSheet
        key={sheetKey}
        visible={composing}
        workout={workout}
        stats={stats}
        defaultVisibility={settings.visibility}
        onClose={() => setComposing(false)}
      />
    </View>
  );
}

// --- The sheet ----------------------------------------------------------------------------------

/** A bottom sheet over a dimmed screen, like Discover's. Tapping outside closes it. */
function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(0));
  const maxHeight = height - insets.top - 24;

  // With the keyboard up, the sheet rides up with it as far as the room above allows; whatever
  // the keyboard still covers becomes extra scroll room, and the content scrolls up in the same
  // motion so the caption and Post sit just above the keyboard.
  const [lift] = useState(() => new Animated.Value(0));
  const sheetHeight = useRef(0);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [covered, setCovered] = useState(0);
  // Where the content is scrolled to and how much of it there is, to glide it back down when
  // the keyboard goes (dropping the extra room at once would make it jump).
  const scroll = useRef({ offset: 0, content: 0, viewport: 0 });
  const dropRoom = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (dropRoom.current) clearTimeout(dropRoom.current);
  }, []);
  useKeyboardChanges(({ height: keyboard, duration }) => {
    if (dropRoom.current) clearTimeout(dropRoom.current);
    dropRoom.current = null;
    if (keyboard === 0 || !visible) {
      followKeyboard(lift, 0, duration);
      const { offset, content, viewport } = scroll.current;
      const furthest = Math.max(0, content - viewport);
      if (offset > furthest) scroller.current?.scrollTo({ y: furthest, animated: true });
      dropRoom.current = setTimeout(() => setCovered(0), duration + 60);
      return;
    }
    const overlap = Math.max(0, keyboard - insets.bottom);
    const move = Math.min(overlap, Math.max(0, maxHeight - sheetHeight.current));
    followKeyboard(lift, -move, duration);
    const left = overlap - move;
    setCovered(left);
    if (left > 0) requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
  });

  useEffect(() => {
    if (!visible) return;
    // Every opening starts at rest, whatever the keyboard did while it was closed.
    lift.setValue(0);
    rise.setValue(0);
    Animated.timing(rise, {
      toValue: 1,
      duration: reduced ? 0 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, rise, reduced, lift]);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={styles.scrim} />
        </Pressable>
        <Animated.View
          accessibilityViewIsModal
          onLayout={(event) => {
            sheetHeight.current = event.nativeEvent.layout.height;
          }}
          style={[
            styles.sheet,
            { maxHeight },
            {
              transform: [
                {
                  translateY: Animated.add(
                    rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }),
                    lift,
                  ),
                },
              ],
            },
          ]}
        >
          <View style={styles.grabber} />
          <ScrollView
            ref={scroller}
            scrollEventThrottle={16}
            onScroll={(event) => {
              scroll.current.offset = event.nativeEvent.contentOffset.y;
            }}
            onContentSizeChange={(_, contentHeight) => {
              scroll.current.content = contentHeight;
            }}
            onLayout={(event) => {
              scroll.current.viewport = event.nativeEvent.layout.height;
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            contentInset={{ bottom: covered }}
            scrollIndicatorInsets={{ bottom: covered }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** A row of choices, one picked, in the brand gradient. */
function Segment<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <HapticPressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ selected, checked: selected }}
            onPress={() => onChange(option.id)}
            style={[styles.segmentOption, selected && styles.segmentOptionOn]}
          >
            {selected && <BrandFill style={StyleSheet.absoluteFill} />}
            <Text
              style={[styles.segmentText, selected && styles.segmentTextOn]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {option.label}
            </Text>
          </HapticPressable>
        );
      })}
    </View>
  );
}

function Label({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {children}
    </Text>
  );
}

/**
 * Choose how a workout goes up: its share card (highlighted lift, colour, per-rep or total
 * weight) or the stats Discover shows for every workout, with a caption and who sees it.
 */
export function PostWorkoutSheet({
  visible,
  workout,
  stats,
  defaultVisibility,
  onClose,
}: {
  visible: boolean;
  workout: PastWorkout;
  stats: ShareStats;
  defaultVisibility: Visibility;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { width: screenWidth } = useWindowDimensions();
  const profile = useShareProfile();
  const fontsReady = useCardFonts();

  const [kind, setKind] = useState<Kind>('card');
  // A new PR headlines the card by default; otherwise the workout's first exercise.
  const [liftIndex, setLiftIndex] = useState<number | null>(() =>
    stats.lifts.length ? Math.max(0, stats.lifts.findIndex((lift) => lift.pr)) : null,
  );
  const [theme, setTheme] = useState<CardTheme>(stats.party ? 'pink' : 'blue');
  const [volumeMode, setVolumeMode] = useState<VolumeMode>('rep');
  const duo = isDuo(stats);
  const { scene, setScene, options: sceneOptions } = useDuoScene(duo, stats.partner);
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lift = liftIndex === null ? null : (stats.lifts[liftIndex] ?? null);
  const cardWidth = Math.min(220, Math.min(screenWidth, 520) - 120);
  const name: string = profile.name;

  async function post() {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    const card: PostCard | undefined =
      kind === 'card'
        ? {
            routine: stats.routine,
            duration: stats.duration,
            party: stats.party,
            lift,
            theme,
            volumeMode,
            scene: duo ? scene : 'shards',
            handle: profile.handle,
          }
        : undefined;
    try {
      await postWorkout(user.uid, workout, { visibility, caption, card });
      successHaptic();
      setCaption('');
      onClose();
    } catch (cause) {
      console.warn('Could not post the workout', cause);
      setError(
        cause instanceof BlockedTextError
          ? cause.message
          : 'Your workout didn’t post. Check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  const summary = postFromWorkout(workout);
  const trimmed = caption.trim();

  return (
    <Sheet visible={visible} onClose={busy ? NO_ACTION : onClose}>
      {/* Not "Post to Discover": that's the confirm button's label, and tests tap it by name. */}
      <Text accessibilityRole="header" style={styles.sheetTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        New post
      </Text>

      <View style={styles.kinds} accessibilityRole="radiogroup" accessibilityLabel="What to post">
        {(
          [
            { id: 'card', label: 'Workout card', detail: 'Your share card, as designed' },
            { id: 'stats', label: 'Stats only', detail: 'Time, volume, sets and exercises' },
          ] as const
        ).map((option) => {
          const selected = kind === option.id;
          return (
            <HapticPressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={option.detail}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setKind(option.id)}
              style={({ pressed }) => [
                styles.kind,
                selected && styles.kindSelected,
                pressed && styles.kindPressed,
              ]}
            >
              <View style={[styles.radio, selected && styles.radioSelected]}>
                {selected && <CheckIcon color={colors.onPrimary} size={12} />}
              </View>
              <View style={styles.kindCopy}>
                <Text style={styles.kindTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {option.label}
                </Text>
                <Text style={styles.kindDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {option.detail}
                </Text>
              </View>
            </HapticPressable>
          );
        })}
      </View>

      {kind === 'card' ? (
        <>
          <View
            style={[styles.cardPreview, { width: cardWidth }]}
            accessible
            accessibilityRole="image"
            accessibilityLabel="Preview of your workout card"
          >
            {fontsReady ? (
              <WorkoutCard
                stats={stats}
                lift={lift}
                profile={profile}
                theme={theme}
                volumeMode={volumeMode}
                scene={duo ? scene : 'shards'}
                width={cardWidth}
                media={null}
              />
            ) : (
              <ActivityIndicator color="#FFFFFF" style={styles.previewLoading} />
            )}
          </View>

          <Label>Highlight</Label>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
            accessibilityRole="radiogroup"
            accessibilityLabel="Highlighted lift"
          >
            {[null, ...stats.lifts.map((_, index) => index)].map((index) => {
              const selected = index === liftIndex;
              const item = index === null ? null : stats.lifts[index];
              const label = item ? item.name : 'None';
              return (
                <HapticPressable
                  key={index === null ? 'none' : `${index}-${label}`}
                  accessibilityRole="radio"
                  accessibilityLabel={item ? `Highlight ${label}` : 'No highlighted lift'}
                  accessibilityState={{ selected, checked: selected }}
                  onPress={() => setLiftIndex(index)}
                  style={({ pressed }) => [
                    styles.chip,
                    selected && styles.chipOn,
                    pressed && styles.kindPressed,
                  ]}
                >
                  {selected && <BrandFill style={StyleSheet.absoluteFill} />}
                  <Text
                    style={[styles.chipText, selected && styles.chipTextOn]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {item?.pr ? `${label} · PR` : label}
                  </Text>
                </HapticPressable>
              );
            })}
          </ScrollView>

          <Label>Colour</Label>
          <Segment
            label="Card colour"
            value={theme}
            onChange={setTheme}
            options={[
              { id: 'blue', label: 'Blue' },
              { id: 'pink', label: 'Pink' },
            ]}
          />

          {lift && (
            <>
              <Label>Weight</Label>
              <Segment
                label="Weight shown"
                value={volumeMode}
                onChange={setVolumeMode}
                options={[
                  { id: 'rep', label: 'Per rep' },
                  { id: 'total', label: 'Total' },
                ]}
              />
            </>
          )}

          {duo && (
            <>
              <Label>Scene</Label>
              <ScenePicker
                theme={theme}
                value={scene}
                options={sceneOptions}
                onChange={setScene}
              />
            </>
          )}
        </>
      ) : (
        <View
          style={styles.statsPreview}
          pointerEvents="none"
          accessible
          accessibilityLabel={`Preview of your post: ${summary.title}, ${summary.sets} sets`}
        >
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <FeedWorkoutCard
              post={{
                kind: 'workout',
                id: 'preview',
                ownerUid: user?.uid,
                name,
                minutesAgo: 0,
                place: '',
                ...summary,
                caption: trimmed || undefined,
                kudos: 0,
                comments: 0,
                following: true,
              }}
              given={false}
              onKudos={NO_ACTION}
              onComments={NO_ACTION}
            />
          </View>
        </View>
      )}

      <Label>Caption</Label>
      <TextInput
        value={caption}
        onChangeText={setCaption}
        placeholder="Add a caption (optional)"
        placeholderTextColor={colors.iconFaint}
        maxLength={MAX_CAPTION}
        multiline
        accessibilityLabel="Caption"
        style={styles.input}
      />
      <Text style={styles.counter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {caption.length}/{MAX_CAPTION}
      </Text>

      <Label>Who can see it</Label>
      <Segment
        label="Who can see it"
        value={visibility}
        onChange={setVisibility}
        options={[
          { id: 'followers', label: 'Followers' },
          { id: 'public', label: 'Everyone' },
        ]}
      />

      {error && (
        <Text accessibilityRole="alert" style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {error}
        </Text>
      )}

      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel="Post to Discover"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={() => void post()}
        style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
      >
        <BrandFill style={StyleSheet.absoluteFill} />
        {busy ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={styles.primaryText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Post
          </Text>
        )}
      </HapticPressable>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel="Cancel"
        disabled={busy}
        onPress={onClose}
        style={({ pressed }) => [styles.ghost, pressed && styles.ghostPressed]}
      >
        <Text style={styles.ghostText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Cancel
        </Text>
      </HapticPressable>
    </Sheet>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // On the workout page's brand background, in both themes.
    panel: {
      marginTop: 14,
      padding: 14,
      gap: 10,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    loadingPanel: { minHeight: 76, alignItems: 'center', justifyContent: 'center' },
    postButton: {
      height: 50,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 25,
      borderCurve: 'continuous',
      // A white button on the brand background in both themes.
      backgroundColor: '#FFFFFF',
    },
    postButtonText: { fontFamily: fonts.semiBold, fontSize: 16, color: '#0045F5' },
    hint: {
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
      color: colors.onPrimaryMuted,
    },
    pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
    postedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    postedMark: {
      width: 30,
      height: 30,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 15,
      backgroundColor: '#FFFFFF',
    },
    postedCopy: { flex: 1, gap: 1 },
    postedTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },
    postedDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.onPrimaryMuted },
    panelError: { fontFamily: fonts.medium, fontSize: 13.5, color: '#FFFFFF' },
    confirm: { gap: 10 },
    confirmText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.onPrimary },
    buttons: { flexDirection: 'row', gap: 10 },
    whiteButton: {
      flex: 1,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
      backgroundColor: '#FFFFFF',
    },
    whiteButtonText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#0045F5' },
    glassButton: {
      flex: 1,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.35)',
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    glassButtonText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' },
    dangerButton: {
      flex: 1,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
      backgroundColor: colors.danger,
    },
    dangerButtonText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' },

    // The sheet, in the app's surface colours.
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    scrim: { flex: 1, backgroundColor: colors.scrim },
    sheet: {
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      borderCurve: 'continuous',
      backgroundColor: colors.background,
      boxShadow: colors.floatingShadow,
    },
    grabber: {
      alignSelf: 'center',
      width: 38,
      height: 5,
      marginBottom: 14,
      borderRadius: 3,
      backgroundColor: colors.surfaceBorder,
    },
    sheetTitle: {
      marginBottom: 14,
      fontFamily: fonts.semiBold,
      fontSize: 22,
      letterSpacing: -0.5,
      textAlign: 'center',
      color: colors.text,
    },
    kinds: { flexDirection: 'row', gap: 10 },
    kind: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 12,
      borderRadius: 18,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    kindSelected: { borderColor: colors.primary, backgroundColor: colors.tile },
    kindPressed: { opacity: 0.75 },
    kindCopy: { flex: 1, gap: 2 },
    kindTitle: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
    kindDetail: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 16, color: colors.icon },
    radio: {
      width: 22,
      height: 22,
      marginTop: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 11,
      borderWidth: 1.5,
      borderColor: colors.iconFaint,
    },
    radioSelected: { borderWidth: 0, backgroundColor: colors.primary },
    cardPreview: {
      alignSelf: 'center',
      marginTop: 16,
      aspectRatio: 9 / 16,
      overflow: 'hidden',
      borderRadius: 16,
      borderCurve: 'continuous',
      backgroundColor: '#0045F5',
      boxShadow: colors.cardShadow,
    },
    previewLoading: { flex: 1 },
    statsPreview: { marginTop: 16 },
    label: {
      marginTop: 16,
      marginBottom: 8,
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
    },
    chips: { gap: 8, paddingRight: 4 },
    chip: {
      height: 38,
      maxWidth: 220,
      paddingHorizontal: 14,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 19,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    chipOn: { borderColor: 'transparent', boxShadow: colors.brandShadow },
    chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
    chipTextOn: { color: colors.onPrimary },
    segment: {
      flexDirection: 'row',
      padding: 3,
      borderRadius: 22,
      backgroundColor: colors.tile,
    },
    segmentOption: {
      flex: 1,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 19,
    },
    segmentOptionOn: { boxShadow: colors.brandShadow },
    segmentText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    segmentTextOn: { color: colors.onPrimary },
    input: {
      minHeight: 80,
      maxHeight: 160,
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      fontFamily: fonts.medium,
      fontSize: 15.5,
      lineHeight: 21,
      color: colors.text,
      textAlignVertical: 'top',
    },
    counter: {
      marginTop: 6,
      alignSelf: 'flex-end',
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.iconFaint,
      fontVariant: ['tabular-nums'],
    },
    error: {
      marginTop: 12,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
    primary: {
      height: 54,
      marginTop: 20,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 27,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    primaryPressed: { transform: [{ scale: 0.98 }] },
    primaryText: { fontFamily: fonts.semiBold, fontSize: 16.5, color: colors.onPrimary },
    ghost: { height: 48, marginTop: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
    ghostPressed: { backgroundColor: colors.tile },
    ghostText: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
  });
}
