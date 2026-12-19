import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { demoPhotos, demoVideoUrl } from '../../exerciseDemos';
import { HapticPressable } from '../common/HapticPressable';
import { PlayIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

const FADE_MS = 380;
const HOLD_MS = 750;
// Free Exercise DB photos are 850 × 567.
const PHOTO_ASPECT = 850 / 567;

/** Opens a YouTube search for the exercise in an in-app browser sheet. */
export function openDemoVideo(name: string, controlsColor: string) {
  WebBrowser.openBrowserAsync(demoVideoUrl(name), {
    controlsColor,
    dismissButtonStyle: 'close',
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
  }).catch((error) => console.warn('Could not open the exercise video', error));
}

/**
 * How to do an exercise: its start and end positions, looped like a slow two-frame video,
 * with a button for a full video on YouTube.
 */
export function ExerciseDemo({ name }: { name: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reduced = useReducedMotion();
  const photos = demoPhotos(name);
  const hasPhotos = photos !== null;
  const [failed, setFailed] = useState(false);
  const [end] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!hasPhotos) return;
    const fade = (toValue: number) =>
      Animated.timing(end, {
        toValue,
        // With Reduce Motion the frames swap instead of dissolving.
        duration: reduced ? 0 : FADE_MS,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(HOLD_MS),
        fade(1),
        Animated.delay(HOLD_MS),
        fade(0),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [hasPhotos, end, reduced]);

  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.2}>
        {name}
      </Text>

      {photos && !failed ? (
        <View
          style={styles.frame}
          accessible
          accessibilityLabel={`${name}, start and end positions`}
        >
          <Image
            source={photos[0]}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={200}
            onError={() => setFailed(true)}
          />
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: end }]}>
            <Image
              source={photos[1]}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              onError={() => setFailed(true)}
            />
          </Animated.View>
        </View>
      ) : (
        <Text style={styles.detail} maxFontSizeMultiplier={1.2}>
          No demo photos for this one yet. Watch a video walkthrough instead.
        </Text>
      )}

      <HapticPressable
        accessibilityRole="link"
        accessibilityLabel={`Watch a ${name} video on YouTube`}
        onPress={() => openDemoVideo(name, colors.brandDeep)}
        style={({ pressed }) => [styles.watch, pressed && styles.watchPressed]}
      >
        <PlayIcon color={colors.brandDeep} size={16} />
        <Text style={styles.watchText} maxFontSizeMultiplier={1.2}>
          Watch Video
        </Text>
      </HapticPressable>
      {photos && !failed && (
        <Text style={styles.credit} maxFontSizeMultiplier={1.2}>
          Photos: Free Exercise DB · Video: YouTube
        </Text>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { width: '100%', alignItems: 'center' },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 24,
      letterSpacing: -0.6,
      textAlign: 'center',
      color: colors.onPrimary,
    },
    frame: {
      width: '100%',
      aspectRatio: PHOTO_ASPECT,
      marginTop: 18,
      overflow: 'hidden',
      borderRadius: 24,
      borderCurve: 'continuous',
      // The photos are shot on white, so the frame stays white in dark mode too.
      backgroundColor: '#FFFFFF',
      boxShadow: shadows.card,
    },
    detail: {
      marginTop: 8,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      textAlign: 'center',
      color: 'rgba(255, 255, 255, 0.88)',
    },
    watch: {
      width: '100%',
      height: 56,
      marginTop: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      borderRadius: 28,
      borderCurve: 'continuous',
      backgroundColor: '#FFFFFF',
      boxShadow: shadows.floating,
    },
    watchPressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
    watchText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.brandDeep },
    credit: {
      marginTop: 12,
      fontFamily: fonts.medium,
      fontSize: 12,
      color: 'rgba(255, 255, 255, 0.7)',
    },
  });
}
