import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { declineParty, joinParty, type Party } from '../../backend/party';
import { useMemberPhoto } from '../../backend/profile';
import { usePartyInvites } from '../../backend/useParty';
import { useSocialEnabled } from '../../backend/useSocial';
import { firstName, initials } from '../../friends';
import { fonts, partyGradient } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import { useAuth } from '../providers/AuthProvider';

/**
 * A friend's Party Queue invite, dropping in at the top of the app. Join goes straight into
 * their lobby; Not now declines it.
 */
export function PartyInvites({
  hidden,
  onJoin,
}: {
  hidden: boolean;
  onJoin: (partyId: string) => void;
}) {
  const social = useSocialEnabled();
  const invites = usePartyInvites(social === true);
  // Answered here, so the card goes away before the server catches up.
  const [answered, setAnswered] = useState<string[]>([]);
  const invite = invites.find((party) => !answered.includes(party.id));
  if (!invite || hidden) return null;
  return (
    <InviteCard
      key={invite.id}
      party={invite}
      onAnswered={(joined) => {
        setAnswered((ids) => [...ids, invite.id]);
        if (joined) onJoin(invite.id);
      }}
    />
  );
}

function InviteCard({ party, onAnswered }: { party: Party; onAnswered: (joined: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { user } = useAuth();
  const [busy, setBusy] = useState<'join' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drop] = useState(() => new Animated.Value(reduced ? 1 : 0));

  useEffect(() => {
    successHaptic();
    Animated.spring(drop, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start();
  }, [drop]);

  const leader = party.names[party.leaderUid] ?? 'A friend';
  const others = party.memberUids.length - 2;
  const leaderPhoto = useMemberPhoto(party.leaderUid);

  const answer = async (join: boolean) => {
    if (!user || busy) return;
    setBusy(join ? 'join' : 'decline');
    setError(null);
    try {
      await (join ? joinParty : declineParty)(party.id, user.uid);
      onAnswered(join);
    } catch (cause) {
      console.warn('Could not answer the invite', cause);
      setError('That didn’t go through. Try again.');
      setBusy(null);
    }
  };

  return (
    <Animated.View
      style={[
        styles.wrap,
        { top: insets.top + 8 },
        {
          opacity: drop,
          transform: [
            { translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) },
            { scale: drop.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
          ],
        },
      ]}
      accessibilityViewIsModal={false}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.card}>
        <LinearGradient
          colors={partyGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.top}>
          <View style={styles.avatar}>
            {leaderPhoto ? (
              <Image
                source={{ uri: leaderPhoto }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={120}
                accessible={false}
              />
            ) : (
              <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
                {initials(leader)}
              </Text>
            )}
          </View>
          <View style={styles.copy}>
            <Text style={styles.eyebrow} maxFontSizeMultiplier={1}>
              PARTY QUEUE
            </Text>
            <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.15}>
              {firstName(leader)} wants to work out with you
            </Text>
            {others > 0 && (
              <Text style={styles.detail} maxFontSizeMultiplier={1.15}>
                {others === 1 ? '1 other friend is invited' : `${others} other friends are invited`}
              </Text>
            )}
          </View>
        </View>
        {error && (
          <Text accessibilityRole="alert" style={styles.error} maxFontSizeMultiplier={1.15}>
            {error}
          </Text>
        )}
        <View style={styles.buttons}>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={`Decline ${firstName(leader)}'s party`}
            disabled={busy !== null}
            onPress={() => void answer(false)}
            style={({ pressed }) => [styles.ghost, pressed && styles.pressed]}
          >
            {busy === 'decline' ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.ghostText} maxFontSizeMultiplier={1.15}>
                Not now
              </Text>
            )}
          </HapticPressable>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={`Join ${firstName(leader)}'s party`}
            disabled={busy !== null}
            onPress={() => void answer(true)}
            style={({ pressed }) => [styles.join, pressed && styles.pressed]}
          >
            {busy === 'join' ? (
              <ActivityIndicator color={partyGradient[0]} />
            ) : (
              <Text style={styles.joinText} maxFontSizeMultiplier={1.15}>
                Join Party
              </Text>
            )}
          </HapticPressable>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50 },
  card: {
    overflow: 'hidden',
    padding: 16,
    borderRadius: 26,
    borderCurve: 'continuous',
    boxShadow: '0 14px 34px rgba(224, 16, 109, 0.38)',
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  avatarText: { fontFamily: fonts.semiBold, fontSize: 16, color: partyGradient[0] },
  copy: { flex: 1, gap: 2 },
  eyebrow: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1.4,
    color: 'rgba(255, 255, 255, 0.85)',
  },
  title: { fontFamily: fonts.semiBold, fontSize: 17, lineHeight: 22, color: '#FFFFFF' },
  detail: { fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255, 255, 255, 0.85)' },
  error: { marginTop: 10, fontFamily: fonts.medium, fontSize: 13.5, color: '#FFFFFF' },
  buttons: { marginTop: 14, flexDirection: 'row', gap: 10 },
  ghost: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.5)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  ghostText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
  join: {
    flex: 1.4,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
  },
  joinText: { fontFamily: fonts.semiBold, fontSize: 15, color: partyGradient[0] },
  pressed: { opacity: 0.8 },
});
