import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CheckIcon } from '../common/icons';
import type { PartyMember } from '../../backend/party';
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
}: {
  partyId: string;
  myUid: string;
  totalSets: number;
}) {
  const { members } = useParty(partyId);
  const friends = members.filter((member) => member.uid !== myUid && member.state === 'joined');
  if (friends.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.label} maxFontSizeMultiplier={1}>
        YOUR PARTY
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {friends.map((friend) => (
          <FriendChip key={friend.uid} friend={friend} totalSets={totalSets} />
        ))}
      </ScrollView>
    </View>
  );
}

function FriendChip({ friend, totalSets }: { friend: PartyMember; totalSets: number }) {
  const sets = friend.setsDone;
  const finished = friend.finished || (totalSets > 0 && sets >= totalSets);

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

  const status = finished
    ? 'Finished'
    : sets === 0
      ? 'Warming up'
      : totalSets > 0
        ? `${sets}/${totalSets} sets`
        : `${sets} ${sets === 1 ? 'set' : 'sets'}`;

  return (
    <Animated.View
      style={[styles.chip, finished && styles.chipDone, { transform: [{ scale: bump }] }]}
      accessible
      accessibilityLabel={`${friend.name}: ${status}`}
    >
      <View style={styles.avatar}>
        {finished ? (
          <CheckIcon color="#E0106D" size={13} />
        ) : (
          <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
            {initials(friend.name)}
          </Text>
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
  label: {
    marginLeft: 22,
    marginBottom: 8,
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    letterSpacing: 1.4,
    color: 'rgba(255, 255, 255, 0.8)',
  },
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
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  chipDone: {
    borderColor: 'rgba(255, 255, 255, 0.6)',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  avatarText: { fontFamily: fonts.semiBold, fontSize: 11.5, color: '#E0106D' },
  name: { fontFamily: fonts.semiBold, fontSize: 14, color: '#FFFFFF' },
  status: { fontFamily: fonts.medium, fontSize: 11.5, color: 'rgba(255, 255, 255, 0.8)' },
});
