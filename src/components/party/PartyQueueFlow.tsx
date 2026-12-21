import { BlurTargetView, BlurView } from 'expo-blur';
import { Image } from 'expo-image';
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

import { ScreenBackdrop } from '../common/ScreenBackdrop';
import { BrandFill } from '../common/BrandFill';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DiscoFloor } from '../common/DiscoFloor';
import { buttonHaptic, HapticPressable, successHaptic } from '../common/HapticPressable';
import { CheckIcon, CloseIcon, PlusIcon } from '../common/icons';
import { PartyTheme, useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { Confetti } from '../workout/WorkoutCelebration';
import {
  confirmRoutine,
  createParty,
  endParty,
  handOffAndLeave,
  inviteMore,
  invitesLeft,
  leaveParty,
  MAX_PARTY_FRIENDS,
  type PartyMember,
  removeMember,
  reopenRoutine,
  setPartyStatus,
  setReady,
} from '../../backend/party';
import { PartyChoiceDialog } from './PartyChoiceDialog';
import { useMemberPhoto } from '../../backend/profile';
import { setSocialEnabled } from '../../backend/social';
import { useParty, usePartyFriends } from '../../backend/useParty';
import { useSocialEnabled } from '../../backend/useSocial';
import { type Friend, firstName, initials } from '../../friends';
import { useAuth } from '../providers/AuthProvider';
import { FREESTYLE, POPULAR_ROUTINES, type Routine } from '../../routines';
import { useSavedRoutines } from '../../savedRoutines';
import { fonts, lightColors, partyConfetti, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

type Point = { x: number; y: number };

const WASH_START_SCALE = 0.02;
// A short pause on "everyone's ready" before the countdown starts.
const LAUNCH_DELAY_MS = 750;
const BEATS = ['3', '2', '1', 'GO!'];
const BEAT_MS = 720;
const GO_MS = 980;
// How long "The party ended" / "You were removed" shows before the lobby closes by itself.
const RETURN_MS = 2600;

type Props = {
  visible: boolean;
  /** The home screen, blurred behind the invite step. */
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
  /** Everyone's ready and the countdown has hit GO: the party workout takes over. */
  onStart: (routine: Routine, partyId: string, friends: Friend[]) => void;
  /** Opens straight into this party's lobby, for someone who accepted an invite. */
  joinPartyId?: string;
};

/** Someone in the party, as the lobby and the live strip show them. */
function asFriend(member: PartyMember): Friend {
  return { id: member.uid, name: member.name, handle: '', activity: '', online: true };
}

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

function Flow({ visible, blurTarget, onClose, onStart, joinPartyId }: Props) {
  const { user, profile } = useAuth();
  const styles = useStyles();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  const [stage, setStage] = useState<'invite' | 'lobby'>(joinPartyId ? 'lobby' : 'invite');
  const [partyId, setPartyId] = useState<string | null>(joinPartyId ?? null);
  const [inviteError, setInviteError] = useState<string | null>(null);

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
  const sendInvites = async (friends: Friend[], center: Point) => {
    if (wash || !user) return;
    setInviteError(null);
    try {
      const name = profile?.displayName || user.displayName || 'Upward member';
      setPartyId(
        await createParty(
          { uid: user.uid, name },
          friends.map((friend) => ({ uid: friend.id, name: friend.name })),
        ),
      );
    } catch (error) {
      console.warn('Could not start the party', error);
      setInviteError('The invites didn’t send. Please try again.');
      return;
    }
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
        <InviteStep
          blurTarget={blurTarget}
          onClose={onClose}
          onInvite={(friends, center) => void sendInvites(friends, center)}
          error={inviteError}
        />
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
      {stage === 'lobby' && partyId && user && (
        <Lobby
          partyId={partyId}
          myUid={user.uid}
          onLeave={onClose}
          onStart={(routine, friends) => onStart(routine, partyId, friends)}
          active={visible}
        />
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
  error,
  exclude,
  limit = MAX_PARTY_FRIENDS,
  busy = false,
}: {
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
  onInvite: (friends: Friend[], center: Point) => void;
  error: string | null;
  /** From the lobby: people already on the party's list, who can't be invited again. */
  exclude?: string[];
  /** How many more can be picked. */
  limit?: number;
  busy?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { friends: following, loaded } = usePartyFriends();
  const FRIENDS = exclude ? following.filter((friend) => !exclude.includes(friend.id)) : following;
  const more = exclude !== undefined;
  const social = useSocialEnabled();
  const { user } = useAuth();
  const [turningOn, setTurningOn] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const full = selected.length >= limit;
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
            {more
              ? `Add more friends to the party. ${limit} more ${limit === 1 ? 'spot' : 'spots'} left.`
              : `Invite friends to work out with you. Everyone does the same routine and tracks their own sets. Up to ${MAX_PARTY_FRIENDS}.`}
          </Text>

          <ScrollView
            style={styles.friendList}
            contentContainerStyle={styles.friendListContent}
            showsVerticalScrollIndicator={false}
          >
            {social === false && (
              <View style={styles.socialOff}>
                <Text style={styles.noFriends} maxFontSizeMultiplier={1.2}>
                  Social is turned off, so there’s nobody to invite. Turn it on to party up.
                </Text>
                <HapticPressable
                  accessibilityRole="button"
                  disabled={turningOn || !user}
                  onPress={() => {
                    if (!user) return;
                    setTurningOn(true);
                    setSocialEnabled(user.uid, true)
                      .catch((cause) => console.warn('Could not turn social on', cause))
                      .finally(() => setTurningOn(false));
                  }}
                  style={({ pressed }) => [styles.socialOffButton, pressed && styles.pressed]}
                >
                  <BrandFill style={StyleSheet.absoluteFill} />
                  <Text style={styles.inviteButtonText} maxFontSizeMultiplier={1.2}>
                    {turningOn ? 'Turning on…' : 'Turn on Social'}
                  </Text>
                </HapticPressable>
              </View>
            )}
            {social !== false && loaded && FRIENDS.length === 0 && (
              <Text style={styles.noFriends} maxFontSizeMultiplier={1.2}>
                {more && following.length > 0
                  ? 'Everyone you follow has already been asked to this party.'
                  : 'Follow people on Discover to invite them. Anyone you follow shows up here.'}
              </Text>
            )}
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
                  <Avatar uid={friend.id} name={friend.name} tone="brand" />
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
                        {friend.activity}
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

          {error && (
            <Text accessibilityRole="alert" style={styles.inviteError} maxFontSizeMultiplier={1.2}>
              {error}
            </Text>
          )}

          <HapticPressable
            ref={inviteRef}
            accessibilityRole="button"
            disabled={selected.length === 0 || busy}
            onPress={invite}
            style={({ pressed }) => [
              styles.inviteButton,
              pressed && styles.pressed,
              (selected.length === 0 || busy) && styles.inviteButtonDisabled,
            ]}
          >
            <BrandFill style={StyleSheet.absoluteFill} />
            <Text style={styles.inviteButtonText} maxFontSizeMultiplier={1.2}>
              {busy
                ? 'Inviting…'
                : selected.length === 0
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
  partyId,
  myUid,
  onLeave,
  onStart,
  active,
}: {
  partyId: string;
  myUid: string;
  onLeave: () => void;
  onStart: (routine: Routine, friends: Friend[]) => void;
  /** False while the whole flow fades out, so nothing in it reacts any more. */
  active: boolean;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const lobbyBlur = useRef<ComponentRef<typeof View>>(null);
  const savedRoutines = useSavedRoutines();
  const { party, members } = useParty(partyId);
  const leading = party?.leaderUid === myUid;

  const [source, setSource] = useState<'mine' | 'popular'>('mine');
  const routines = source === 'mine' ? [FREESTYLE, ...savedRoutines] : POPULAR_ROUTINES;
  // The leader's pick before confirming it; after that the party's routine is the plan.
  const [picked, setPicked] = useState<Routine | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [ending, setEnding] = useState(false);
  const [removing, setRemoving] = useState<PartyMember | null>(null);
  const [inviting, setInviting] = useState<'picking' | 'sending' | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const version = party?.routineVersion ?? 0;
  const confirmed = party?.routine ? (party.routine as Routine) : null;
  const ready = (member: PartyMember) => !!confirmed && version > 0 && member.readyFor === version;
  // Everyone still in it: the leader, who's joined, and who hasn't answered yet.
  const inParty = members.filter((member) => member.state === 'joined' || member.state === 'invited');
  const me = members.find((member) => member.uid === myUid);
  const others = inParty
    .filter((member) => member.uid !== myUid)
    .sort((x, y) => Number(y.uid === party?.leaderUid) - Number(x.uid === party?.leaderUid));
  const iAmReady = me ? ready(me) : false;
  const removed = me?.state === 'removed';
  // Who the leader could hand the party to: anyone else who has joined.
  const heirs = inParty.filter((member) => member.uid !== myUid && member.state === 'joined');
  const inLobby = party?.status === 'lobby';
  const allReady = !!confirmed && inParty.length > 0 && inParty.every(ready);
  const launching = party?.status === 'live' && !!confirmed;

  const run = (task: Promise<unknown>) =>
    task.catch((cause) => {
      console.warn('Party update failed', cause);
      setError('That didn’t go through. Check your connection and try again.');
    });

  // The leader starts it once everyone's ready; then everyone's countdown runs together.
  useEffect(() => {
    if (!allReady || !leading || party?.status !== 'lobby') return;
    successHaptic();
    const timer = setTimeout(() => void run(setPartyStatus(partyId, 'live')), LAUNCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [allReady, leading, party?.status, partyId]);

  // A member readying up gives everyone a little tap.
  const readyCount = inParty.filter(ready).length;
  const lastReady = useRef(readyCount);
  useEffect(() => {
    if (readyCount > lastReady.current) buttonHaptic();
    lastReady.current = readyCount;
  }, [readyCount]);

  const confirm = () => {
    if (!picked) return;
    const next = version + 1;
    setError(null);
    void run(confirmRoutine(partyId, picked, next).then(() => setReady(partyId, myUid, next)));
  };
  // Changing the routine puts everyone back to Not Ready, so they all agree to the new plan.
  const change = () => {
    setError(null);
    void run(reopenRoutine(partyId, version + 1));
  };
  const toggleReady = () => {
    setError(null);
    void run(setReady(partyId, myUid, iAmReady ? 0 : version));
  };
  const leave = () => {
    void run(leading ? endParty(partyId) : leaveParty(partyId, myUid));
    onLeave();
  };
  const handOff = (heir: PartyMember) => {
    void run(handOffAndLeave(partyId, myUid, heir.uid));
    onLeave();
  };
  const remove = (member: PartyMember) => {
    setError(null);
    void run(removeMember(partyId, member.uid));
  };
  const sendMore = (friends: Friend[]) => {
    if (!party || inviting === 'sending') return;
    setInviting('sending');
    setInviteError(null);
    inviteMore(party, friends.map((friend) => ({ uid: friend.id, name: friend.name })))
      .then(() => setInviting(null))
      .catch((cause) => {
        console.warn('Could not invite more friends', cause);
        setInviteError('The invites didn’t send. Please try again.');
        setInviting('picking');
      });
  };

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (launching) return true;
      if (removing || ending) {
        setRemoving(null);
        setEnding(false);
      } else setLeaving((open) => !open);
      return true;
    });
    return () => sub.remove();
  }, [active, launching, removing, ending]);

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

  const leaderName = party ? firstName(party.names[party.leaderUid] ?? 'The leader') : '';
  const waitingOn = inParty.filter((member) => !ready(member) && member.uid !== myUid);
  const ended = party === null || party?.status === 'ended';
  const closed = ended || removed;
  // Ended by the leader, or removed: say so, then go back out by itself.
  const leaveRef = useRef(onLeave);
  useEffect(() => {
    leaveRef.current = onLeave;
  });
  useEffect(() => {
    if (!active || !closed) return;
    const timer = setTimeout(() => leaveRef.current(), RETURN_MS);
    return () => clearTimeout(timer);
  }, [active, closed]);
  // Only the leader, and only before the countdown.
  const canRemove = leading && inLobby && !allReady;
  const openLeave = () => {
    if (closed) onLeave();
    else setLeaving(true);
  };
  const heading = removed
    ? 'You were removed from the party'
    : ended
      ? 'The party ended'
      : allReady
        ? "Everyone's ready!"
        : !confirmed
          ? leading
            ? 'Pick the routine'
            : `${leaderName} is picking the routine`
          : iAmReady
            ? waitingOn.length
              ? `Waiting on ${waitingOn.map((member) => firstName(member.name)).join(', ')}`
              : 'Starting…'
            : 'Ready up when you are';

  const detailFor = (member: PartyMember) =>
    member.uid === party?.leaderUid
      ? 'Party leader'
      : member.state === 'invited'
        ? 'Invited'
        : 'In the party';

  return (
    <View style={StyleSheet.absoluteFill}>
      <BlurTargetView ref={lobbyBlur} style={StyleSheet.absoluteFill}>
        <ScreenBackdrop kind="partyLobby" />

        <Animated.View
          style={[contentStyle, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}
          pointerEvents={launching ? 'none' : 'auto'}
        >
          <View style={styles.lobbyTop}>
            <View style={styles.lobbyTitles}>
              <Text style={styles.lobbyEyebrow} maxFontSizeMultiplier={1}>
                PARTY QUEUE · {Math.max(1, inParty.length)}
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
              onPress={openLeave}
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
            <MemberRow uid={myUid} name="You" detail={leading ? 'Party leader' : 'In the party'} ready={iAmReady} />
            {others.map((member) => (
              <MemberRow
                key={member.uid}
                uid={member.uid}
                name={member.name}
                detail={detailFor(member)}
                ready={ready(member)}
                onPress={canRemove ? () => setRemoving(member) : undefined}
              />
            ))}
            {leading && inLobby && !allReady && party && invitesLeft(party) > 0 && (
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Invite more friends"
                onPress={() => {
                  setInviteError(null);
                  setInviting('picking');
                }}
                style={({ pressed }) => [styles.inviteMore, pressed && styles.pressed]}
              >
                <View style={styles.inviteMoreIcon}>
                  <PlusIcon color="#FFFFFF" />
                </View>
                <Text style={styles.memberName} maxFontSizeMultiplier={1.2}>
                  Invite Friends
                </Text>
              </HapticPressable>
            )}
          </ScrollView>

          <View style={styles.routineSection}>
            <View style={styles.routineHeader}>
              <Text style={styles.sectionLabel} maxFontSizeMultiplier={1}>
                ROUTINE
              </Text>
              {leading && !confirmed && (
                <View style={styles.sourceChips}>
                  {(['mine', 'popular'] as const).map((id) => (
                    <HapticPressable
                      key={id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: source === id }}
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
              )}
            </View>

            {confirmed ? (
              <View style={styles.tiles}>
                <RoutineTile routine={confirmed} selected disabled onPress={() => {}} />
              </View>
            ) : leading ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.tiles}
              >
                {routines.map((item) => (
                  <RoutineTile
                    key={item.id}
                    routine={item}
                    selected={picked?.id === item.id}
                    disabled={false}
                    onPress={() => setPicked(item)}
                  />
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.waitingText} maxFontSizeMultiplier={1.2}>
                {removed
                  ? 'The leader took you out of this party. You can’t rejoin it.'
                  : ended
                    ? 'Heading back…'
                    : `${leaderName} picks what everyone does.`}
              </Text>
            )}

            {error && (
              <Text accessibilityRole="alert" style={styles.lobbyError} maxFontSizeMultiplier={1.2}>
                {error}
              </Text>
            )}

            {closed ? (
              <HapticPressable
                accessibilityRole="button"
                onPress={onLeave}
                style={({ pressed }) => [styles.confirmButton, pressed && styles.pressed]}
              >
                <Text style={styles.confirmButtonText} maxFontSizeMultiplier={1.2}>
                  Close
                </Text>
              </HapticPressable>
            ) : leading && confirmed ? (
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
            ) : leading ? (
              <HapticPressable
                accessibilityRole="button"
                disabled={!picked}
                onPress={confirm}
                style={({ pressed }) => [
                  styles.confirmButton,
                  pressed && styles.pressed,
                  !picked && styles.confirmButtonDisabled,
                ]}
              >
                <Text
                  style={styles.confirmButtonText}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {picked ? `Confirm ${picked.name}` : 'Choose a routine'}
                </Text>
              </HapticPressable>
            ) : (
              <HapticPressable
                accessibilityRole="button"
                accessibilityState={{ selected: iAmReady, disabled: !confirmed }}
                disabled={!confirmed || allReady}
                onPress={toggleReady}
                style={({ pressed }) => [
                  iAmReady ? styles.ghostButton : styles.confirmButton,
                  pressed && styles.pressed,
                  !confirmed && styles.confirmButtonDisabled,
                ]}
              >
                <Text
                  style={iAmReady ? styles.ghostButtonText : styles.confirmButtonText}
                  maxFontSizeMultiplier={1.2}
                >
                  {!confirmed ? 'Waiting for the routine' : iAmReady ? 'Not Ready' : 'I’m Ready'}
                </Text>
              </HapticPressable>
            )}

            {leading && !closed && !allReady && (
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="End party for everyone"
                hitSlop={6}
                onPress={() => setEnding(true)}
                style={({ pressed }) => [styles.endLink, pressed && styles.pressed]}
              >
                <Text style={styles.endLinkText} maxFontSizeMultiplier={1.2}>
                  End Party for Everyone
                </Text>
              </HapticPressable>
            )}
          </View>
        </Animated.View>

        {launching && confirmed && (
          <Countdown
            onGo={() =>
              onStart(
                confirmed,
                inParty.filter((member) => member.uid !== myUid).map(asFriend),
              )
            }
          />
        )}
      </BlurTargetView>

      {inviting && party && (
        <InviteStep
          blurTarget={lobbyBlur}
          onClose={() => setInviting(null)}
          onInvite={(friends) => sendMore(friends)}
          error={inviteError}
          exclude={party.memberUids}
          limit={invitesLeft(party)}
          busy={inviting === 'sending'}
        />
      )}

      {/* The leader leaving with others joined: hand it on, or end it. */}
      <PartyChoiceDialog
        visible={leaving && leading && heirs.length > 0}
        title="Leave the party?"
        detail="Hand the party to someone who’s joined, or end it for everyone."
        blurTarget={lobbyBlur}
        onCancel={() => setLeaving(false)}
        choices={[
          ...heirs.map((heir) => ({
            label: `Make ${firstName(heir.name)} leader & leave`,
            onPress: () => {
              setLeaving(false);
              handOff(heir);
            },
          })),
          {
            label: 'End Party for Everyone',
            destructive: true,
            onPress: () => {
              setLeaving(false);
              leave();
            },
          },
        ]}
      />
      <ConfirmDialog
        visible={leaving && !(leading && heirs.length > 0)}
        title="Leave the party?"
        detail={leading ? 'The party ends for everyone.' : 'The others carry on without you.'}
        confirmLabel="Leave Party"
        blurTarget={lobbyBlur}
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          leave();
        }}
      />
      <ConfirmDialog
        visible={ending}
        title="End the party for everyone?"
        detail="Everyone in the lobby is sent back home."
        confirmLabel="End Party"
        blurTarget={lobbyBlur}
        onCancel={() => setEnding(false)}
        onConfirm={() => {
          setEnding(false);
          leave();
        }}
      />
      <ConfirmDialog
        visible={removing !== null && canRemove}
        title={removing ? `Remove ${firstName(removing.name)}?` : ''}
        detail="They leave the lobby and can’t rejoin this party."
        confirmLabel="Remove from Party"
        blurTarget={lobbyBlur}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove(removing);
          setRemoving(null);
        }}
      />
    </View>
  );
}

function MemberRow({
  uid,
  name,
  detail,
  ready,
  onPress,
}: {
  uid: string | null | undefined;
  name: string;
  detail: string;
  ready: boolean;
  /** The leader's tap, to remove them from the party. */
  onPress?: () => void;
}) {
  const styles = useStyles();
  const label = `${name}, ${ready ? 'ready' : 'not ready'}`;
  if (onPress) {
    return (
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Remove from party"
        onPress={onPress}
        style={({ pressed }) => [styles.member, pressed && styles.pressed]}
      >
        <MemberRowContent uid={uid} name={name} detail={detail} ready={ready} />
      </HapticPressable>
    );
  }
  return (
    <View style={styles.member} accessible accessibilityLabel={label}>
      <MemberRowContent uid={uid} name={name} detail={detail} ready={ready} />
    </View>
  );
}

function MemberRowContent({
  uid,
  name,
  detail,
  ready,
}: {
  uid: string | null | undefined;
  name: string;
  detail: string;
  ready: boolean;
}) {
  const styles = useStyles();
  return (
    <>
      <Avatar uid={uid} name={name === 'You' ? 'You' : name} tone="light" />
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
    </>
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

/** Their profile photo when they have one, otherwise initials on the party tint. */
function Avatar({
  uid,
  name,
  tone,
}: {
  uid: string | null | undefined;
  name: string;
  tone: 'brand' | 'light';
}) {
  const styles = useStyles();
  const photo = useMemberPhoto(uid);
  if (photo) {
    return (
      <View style={styles.avatar}>
        <Image
          source={{ uri: photo }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          accessible={false}
        />
      </View>
    );
  }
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
        {/* The lobby's own picture, so the wash hands over to it without a jump. */}
        <ScreenBackdrop
          kind="partyLobby"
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
    socialOff: { alignItems: 'center', gap: 4, paddingBottom: 8 },
    socialOffButton: {
      height: 44,
      paddingHorizontal: 22,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 22,
    },
    noFriends: {
      paddingVertical: 18,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14.5,
      lineHeight: 20,
      color: colors.icon,
    },
    inviteError: {
      marginTop: 10,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
    waitingText: {
      marginHorizontal: 22,
      paddingVertical: 22,
      fontFamily: fonts.medium,
      fontSize: 15,
      color: 'rgba(255, 255, 255, 0.85)',
    },
    lobbyError: {
      marginHorizontal: 22,
      marginBottom: 8,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: '#FFFFFF',
    },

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
      boxShadow: colors.cardShadow,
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
      boxShadow: colors.floatingShadow,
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
    inviteMore: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      padding: 12,
      borderRadius: 24,
      borderCurve: 'continuous',
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: 'rgba(255, 255, 255, 0.55)',
    },
    inviteMoreIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: GLASS,
    },
    endLink: { alignSelf: 'center', marginTop: 12, paddingVertical: 6, paddingHorizontal: 12 },
    endLinkText: {
      fontFamily: fonts.semiBold,
      fontSize: 14.5,
      color: WHITE_MUTED,
      textDecorationLine: 'underline',
    },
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
    // The selected tile is white in both themes, so its text always uses the light ink.
    tileNameOn: { color: lightColors.text },
    tileDetail: { fontFamily: fonts.medium, fontSize: 12, color: WHITE_MUTED },
    tileDetailOn: { color: lightColors.icon },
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
