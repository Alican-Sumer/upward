import { Image, type ImageSource } from 'expo-image';
import { Fragment, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { type EquipmentId, equipmentName } from '../../equipment';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { EquipmentArt } from './EquipmentArt';
import { MAX_FONT_SCALE } from './parts';

/**
 * A photo of each piece of equipment, all in one style (see assets/equipment/README.md).
 * Anything without a photo yet falls back to its line drawing.
 */
const PHOTOS: Partial<Record<EquipmentId, ImageSource>> = {
  bodyweight: require('../../../assets/equipment/bodyweight.png'),
  dumbbell: require('../../../assets/equipment/dumbbell.png'),
  barbell: require('../../../assets/equipment/barbell.png'),
  kettlebell: require('../../../assets/equipment/kettlebell.png'),
  bands: require('../../../assets/equipment/bands.png'),
  ezBar: require('../../../assets/equipment/ezBar.png'),
  cable: require('../../../assets/equipment/cable.png'),
  machine: require('../../../assets/equipment/machine.png'),
  medicineBall: require('../../../assets/equipment/medicineBall.png'),
  stabilityBall: require('../../../assets/equipment/stabilityBall.png'),
  foamRoller: require('../../../assets/equipment/foamRoller.png'),
  specialty: require('../../../assets/equipment/specialty.png'),
};

/** The onboarding list, grouped the way people think about a gym. */
export const EQUIPMENT_GROUPS: { title: string; items: { id: EquipmentId; detail?: string }[] }[] = [
  {
    title: 'Free weights',
    items: [
      { id: 'dumbbell', detail: 'Fixed or adjustable' },
      { id: 'barbell', detail: 'With plates, ideally a rack' },
      { id: 'ezBar', detail: 'For curls and extensions' },
      { id: 'kettlebell' },
    ],
  },
  {
    title: 'Cables & machines',
    items: [
      { id: 'cable', detail: 'A stack or cable trainer' },
      { id: 'machine', detail: 'Plate or pin-loaded' },
    ],
  },
  {
    title: 'Bodyweight & accessories',
    items: [
      { id: 'bodyweight', detail: 'A pull-up bar and space' },
      { id: 'bands', detail: 'Loop or handled bands' },
      { id: 'medicineBall' },
      { id: 'stabilityBall' },
      { id: 'foamRoller', detail: 'Warm-ups and recovery' },
      { id: 'specialty', detail: 'Plyo boxes, sleds' },
    ],
  },
];

/**
 * The equipment step's list: one thin-outlined, see-through container per group with
 * full-width hairline dividers, a header with how many are picked, and one tall row per piece
 * of kit with its photo, name and a round check. Sits on the brand blue.
 */
export function EquipmentList({
  selected,
  onToggle,
}: {
  selected: readonly EquipmentId[];
  onToggle: (id: EquipmentId) => void;
}) {
  return (
    <View style={styles.groups}>
      {EQUIPMENT_GROUPS.map((group) => {
        const picked = group.items.filter((item) => selected.includes(item.id)).length;
        return (
          <View key={group.title} style={styles.group}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {group.title}
              </Text>
              <Text
                style={styles.groupCount}
                accessibilityLabel={`${picked} of ${group.items.length} selected`}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {picked} of {group.items.length}
              </Text>
            </View>
            <View style={styles.box}>
              {group.items.map((item, index) => (
                <Fragment key={item.id}>
                  {index > 0 ? <View style={styles.divider} /> : null}
                  <EquipmentRow
                    id={item.id}
                    name={equipmentName(item.id)}
                    detail={item.detail}
                    on={selected.includes(item.id)}
                    onPress={() => onToggle(item.id)}
                  />
                </Fragment>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** One row: the photo, the name (and a short note), and a round check when it's in the kit. */
export function EquipmentRow({
  id,
  name,
  detail,
  on,
  onPress,
}: {
  id: EquipmentId;
  name: string;
  detail?: string;
  on: boolean;
  onPress: () => void;
}) {
  const photo = PHOTOS[id];
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on || reduced) return;
    pop.setValue(0.6);
    Animated.spring(pop, { toValue: 1, speed: 24, bounciness: 14, useNativeDriver: true }).start();
  }, [on, pop, reduced]);

  return (
    <HapticPressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={detail ? `${name}, ${detail}` : name}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.photoSlot}>
        {photo ? (
          <Image source={photo} style={styles.photo} contentFit="contain" />
        ) : (
          <EquipmentArt id={id} color="#FFFFFF" size={44} />
        )}
      </View>
      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {name}
        </Text>
        {detail ? (
          <Text style={styles.detail} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {detail}
          </Text>
        ) : null}
      </View>
      {on ? (
        // White with a brand-blue tick: a blue check would vanish on the blue background.
        <Animated.View style={[styles.check, styles.checkOn, { transform: [{ scale: pop }] }]}>
          <CheckIcon color="#0045F5" size={13} />
        </Animated.View>
      ) : (
        <View style={styles.check} />
      )}
    </HapticPressable>
  );
}

const styles = StyleSheet.create({
  groups: { gap: 24 },
  group: { gap: 10 },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  groupTitle: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 15, color: 'rgba(255, 255, 255, 0.72)' },
  groupCount: {
    fontFamily: fonts.medium,
    fontSize: 15,
    color: 'rgba(255, 255, 255, 0.72)',
    fontVariant: ['tabular-nums'],
  },
  // A see-through container with a hairline outline, so the list reads as one plain list.
  box: {
    overflow: 'hidden',
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  divider: { height: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(255, 255, 255, 0.2)' },
  row: {
    minHeight: 86,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 20,
  },
  rowPressed: { backgroundColor: 'rgba(255, 255, 255, 0.1)' },
  photoSlot: { width: 76, height: 70, alignItems: 'center', justifyContent: 'center' },
  photo: { width: 76, height: 70 },
  copy: { flex: 1, gap: 3 },
  name: { fontFamily: fonts.semiBold, fontSize: 19.5, letterSpacing: -0.3, color: '#FFFFFF' },
  detail: { fontFamily: fonts.medium, fontSize: 14.5, color: 'rgba(255, 255, 255, 0.66)' },
  check: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
  },
  checkOn: {
    borderWidth: 0,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 4px 12px rgba(0, 30, 120, 0.28)',
  },
});
