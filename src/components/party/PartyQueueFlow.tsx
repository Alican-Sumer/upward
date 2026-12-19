import { BlurTargetView, BlurView } from 'expo-blur';
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandFill } from '../common/BrandFill';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DiscoFloor } from '../common/DiscoFloor';
import { buttonHaptic, HapticPressable, successHaptic } from '../common/HapticPressable';
import { CheckIcon, CloseIcon } from '../common/icons';
import { PartyTheme, useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { Confetti } from '../workout/WorkoutCelebration';
import { type Friend, FRIENDS, firstName, initials, MAX_PARTY_FRIENDS } from '../../friends';
import { FREESTYLE, POPULAR_ROUTINES, type Routine } from '../../routines';
import { useSavedRoutines } from '../../savedRoutines';
import { fonts, partyConfetti, shadows, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

type Point = { x: number; y: number };

const WASH_START_SCALE = 0.02;
// How long each friend takes to ready up once you've confirmed: a base, a stagger, and a
// random wobble, so they don't all tap at once.
const FRIEND_READY_BASE_MS = 1300;
const FRIEND_READY_STAGGER_MS = 900;
const FRIEND_READY_JITTER_MS = 1100;
// A short pause on "everyone's ready" before the countdown starts.
const LAUNCH_DELAY_MS = 750;
const BEATS = ['3', '2', '1', 'GO!'];
const BEAT_MS = 720;
const GO_MS = 980;

type Props = {
  visible: boolean;
  /** The home screen, blurred behind the invite step. */
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
  /** Everyone's ready and the countdown has hit GO: the party workout takes over. */
  onStart: (routine: Routine, friends: Friend[]) => void;
};

/**
 * Party Queue: invite friends over the blurred home screen, then wash into a pink lobby
 * where everyone readies up, the leader picks the routine, and a countdown kicks it off.
 */
export function PartyQueueFlow(props: Props) {
  return (
    <PartyTheme>
      <Flow {...props} />
    </PartyTheme>
  );
}

function Flow({ visible, blurTarget, onClose, onStart }: Props) {
  const styles = useStyles();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  const [stage, setStage] = useState<'invite' | 'lobby'>('invite');
  const [invited, setInvited] = useState<Friend[]>([]);

  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 260 : 320,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, progress]);

  // Sending the invites floods the screen pink from the Invite button, into the lobby.
  const [wash, setWash] = useState<Point | null>(null);
  const [washScale] = useState(() => new Animated.Value(WASH_START_SCALE));
  const [washInverse] = useState(() => Animated.divide(1, washScale));
  const sendInvites = (friends: Friend[], center: Point) => {
    if (wash) return;
    setInvited(friends);
    setWash(center);
    washScale.setValue(WASH_START_SCALE);
    Animated.timing(washScale, {
      toValue: 1,
      duration: 560,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) {
        setWash(null);
        return;
      }
      setStage('lobby');
      // The lobby mounts above the wash with the same gradient; drop the wash a beat later.
      setTimeout(() => setWash(null), 300);
    });
  };

  if (!mounted) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: progress }]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      {stage === 'invite' && (
        <InviteStep blurTarget={blurTarget} onClose={onClose} onInvite={sendInvites} />
      )}
      {wash && (
        <Wash
          origin={wash}
          screenWidth={screenWidth}
          screenHeight={screenHeight}
          scale={washScale}
          inverse={washInverse}
          style={styles.wash}
        />
      )}
      {stage === 'lobby' && (
        <Lobby friends={invited} onLeave={onClose} onStart={onStart} active={visible} />
      )}
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------
// Invite

