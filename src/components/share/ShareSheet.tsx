import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { doc, onSnapshot } from 'firebase/firestore';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Modal,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { getFirebaseServices } from '../../backend/firebase';
import { checkImage } from '../../backend/imageSafety';
import { BrandFill } from '../common/BrandFill';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ImageIcon,
  ShareIcon,
} from '../common/icons';
import { useAuth } from '../providers/AuthProvider';
import { brandGradient, fonts, partyGradient } from '../../theme';
import {
  CARD_ASPECT,
  type CardRef,
  type CardScene,
  type CardTheme,
  isDuo,
  SCENES,
  type ShareLift,
  type ShareProfile,
  type ShareStats,
  useCardFonts,
  type VolumeMode,
  WorkoutCard,
} from './ShareCards';

// Exported at Instagram Story size.

/** The width a picked background is checked at, in pixels (points on iOS, which scale up). */
const CHECK_WIDTH = Platform.OS === 'ios' ? 360 / PixelRatio.get() : 360;
const EXPORT_WIDTH = 1080;
const EXPORT_HEIGHT = 1920;
const SIDE = 20;
const TOAST_MS = 1600;
const SWATCH = 34;
const SWATCH_GAP = 10;

const THEMES: { id: CardTheme; label: string; gradient: readonly [string, string, ...string[]] }[] =
  [
    { id: 'blue', label: 'Blue', gradient: brandGradient },
    { id: 'pink', label: 'Pink', gradient: partyGradient },
  ];

const VOLUME_MODES: { id: VolumeMode; label: string }[] = [
  { id: 'rep', label: 'Per rep' },
  { id: 'total', label: 'Total' },
];

type Action = 'save' | 'copy' | 'share';

/**
 * The sharer's username and picture from their public profile, falling back to their name
 * (and initials on the card) until they've set them.
 */
export function useShareProfile(): ShareProfile {
  const { user, profile } = useAuth();
  const uid = user?.uid;
  const [card, setCard] = useState<{ uid: string; handle: string | null; photo: string | null }>();

  useEffect(() => {
    if (!uid) return;
    try {
      return onSnapshot(
        doc(getFirebaseServices().db, 'profiles', uid),
        (snapshot) => {
          const data = snapshot.data();
          setCard({
            uid,
            handle: typeof data?.handle === 'string' && data.handle ? data.handle : null,
            photo:
              typeof data?.photo === 'string' && data.photo.startsWith('data:image/')
                ? data.photo
                : null,
          });
        },
        (error) => console.warn('Could not load the profile for the share card', error),
      );
    } catch (error) {
      console.warn('Could not load the profile for the share card', error);
    }
  }, [uid]);

  // Only what belongs to whoever is signed in now.
  const mine = card?.uid === uid ? card : undefined;
  const name: string = profile?.displayName || user?.displayName || 'Upward';
  const photo = mine?.photo ?? user?.photoURL ?? null;
  return { handle: mine?.handle ?? null, name, photo: photo ? { uri: photo } : null };
}

/**
 * Turns a finished workout into a story-sized card: blue or pink, headlined by the exercise
 * you choose (a new PR by default), optionally over your own photo, then saved, copied or
 * handed to any app through the share sheet.
 */
