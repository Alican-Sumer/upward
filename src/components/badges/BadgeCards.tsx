import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BadgeMedal, TIER_NAMES } from './BadgeMedal';
import { badgeCategory, badgeShape, compact } from '../../badges/definitions';
import type { BadgeStatus } from '../../badges/store';
import { HapticPressable } from '../common/HapticPressable';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.3;
const EDGE = 18;
const GAP = 12;
const TILE_WIDTH = 124;
const WIDE_WIDTH = 268;

export function earnedOn(at: number) {
  return new Date(at).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function progressOf({ value, badge }: BadgeStatus) {
  return Math.min(1, value / badge.threshold);
}

function labelFor(status: BadgeStatus) {
  const { badge, earnedAt, value } = status;
  const unit = badgeCategory(badge).unit;
  return earnedAt !== null
    ? `${badge.name}, ${TIER_NAMES[badge.tier]}, ${badge.detail}, earned ${earnedOn(earnedAt)}`
    : `${badge.name}, locked, ${badge.detail}, ${unit(value)} of ${unit(badge.threshold)}`;
}

/** A titled row of badges that scrolls sideways and snaps card by card. */
export function BadgeCarousel({
  title,
  meta,
  items,
  wide = false,
  onOpen,
}: {
  title: string;
  meta?: string;
  items: readonly BadgeStatus[];
  /** Wide cards, with the detail and progress beside the medal. */
  wide?: boolean;
  onOpen: (status: BadgeStatus) => void;
}) {
  const styles = useThemedStyles(createStyles);
  if (items.length === 0) return null;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text
          accessibilityRole="header"
          style={styles.sectionTitle}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {title}
        </Text>
        {meta && (
          <Text style={styles.sectionMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {meta}
          </Text>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={(wide ? WIDE_WIDTH : TILE_WIDTH) + GAP}
        decelerationRate="fast"
        contentContainerStyle={styles.row}
      >
        {items.map((status) =>
          wide ? (
            <WideCard key={status.badge.id} status={status} onOpen={onOpen} />
          ) : (
            <TileCard key={status.badge.id} status={status} onOpen={onOpen} />
          ),
        )}
      </ScrollView>
    </View>
  );
}

function TileCard({
  status,
  onOpen,
}: {
  status: BadgeStatus;
  onOpen: (status: BadgeStatus) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { badge, earnedAt } = status;
  const earned = earnedAt !== null;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={labelFor(status)}
      onPress={() => onOpen(status)}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <BadgeMedal
        shape={badgeShape(badge)}
        tier={badge.tier}
        mark={badge.mark}
        earned={earned}
        size={70}
      />
      <Text
        style={[styles.tileName, !earned && styles.muted]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {badge.name}
      </Text>
      {earned ? (
        <Text style={styles.tileWhen} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {earnedOn(earnedAt)}
        </Text>
      ) : (
        <ProgressBar progress={progressOf(status)} style={styles.tileBar} />
      )}
    </HapticPressable>
  );
}

function WideCard({
  status,
  onOpen,
}: {
  status: BadgeStatus;
  onOpen: (status: BadgeStatus) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { badge, value } = status;
  const unit = badgeCategory(badge).unit;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={labelFor(status)}
      onPress={() => onOpen(status)}
      style={({ pressed }) => [styles.wide, pressed && styles.pressed]}
    >
      <BadgeMedal
        shape={badgeShape(badge)}
        tier={badge.tier}
        mark={badge.mark}
        earned={false}
        size={58}
      />
      <View style={styles.wideBody}>
        <Text style={styles.wideName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {badge.name}
        </Text>
        <Text style={styles.wideDetail} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {badge.detail}
        </Text>
        <ProgressBar progress={progressOf(status)} style={styles.wideBar} />
        <Text style={styles.wideCount} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {unit(Math.min(value, badge.threshold))} of {compact(badge.threshold)}
        </Text>
      </View>
    </HapticPressable>
  );
}

export function ProgressBar({
  progress,
  style,
  light = false,
}: {
  progress: number;
  style?: object;
  /** White on a brand background. */
  light?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const shown = progress > 0 ? Math.max(progress, 0.05) : 0;
  return (
    <View style={[styles.track, light && styles.trackLight, style]}>
      <View
        style={[styles.fill, light && styles.fillLight, { width: `${Math.round(shown * 100)}%` }]}
      />
    </View>
  );
}

/** A bottom sheet with one badge up close: how it's earned, and when or how far along. */
export function BadgeDetailSheet({
  status,
  onClose,
}: {
  status: BadgeStatus | null;
  onClose: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<BadgeStatus | null>(status);
  const [rise] = useState(() => new Animated.Value(0));
  if (status && status !== shown) setShown(status);

  useEffect(() => {
    Animated.timing(rise, {
      toValue: status ? 1 : 0,
      duration: status ? 320 : 200,
      easing: status ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !status) setShown(null);
    });
  }, [rise, status]);

  if (!shown) return null;
  const { badge, earnedAt, value } = shown;
  const earned = earnedAt !== null;
  const category = badgeCategory(badge);
  const left = Math.max(0, badge.threshold - value);

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[styles.scrim, { opacity: rise }]}>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          { paddingBottom: insets.bottom + 18 },
          {
            transform: [
              { translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [420, 0] }) },
            ],
          },
        ]}
      >
        <View style={styles.grabber} />
        <BadgeMedal
          shape={badgeShape(badge)}
          tier={badge.tier}
          mark={badge.mark}
          earned={earned}
          size={116}
        />
        <Text style={styles.sheetKicker} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {TIER_NAMES[badge.tier]} · {category.title}
        </Text>
        <Text
          accessibilityRole="header"
          style={styles.sheetName}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {badge.name}
        </Text>
        <Text style={styles.sheetDetail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {badge.detail}
        </Text>
        {earned ? (
          <View style={styles.earnedPill}>
            <Text style={styles.earnedText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Earned {earnedOn(earnedAt)}
            </Text>
          </View>
        ) : (
          <View style={styles.sheetProgress}>
            <ProgressBar progress={progressOf(shown)} style={styles.sheetBar} />
            <View style={styles.sheetCounts}>
              <Text style={styles.sheetCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {category.unit(Math.min(value, badge.threshold))}
              </Text>
              <Text style={styles.sheetLeft} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {category.unit(left)} to go
              </Text>
            </View>
          </View>
        )}
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          style={({ pressed }) => [styles.done, pressed && styles.pressed]}
          onPress={onClose}
        >
          <Text style={styles.doneText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Done
          </Text>
        </HapticPressable>
      </Animated.View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { marginTop: 14 },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      paddingHorizontal: EDGE + 2,
    },
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 18,
      letterSpacing: -0.4,
      color: colors.text,
    },
    sectionMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    row: { gap: GAP, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 26 },
    pressed: { transform: [{ scale: 0.97 }] },

    tile: {
      width: TILE_WIDTH,
      alignItems: 'center',
      paddingTop: 16,
      paddingBottom: 14,
      paddingHorizontal: 10,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    tileName: {
      marginTop: 10,
      fontFamily: fonts.semiBold,
      fontSize: 13,
      color: colors.text,
      textAlign: 'center',
    },
    muted: { color: colors.icon },
    tileWhen: {
      marginTop: 3,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: colors.brandAccent,
    },
    tileBar: { marginTop: 8, width: '70%' },

    wide: {
      width: WIDE_WIDTH,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      padding: 14,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    wideBody: { flex: 1 },
    wideName: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    wideDetail: {
      marginTop: 1,
      fontFamily: fonts.medium,
      fontSize: 12,
      color: colors.icon,
    },
    wideBar: { marginTop: 10 },
    wideCount: {
      marginTop: 5,
      fontFamily: fonts.medium,
      fontSize: 11.5,
      color: colors.iconFaint,
      fontVariant: ['tabular-nums'],
    },

    track: {
      height: 5,
      overflow: 'hidden',
      borderRadius: 3,
      backgroundColor: colors.tile,
    },
    trackLight: { height: 6, backgroundColor: 'rgba(255, 255, 255, 0.24)' },
    fill: { height: '100%', borderRadius: 3, backgroundColor: colors.primary },
    fillLight: { backgroundColor: '#FFFFFF' },

    scrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 14, 48, 0.42)',
    },
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      paddingTop: 10,
      paddingHorizontal: 24,
      borderTopLeftRadius: 32,
      borderTopRightRadius: 32,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: '0 -10px 40px rgba(0, 20, 70, 0.18)',
    },
    grabber: {
      width: 38,
      height: 5,
      marginBottom: 22,
      borderRadius: 3,
      backgroundColor: colors.surfaceBorder,
    },
    sheetKicker: {
      marginTop: 18,
      fontFamily: fonts.semiBold,
      fontSize: 12,
      letterSpacing: 1.2,
      textTransform: 'uppercase',
      color: colors.brandAccent,
    },
    sheetName: {
      marginTop: 6,
      fontFamily: fonts.display,
      fontSize: 28,
      letterSpacing: -0.8,
      color: colors.text,
      textAlign: 'center',
    },
    sheetDetail: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      color: colors.icon,
      textAlign: 'center',
    },
    earnedPill: {
      marginTop: 18,
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 16,
      backgroundColor: colors.brandTint,
      borderWidth: 1,
      borderColor: colors.brandBorder,
    },
    earnedText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },
    sheetProgress: { alignSelf: 'stretch', marginTop: 20 },
    sheetBar: { height: 8, borderRadius: 4 },
    sheetCounts: { marginTop: 8, flexDirection: 'row', justifyContent: 'space-between' },
    sheetCount: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
    sheetLeft: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    done: {
      alignSelf: 'stretch',
      height: 52,
      marginTop: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 26,
      backgroundColor: colors.tile,
    },
    doneText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  });
}