function InviteStep({
  blurTarget,
  onClose,
  onInvite,
}: {
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
  onInvite: (friends: Friend[], center: Point) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string[]>([]);
  const full = selected.length >= MAX_PARTY_FRIENDS;
  const toggle = (id: string) =>
    setSelected((ids) =>
      ids.includes(id) ? ids.filter((other) => other !== id) : full ? ids : [...ids, id],
    );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const inviteRef = useRef<ComponentRef<typeof HapticPressable>>(null);
  const invite = () => {
    // Friends join in the order they appear in the list.
    const friends = FRIENDS.filter((friend) => selected.includes(friend.id));
    inviteRef.current?.measureInWindow((x, y, w, h) =>
      onInvite(friends, { x: x + w / 2, y: y + h / 2 }),
    );
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
        <BlurView
          blurTarget={blurTarget}
          blurMethod="dimezisBlurView"
          intensity={32}
          tint="light"
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.scrim} />
      </Pressable>

      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.invitePanel}>
          <Text accessibilityRole="header" style={styles.inviteTitle} maxFontSizeMultiplier={1.2}>
            Party Queue
          </Text>
          <Text style={styles.inviteDetail} maxFontSizeMultiplier={1.2}>
            Invite friends to work out with you. Everyone does the same routine and tracks their own
            sets. Up to {MAX_PARTY_FRIENDS}.
          </Text>

          <ScrollView
            style={styles.friendList}
            contentContainerStyle={styles.friendListContent}
            showsVerticalScrollIndicator={false}
          >
            {FRIENDS.map((friend) => {
              const on = selected.includes(friend.id);
              const disabled = full && !on;
              return (
                <HapticPressable
                  key={friend.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled }}
                  accessibilityLabel={`${friend.name}, ${friend.activity}`}
                  disabled={disabled}
                  onPress={() => toggle(friend.id)}
                  style={({ pressed }) => [
                    styles.friendRow,
                    on && styles.friendRowOn,
                    pressed && styles.friendRowPressed,
                    disabled && styles.friendRowDisabled,
                  ]}
                >
                  <Avatar name={friend.name} tone="brand" />
                  <View style={styles.friendText}>
                    <Text style={styles.friendName} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                      {friend.name}
                    </Text>
                    <View style={styles.friendMeta}>
                      {friend.online && <View style={styles.onlineDot} />}
                      <Text
                        style={styles.friendActivity}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.2}
                      >
                        {friend.handle} · {friend.activity}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.check, on && styles.checkOn]}>
                    {on && (
                      <>
                        <BrandFill style={StyleSheet.absoluteFill} />
                        <CheckIcon color={colors.onPrimary} size={13} />
                      </>
                    )}
                  </View>
                </HapticPressable>
              );
            })}
          </ScrollView>

          <HapticPressable
            ref={inviteRef}
            accessibilityRole="button"
            disabled={selected.length === 0}
            onPress={invite}
            style={({ pressed }) => [
              styles.inviteButton,
              pressed && styles.pressed,
              selected.length === 0 && styles.inviteButtonDisabled,
            ]}
          >
            <BrandFill style={StyleSheet.absoluteFill} />
            <Text style={styles.inviteButtonText} maxFontSizeMultiplier={1.2}>
              {selected.length === 0
                ? 'Choose friends to invite'
                : `Invite ${selected.length} ${selected.length === 1 ? 'Friend' : 'Friends'}`}
            </Text>
          </HapticPressable>
        </View>

        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
        >
          <CloseIcon color={colors.text} />
        </HapticPressable>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Lobby

