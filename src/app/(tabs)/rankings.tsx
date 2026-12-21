import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../../components/navigation/TabBar';
import { useTheme } from '../../components/providers/ThemeProvider';
import { fonts, shadows } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

/** A little podium block with a rank and a placeholder avatar. */
function Podium({ place, height, delay }: { place: number; height: number; delay: number }) {
  const reduced = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) return;
    Animated.spring(rise, {
      toValue: 1,
      delay,
      friction: 7,
      tension: 60,
      useNativeDriver: true,
    }).start();
  }, [rise, delay, reduced]);
  return (
    <Animated.View
      style={[
        styles.podiumColumn,
        {
          opacity: rise,
          transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
        },
      ]}
    >
      <View style={[styles.avatar, place === 1 && styles.avatarFirst]}>
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Circle cx="12" cy="8" r="4" fill="#FFFFFF" fillOpacity={0.9} />
          <Path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="#FFFFFF" fillOpacity={0.9} />
        </Svg>
      </View>
      <View style={[styles.podium, { height }]}>
        <Text style={styles.podiumPlace} maxFontSizeMultiplier={1}>
          {place}
        </Text>
      </View>
    </Animated.View>
  );
}

export default function RankingsRoute() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarBottom = tabBarBottomOffset(insets.bottom);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* The gradient stops above the tab bar, so the bar sits on white like every other tab. */}
      <View style={[styles.sheet, { bottom: tabBarBottom + TAB_BAR_HEIGHT + 18 }]}>
        <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
        <View style={styles.ringLarge} pointerEvents="none" />
        <View style={styles.ringSmall} pointerEvents="none" />
        <View style={[styles.content, { paddingTop: insets.top + 14 }]}>
          <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
            Rankings
          </Text>

          <View style={styles.center}>
            <View
              style={styles.podiums}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Podium place={2} height={62} delay={260} />
              <Podium place={1} height={88} delay={120} />
              <Podium place={3} height={46} delay={400} />
            </View>
            <Text style={styles.title} maxFontSizeMultiplier={1.1} accessibilityRole="header">
              Coming Soon
            </Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.15}>
              Climb weekly leagues with your friends and see who trains hardest. Every workout you
              log now will count.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  sheet: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    borderCurve: 'continuous',
    boxShadow: shadows.brand,
  },
  ringLarge: {
    position: 'absolute',
    width: 520,
    height: 520,
    borderRadius: 260,
    top: -160,
    right: -220,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  ringSmall: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    bottom: -60,
    left: -170,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  content: { flex: 1, paddingHorizontal: 24 },
  screenTitle: { fontFamily: fonts.semiBold, fontSize: 20, letterSpacing: -0.3, color: '#FFFFFF' },
  center: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 44,
  },
  podiums: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 10 },
  podiumColumn: { alignItems: 'center', gap: 8 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  avatarFirst: { width: 46, height: 46, borderRadius: 23, borderColor: '#FFFFFF' },
  podium: {
    width: 64,
    alignItems: 'center',
    paddingTop: 8,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  podiumPlace: { fontFamily: fonts.display, fontSize: 22, color: '#FFFFFF' },
  title: {
    marginTop: 30,
    alignSelf: 'stretch',
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 52,
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 30, 120, 0.25)',
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 18,
  },
  body: {
    marginTop: 10,
    maxWidth: 300,
    fontFamily: fonts.medium,
    fontSize: 15.5,
    lineHeight: 22,
    textAlign: 'center',
    color: 'rgba(255, 255, 255, 0.82)',
  },
});
