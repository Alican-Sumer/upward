// Choosing the picture behind a card from a workout with one friend: the shards, or a duo scene
// of the two people's avatar characters. A short row shows the shards and the first few
// scenes; "More" opens a sheet with every scene that fits, grouped by pair.

import { useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { defaultAvatarOf } from '../../../shared/defaultAvatars';
import { useMemberPhoto } from '../../backend/profile';
import { HapticPressable } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import { fonts } from '../../theme';
import type { CardTheme } from './ShareCards';
import {
  type CardScene,
  DUO_SCENES,
  type DuoScene,
  duoSceneOptions,
  type PairId,
  pairName,
  POSES,
  sceneName,
  sceneParts,
} from './duoScenes';

const SHARDS = {
  blue: require('../../../assets/share/card-blue.jpg'),
  pink: require('../../../assets/share/card-pink.jpg'),
};
/** Scenes shown in the row before "More". */
const INLINE = 3;

/**
 * The scene for a card, and the duo scenes that fit it: from the signed-in member's avatar and
 * their partner's (a photo of their own counts as no avatar). Opens on the first fitting scene
 * for a duo workout and keeps the member's pick once they make one.
 */
export function useDuoScene(duo: boolean, partner: string | null | undefined) {
  const { user } = useAuth();
  const mine = useMemberPhoto(duo ? user?.uid : null);
  const theirs = useMemberPhoto(duo ? partner : null);
  const options = useMemo(
    () => duoSceneOptions(defaultAvatarOf(mine)?.id ?? null, defaultAvatarOf(theirs)?.id ?? null),
    [mine, theirs],
  );
  const [picked, setPicked] = useState<CardScene | null>(null);
  let scene: CardScene = 'shards';
  if (duo) {
    scene =
      picked && (picked === 'shards' || options.includes(picked as DuoScene))
        ? picked
        : options[0];
  }
  return { scene, setScene: setPicked, options };
}

function thumbOf(scene: CardScene, theme: CardTheme) {
  if (scene === 'shards') return SHARDS[theme];
  return theme === 'pink' ? DUO_SCENES[scene].thumbPink : DUO_SCENES[scene].thumbBlue;
}

/** The row: shards, a few scenes (always including the chosen one), then "More". */
export function ScenePicker({
  theme,
  value,
  options,
  onChange,
}: {
  theme: CardTheme;
  /** Null while one of the member's own photos is on the card. */
  value: CardScene | null;
  options: DuoScene[];
  onChange: (scene: CardScene) => void;
}) {
  const [open, setOpen] = useState(false);
  let inline = options.slice(0, INLINE);
  if (value && value !== 'shards' && !inline.includes(value) && options.length > INLINE) {
    inline = [...options.slice(0, INLINE - 1), value];
  }
  const more = options.length - inline.length;

  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {(['shards', ...inline] as CardScene[]).map((id) => {
        const selected = value === id;
        return (
          <HapticPressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={id === 'shards' ? 'Shards scene' : `${sceneName(id)} scene`}
            accessibilityState={{ selected }}
            hitSlop={4}
            onPress={() => onChange(id)}
            style={({ pressed }) => [
              styles.tile,
              selected && styles.tileSelected,
              pressed && styles.pressed,
            ]}
          >
            <Image source={thumbOf(id, theme)} style={styles.tileImage} resizeMode="cover" />
          </HapticPressable>
        );
      })}
      {more > 0 && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`More scenes, ${more} more`}
          hitSlop={4}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.tile, styles.moreTile, pressed && styles.pressed]}
        >
          <Text style={styles.moreCount} maxFontSizeMultiplier={1.1}>
            +{more}
          </Text>
        </HapticPressable>
      )}
      <SceneSheet
        open={open}
        theme={theme}
        value={value}
        options={options}
        onClose={() => setOpen(false)}
        onChange={(scene) => {
          onChange(scene);
          setOpen(false);
        }}
      />
    </View>
  );
}