function Lobby({
  friends,
  onLeave,
  onStart,
  active,
}: {
  friends: Friend[];
  onLeave: () => void;
  onStart: (routine: Routine, friends: Friend[]) => void;
  /** False while the whole flow fades out, so nothing in it reacts any more. */
  active: boolean;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const lobbyBlur = useRef<ComponentRef<typeof View>>(null);
  const savedRoutines = useSavedRoutines();

  const [source, setSource] = useState<'mine' | 'popular'>('mine');
  const routines = source === 'mine' ? [FREESTYLE, ...savedRoutines] : POPULAR_ROUTINES;
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [leaderReady, setLeaderReady] = useState(false);
  const [readyIds, setReadyIds] = useState<string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [launching, setLaunching] = useState(false);

  // Once you confirm, your friends ready up one by one (mocked until there's a real backend).
  useEffect(() => {
    if (!leaderReady) return;
    const timers = friends.map((friend, i) =>
      setTimeout(
        () => {
          setReadyIds((ids) => (ids.includes(friend.id) ? ids : [...ids, friend.id]));
          buttonHaptic();
        },
        FRIEND_READY_BASE_MS + i * FRIEND_READY_STAGGER_MS + Math.random() * FRIEND_READY_JITTER_MS,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [leaderReady, friends]);

  const allReady = leaderReady && friends.every((friend) => readyIds.includes(friend.id));
  useEffect(() => {
    if (!allReady) return;
    successHaptic();
    const timer = setTimeout(() => setLaunching(true), LAUNCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [allReady]);

  const confirm = () => {
    if (!routine) return;
    setLeaderReady(true);
  };
  // Changing the routine puts everyone back to Not Ready, so they all agree to the new plan.
  const change = () => {
    setLeaderReady(false);
    setReadyIds([]);
  };

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!launching) setLeaving((open) => !open);
      return true;
    });
    return () => sub.remove();
  }, [active, launching]);

  // The lobby's content steps back as the countdown takes the stage.
  const [shown] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!launching) return;
    Animated.timing(shown, {
      toValue: 0,
      duration: 320,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [launching, shown]);
  const contentStyle = {
    flex: 1,
    opacity: shown,
    transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
  };

  const waitingOn = friends.filter((friend) => !readyIds.includes(friend.id));
  const heading = allReady
    ? "Everyone's ready!"
    : leaderReady
      ? `Waiting on ${waitingOn.map((friend) => firstName(friend.name)).join(', ')}`
      : 'Pick the routine';

  return (
    <View style={StyleSheet.absoluteFill}>
      <BlurTargetView ref={lobbyBlur} style={StyleSheet.absoluteFill}>
        <BrandFill style={StyleSheet.absoluteFill} />

        <Animated.View
          style={[contentStyle, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}
          pointerEvents={launching ? 'none' : 'auto'}
        >
          <View style={styles.lobbyTop}>
            <View style={styles.lobbyTitles}>
              <Text style={styles.lobbyEyebrow} maxFontSizeMultiplier={1}>
                PARTY QUEUE · {friends.length + 1}
              </Text>
              <Text
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                style={styles.lobbyTitle}
                numberOfLines={2}
                maxFontSizeMultiplier={1.1}
              >
                {heading}
              </Text>
            </View>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Leave party"
              hitSlop={8}
              onPress={() => setLeaving(true)}
              style={({ pressed }) => [styles.glassRound, pressed && styles.roundPressed]}
            >
              <CloseIcon color="#FFFFFF" />
            </HapticPressable>
          </View>

          <ScrollView
            style={styles.members}
            contentContainerStyle={styles.membersContent}
            showsVerticalScrollIndicator={false}
          >
            <MemberRow name="You" detail="Party leader" ready={leaderReady} />
            {friends.map((friend) => (
              <MemberRow
                key={friend.id}
                name={friend.name}
                detail={friend.handle}
                ready={readyIds.includes(friend.id)}
              />
            ))}
          </ScrollView>

          <View style={styles.routineSection}>
            <View style={styles.routineHeader}>
              <Text style={styles.sectionLabel} maxFontSizeMultiplier={1}>
                ROUTINE
              </Text>
              <View style={styles.sourceChips}>
                {(['mine', 'popular'] as const).map((id) => (
                  <HapticPressable
                    key={id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: source === id, disabled: leaderReady }}
                    disabled={leaderReady}
                    onPress={() => setSource(id)}
                    style={[styles.sourceChip, source === id && styles.sourceChipOn]}
                  >
                    <Text
                      style={[styles.sourceChipText, source === id && styles.sourceChipTextOn]}
                      maxFontSizeMultiplier={1.1}
                    >
                      {id === 'mine' ? 'Yours' : 'Popular'}
                    </Text>
                  </HapticPressable>
                ))}
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tiles}
              style={leaderReady && styles.tilesLocked}
            >
              {routines.map((item) => (
                <RoutineTile
                  key={item.id}
                  routine={item}
                  selected={routine?.id === item.id}
                  disabled={leaderReady}
                  onPress={() => setRoutine(item)}
                />
              ))}
            </ScrollView>

            {leaderReady ? (
              <HapticPressable
                accessibilityRole="button"
                accessibilityHint="Puts everyone back to Not Ready"
                disabled={allReady}
                onPress={change}
                style={({ pressed }) => [
                  styles.ghostButton,
                  pressed && styles.pressed,
                  allReady && styles.hidden,
                ]}
              >
                <Text style={styles.ghostButtonText} maxFontSizeMultiplier={1.2}>
                  Change Routine
                </Text>
              </HapticPressable>
            ) : (
              <HapticPressable
                accessibilityRole="button"
                disabled={!routine}
                onPress={confirm}
                style={({ pressed }) => [
                  styles.confirmButton,
                  pressed && styles.pressed,
                  !routine && styles.confirmButtonDisabled,
                ]}
              >
                <Text
                  style={styles.confirmButtonText}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {routine ? `Confirm ${routine.name}` : 'Choose a routine'}
                </Text>
              </HapticPressable>
            )}
          </View>
        </Animated.View>

        {launching && routine && <Countdown onGo={() => onStart(routine, friends)} />}
      </BlurTargetView>

      <ConfirmDialog
        visible={leaving}
        title="Leave the party?"
        detail="Your invites will be cancelled."
        confirmLabel="Leave Party"
        blurTarget={lobbyBlur}
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          onLeave();
        }}
      />
    </View>
  );
}