export function ShareSheet({
  visible,
  stats,
  onClose,
  profile: profileOverride,
}: {
  visible: boolean;
  stats: ShareStats;
  onClose: () => void;
  /** Who the card is for; the signed-in account when left out. */
  profile?: ShareProfile;
}) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.min(300, Math.min(screenWidth, 520) - SIDE * 2 - 70);
  const fontsReady = useCardFonts();
  const account = useShareProfile();
  const profile = profileOverride ?? account;

  const [theme, setTheme] = useState<CardTheme>(stats.party ? 'pink' : 'blue');
  // A new PR headlines the card by default; otherwise the workout's first exercise.
  const [liftIndex, setLiftIndex] = useState(() =>
    Math.max(
      0,
      stats.lifts.findIndex((lift) => lift.pr),
    ),
  );
  const lift = stats.lifts[liftIndex] ?? null;
  const [volumeMode, setVolumeMode] = useState<VolumeMode>('rep');
  const [media, setMedia] = useState<string | null>(null);
  /** A just-picked photo, snapshotted small and checked with SafeSearch before it's used. */
  const [checkingUri, setCheckingUri] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const checkTarget = useRef<ComponentRef<typeof View>>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  // The message sits under the settings, below the fold on most phones: bring it into view.
  useEffect(() => {
    if (mediaError) setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
  }, [mediaError]);
  // A workout with one friend opens on a duo scene; everything else on the shards.
  const duo = isDuo(stats);
  const [scene, setScene] = useState<CardScene>(duo ? 'dap' : 'shards');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const card = useRef<CardRef | null>(null);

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
      if (!result.canceled && result.assets[0]) {
        setMediaError(null);
        setCheckingUri(result.assets[0].uri);
      }
    } catch (error) {
      console.warn('Could not open the photo library', error);
      setToast("Couldn't open your photos");
    }
  };

  /** Once the picked photo is drawn (hidden behind the card), snapshot and check it. */
  const checkPicked = async (uri: string) => {
    try {
      const data = await captureRef(checkTarget, {
        format: 'jpg',
        quality: 0.7,
        width: CHECK_WIDTH,
        height: CHECK_WIDTH * CARD_ASPECT,
        result: 'base64',
      });
      const check = await checkImage(data);
      if (check.ok) setMedia(uri);
      else setMediaError(check.message);
    } catch (error) {
      console.warn('Could not prepare the photo', error);
      setMediaError('That photo couldn’t be used. Try a different one.');
    } finally {
      setCheckingUri(null);
    }
  };

  const capture = (result: 'tmpfile' | 'base64') => {
    if (!card.current) throw new Error('The card is not on screen');
    return captureRef(card.current, {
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
      onRequestClose={() => (picking ? setPicking(false) : onClose())}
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
          ref={scroller}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.cardClip, { width: cardWidth, height: cardWidth * CARD_ASPECT }]}>
            {checkingUri ? (
              // Drawn behind the card, so the unchecked photo never shows.
              <View
                ref={checkTarget}
                collapsable={false}
                pointerEvents="none"
                style={[styles.checkTarget, { width: cardWidth, height: cardWidth * CARD_ASPECT }]}
              >
                <Image
                  source={{ uri: checkingUri }}
                  style={StyleSheet.absoluteFill}
                  onLoad={() => void checkPicked(checkingUri)}
                />
              </View>
            ) : null}
            {fontsReady ? (
              <WorkoutCard
                ref={card}
                stats={stats}
                lift={lift}
                profile={profile}
                theme={theme}
                volumeMode={volumeMode}
                width={cardWidth}
                media={media}
                scene={scene}
              />
            ) : (
              <ActivityIndicator color="#FFFFFF" style={StyleSheet.absoluteFill} />
            )}
            {/* Over the preview only: the captured card is the view underneath. */}
            <ColorPicker theme={theme} onChange={setTheme} />
          </View>

          <View style={styles.panel}>
            {lift && (
              <>
                <Row
                  label="Highlight"
                  onPress={() => setPicking(true)}
                  accessibilityHint="Choose the exercise shown on the card"
                >
                  {lift.pr && <PrTag />}
                  <Text style={styles.rowValue} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                    {lift.name}
                  </Text>
                  <ChevronRightIcon color="rgba(255, 255, 255, 0.4)" />
                </Row>
                <View style={styles.divider} />
                <Row label="Weight">
                  <Segment value={volumeMode} onChange={setVolumeMode} />
                </Row>
                <View style={styles.divider} />
              </>
            )}
            {duo && (
              <>
                <Row label="Scene">
                  <ScenePicker
                    theme={theme}
                    value={media ? null : scene}
                    onChange={(next) => {
                      setMedia(null);
                      setScene(next);
                    }}
                  />
                </Row>
                <View style={styles.divider} />
              </>
            )}
            <Row
              label={duo ? 'Photo' : 'Background'}
              onPress={checkingUri ? () => undefined : pickMedia}
              accessibilityHint="Puts one of your photos behind the card"
            >
              {checkingUri ? (
                <>
                  <ActivityIndicator color="#FFFFFF" size="small" />
                  <Text style={styles.rowValueMuted} maxFontSizeMultiplier={1.2}>
                    Checking photo
                  </Text>
                </>
              ) : media ? (
                <>
                  <Image source={{ uri: media }} style={styles.thumb} />
                  <HapticPressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    hitSlop={10}
                    onPress={() => setMedia(null)}
                    style={({ pressed }) => [styles.clear, pressed && styles.roundPressed]}
                  >
                    <CloseIcon color="#FFFFFF" size={12} />
                  </HapticPressable>
                </>
              ) : (
                <>
                  <ImageIcon color="rgba(255, 255, 255, 0.55)" size={18} />
                  <Text style={styles.rowValueMuted} maxFontSizeMultiplier={1.2}>
                    Add photo
                  </Text>
                </>
              )}
            </Row>
          </View>
          {mediaError ? (
            <Text
              style={styles.mediaError}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={1.2}
            >
              {mediaError}
            </Text>
          ) : null}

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

        <LiftPicker
          open={picking}
          lifts={stats.lifts}
          selected={liftIndex}
          volumeMode={volumeMode}
          bottomInset={insets.bottom}
          onSelect={(index) => {
            setLiftIndex(index);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />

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

/**
 * A dot of the card's color in its bottom-right corner. Tapping it fans the other colors out
 * above it; picking one closes it again.
 */
function ColorPicker({
  theme,
  onChange,
}: {
  theme: CardTheme;
  onChange: (theme: CardTheme) => void;
}) {
  const [open, setOpen] = useState(false);
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(shown, {
      toValue: open ? 1 : 0,
      speed: 22,
      bounciness: 7,
      useNativeDriver: true,
    }).start();
  }, [open, shown]);

  const current = THEMES.find(({ id }) => id === theme) ?? THEMES[0];
  const others = THEMES.filter(({ id }) => id !== theme);

  return (
    <View style={styles.picker} pointerEvents="box-none">
      {others.map((option, i) => (
        <Animated.View
          key={option.id}
          pointerEvents={open ? 'auto' : 'none'}
          style={[
            styles.pickerOption,
            {
              opacity: shown,
              transform: [
                {
                  translateY: shown.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -(SWATCH + SWATCH_GAP) * (i + 1)],
                  }),
                },
                { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
              ],
            },
          ]}
        >
          <Swatch
            gradient={option.gradient}
            label={`${option.label} card`}
            onPress={() => {
              onChange(option.id);
              setOpen(false);
            }}
          />
        </Animated.View>
      ))}
      <Swatch
        gradient={current.gradient}
        label={`Card color: ${current.label}`}
        hint={open ? 'Closes the colors' : 'Shows the other colors'}
        selected
        onPress={() => setOpen((value) => !value)}
      />
    </View>
  );
}

