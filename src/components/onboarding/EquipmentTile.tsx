import { Image, type ImageSource } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import type { EquipmentId } from '../../equipment';
import { fonts } from '../../theme';
import { EquipmentArt } from './EquipmentArt';
import { MAX_FONT_SCALE } from './parts';

/**
 * A photo of each piece of equipment, all in one style (see assets/equipment/README.md).
 * Anything without a photo yet falls back to its line drawing.
 */
const PHOTOS: Partial<Record<EquipmentId, ImageSource>> = {};

/** One equipment tile: the photo, its name, and a check when it's in the user's kit. */
export function EquipmentTile({
  id,
  name,
  on,
  onPress,
}: {
  id: EquipmentId;
  name: string;
  on: boolean;
  onPress: () => void;
}) {
  const photo = PHOTOS[id];
  return (
    <HapticPressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={name}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, on && styles.tileOn, pressed && styles.pressed]}
    >
      <View style={[styles.well, on && styles.wellOn]}>
        {photo ? (
          <Image source={photo} style={[styles.photo, !on && styles.photoOff]} contentFit="contain" />
        ) : (
          <EquipmentArt id={id} color={on ? '#0045F5' : '#FFFFFF'} size={40} />
        )}
      </View>
      <Text style={[styles.name, on && styles.nameOn]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {name}
      </Text>
      <View style={[styles.check, on && styles.checkOn]}>
        {on && <CheckIcon color="#FFFFFF" size={10} />}
      </View>
    </HapticPressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: '30%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 8,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  tileOn: {
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    boxShadow: '0 10px 24px rgba(0, 30, 120, 0.25)',
  },
  pressed: { transform: [{ scale: 0.96 }] },
  well: {
    alignSelf: 'stretch',
    aspectRatio: 1.15,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  wellOn: { backgroundColor: '#EEF3FF' },
  photo: { width: '88%', height: '88%' },
  photoOff: { opacity: 0.8 },
  name: {
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 13,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  nameOn: { color: '#0045F5' },
  check: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.4)',
  },
  checkOn: { borderColor: '#0045F5', backgroundColor: '#0045F5' },
});