function MemberRow({ name, detail, ready }: { name: string; detail: string; ready: boolean }) {
  const styles = useStyles();
  return (
    <View
      style={styles.member}
      accessible
      accessibilityLabel={`${name}, ${ready ? 'ready' : 'not ready'}`}
    >
      <Avatar name={name === 'You' ? 'You' : name} tone="light" />
      <View style={styles.memberText}>
        <Text style={styles.memberName} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {name}
        </Text>
        <Text style={styles.memberDetail} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {detail}
        </Text>
      </View>
      {/* Remounts on every change, so flipping to Ready pops in. */}
      <StatusPill key={ready ? 'ready' : 'waiting'} ready={ready} />
    </View>
  );
}

function StatusPill({ ready }: { ready: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(ready && !reduced ? 0 : 1));
  useEffect(() => {
    if (!ready || reduced) return;
    Animated.spring(pop, {
      toValue: 1,
      friction: 5,
      tension: 160,
      useNativeDriver: true,
    }).start();
  }, [pop, ready, reduced]);
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });

  return (
    <Animated.View
      style={[styles.pill, ready && styles.pillReady, { opacity: pop, transform: [{ scale }] }]}
    >
      {ready && <CheckIcon color={colors.brandDeep} size={12} />}
      <Text style={[styles.pillText, ready && styles.pillTextReady]} maxFontSizeMultiplier={1}>
        {ready ? 'Ready' : 'Not Ready'}
      </Text>
    </Animated.View>
  );
}

function RoutineTile({
  routine,
  selected,
  disabled,
  onPress,
}: {
  routine: Routine;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const count = routine.exercises.length;
  return (
    <HapticPressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, selected && styles.tileOn, pressed && styles.pressed]}
    >
      <Text
        style={[styles.tileName, selected && styles.tileNameOn]}
        numberOfLines={2}
        maxFontSizeMultiplier={1.1}
      >
        {routine.name}
      </Text>
      <Text
        style={[styles.tileDetail, selected && styles.tileDetailOn]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.1}
      >
        {count === 0 ? 'Add exercises as you go' : `${routine.session} · ${count} exercises`}
      </Text>
      {selected && (
        <View style={styles.tileCheck}>
          <BrandFill style={StyleSheet.absoluteFill} />
          <CheckIcon color={colors.onPrimary} size={11} />
        </View>
      )}
    </HapticPressable>
  );
}