function Swatch({
  gradient,
  label,
  hint,
  selected = false,
  onPress,
}: {
  gradient: readonly [string, string, ...string[]];
  label: string;
  hint?: string;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.swatch, pressed && styles.roundPressed]}
    >
      <LinearGradient
        colors={gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {selected && (
        <View>
          <CheckIcon color="#FFFFFF" size={13} />
        </View>
      )}
    </HapticPressable>
  );
}

/** One line of the options panel: its name on the left, its value or control on the right. */
function Row({
  label,
  onPress,
  accessibilityHint,
  children,
}: {
  label: string;
  onPress?: () => void;
  accessibilityHint?: string;
  children: ReactNode;
}) {
  const content = (
    <>
      <Text style={styles.rowLabel} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
      <View style={styles.rowRight}>{children}</View>
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      {content}
    </HapticPressable>
  );
}

const SCENE_ORDER: CardScene[] = ['dap', 'side', 'shards'];

/** The pictures the card can sit on, as small swatches in the card's current color. */
function ScenePicker({
  theme,
  value,
  onChange,
}: {
  theme: CardTheme;
  /** Null while one of the user's own photos is on the card. */
  value: CardScene | null;
  onChange: (scene: CardScene) => void;
}) {
  return (
    <View style={styles.scenes} accessibilityRole="radiogroup">
      {SCENE_ORDER.map((id) => {
        const selected = value === id;
        return (
          <HapticPressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={`${SCENES[id].label} scene`}
            accessibilityState={{ selected }}
            hitSlop={4}
            onPress={() => onChange(id)}
            style={({ pressed }) => [
              styles.scene,
              selected && styles.sceneSelected,
              pressed && styles.roundPressed,
            ]}
          >
            <Image source={SCENES[id][theme]} style={styles.sceneImage} resizeMode="cover" />
          </HapticPressable>
        );
      })}
    </View>
  );
}

