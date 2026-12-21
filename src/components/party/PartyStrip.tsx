import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { endParty, leaveLiveParty, type PartyMember } from '../../backend/party';
import { useMemberPhoto } from '../../backend/profile';
import { useParty } from '../../backend/useParty';
import { firstName, initials } from '../../friends';
import { fonts } from '../../theme';

/**
 * The rest of the party, on the live workout screen: who's in, and how far each friend has
 * got through their own copy of the routine. Live from each member's progress.
 */
export function PartyStrip({
  partyId,
  myUid,
  totalSets,
  onLeft,
}: {
  partyId: string;
  myUid: string;
  totalSets: number;
  /** This person left the party mid-workout; their own workout carries on solo. */
  onLeft?: () => void;
}) {
  const { party, members } = useParty(partyId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const me = members.find((member) => member.uid === myUid);
  const leading = party?.leaderUid === myUid;
  const ended = party === null || party?.status === 'ended';
  const iLeft = me?.state === 'left';
  // Everyone who started it with you, including who's since left.
  const friends = members.filter(
    (member) => member.uid !== myUid && (member.state === 'joined' || member.state === 'left'),
  );
  if (party === undefined || (friends.length === 0 && !ended && !iLeft)) return null;

  const label = ended ? 'PARTY ENDED' : iLeft ? 'YOU LEFT THE PARTY' : 'YOUR PARTY';
  const canAct = !ended && !iLeft;

  const act = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    (leading ? endParty(partyId) : leaveLiveParty(partyId, myUid))
      .then(() => {
        setConfirming(false);
        if (!leading) onLeft?.();
      })
      .catch((cause) => {
        console.warn('Could not update the party', cause);
        setError('That didn’t go through. Try again.');
      })
      .finally(() => setBusy(false));
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.label} maxFontSizeMultiplier={1} accessibilityLiveRegion="polite">
          {label}
        </Text>
        {canAct && !confirming && (
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={leading ? 'End party for everyone' : 'Leave party'}
            hitSlop={8}
            onPress={() => setConfirming(true)}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text style={styles.actionText} maxFontSizeMultiplier={1.1}>
              {leading ? 'End Party' : 'Leave Party'}
            </Text>
          </HapticPressable>
        )}
      </View>

      {canAct && confirming && (
        <View style={styles.confirm}>
          <Text style={styles.confirmText} maxFontSizeMultiplier={1.2}>
            {leading
              ? 'End the party for everyone? Each workout keeps going.'
              : 'Leave the party? Your workout keeps going.'}
          </Text>
          {error && (
            <Text accessibilityRole="alert" style={styles.error} maxFontSizeMultiplier={1.2}>
              {error}
            </Text>
          )}
          <View style={styles.confirmButtons}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={leading ? 'Keep the party going' : 'Stay in the party'}
              onPress={() => setConfirming(false)}
              style={({ pressed }) => [styles.stay, pressed && styles.pressed]}
            >
              <Text style={styles.stayText} maxFontSizeMultiplier={1.1}>
                {leading ? 'Keep Going' : 'Stay'}
              </Text>
            </HapticPressable>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={leading ? 'Confirm end party' : 'Confirm leave party'}
              disabled={busy}
              onPress={act}
              style={({ pressed }) => [styles.go, pressed && styles.pressed, busy && styles.busy]}
            >
              <Text style={styles.goText} maxFontSizeMultiplier={1.1}>
                {leading ? 'End Party' : 'Leave'}
              </Text>
            </HapticPressable>
          </View>
        </View>
      )}

      {friends.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {friends.map((friend) => (
            <FriendChip key={friend.uid} friend={friend} totalSets={totalSets} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function FriendChip({ friend, totalSets }: { friend: PartyMember; totalSets: number }) {
  const sets = friend.setsDone;
  const finished = friend.finished || (totalSets > 0 && sets >= totalSets);
  const photo = useMemberPhoto(friend.uid);

  // A quick bump whenever they log a set.
  const [bump] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (sets === 0) return;
    bump.setValue(1.12);
    Animated.timing(bump, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.back(2)),
      useNativeDriver: true,
    }).start();
  }, [sets, bump]);

  const left = friend.state === 'left';
  const status = left
    ? 'Left'
    : finished
      ? 'Finished'
      : sets === 0
        ? 'Warming up'
        : totalSets > 0
          ? `${sets}/${totalSets} sets`
          : `${sets} ${sets === 1 ? 'set' : 'sets'}`;

  return (
    <Animated.View
      style={[
        styles.chip,
        finished && !left && styles.chipDone,
        left && styles.chipLeft,
        { transform: [{ scale: bump }] },
      ]}
      accessible
      accessibilityLabel={`${friend.name}: ${status}`}
    >
      <View style={styles.avatarWrap}>
        <View style={styles.avatar}>
          {photo ? (
            <Image
              source={{ uri: photo }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={120}
              accessible={false}
            />
          ) : finished && !left ? (
            <CheckIcon color="#E0106D" size={13} />
          ) : (
            <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
              {initials(friend.name)}
            </Text>
          )}
        </View>
        {/* With a photo in the circle, finishing shows as a small tick on its corner. */}
        {photo && finished && !left && (
          <View style={styles.doneBadge}>
            <CheckIcon color="#E0106D" size={8} />
          </View>
        )}
      </View>
      <View>
        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {firstName(friend.name)}
        </Text>
        <Text style={styles.status} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {status}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 14, marginHorizontal: -18 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: 22,
    marginBottom: 8,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 1.4,
    color: '#FFFFFF',
    textShadowColor: 'rgba(90, 0, 40, 0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  busy: { opacity: 0.6 },
  // A solid white pill, like the app's other actions on pink, so it reads over the photo.
  action: {
    height: 32,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 6px 16px rgba(90, 0, 40, 0.28)',
  },
  actionText: { fontFamily: fonts.semiBold, fontSize: 13, color: '#E0106D' },
  confirm: {
    marginHorizontal: 18,
    marginBottom: 10,
    padding: 14,
    gap: 10,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  confirmText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19, color: '#FFFFFF' },
  error: { fontFamily: fonts.medium, fontSize: 13, color: '#FFFFFF' },
  confirmButtons: { flexDirection: 'row', gap: 8 },
  stay: {
    flex: 1,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.7)',
  },
  stayText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
  go: {
    flex: 1,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
  },
  goText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#E0106D' },
  row: { gap: 8, paddingHorizontal: 18 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.5)',
    backgroundColor: 'rgba(105, 0, 48, 0.55)',
    boxShadow: '0 6px 18px rgba(90, 0, 40, 0.25)',
  },
  chipLeft: { opacity: 0.55 },
  chipDone: {
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255, 255, 255, 0.26)',
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  avatarWrap: { width: 30, height: 30 },
  doneBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 15,
    height: 15,
    borderRadius: 7.5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#E0106D',
    backgroundColor: '#FFFFFF',
  },
  avatarText: { fontFamily: fonts.semiBold, fontSize: 11.5, color: '#E0106D' },
  name: { fontFamily: fonts.semiBold, fontSize: 14.5, color: '#FFFFFF' },
  status: { fontFamily: fonts.medium, fontSize: 12, color: 'rgba(255, 255, 255, 0.92)' },
});
