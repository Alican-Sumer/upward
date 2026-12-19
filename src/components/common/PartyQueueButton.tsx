import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { DiscoFloor, type Twinkle } from './DiscoFloor';
import { HapticPressable } from './HapticPressable';
import { GroupIcon } from './icons';
import { fonts, partyGradient } from '../../theme';

const PARTY_SHADOW = '0 10px 28px rgba(232, 19, 111, 0.28)';

const RIBBON_LENGTH = 80;
const RIBBON_HEIGHT = 15;

// A handful of squares that softly light up in turn.
const TWINKLES: Twinkle[] = [
  { x: 0.08, y: 0.3, at: 0 },
  { x: 0.24, y: 0.75, at: 0.55 },
  { x: 0.41, y: 0.2, at: 0.25 },
  { x: 0.6, y: 0.8, at: 0.8 },
  { x: 0.74, y: 0.35, at: 0.4 },
  { x: 0.92, y: 0.65, at: 0.1 },
];

const MAX_FONT_SCALE = 1.15;

/** The pink sister of Start Workout: smaller, with a subtly moving disco grid. */
export function PartyQueueButton({ onPress }: { onPress?: () => void }) {
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel="Party Queue"
      accessibilityHint="Invite friends to work out together"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <LinearGradient
        colors={partyGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.fill}
      >
        <DiscoFloor
          id="partyQueueButtonFloor"
          cell={11}
          whiteOpacity={0.13}
          blackOpacity={0.07}
          driftMs={4500}
          twinkles={TWINKLES}
        />

        <View pointerEvents="none" style={styles.sheen} />
        <GroupIcon color="#FFFFFF" />
        <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Party Queue
        </Text>
        <View pointerEvents="none" style={styles.ribbon}>
          <Text style={styles.ribbonText} maxFontSizeMultiplier={1}>
            New!
          </Text>
        </View>
      </LinearGradient>
    </HapticPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    width: '78%',
    maxWidth: 400,
    marginTop: 14,
    borderRadius: 26,
    boxShadow: PARTY_SHADOW,
  },
  pressed: { transform: [{ scale: 0.98 }] },
  fill: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    overflow: 'hidden',
    borderRadius: 26,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  // A white sash across the top-right corner. Its centre sits inside the rounded end, so the
  // pill's clipping trims it to a clean diagonal from the top edge to the right edge.
  ribbon: {
    position: 'absolute',
    top: 20 - RIBBON_HEIGHT / 2,
    right: 20 - RIBBON_LENGTH / 2,
    width: RIBBON_LENGTH,
    height: RIBBON_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 1px 6px rgba(120, 0, 50, 0.25)',
    transform: [{ rotate: '45deg' }],
  },
  ribbonText: {
    fontFamily: fonts.semiBold,
    fontSize: 9,
    letterSpacing: 0.4,
    color: '#000000',
  },
  text: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    color: '#FFFFFF',
  },
});