/** Per rep or the exercise's total, as a small two-part switch. */
function Segment({ value, onChange }: { value: VolumeMode; onChange: (mode: VolumeMode) => void }) {
  return (
    <View style={styles.segment} accessibilityRole="radiogroup">
      {VOLUME_MODES.map(({ id, label }) => {
        const selected = value === id;
        return (
          <HapticPressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={id === 'rep' ? 'Weight per rep' : 'Total volume'}
            hitSlop={4}
            onPress={() => onChange(id)}
            style={[styles.segmentOption, selected && styles.segmentOptionOn]}
          >
            <Text
              style={[styles.segmentText, selected && styles.segmentTextOn]}
              maxFontSizeMultiplier={1.2}
            >
              {label}
            </Text>
          </HapticPressable>
        );
      })}
    </View>
  );
}

function PrTag() {
  return (
    <View style={styles.prTag}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <Text style={styles.prTagText} maxFontSizeMultiplier={1}>
        PR
      </Text>
    </View>
  );
}

/** A sheet listing the workout's exercises, rising over the share screen. */
function LiftPicker({
  open,
  lifts,
  selected,
  volumeMode,
  bottomInset,
  onSelect,
  onClose,
}: {
  open: boolean;
  lifts: ShareLift[];
  selected: number;
  volumeMode: VolumeMode;
  bottomInset: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  const [shown] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    const animation = Animated.timing(shown, {
      toValue: open ? 1 : 0,
      duration: open ? 280 : 200,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [open, shown]);

  if (!mounted) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: shown }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          {
            maxHeight: height * 0.7,
            paddingBottom: bottomInset + 16,
            transform: [
              { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) },
            ],
          },
        ]}
      >
        <View style={styles.grabber} />
        <Text accessibilityRole="header" style={styles.sheetTitle} maxFontSizeMultiplier={1.2}>
          Highlight
        </Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          {lifts.map((item, i) => {
            const on = i === selected;
            return (
              <HapticPressable
                key={`${item.name}-${i}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.name}${item.pr ? ', new PR' : ''}`}
                onPress={() => onSelect(i)}
                style={({ pressed }) => [
                  styles.option,
                  on && styles.optionOn,
                  pressed && styles.rowPressed,
                ]}
              >
                <View style={styles.optionText}>
                  <View style={styles.optionTitleRow}>
                    <Text style={styles.optionName} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                      {item.name}
                    </Text>
                    {item.pr && <PrTag />}
                  </View>
                  <Text style={styles.optionDetail} maxFontSizeMultiplier={1.2}>
                    {item.sets} {item.sets === 1 ? 'set' : 'sets'} ·{' '}
                    {volumeMode === 'rep' ? item.weight : item.volume}
                  </Text>
                </View>
                {on && (
                  <View style={styles.optionCheck}>
                    <BrandFill style={StyleSheet.absoluteFill} />
                    <View>
                      <CheckIcon color="#FFFFFF" size={12} />
                    </View>
                  </View>
                )}
              </HapticPressable>
            );
          })}
        </ScrollView>
      </Animated.View>
    </View>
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
        {/* In a view, so the icon draws over the gradient on web too. */}
        <View>{busy ? <ActivityIndicator color="#FFFFFF" /> : children}</View>
      </HapticPressable>
      <Text style={styles.actionLabel} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </View>
  );
}