// ---------------------------------------------------------------------------------------
// Countdown: 3, 2, 1, GO! Each beat punches in big, a ring ripples out and the floor
// flashes; GO! throws confetti, then the workout takes over.

function Countdown({ onGo }: { onGo: () => void }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [beat] = useState(() => new Animated.Value(0));
  const [confetti, setConfetti] = useState(0);
  // Kept in a ref so a re-render of the lobby never restarts the countdown.
  const go = useRef(onGo);
  useEffect(() => {
    go.current = onGo;
  });

  useEffect(() => {
    let cancelled = false;
    const run = (i: number) => {
      if (cancelled) return;
      setIndex(i);
      const last = i === BEATS.length - 1;
      if (last) {
        successHaptic();
        setConfetti((n) => n + 1);
      } else {
        buttonHaptic();
      }
      beat.setValue(0);
      Animated.timing(beat, {
        toValue: 1,
        duration: last ? GO_MS : BEAT_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished || cancelled) return;
        if (last) go.current();
        else run(i + 1);
      });
    };
    run(0);
    return () => {
      cancelled = true;
      beat.stopAnimation();
    };
  }, [beat]);

  const isGo = index === BEATS.length - 1;
  const numberStyle = {
    opacity: beat.interpolate({
      inputRange: [0, 0.12, isGo ? 1 : 0.72, 1],
      outputRange: [0, 1, 1, isGo ? 1 : 0],
    }),
    transform: [
      {
        scale: reduced
          ? 1
          : beat.interpolate({
              inputRange: [0, 0.22, 1],
              outputRange: [2.1, 1, isGo ? 1.08 : 0.82],
              extrapolate: 'clamp',
            }),
      },
      {
        rotate: beat.interpolate({
          inputRange: [0, 0.22, 1],
          outputRange: reduced ? ['0deg', '0deg', '0deg'] : ['-8deg', '0deg', '0deg'],
        }),
      },
    ],
  };
  const ringStyle = {
    opacity: beat.interpolate({ inputRange: [0, 0.08, 0.7], outputRange: [0, 0.55, 0] }),
    transform: [
      {
        scale: reduced
          ? 1
          : beat.interpolate({
              inputRange: [0, 0.7],
              outputRange: [0.4, 3.4],
              extrapolate: 'clamp',
            }),
      },
    ],
  };
  const flashStyle = {
    opacity: beat.interpolate({
      inputRange: [0, 0.06, 0.4],
      outputRange: [0, isGo ? 0.34 : 0.16, 0],
    }),
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessible
      accessibilityLiveRegion="assertive"
      accessibilityLabel={isGo ? 'Go!' : `Starting in ${BEATS[index]}`}
    >
      {/* Each beat lights the whole disco floor up for a moment. */}
      <Animated.View style={[StyleSheet.absoluteFill, flashStyle]}>
        <DiscoFloor
          id="partyCountdownFloor"
          cell={30}
          whiteOpacity={0.5}
          blackOpacity={0.12}
          driftMs={14000}
        />
      </Animated.View>
      <View style={styles.countdownCenter}>
        <Animated.View style={[styles.ring, ringStyle]} />
        <Animated.Text
          key={index}
          style={[styles.countdownText, isGo && styles.countdownGo, numberStyle]}
          maxFontSizeMultiplier={1}
        >
          {BEATS[index]}
        </Animated.Text>
      </View>
      <Confetti burst={confetti} palette={partyConfetti} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------

function Avatar({ name, tone }: { name: string; tone: 'brand' | 'light' }) {
  const styles = useStyles();
  return (
    <View style={[styles.avatar, tone === 'light' && styles.avatarLight]}>
      {tone === 'brand' && <BrandFill style={StyleSheet.absoluteFill} />}
      <Text
        style={[styles.avatarText, tone === 'light' && styles.avatarTextLight]}
        maxFontSizeMultiplier={1}
      >
        {name === 'You' ? 'You' : initials(name)}
      </Text>
    </View>
  );
}

/** A circle centered on the Invite button that grows until it covers the farthest corner. */
function Wash({
  origin: { x, y },
  screenWidth,
  screenHeight,
  scale,
  inverse,
  style,
}: {
  origin: Point;
  screenWidth: number;
  screenHeight: number;
  scale: Animated.Value;
  inverse: Animated.AnimatedDivision;
  style: object;
}) {
  const radius = Math.hypot(Math.max(x, screenWidth - x), Math.max(y, screenHeight - y));
  const size = radius * 2;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        style,
        {
          left: x - radius,
          top: y - radius,
          width: size,
          height: size,
          borderRadius: radius,
          transform: [{ scale }],
        },
      ]}
    >
      {/* Counter-scaled so the gradient stays pinned to the screen as the circle grows. */}
      <Animated.View style={{ width: size, height: size, transform: [{ scale: inverse }] }}>
        <BrandFill
          style={{
            position: 'absolute',
            left: radius - x,
            top: radius - y,
            width: screenWidth,
            height: screenHeight,
          }}
        />
      </Animated.View>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------

