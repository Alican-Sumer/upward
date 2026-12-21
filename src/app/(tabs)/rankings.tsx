import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

import { useTheme } from '../../components/providers/ThemeProvider';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

/** A glossy white trophy, drawn for the blue gradient. */
function Trophy({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      <Defs>
        <SvgGradient id="cup" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#D6E9FF" />
        </SvgGradient>
      </Defs>
      <Path
        d="M27 22C17 22 13 27 13 33c0 9 8 15 18 16"
        stroke="#FFFFFF"
        strokeOpacity={0.85}
        strokeWidth={5}
        strokeLinecap="round"
        fill="none"
      />
      <Path
        d="M69 22c10 0 14 5 14 11 0 9-8 15-18 16"
        stroke="#FFFFFF"
        strokeOpacity={0.85}
        strokeWidth={5}
        strokeLinecap="round"
        fill="none"
      />
      <Path d="M26 14h44v18c0 14-10 25-22 25S26 46 26 32V14z" fill="url(#cup)" />
      <Path d="M42 56h12l2 12H40l2-12z" fill="#FFFFFF" fillOpacity={0.9} />
      <Path d="M30 70h36a4 4 0 0 1 4 4v8H26v-8a4 4 0 0 1 4-4z" fill="url(#cup)" />
      <Path
        d="M48 23l3.2 6.5 7.1 1-5.1 5 1.2 7.1L48 39.3l-6.4 3.3 1.2-7.1-5.1-5 7.1-1L48 23z"
        fill="#007BF5"
      />
      <Path d="M33 19v12c0 5 2 9 5 12" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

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
  const reduced = useReducedMotion();
  const [float] = useState(() => new Animated.Value(0));
  const [glow] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) return;
    const ease = Easing.inOut(Easing.sin);
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2200, easing: ease, useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2200, easing: ease, useNativeDriver: true }),
      ]),
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1600, easing: ease, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1600, easing: ease, useNativeDriver: true }),
      ]),
    );
    bob.start();
    pulse.start();
    return () => {
      bob.stop();
      pulse.stop();
    };
  }, [float, glow, reduced]);

  return (
    <View style={styles.screen}>
      <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
      <View style={[styles.ringLarge]} pointerEvents="none" />
      <View style={[styles.ringSmall]} pointerEvents="none" />
      <View style={[styles.content, { paddingTop: insets.top + 14 }]}>
        <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
          Rankings
        </Text>

        <View style={styles.center}>
          <View style={styles.trophyWrap}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.trophyGlow,
                {
                  opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.7] }),
                  transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] }) }],
                },
              ]}
            />
            <Animated.View
              style={{
                transform: [
                  { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) },
                  { rotate: float.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) },
                ],
              }}
            >
              <Trophy size={120} />
            </Animated.View>
          </View>

          <View style={styles.pill}>
            <Text style={styles.pillText} maxFontSizeMultiplier={1}>
              LEAGUES · LEADERBOARDS · SEASONS
            </Text>
          </View>
          <Text style={styles.title} maxFontSizeMultiplier={1.1} accessibilityRole="header">
            Coming Soon
          </Text>
          <Text style={styles.body} maxFontSizeMultiplier={1.15}>
            Climb weekly leagues with your friends and see who trains hardest. Every workout you log
            now will count.
          </Text>

          <View style={styles.podiums} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Podium place={2} height={62} delay={260} />
            <Podium place={1} height={88} delay={120} />
            <Podium place={3} height={46} delay={400} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden' },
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
    bottom: 60,
    left: -170,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  content: { flex: 1, paddingHorizontal: 24 },
  screenTitle: { fontFamily: fonts.display, fontSize: 34, letterSpacing: -1, color: '#FFFFFF' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 90 },
  trophyWrap: { width: 180, height: 170, alignItems: 'center', justifyContent: 'center' },
  trophyGlow: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    boxShadow: '0 0 60px rgba(255, 255, 255, 0.55)',
  },
  pill: {
    marginTop: 18,
    paddingHorizontal: 12,
    height: 26,
    justifyContent: 'center',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  pillText: { fontFamily: fonts.semiBold, fontSize: 10.5, letterSpacing: 1.4, color: '#FFFFFF' },
  title: {
    marginTop: 14,
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.6,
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
  podiums: { marginTop: 34, flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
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
});
