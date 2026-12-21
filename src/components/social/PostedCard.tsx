// A workout posted as its share card, drawn again from the post: on Discover's feed, on
// profiles and on the post's own page. The card fills the width it's given.

import { useState } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';

import { useMemberPhoto } from '../../backend/profile';
import type { PostCard } from '../../backend/social';
import { CARD_ASPECT, type ShareStats, useCardFonts, WorkoutCard } from '../share/ShareCards';

/** The share card's stats from a posted card: the card draws only the highlighted lift. */
export function cardStats(card: PostCard): ShareStats {
  return {
    routine: card.routine,
    duration: card.duration,
    party: card.party,
    lifts: card.lift ? [card.lift] : [],
  };
}

/** What a screen reader says for a posted card. */
export function cardLabel(card: PostCard) {
  const lift = card.lift
    ? `, ${card.lift.pr ? 'new PR on ' : ''}${card.lift.name}, ${card.lift.sets} sets, ${
        card.volumeMode === 'rep' ? card.lift.weight : card.lift.volume
      }`
    : '';
  const party = card.party ? `, with ${card.party}` : '';
  return `Workout card: ${card.routine}${lift}, ${card.duration}${party}`;
}

export function PostedCard({
  card,
  ownerUid,
  ownerName,
  style,
}: {
  card: PostCard;
  ownerUid: string;
  ownerName: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);
  const fontsReady = useCardFonts();
  const photo = useMemberPhoto(ownerUid);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={cardLabel(card)}
      onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
      style={[
        {
          width: '100%',
          aspectRatio: 1 / CARD_ASPECT,
          overflow: 'hidden',
          borderRadius: 18,
          borderCurve: 'continuous',
          // The card's own colour while its fonts load.
          backgroundColor: card.theme === 'pink' ? '#FC66B9' : '#0045F5',
        },
        style,
      ]}
    >
      {width > 0 && fontsReady && (
        <WorkoutCard
          stats={cardStats(card)}
          lift={card.lift}
          profile={{ handle: card.handle, name: ownerName, photo: photo ? { uri: photo } : null }}
          theme={card.theme}
          volumeMode={card.volumeMode}
          scene={card.scene ?? 'shards'}
          width={width}
          media={null}
        />
      )}
    </View>
  );
}
