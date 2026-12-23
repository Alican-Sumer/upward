// The cardio step of a live workout: a countdown at the start or end of every workout, from
// Settings → Training → Cardio. Any machine or a brisk walk works: there's nothing to log yet.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable, successHaptic } from '../common/HapticPressable';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.15;

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function CardioCard({
  placement,
  minutes,
  onDone,
}: {
  placement: 'start' | 'end';
  minutes: number;
  /** Called once it's finished or skipped. */
  onDone: (skipped: boolean) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const durationMs = minutes * 60_000;
  // Time already run, plus when the current run started (null while paused).
  const [banked, setBanked] = useState(0);
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const elapsed = Math.min(durationMs, banked + (runningSince === null ? 0 : now - runningSince));
  const finished = elapsed >= durationMs;

  useEffect(() => {
    if (runningSince === null || finished) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [runningSince, finished]);

  useEffect(() => {
    if (finished) successHaptic();
  }, [finished]);

  const toggle = () => {
    const at = Date.now();
    setNow(at);
    if (runningSince === null) {
      setRunningSince(at);
    } else {
      setBanked(Math.min(durationMs, banked + at - runningSince));
      setRunningSince(null);
    }
  };

  const running = runningSince !== null && !finished;
  const label = finished
    ? placement === 'start'
      ? 'Start Lifting'
      : 'Done'
    : running
      ? 'Pause'
      : elapsed > 0
        ? 'Resume'
        : 'Start Timer';
  const remaining = durationMs - elapsed;

  return (
    <View style={styles.card}>
      <Text style={styles.label} maxFontSizeMultiplier={1}>
        {placement === 'start' ? 'CARDIO WARM-UP' : 'CARDIO FINISHER'}
      </Text>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {finished ? 'Cardio done' : `${minutes} min cardio`}
      </Text>
      <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {finished
          ? placement === 'start'
            ? 'You’re warm. On to the first lift.'
            : 'Nice finish. Tap Finish up top to wrap up.'
          : 'Any machine, a bike or a brisk walk. Keep it at a pace you could talk through.'}
      </Text>

      <Text
        style={styles.time}
        maxFontSizeMultiplier={1}
        accessibilityLabel={`${formatCountdown(remaining)} left`}
        accessibilityLiveRegion="polite"
      >
        {formatCountdown(remaining)}
      </Text>
      <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.fill, { width: `${(elapsed / durationMs) * 100}%` }]}>
          <BrandFill style={StyleSheet.absoluteFill} />
        </View>
      </View>

      <HapticPressable
        accessibilityRole="button"
        onPress={finished ? () => onDone(false) : toggle}
        style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
      >
        <BrandFill style={StyleSheet.absoluteFill} />
        <Text style={styles.primaryText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      </HapticPressable>

      {!finished && (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Skip cardio"
          hitSlop={6}
          onPress={() => onDone(true)}
          style={({ pressed }) => [styles.skip, pressed && styles.skipPressed]}
        >
          <Text style={styles.skipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Skip
          </Text>
        </HapticPressable>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      marginTop: 18,
      padding: 18,
      borderRadius: 30,
      borderCurve: 'continuous',
      backgroundColor: colors.surface,
      boxShadow: colors.cardShadow,
    },
    label: {
      fontFamily: fonts.semiBold,
      fontSize: 11.5,
      letterSpacing: 1.2,
      color: colors.icon,
    },
    title: {
      marginTop: 12,
      fontFamily: fonts.semiBold,
      fontSize: 26,
      letterSpacing: -0.7,
      color: colors.text,
    },
    detail: {
      marginTop: 4,
      fontFamily: fonts.medium,
      fontSize: 14,
      lineHeight: 19,
      color: colors.icon,
    },
    time: {
      marginTop: 22,
      alignSelf: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 56,
      letterSpacing: -1.5,
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    track: {
      marginTop: 14,
      height: 6,
      borderRadius: 3,
      overflow: 'hidden',
      backgroundColor: colors.tile,
    },
    fill: { height: '100%', borderRadius: 3, overflow: 'hidden' },
    primary: {
      marginTop: 20,
      height: 56,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 28,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    primaryPressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
    primaryText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
    skip: {
      marginTop: 8,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
    },
    skipPressed: { backgroundColor: colors.tile },
    skipText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.icon },
  });
}