/** Every scene that fits, by pair, as larger thumbnails. */
function SceneSheet({
  open,
  theme,
  value,
  options,
  onClose,
  onChange,
}: {
  open: boolean;
  theme: CardTheme;
  value: CardScene | null;
  options: DuoScene[];
  onClose: () => void;
  onChange: (scene: CardScene) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const sheetWidth = Math.min(width, 520);
  const tileWidth = Math.floor((sheetWidth - 24 * 2 - 10 * 2) / 3);

  const groups: { pair: PairId; scenes: DuoScene[] }[] = [];
  for (const scene of options) {
    const { pair } = sceneParts(scene);
    const group = groups.find((each) => each.pair === pair);
    if (group) group.scenes.push(scene);
    else groups.push({ pair, scenes: [scene] });
  }
  const subtitle =
    groups.length === 1
      ? 'Made for your two avatars.'
      : groups.length === 6
        ? 'Every pair of characters.'
        : 'Every pair with your avatar.';

  const tile = (scene: CardScene, label: string) => {
    const selected = value === scene;
    return (
      <HapticPressable
        key={scene}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={scene === 'shards' ? 'Shards scene' : `${sceneName(scene)} scene`}
        onPress={() => onChange(scene)}
        style={({ pressed }) => [{ width: tileWidth }, pressed && styles.pressed]}
      >
        <View
          style={[
            styles.bigTile,
            { width: tileWidth, height: Math.round((tileWidth * 16) / 9) },
            selected && styles.bigTileSelected,
          ]}
        >
          <Image source={thumbOf(scene, theme)} style={styles.bigImage} resizeMode="cover" />
          {selected && (
            <View style={styles.check}>
              <CheckIcon color="#0045F5" size={12} />
            </View>
          )}
        </View>
        <Text style={styles.tileLabel} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {label}
        </Text>
      </HapticPressable>
    );
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={[StyleSheet.absoluteFill, styles.scrim]}
        onPress={onClose}
      />
      <View
        style={[
          styles.sheet,
          { maxHeight: height * 0.8, paddingBottom: insets.bottom + 12, width: sheetWidth },
        ]}
      >
        <View style={styles.grabber} />
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.2}>
              Choose a scene
            </Text>
            <Text style={styles.subtitle} maxFontSizeMultiplier={1.2}>
              {subtitle} Blue or pink follows the card’s colour.
            </Text>
          </View>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Done"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => [styles.done, pressed && styles.pressed]}
          >
            <Text style={styles.doneText} maxFontSizeMultiplier={1.2}>
              Done
            </Text>
          </HapticPressable>
        </View>
        <ScrollView
          contentContainerStyle={styles.sheetContent}
          showsVerticalScrollIndicator={false}
          accessibilityRole="radiogroup"
        >
          <Text style={styles.groupTitle} maxFontSizeMultiplier={1.2}>
            Classic
          </Text>
          <View style={styles.grid}>{tile('shards', 'Shards')}</View>
          {groups.map(({ pair, scenes }) => (
            <View key={pair}>
              <Text style={styles.groupTitle} maxFontSizeMultiplier={1.2}>
                {pairName(pair)}
              </Text>
              <View style={styles.grid}>
                {scenes.map((scene) =>
                  tile(scene, POSES.find((pose) => pose.id === sceneParts(scene).pose)!.label),
                )}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  tile: {
    width: 34,
    height: 50,
    padding: 2,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'transparent',
    opacity: 0.6,
  },
  tileSelected: { borderColor: '#FFFFFF', opacity: 1 },
  tileImage: { width: '100%', height: '100%', borderRadius: 6 },
  pressed: { opacity: 0.7 },
  moreTile: {
    opacity: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  moreCount: { fontFamily: fonts.semiBold, fontSize: 15, letterSpacing: -0.2, color: '#FFFFFF' },

  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    paddingTop: 10,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: 'continuous',
    backgroundColor: '#11151F',
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: 4,
  },
  headerText: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.semiBold, fontSize: 17, color: '#FFFFFF' },
  subtitle: {
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.55)',
  },
  done: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  doneText: { fontFamily: fonts.semiBold, fontSize: 14, color: '#FFFFFF' },
  sheetContent: { paddingHorizontal: 24, paddingBottom: 8 },
  groupTitle: {
    marginTop: 18,
    marginBottom: 10,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: 'rgba(255, 255, 255, 0.6)',
  },
  grid: { flexDirection: 'row', gap: 10 },
  bigTile: {
    padding: 3,
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  bigTileSelected: { borderColor: '#FFFFFF' },
  bigImage: { width: '100%', height: '100%', borderRadius: 10 },
  check: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  tileLabel: {
    marginTop: 6,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    textAlign: 'center',
    color: 'rgba(255, 255, 255, 0.8)',
  },
});