function useStyles() {
  return useThemedStyles(createStyles);
}

const WHITE = '#FFFFFF';
const WHITE_MUTED = 'rgba(255, 255, 255, 0.8)';
const GLASS = 'rgba(255, 255, 255, 0.16)';
const GLASS_BORDER = 'rgba(255, 255, 255, 0.3)';

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(72, 8, 40, 0.16)' },
    center: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 20,
      gap: 16,
    },
    wash: { position: 'absolute', overflow: 'hidden' },
    pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
    hidden: { opacity: 0 },

    invitePanel: {
      width: '100%',
      maxWidth: 440,
      maxHeight: '78%',
      padding: 20,
      paddingTop: 22,
      borderRadius: 30,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.card,
    },
    inviteTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 22,
      letterSpacing: -0.5,
      color: colors.text,
    },
    inviteDetail: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 13.5,
      lineHeight: 19,
      color: colors.icon,
    },
    friendList: { marginTop: 14, flexGrow: 0 },
    friendListContent: { gap: 6 },
    friendRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 10,
      borderRadius: 20,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'transparent',
    },
    friendRowOn: { borderColor: colors.brandBorder, backgroundColor: colors.brandTint },
    friendRowPressed: { backgroundColor: colors.tile },
    friendRowDisabled: { opacity: 0.4 },
    friendText: { flex: 1, gap: 2 },
    friendName: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
    friendMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    onlineDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.success },
    friendActivity: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon },
    check: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderWidth: 1.5,
      borderColor: colors.surfaceBorder,
    },
    checkOn: { borderWidth: 0 },
    inviteButton: {
      height: 56,
      marginTop: 16,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 28,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    inviteButtonDisabled: { opacity: 0.45, boxShadow: 'none' },
    inviteButtonText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
    round: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    roundPressed: { transform: [{ scale: 0.94 }] },

    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    avatarLight: { backgroundColor: WHITE },
    avatarText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },
    avatarTextLight: { color: '#E0106D', fontSize: 14 },

    lobbyTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingHorizontal: 22,
    },
    lobbyTitles: { flex: 1, gap: 4 },
    lobbyEyebrow: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      letterSpacing: 1.4,
      color: WHITE_MUTED,
    },
    lobbyTitle: {
      fontFamily: fonts.display,
      fontSize: 32,
      lineHeight: 38,
      letterSpacing: -1.2,
      color: WHITE,
      paddingRight: 6,
    },
    glassRound: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: GLASS_BORDER,
      backgroundColor: GLASS,
    },

    members: { flex: 1, marginTop: 18 },
    membersContent: { gap: 10, paddingHorizontal: 20, paddingBottom: 12 },
    member: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 12,
      paddingRight: 14,
      borderRadius: 24,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: GLASS_BORDER,
      backgroundColor: GLASS,
    },
    memberText: { flex: 1, gap: 2 },
    memberName: { fontFamily: fonts.semiBold, fontSize: 16, color: WHITE },
    memberDetail: { fontFamily: fonts.medium, fontSize: 12.5, color: WHITE_MUTED },
    pill: {
      height: 30,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 12,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.38)',
      backgroundColor: 'rgba(255, 255, 255, 0.1)',
    },
    pillReady: { borderColor: WHITE, backgroundColor: WHITE },
    pillText: { fontFamily: fonts.semiBold, fontSize: 13, color: WHITE },
    pillTextReady: { color: '#E0106D' },

    routineSection: { paddingTop: 8 },
    routineHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 22,
      marginBottom: 10,
    },
    sectionLabel: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      letterSpacing: 1.4,
      color: WHITE_MUTED,
    },
    sourceChips: { flexDirection: 'row', gap: 6 },
    sourceChip: {
      height: 30,
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: GLASS_BORDER,
    },
    sourceChipOn: { borderColor: WHITE, backgroundColor: WHITE },
    sourceChipText: { fontFamily: fonts.semiBold, fontSize: 13, color: WHITE },
    sourceChipTextOn: { color: '#E0106D' },
    tiles: { gap: 10, paddingHorizontal: 20 },
    tilesLocked: { opacity: 0.55 },
    tile: {
      width: 172,
      minHeight: 96,
      padding: 14,
      justifyContent: 'space-between',
      gap: 8,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: GLASS_BORDER,
      backgroundColor: GLASS,
    },
    tileOn: { borderColor: WHITE, backgroundColor: WHITE },
    tileName: {
      fontFamily: fonts.semiBold,
      fontSize: 15,
      lineHeight: 19,
      letterSpacing: -0.2,
      color: WHITE,
      paddingRight: 22,
    },
    tileNameOn: { color: colors.text },
    tileDetail: { fontFamily: fonts.medium, fontSize: 12, color: WHITE_MUTED },
    tileDetailOn: { color: colors.icon },
    tileCheck: {
      position: 'absolute',
      top: 12,
      right: 12,
      width: 22,
      height: 22,
      borderRadius: 11,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },

    confirmButton: {
      height: 58,
      marginTop: 16,
      marginHorizontal: 20,
      paddingHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 29,
      borderCurve: 'continuous',
      backgroundColor: WHITE,
      boxShadow: '0 12px 30px rgba(120, 0, 50, 0.24)',
    },
    confirmButtonDisabled: { opacity: 0.55, boxShadow: 'none' },
    confirmButtonText: { fontFamily: fonts.semiBold, fontSize: 17, color: '#E0106D' },
    ghostButton: {
      height: 58,
      marginTop: 16,
      marginHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 29,
      borderCurve: 'continuous',
      borderWidth: 1.5,
      borderColor: 'rgba(255, 255, 255, 0.7)',
    },
    ghostButtonText: { fontFamily: fonts.semiBold, fontSize: 17, color: WHITE },

    countdownCenter: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ring: {
      position: 'absolute',
      width: 170,
      height: 170,
      borderRadius: 85,
      borderWidth: 3,
      borderColor: WHITE,
    },
    countdownText: {
      fontFamily: fonts.display,
      fontSize: 150,
      lineHeight: 176,
      letterSpacing: -6,
      color: WHITE,
      paddingHorizontal: 24,
      textShadowColor: 'rgba(120, 0, 50, 0.28)',
      textShadowOffset: { width: 0, height: 8 },
      textShadowRadius: 24,
    },
    countdownGo: { fontSize: 112, lineHeight: 136, letterSpacing: -4 },
  });
}
