import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { successHaptic } from '../common/HapticPressable';
import { CheckIcon } from '../common/icons';
import { fonts } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';
import { MAX_FONT_SCALE } from './parts';

const COUNT_MS = 4200;
const WAVE_MS = 1100;

const STEPS = [
  'Analyzing your goals',
  'Matching exercises to your equipment',
  'Balancing your weekly split',
  'Tuning sets, reps and rest',
];

/**
 * Counts 0 to 100% while it "builds" the program, then a white wave washes up over the
 * screen and hands off to the program, which sits on white.
 */
export function PreparingScreen({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [percent, setPercent] = useState(0);
  const [wave] = useState(() => new Animated.Value(0));
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const id = progress.addListener(({ value }) => setPercent(Math.round(value * 100)));
    Animated.sequence([
      Animated.timing(progress, {
        toValue: 1,
        duration: reduced ? 1200 : COUNT_MS,
        // Quick at first, then it slows as if working through the last details.
        easing: Easing.bezier(0.3, 0.6, 0.4, 1),
        useNativeDriver: false,
      }),
      Animated.delay(250),
    ]).start(() => {
      successHaptic();
      Animated.timing(wave, {
        toValue: 1,
        duration: reduced ? 250 : WAVE_MS,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(() => done.current());
    });
    return () => progress.removeListener(id);
  }, [progress, wave, reduced]);

  return (
    <View style={styles.root}>
      <View style={[styles.content, { paddingTop: insets.top + 80 }]}>
        <Text
          style={styles.percent}
          maxFontSizeMultiplier={1}
          accessibilityLiveRegion="polite"
          accessibilityLabel={`${percent} percent`}
        >
          {percent}%
        </Text>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          We’re preparing your personalized program
        </Text>

        <View style={styles.track}>
          <Animated.View
            style={[
              styles.fill,
              {
                width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              },
            ]}
          />
        </View>

        <View style={styles.steps}>
          {STEPS.map((label, i) => {
            // Each line ticks off as the count passes its share of the bar.
            const doneAt = ((i + 1) / STEPS.length) * 100 - 4;
            const isDone = percent >= doneAt;
            const active = !isDone && percent >= (i / STEPS.length) * 100;
            return (
              <View key={label} style={styles.step}>
                <View style={[styles.stepDot, isDone && styles.stepDotDone]}>
                  {isDone && <CheckIcon color="#0045F5" size={11} />}
                </View>
                <Text
                  style={[styles.stepText, (isDone || active) && styles.stepTextOn]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {label}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      <Wave progress={wave} />
    </View>
  );
}

/** A white wave that rises from below the screen until it covers it. */
function Wave({ progress }: { progress: Animated.Value }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [sway] = useState(() => new Animated.Value(0));
  const crest = 70;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(sway, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [sway, reduced]);

  // Two wave lengths side by side, so sliding one length to the left loops seamlessly.
  const w = width;
  const path = `M0 ${crest * 0.55} C ${w * 0.25} 0, ${w * 0.25} 0, ${w * 0.5} ${crest * 0.45}
    S ${w * 0.75} ${crest}, ${w} ${crest * 0.55} C ${w * 1.25} 0, ${w * 1.25} 0, ${w * 1.5} ${crest * 0.45}
    S ${w * 1.75} ${crest}, ${w * 2} ${crest * 0.55} V ${crest + 2} H 0 Z`;
  const rise = progress.interpolate({ inputRange: [0, 1], outputRange: [height + crest, -crest] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.wave, { height: height + crest * 2, transform: [{ translateY: rise }] }]}
    >
      {/* A lighter swell running just ahead of the white. */}
      <Animated.View
        style={{
          position: 'absolute',
          top: -crest * 0.55,
          width: w * 2,
          opacity: 0.45,
          transform: [
            { translateX: sway.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] }) },
          ],
        }}
      >
        <Svg width={w * 2} height={crest + 2}>
          <Path d={path} fill="#FFFFFF" />
        </Svg>
      </Animated.View>
      <Animated.View
        style={{
          width: w * 2,
          transform: [
            { translateX: sway.interpolate({ inputRange: [0, 1], outputRange: [0, -w] }) },
          ],
        }}
      >
        <Svg width={w * 2} height={crest + 2}>
          <Path d={path} fill="#FFFFFF" />
        </Svg>
      </Animated.View>
      <View style={styles.waveBody} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 26, alignItems: 'center' },
  percent: {
    paddingHorizontal: 16,
    fontFamily: fonts.display,
    fontSize: 96,
    lineHeight: 110,
    letterSpacing: -3,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  title: {
    marginTop: 4,
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
    color: '#FFFFFF',
  },
  track: {
    alignSelf: 'stretch',
    height: 10,
    marginTop: 28,
    overflow: 'hidden',
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  fill: {
    height: '100%',
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 0 10px rgba(255, 255, 255, 0.9)',
  },
  steps: { alignSelf: 'stretch', marginTop: 34, gap: 16 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepDot: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  stepDotDone: { borderColor: '#FFFFFF', backgroundColor: '#FFFFFF' },
  stepText: { fontFamily: fonts.medium, fontSize: 16, color: 'rgba(255, 255, 255, 0.55)' },
  stepTextOn: { color: '#FFFFFF' },
  wave: { position: 'absolute', top: 0, left: 0, right: 0 },
  waveBody: { flex: 1, marginTop: -1, backgroundColor: '#FFFFFF' },
});
