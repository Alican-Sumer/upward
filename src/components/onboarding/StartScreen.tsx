import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HapticPressable } from '../common/HapticPressable';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { MAX_FONT_SCALE, PrimaryButton } from './parts';

const WORDMARK = require('../../../assets/brand/upward-wordmark-white.png');
const WORDMARK_RATIO = 1129 / 303;

// Light streaks drifting up the screen: [x as a share of the width, size, seconds, delay].
const STREAKS: [number, number, number, number][] = [
  [0.08, 3, 7.5, 0],
  [0.2, 2, 9, 2.2],
  [0.33, 4, 6.5, 4.1],
  [0.47, 2, 8.2, 1.1],
  [0.6, 3, 7, 3.3],
  [0.72, 2, 9.5, 0.6],
  [0.85, 4, 6.8, 2.8],
  [0.94, 2, 8.6, 5],
];

/** The first thing a new install sees: the logo rising in, then Start and Log in. */
export function StartScreen({ onStart, onLogIn }: { onStart: () => void; onLogIn: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [logo] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [copy] = useState(() => new Animated.Value(reduced ? 1 : 0));
  const [buttons] = useState(() => new Animated.Value(reduced ? 1 : 0));

  useEffect(() => {
    if (reduced) return;
    Animated.sequence([
      Animated.delay(150),
      Animated.spring(logo, { toValue: 1, speed: 6, bounciness: 9, useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.delay(650),
      Animated.timing(copy, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
    Animated.sequence([
      Animated.delay(950),
      Animated.spring(buttons, { toValue: 1, speed: 10, bounciness: 6, useNativeDriver: true }),
    ]).start();
  }, [logo, copy, buttons, reduced]);

  const logoWidth = Math.min(300, width * 0.72);

  return (
    <View style={styles.root}>
      {!reduced && STREAKS.map((streak, i) => <Streak key={i} spec={streak} />)}

      <View style={styles.center}>
        {!reduced && <Rings size={logoWidth * 1.1} />}
        <Animated.View
          style={{
            opacity: logo,
            transform: [
              { translateY: logo.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) },
              { scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
            ],
          }}
        >
          <Image
            source={WORDMARK}
            style={{ width: logoWidth, height: logoWidth / WORDMARK_RATIO }}
            contentFit="contain"
            accessible
            accessibilityRole="image"
            accessibilityLabel="Upward"
          />
        </Animated.View>
        <Animated.Text
          style={[
            styles.tagline,
            {
              opacity: copy,
              transform: [
                { translateY: copy.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
              ],
            },
          ]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          Leave your limits behind.
        </Animated.Text>
      </View>

      <Animated.View
        style={[
          styles.buttons,
          { paddingBottom: insets.bottom + 18 },
          {
            opacity: buttons,
            transform: [
              { translateY: buttons.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
            ],
          },
        ]}
      >
        <PrimaryButton label="Start" onPress={onStart} />
        <HapticPressable
          accessibilityRole="button"
          accessibilityHint="For returning users"
          onPress={onLogIn}
          style={({ pressed }) => [styles.login, pressed && styles.loginPressed]}
        >
          <Text style={styles.loginText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Log in
          </Text>
        </HapticPressable>
      </Animated.View>
    </View>
  );
}

/** Soft rings breathing out from behind the logo. */
function Rings({ size }: { size: number }) {
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 3200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View pointerEvents="none" style={[styles.rings, { width: size, height: size }]}>
      {[0, 0.33, 0.66].map((offset) => {
        // Each ring runs the same pulse, a third of a cycle apart.
        const phase = Animated.modulo(Animated.add(pulse, offset), 1);
        return (
          <Animated.View
            key={offset}
            style={[
              styles.ring,
              {
                width: size,
                height: size,
                borderRadius: size / 2,
                opacity: phase.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.32, 0] }),
                transform: [
                  { scale: phase.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.5] }) },
                ],
              },
            ]}
          />
        );
      })}
    </View>
  );
}

function Streak({ spec: [x, size, seconds, delay] }: { spec: [number, number, number, number] }) {
  const { width, height } = useWindowDimensions();
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(rise, {
        toValue: 1,
        duration: seconds * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const timer = setTimeout(() => loop.start(), delay * 1000);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
  }, [rise, seconds, delay]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.streak,
        {
          left: x * width,
          width: size,
          height: size * 14,
          borderRadius: size,
          opacity: rise.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 0.55, 0.4, 0] }),
          transform: [
            {
              translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [height, -size * 14] }),
            },
          ],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rings: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  tagline: {
    marginTop: 22,
    paddingHorizontal: 8,
    fontFamily: fonts.display,
    fontSize: 22,
    letterSpacing: -0.4,
    color: 'rgba(255, 255, 255, 0.92)',
  },
  streak: { position: 'absolute', top: 0, backgroundColor: '#FFFFFF' },
  buttons: { paddingHorizontal: 22, gap: 12 },
  login: {
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  loginPressed: { transform: [{ scale: 0.98 }], backgroundColor: 'rgba(255, 255, 255, 0.2)' },
  loginText: { fontFamily: fonts.semiBold, fontSize: 17, color: '#FFFFFF' },
});
