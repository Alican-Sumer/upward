import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CheckIcon } from '../common/icons';
import { type Friend, firstName, initials } from '../../friends';
import { fonts } from '../../theme';

// Mocked until there's a backend: each friend finishes a set every so often, like a real
// lifter with rest in between.
const FIRST_SET_MS = [25_000, 60_000] as const;
const NEXT_SET_MS = [45_000, 110_000] as const;

function between([low, high]: readonly [number, number]) {
  return low + Math.random() * (high - low);
}

/**
 * The rest of the party, on the live workout screen: who's in, and how far each friend has
 * got through their own copy of the routine.
 */
export function PartyStrip({ friends, totalSets }: { friends: Friend[]; totalSets: number }) {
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
        {friends.map((friend, i) => (
          <FriendChip key={friend.id} friend={friend} totalSets={totalSets} order={i} />
        ))}
      </ScrollView>
    </View>
  );
}

function FriendChip({
  friend,
  totalSets,
  order,
}: {
  friend: Friend;
  totalSets: number;
  order: number;
}) {
  const [sets, setSets] = useState(0);
  const finished = totalSets > 0 && sets >= totalSets;

  useEffect(() => {
    if (finished) return;
    const wait = sets === 0 ? between(FIRST_SET_MS) + order * 4000 : between(NEXT_SET_MS);
    const timer = setTimeout(() => setSets((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [sets, finished, order]);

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