const GLASS = 'rgba(255, 255, 255, 0.1)';
const GLASS_BORDER = 'rgba(255, 255, 255, 0.16)';
const HAIRLINE = 'rgba(255, 255, 255, 0.09)';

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

  content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: SIDE },
  cardClip: {
    alignSelf: 'center',
    marginTop: 8,
    overflow: 'hidden',
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: '#111827',
    boxShadow: '0 18px 40px rgba(0, 0, 0, 0.45)',
  },

  // The color dot, and the others fanned out above it.
  picker: { position: 'absolute', right: 14, bottom: 14, width: SWATCH, height: SWATCH },
  pickerOption: { position: 'absolute', left: 0, bottom: 0 },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    boxShadow: '0 6px 16px rgba(0, 0, 0, 0.35)',
  },

  panel: {
    marginTop: 22,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    overflow: 'hidden',
  },
  row: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  rowPressed: { backgroundColor: 'rgba(255, 255, 255, 0.06)' },
  rowLabel: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
  rowRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  rowValue: {
    flexShrink: 1,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: 'rgba(255, 255, 255, 0.7)',
  },
  rowValueMuted: { fontFamily: fonts.medium, fontSize: 15, color: 'rgba(255, 255, 255, 0.55)' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 16, backgroundColor: HAIRLINE },
  thumb: { width: 28, height: 38, borderRadius: 6 },
  checkTarget: { position: 'absolute', left: 0, top: 0 },
  mediaError: {
    marginTop: 10,
    marginHorizontal: 4,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#FF8A95',
  },
  scenes: { flexDirection: 'row', gap: 8 },
  scene: {
    width: 34,
    height: 50,
    padding: 2,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'transparent',
    opacity: 0.6,
  },
  sceneSelected: { borderColor: '#FFFFFF', opacity: 1 },
  sceneImage: { width: '100%', height: '100%', borderRadius: 6 },
  clear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },

  segment: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  segmentOption: {
    height: 30,
    minWidth: 64,
    paddingHorizontal: 12,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOptionOn: { backgroundColor: '#FFFFFF' },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 13, color: 'rgba(255, 255, 255, 0.65)' },
  segmentTextOn: { color: '#15181D' },

  prTag: {
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prTagText: { fontFamily: fonts.semiBold, fontSize: 10.5, letterSpacing: 0.3, color: '#FFFFFF' },

  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 10,
    paddingHorizontal: 12,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: 'continuous',
    backgroundColor: '#11151F',
    borderTopWidth: 1,
    borderColor: GLASS_BORDER,
  },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  sheetTitle: {
    marginTop: 14,
    marginBottom: 8,
    marginHorizontal: 8,
    fontFamily: fonts.semiBold,
    fontSize: 17,
    color: '#FFFFFF',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  optionOn: { backgroundColor: 'rgba(255, 255, 255, 0.07)' },
  optionText: { flex: 1, gap: 3 },
  optionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionName: { flexShrink: 1, fontFamily: fonts.semiBold, fontSize: 15.5, color: '#FFFFFF' },
  optionDetail: { fontFamily: fonts.medium, fontSize: 13, color: 'rgba(255, 255, 255, 0.5)' },
  optionCheck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },

  actions: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 26 },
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
