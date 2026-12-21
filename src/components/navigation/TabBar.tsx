import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CompassIcon, DumbbellIcon, ProfileIcon, TrophyIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

export type TabName = 'Discover' | 'Workout' | 'Rankings' | 'Profile';

const TABS = [
  { label: 'Discover', Icon: CompassIcon },
  { label: 'Workout', Icon: DumbbellIcon },
  { label: 'Rankings', Icon: TrophyIcon },
  { label: 'Profile', Icon: ProfileIcon },
] as const;

export const TAB_BAR_HEIGHT = 62;
const BAR_PADDING = 3;
const BAR_BORDER = 1;

// The bubble's spring: a touch of overshoot so it lands with a soft wobble.
const SLIDE_SPRING = { stiffness: 260, damping: 19, mass: 0.9 };
// How far the bubble stretches sideways (and thins) mid-slide, like a drop of liquid.
const STRETCH_X = 0.28;
const SQUASH_Y = 0.1;

// Real Liquid Glass needs iOS 26+; the API check guards the early iOS 26 betas that lack it.
const GLASS_SUPPORTED =
  Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Distance from the bottom of the screen to the floating tab bar. */
export function tabBarBottomOffset(bottomInset: number) {
  return Math.max(bottomInset - 12, 12);
}

/** Reduce Transparency turns the glass back into a solid bar. */
function useReducedTransparency() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AccessibilityInfo.isReduceTransparencyEnabled().then(setReduced);
    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setReduced,
    );
    return () => subscription.remove();
  }, []);
  return reduced;
}

type Props = {
  bottom: number;
  active: TabName;
  onChange: (tab: TabName) => void;
  /** A plain white bar, for screens with a full gradient behind it (glass would tint cyan). */
  solid?: boolean;
};

export function TabBar({ bottom, active, onChange, solid = false }: Props) {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const reducedTransparency = useReducedTransparency();
  const glass = GLASS_SUPPORTED && !reducedTransparency && !solid;

  // One bubble slides between tabs instead of each tab lighting up on its own.
  const [tabWidth, setTabWidth] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  const [stretch] = useState(() => new Animated.Value(0));
  const shownIndex = useRef<number | null>(null);

  const moveBubble = (index: number) => {
    if (tabWidth === 0 || index === shownIndex.current) return;
    const first = shownIndex.current === null;
    shownIndex.current = index;
    const x = index * tabWidth;
    if (first) {
      slide.setValue(x);
      return;
    }
    if (reducedMotion) {
      Animated.timing(slide, {
        toValue: x,
        duration: 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.spring(slide, { toValue: x, ...SLIDE_SPRING, useNativeDriver: true }).start();
    // Stretch out fast as it leaves, then spring back into a round bubble as it lands.
    Animated.sequence([
      Animated.timing(stretch, {
        toValue: 1,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(stretch, {
        toValue: 0,
        stiffness: 320,
        damping: 12,
        mass: 0.8,
        useNativeDriver: true,
      }),
    ]).start();
  };

  // Follow the current tab, whether it changed from a tap or from navigation.
  const activeIndex = TABS.findIndex((tab) => tab.label === active);
  useEffect(() => {
    moveBubble(activeIndex);
  });

  const bubble = {
    width: tabWidth,
    transform: [
      { translateX: slide },
      { scaleX: stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + STRETCH_X] }) },
      { scaleY: stretch.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - SQUASH_Y] }) },
    ],
  };

  const tabs = (
    <View
      style={styles.row}
      onLayout={(e) => setTabWidth(e.nativeEvent.layout.width / TABS.length)}
    >
      {tabWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.bubble,
            // In dark mode the solid bar wears the same frosted bubble as the glass one, so the
            // bar looks the same on every tab.
            (glass || isDark) && (isDark ? styles.bubbleGlassDark : styles.bubbleGlass),
            bubble,
          ]}
        />
      )}
      {TABS.map(({ label, Icon }) => (
        <Tab
          key={label}
          label={label}
          selected={label === active}
          bounce={!reducedMotion}
          onPress={() => {
            // Slide right away rather than waiting for the route to change.
            moveBubble(TABS.findIndex((tab) => tab.label === label));
            onChange(label);
          }}
        >
          <Icon color={colors.text} />
        </Tab>
      ))}
    </View>
  );

  if (glass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={isDark ? 'dark' : 'light'}
        isInteractive
        style={[styles.bar, styles.barGlass, { bottom }]}
        accessibilityRole="tablist"
      >
        {tabs}
      </GlassView>
    );
  }
  return (
    <View
      style={[styles.bar, styles.barSolid, isDark && styles.barSolidDark, { bottom }]}
      accessibilityRole="tablist"
    >
      {tabs}
    </View>
  );
}

/** A tab icon that dips when pressed and springs back up when let go. */
function Tab({
  label,
  selected,
  bounce,
  onPress,
  children,
}: {
  label: TabName;
  selected: boolean;
  bounce: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const [scale] = useState(() => new Animated.Value(1));
  const springTo = (toValue: number, bounciness: number) =>
    Animated.spring(scale, { toValue, speed: 40, bounciness, useNativeDriver: true }).start();

  return (
    <HapticPressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onPressIn={() => bounce && springTo(0.82, 0)}
      onPressOut={() => bounce && springTo(1, 14)}
      style={styles.tab}
    >
      {({ pressed }) => (
        <Animated.View
          style={[{ transform: [{ scale }] }, !bounce && pressed && !selected && styles.tabPressed]}
        >
          {children}
        </Animated.View>
      )}
    </HapticPressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    bar: {
      position: 'absolute',
      left: 21,
      right: 21,
      height: TAB_BAR_HEIGHT,
      padding: BAR_PADDING,
      borderRadius: TAB_BAR_HEIGHT / 2,
      boxShadow: colors.floatingShadow,
    },
    barSolid: {
      borderWidth: BAR_BORDER,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    // Smoked navy glass: matches the dark Liquid Glass bar on the plain tabs and stays legible
    // over the full brand gradient on Rankings, where real glass would tint cyan.
    barSolidDark: {
      borderColor: 'rgba(255, 255, 255, 0.14)',
      backgroundColor: 'rgba(12, 20, 44, 0.86)',
    },
    barGlass: { overflow: 'hidden' },
    row: { flex: 1, flexDirection: 'row' },
    bubble: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      borderRadius: 27,
      borderCurve: 'continuous',
      backgroundColor: colors.tabActive,
    },
    // On glass, a frosted highlight instead of a solid fill, so the glass shows through.
    bubbleGlass: {
      backgroundColor: 'rgba(40, 70, 120, 0.1)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.6)',
    },
    bubbleGlassDark: {
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.2)',
    },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    tabPressed: { opacity: 0.5 },
  });
}
