import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ImageIcon,
  ShareIcon,
} from '../common/icons';
import { fonts } from '../../theme';
import {
  CARD_ASPECT,
  type CardRef,
  type ShareDesign,
  type ShareStats,
  StatsCard,
  TicketCard,
} from './ShareCards';

// Exported at Instagram Story size.
const EXPORT_WIDTH = 1080;
const EXPORT_HEIGHT = 1920;
const GAP = 14;
const SIDE = 20;
const TOAST_MS = 1600;

const DESIGNS: { id: ShareDesign; label: string }[] = [
  { id: 'stats', label: 'Stats' },
  { id: 'ticket', label: 'Ticket' },
];

type Action = 'save' | 'copy' | 'share';

/**
 * Turns a finished workout into a story-sized card: pick one of two designs, optionally put a
 * photo behind it, then save it, copy it, or hand it to any app through the share sheet.
 * Without a photo the card is exported with a transparent background, like a sticker.
 */
export function ShareSheet({
  visible,
  stats,
  onClose,
}: {
  visible: boolean;
  stats: ShareStats;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.min(220, (Math.min(screenWidth, 520) - SIDE * 2 - GAP) / 2);

  const [design, setDesign] = useState<ShareDesign>('stats');
  const [media, setMedia] = useState<string | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const cards = useRef<Record<ShareDesign, CardRef | null>>({ stats: null, ticket: null });

  // A short confirmation pill at the bottom ("Saved to Photos").
  const [toast, setToast] = useState<string | null>(null);
  const [toastShown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!toast) return;
    toastShown.setValue(0);
    const animation = Animated.sequence([
      Animated.timing(toastShown, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.delay(TOAST_MS),
      Animated.timing(toastShown, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setToast(null);
    });
    return () => animation.stop();
  }, [toast, toastShown]);

  const pickMedia = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [9, 16],
        quality: 0.9,
      });
      if (!result.canceled && result.assets[0]) setMedia(result.assets[0].uri);
    } catch (error) {
      console.warn('Could not open the photo library', error);
      setToast("Couldn't open your photos");
    }
  };

  const capture = (result: 'tmpfile' | 'base64') => {
    const card = cards.current[design];
    if (!card) throw new Error('The card is not on screen');
    return captureRef(card, {
      format: 'png',
      result,
      width: EXPORT_WIDTH,
      height: EXPORT_HEIGHT,
    });
  };

  const run = async (action: Action) => {
    if (busy) return;
    setBusy(action);
    try {
      if (action === 'save') {
        const permission = await requestPermissionsAsync(true);
        if (!permission.granted) {
          setToast('Allow photo access in Settings to save');
          return;
        }
        await Asset.create(await capture('tmpfile'));
        successHaptic();
        setToast('Saved to Photos');
      } else if (action === 'copy') {
        await Clipboard.setImageAsync(await capture('base64'));
        successHaptic();
        setToast('Copied. Paste it into a story or chat');
      } else {
        if (!(await Sharing.isAvailableAsync())) {
          setToast("Sharing isn't available here");
          return;
        }
        await Sharing.shareAsync(await capture('tmpfile'), {
          mimeType: 'image/png',
          UTI: 'public.png',
          dialogTitle: 'Share workout',
        });
      }
    } catch (error) {
      console.warn(`Could not ${action} the workout card`, error);
      setToast(
        action === 'save'
          ? "Couldn't save the card"
          : action === 'copy'
            ? "Couldn't copy the card"
            : "Couldn't share the card",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.screen}>
        <LinearGradient
          colors={['#0B1A3D', '#060912', '#05070D']}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
          >
            <CloseIcon color="#FFFFFF" />
          </HapticPressable>
          <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.2}>
            Share Workout
          </Text>
          <View style={styles.roundSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.cards}>
            {DESIGNS.map(({ id, label }) => {
              const selected = design === id;
              const Card = id === 'stats' ? StatsCard : TicketCard;
              return (
                <View key={id} style={styles.cardColumn}>
                  <HapticPressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${label} card`}
                    onPress={() => setDesign(id)}
                    style={({ pressed }) => [
                      styles.cardFrame,
                      selected && styles.cardFrameOn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.cardClip,
                        { width: cardWidth, height: cardWidth * CARD_ASPECT },
                      ]}
                    >
                      {/* Shows where the card is see-through. Not part of the exported image. */}
                      {!media && <Checker id={`shareChecker-${id}`} />}
                      <Card
                        ref={(node) => {
                          cards.current[id] = node;
                        }}
                        stats={stats}
                        width={cardWidth}
                        media={media}
                      />
                    </View>
                    {selected && (
                      <View style={styles.check}>
                        <BrandFill style={StyleSheet.absoluteFill} />
                        <CheckIcon color="#FFFFFF" size={13} />
                      </View>
                    )}
                  </HapticPressable>
                  <Text
                    style={[styles.cardLabel, selected && styles.cardLabelOn]}
                    maxFontSizeMultiplier={1.2}
                  >
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>

          {media ? (
            <View style={styles.mediaRow}>
              <HapticPressable
                accessibilityRole="button"
                onPress={pickMedia}
                style={({ pressed }) => [
                  styles.mediaButton,
                  styles.grow,
                  pressed && styles.pressed,
                ]}
              >
                <Image source={{ uri: media }} style={styles.thumb} />
                <Text style={styles.mediaText} maxFontSizeMultiplier={1.2}>
                  Change Photo
                </Text>
              </HapticPressable>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                hitSlop={6}
                onPress={() => setMedia(null)}
                style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
              >
                <CloseIcon color="#FFFFFF" />
              </HapticPressable>
            </View>
          ) : (
            <HapticPressable
              accessibilityRole="button"
              accessibilityHint="Puts a photo behind your workout card"
              onPress={pickMedia}
              style={({ pressed }) => [styles.mediaButton, pressed && styles.pressed]}
            >
              <ImageIcon color="#FFFFFF" />
              <Text style={styles.mediaText} maxFontSizeMultiplier={1.2}>
                Add Photo
              </Text>
            </HapticPressable>
          )}

          <View style={styles.actions}>
            <ActionButton
              label="Save"
              busy={busy === 'save'}
              disabled={busy !== null}
              onPress={() => run('save')}
            >
              <DownloadIcon color="#FFFFFF" />
            </ActionButton>
            <ActionButton
              label="Copy"
              busy={busy === 'copy'}
              disabled={busy !== null}
              onPress={() => run('copy')}
            >
              <CopyIcon color="#FFFFFF" />
            </ActionButton>
            <ActionButton
              label="Share"
              brand
              busy={busy === 'share'}
              disabled={busy !== null}
              onPress={() => run('share')}
            >
              <ShareIcon color="#FFFFFF" size={22} />
            </ActionButton>
          </View>
          <Text style={styles.hint} maxFontSizeMultiplier={1.2}>
            Share opens Instagram, Messages, Snapchat and the rest of your apps.
          </Text>
        </ScrollView>

        {toast && (
          <Animated.View
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            style={[
              styles.toast,
              {
                bottom: insets.bottom + 28,
                opacity: toastShown,
                transform: [
                  {
                    translateY: toastShown.interpolate({
                      inputRange: [0, 1],
                      outputRange: [10, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <Text style={styles.toastText} maxFontSizeMultiplier={1.2}>
              {toast}
            </Text>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

function ActionButton({
  label,
  busy,
  disabled,
  brand = false,
  onPress,
  children,
}: {
  label: string;
  busy: boolean;
  disabled: boolean;
  brand?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <View style={styles.action}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.actionCircle,
          brand && styles.actionCircleBrand,
          pressed && styles.roundPressed,
        ]}
      >
        {brand && <BrandFill style={StyleSheet.absoluteFill} />}
        {busy ? <ActivityIndicator color="#FFFFFF" /> : children}
      </HapticPressable>
      <Text style={styles.actionLabel} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </View>
  );
}

/** The classic see-through checkerboard, in two quiet greys. */
function Checker({ id }: { id: string }) {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={20} height={20}>
          <Rect x={0} y={0} width={20} height={20} fill="#2A2F38" />
          <Rect x={0} y={0} width={10} height={10} fill="#363C47" />
          <Rect x={10} y={10} width={10} height={10} fill="#363C47" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const GLASS = 'rgba(255, 255, 255, 0.1)';
const GLASS_BORDER = 'rgba(255, 255, 255, 0.16)';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05070D' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIDE,
    paddingBottom: 12,
  },
  title: { fontFamily: fonts.semiBold, fontSize: 17, letterSpacing: -0.3, color: '#FFFFFF' },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: GLASS,
  },
  roundSpacer: { width: 44 },
  roundPressed: { transform: [{ scale: 0.94 }], opacity: 0.85 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },

  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: SIDE },
  cards: { flexDirection: 'row', justifyContent: 'center', gap: GAP, marginTop: 8 },
  cardColumn: { alignItems: 'center' },
  // The ring sits just outside the card, so selecting one never shifts the layout.
  cardFrame: {
    padding: 3,
    borderRadius: 25,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  cardFrameOn: { borderColor: '#FFFFFF' },
  cardClip: { overflow: 'hidden', borderRadius: 20, borderCurve: 'continuous' },
  check: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 26,
    height: 26,
    borderRadius: 13,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  cardLabel: {
    marginTop: 8,
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.55)',
  },
  cardLabelOn: { color: '#FFFFFF' },

  mediaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  grow: { flex: 1, marginTop: 0 },
  mediaButton: {
    height: 54,
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 27,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: GLASS,
  },
  thumb: { width: 30, height: 30, borderRadius: 8 },
  mediaText: { fontFamily: fonts.semiBold, fontSize: 16, color: '#FFFFFF' },

  actions: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 28 },
  action: { alignItems: 'center', gap: 8 },
  actionCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: GLASS,
  },
  actionCircleBrand: {
    borderColor: 'rgba(255, 255, 255, 0.3)',
    boxShadow: '0 10px 26px rgba(0, 90, 245, 0.4)',
  },
  actionLabel: { fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255, 255, 255, 0.85)' },
  hint: {
    marginTop: 18,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: 'rgba(255, 255, 255, 0.45)',
  },

  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
  },
  toastText: { fontFamily: fonts.semiBold, fontSize: 14, color: '#15181D' },
});
