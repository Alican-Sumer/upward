import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, StyleSheet, Text, View } from 'react-native';

import { BadgeMedal, TIER_NAMES } from './BadgeMedal';
import { badgeCategory, badgeShape, type BadgeDef } from '../../badges/definitions';
import { useWorkoutFlowActive } from '../../badges/gate';
import { markBadgesSeen, useBadges } from '../../badges/store';
import { BrandFill } from '../common/BrandFill';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import { useThemedStyles } from '../providers/ThemeProvider';
import { Confetti } from '../workout/WorkoutCelebration';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

// Only on the main tabs: never over a workout, its summary page or the Party Queue lobby.
const TAB_PATHS = new Set(['/discover', '/workout', '/rankings', '/profile']);
// A beat after landing on a tab, so it doesn't pop mid-transition.
const SETTLE_MS = 700;

/**
 * Celebrates badges the moment they're earned. Mounted once at the root; renders nothing
 * until there's a new badge and the user is back on a tab.
 */
export function BadgeWatcher() {
  const { unseen } = useBadges();
  const pathname = usePathname();
  const flowActive = useWorkoutFlowActive();
  const [queue, setQueue] = useState<BadgeDef[] | null>(null);
  const eligible = unseen.length > 0 && TAB_PATHS.has(pathname) && !flowActive;

  useEffect(() => {
    if (!eligible || queue) return;
    const timer = setTimeout(() => setQueue(unseen), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [eligible, queue, unseen]);

  if (!queue) return null;
  const close = (then?: () => void) => {
    markBadgesSeen(queue.map((badge) => badge.id));
    setQueue(null);
    then?.();
  };
  return (
    <BadgeUnlock
      badges={queue}
      onDone={() => close()}
      onSeeAll={() => close(() => router.push('/badges'))}
    />
  );
}

export function BadgeUnlock({
  badges,
  onDone,
  onSeeAll,
}: {
  badges: BadgeDef[];
  onDone: () => void;
  onSeeAll: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [burst, setBurst] = useState(0);
  const [pop] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  const shown = useRef(-1);
  const badge = badges[index];
  const last = index === badges.length - 1;

  useEffect(() => {
    if (shown.current === index) return;
    const first = shown.current === -1;
    shown.current = index;
    successHaptic();
    setBurst((value) => value + 1);
    pop.setValue(reduced ? 1 : 0);
    Animated.parallel([
      first
        ? Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true })
        : Animated.delay(0),
      Animated.spring(pop, {
        toValue: 1,
        friction: 5,
        tension: 70,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fade, index, pop, reduced]);

  const dismiss = (then: () => void) => {
    Animated.timing(fade, {
      toValue: 0,
      duration: 180,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => then());
  };

  const category = badgeCategory(badge);
  return (
    <Modal
      transparent
      visible
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => dismiss(onDone)}
    >
      <Animated.View style={[styles.scrim, { opacity: fade }]}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.kicker} maxFontSizeMultiplier={1.3}>
            {badges.length > 1
              ? `Badge unlocked · ${index + 1} of ${badges.length}`
              : 'Badge unlocked'}
          </Text>
          <Animated.View
            style={[
              styles.medal,
              {
                transform: [
                  { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                  {
                    rotate: pop.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['-24deg', '0deg'],
                    }),
                  },
                ],
                opacity: pop.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
              },
            ]}
          >
            <BadgeMedal
              shape={badgeShape(badge)}
              tier={badge.tier}
              mark={badge.mark}
              earned
              size={132}
            />
          </Animated.View>
          <Text style={styles.name} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            {badge.name}
          </Text>
          <Text style={styles.detail} maxFontSizeMultiplier={1.4}>
            {badge.detail}
          </Text>
          <Text style={styles.tier} maxFontSizeMultiplier={1.3}>
            {TIER_NAMES[badge.tier]} · {category.title}
          </Text>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={last ? 'Nice' : 'Next badge'}
            style={styles.primary}
            onPress={() => (last ? dismiss(onDone) : setIndex(index + 1))}
          >
            <BrandFill style={StyleSheet.absoluteFill} />
            <Text style={styles.primaryText} maxFontSizeMultiplier={1.3}>
              {last ? 'Nice!' : 'Next'}
            </Text>
          </HapticPressable>
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="See all badges"
            style={styles.secondary}
            hitSlop={8}
            onPress={() => dismiss(onSeeAll)}
          >
            <Text style={styles.secondaryText} maxFontSizeMultiplier={1.3}>
              See all badges
            </Text>
          </HapticPressable>
        </View>
        <Confetti burst={burst} />
      </Animated.View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrim: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 28,
      backgroundColor: 'rgba(0, 14, 48, 0.55)',
    },
    card: {
      width: '100%',
      maxWidth: 340,
      alignItems: 'center',
      paddingTop: 26,
      paddingBottom: 18,
      paddingHorizontal: 24,
      borderRadius: 32,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: '0 24px 60px rgba(0, 20, 70, 0.35)',
    },
    kicker: {
      fontFamily: fonts.semiBold,
      fontSize: 12,
      letterSpacing: 1.4,
      textTransform: 'uppercase',
      color: colors.brandAccent,
    },
    medal: { marginTop: 22, marginBottom: 18 },
    name: {
      fontFamily: fonts.display,
      fontSize: 28,
      letterSpacing: -0.8,
      color: colors.text,
      textAlign: 'center',
    },
    detail: {
      marginTop: 6,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      color: colors.icon,
      textAlign: 'center',
    },
    tier: {
      marginTop: 10,
      fontFamily: fonts.semiBold,
      fontSize: 12.5,
      color: colors.iconFaint,
    },
    primary: {
      alignSelf: 'stretch',
      height: 54,
      marginTop: 24,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 27,
      boxShadow: colors.brandShadow,
    },
    primaryText: { fontFamily: fonts.display, fontSize: 18, color: '#FFFFFF' },
    secondary: { marginTop: 14, paddingVertical: 4 },
    secondaryText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.brandAccent },
  });
}
