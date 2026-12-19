import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CALENDAR_CLOSED_HEIGHT, CalendarHeader } from '../calendar/CalendarHeader';
import { HapticPressable } from '../common/HapticPressable';
import { ArrowRightIcon, PlayIcon } from '../common/icons';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

// The layout is tightly sized, so limit how far system font scaling can stretch it.
const MAX_FONT_SCALE = 1.15;

export function HomeScreen({ onStartWorkout }: { onStartWorkout: () => void }) {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 385;
  const tabBarBottom = tabBarBottomOffset(insets.bottom);

  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const [calendarProgress] = useState(() => new Animated.Value(0));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const setCalendarExpanded = useCallback(
    (open: boolean) => {
      // Opening: catch taps on the blur right away. Closing: wait until the sheet has
      // settled, so no re-render lands mid-animation.
      if (open) setCalendarOpen(true);
      calendarProgress.stopAnimation((from) => {
        const target = open ? 1 : 0;
        Animated.timing(calendarProgress, {
          toValue: target,
          duration: 180 + 200 * Math.abs(target - from),
          easing: Easing.bezier(0.22, 1, 0.36, 1),
          useNativeDriver: false,
        }).start(({ finished }) => {
          if (finished && !open) setCalendarOpen(false);
        });
      });
    },
    [calendarProgress],
  );

  return (
    <View style={styles.screen}>
      <BlurTargetView ref={blurTarget} style={StyleSheet.absoluteFill}>
        <ScrollView
          alwaysBounceVertical={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingTop: insets.top + CALENDAR_CLOSED_HEIGHT + 16,
            paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24,
          }}
        >
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1}
            style={[styles.title, compact && styles.titleCompact]}
          >
            {'Leave your\nlimits behind.'}
          </Text>

          <HapticPressable
            accessibilityRole="button"
            onPress={onStartWorkout}
            style={({ pressed }) => [styles.start, pressed && styles.startPressed]}
          >
            <LinearGradient colors={colors.brandGradient} style={styles.startFill}>
              <View style={styles.startSheen} />
              <PlayIcon color={colors.onPrimary} />
              <Text style={styles.startText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Start Workout
              </Text>
            </LinearGradient>
          </HapticPressable>

          <HapticPressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.guide, pressed && styles.guidePressed]}
          >
            <Text style={styles.guideText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              How to get started
            </Text>
            <ArrowRightIcon color={colors.icon} />
          </HapticPressable>
        </ScrollView>
      </BlurTargetView>

      {/* Blurs the screen behind the open calendar; tapping it closes the calendar. */}
      <Animated.View
        pointerEvents={calendarOpen ? 'auto' : 'none'}
        style={[StyleSheet.absoluteFill, { opacity: calendarProgress }]}
      >
        <Pressable
          accessibilityLabel="Close calendar"
          style={StyleSheet.absoluteFill}
          onPress={() => setCalendarExpanded(false)}
        >
          <BlurView
            blurTarget={blurTarget}
            blurMethod="dimezisBlurView"
            intensity={28}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.scrim} />
        </Pressable>
      </Animated.View>

      <CalendarHeader
        topInset={insets.top}
        progress={calendarProgress}
        expanded={calendarOpen}
        onExpandedChange={setCalendarExpanded}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },

    scrim: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(8, 28, 72, 0.14)',
    },

    title: {
      fontFamily: fonts.display,
      fontSize: 37,
      lineHeight: 47,
      letterSpacing: -1.6,
      textAlign: 'center',
      color: colors.text,
    },
    titleCompact: { fontSize: 33, lineHeight: 42, letterSpacing: -1.4 },

    start: {
      alignSelf: 'center',
      width: '94.6%',
      maxWidth: 480,
      marginTop: 26,
      borderRadius: 30,
      boxShadow: shadows.brand,
    },
    startPressed: { transform: [{ scale: 0.98 }] },
    startFill: {
      height: 60,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      overflow: 'hidden',
      borderRadius: 30,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.28)',
    },
    startSheen: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: '50%',
      backgroundColor: 'rgba(255, 255, 255, 0.08)',
    },
    startText: {
      fontFamily: fonts.semiBold,
      fontSize: 17,
      letterSpacing: -0.2,
      color: colors.onPrimary,
    },

    guide: {
      alignSelf: 'center',
      height: 40,
      marginTop: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 18,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    guidePressed: { backgroundColor: colors.tile },
    guideText: {
      fontFamily: fonts.medium,
      fontSize: 14,
      letterSpacing: -0.2,
      color: colors.text,
    },
  });
}
