import { Image } from 'expo-image';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  type PanResponderGestureState,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import {
  FLAME_BADGE_BODY_Y,
  FLAME_BADGE_HEIGHT,
  FLAME_BADGE_WIDTH,
  FlameBadge,
  FlameIcon,
} from '../common/Flame';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronRightIcon, ProfileIcon } from '../common/icons';
import { useMemberPhoto } from '../../backend/profile';
import { localDayKey } from '../../workoutDays';
import { useStreak } from '../../backend/trainingSchedule';
import { openWorkoutDay, shortDayLabel } from '../../workoutDayLinks';
import { useAuth } from '../providers/AuthProvider';
import { useWorkoutDays } from '../providers/useWorkoutDays';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { holdTabSwipe } from '../navigation/tabSwipeLock';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const PROFILE_ROW = 44;
const MONTH_ROW = 46;
const WEEKDAY_ROW = 24;
// Tall enough for today's circle and its glow below the number, so neither is clipped.
const DATE_ROW = 64;
// Every date sits in a flame-sized box so streak and plain days line up.
const DATE_CIRCLE = 38;
const TOP_GAP = 10;
const BOTTOM_GAP = 8;
const NOTCH_HEIGHT = 14;
// How long "No workouts on …" stays up after tapping an empty date.
const TOAST_MS = 2200;

/** Height of the closed sheet, including its bottom notch, below the top inset. */
export const CALENDAR_CLOSED_HEIGHT =
  TOP_GAP + PROFILE_ROW + 12 + WEEKDAY_ROW + DATE_ROW + BOTTOM_GAP + NOTCH_HEIGHT;

type Day = { date: Date; inMonth: boolean; isToday: boolean; isStreak: boolean };

function buildMonth(today: Date, workoutDays?: ReadonlySet<string>) {
  const year = today.getFullYear();
  const month = today.getMonth();
  const offset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rowCount = Math.ceil((offset + daysInMonth) / 7);
  const rows: Day[][] = [];
  for (let r = 0; r < rowCount; r++) {
    const row: Day[] = [];
    for (let c = 0; c < 7; c++) {
      const date = new Date(year, month, 1 - offset + r * 7 + c);
      row.push({
        date,
        inMonth: date.getMonth() === month,
        isToday: date.toDateString() === today.toDateString(),
        isStreak: workoutDays?.has(localDayKey(date)) ?? false,
      });
    }
    rows.push(row);
  }
  return {
    title: `${MONTHS[month]} ${year}`,
    rows,
    todayRow: Math.floor((offset + today.getDate() - 1) / 7),
    todayColumn: today.getDay(),
  };
}

type Props = {
  topInset: number;
  /** 0 = this week only, 1 = whole month. */
  progress: Animated.Value;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export function CalendarHeader({ topInset, progress, expanded, onExpandedChange }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { profile, user } = useAuth();
  const photo = useMemberPhoto(user?.uid);
  const summary = useWorkoutDays();
  const month = useMemo(() => buildMonth(new Date(), summary?.days), [summary]);
  const streak = useStreak()?.current ?? 0;
  const dragDistance = MONTH_ROW + (month.rows.length - 1) * DATE_ROW;

  // Tapping an empty date says so in a small bubble under the sheet.
  const [toast, setToast] = useState('');
  const [toastShown] = useState(() => new Animated.Value(0));
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  const showToast = (text: string) => {
    setToast(text);
    AccessibilityInfo.announceForAccessibility(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    Animated.timing(toastShown, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    toastTimer.current = setTimeout(() => {
      Animated.timing(toastShown, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }, TOAST_MS);
  };
  // A day with workouts opens them (one opens its page, several the day's list).
  const openDay = (date: Date) => {
    const key = localDayKey(date);
    const empty = `No workouts on ${shortDayLabel(key)}`;
    if (!summary?.days.has(key)) {
      showToast(empty);
      return;
    }
    openWorkoutDay(key)
      .then((count) => {
        if (count === 0) showToast(empty);
      })
      .catch((error) => console.warn('Could not open the day’s workouts', error));
  };

  // The tab-swipe pause for the finger on the calendar; let go when that touch ends, whether
  // it became a drag or was just a tap on a date.
  const [swipeHold] = useState(() => {
    let release: (() => void) | null = null;
    return {
      start() {
        release?.();
        release = holdTabSwipe();
      },
      end() {
        release?.();
        release = null;
      },
    };
  });
  useEffect(() => swipeHold.end, [swipeHold]);
  const panResponder = useMemo(() => {
    const drag = { start: 0 };
    const endTouch = swipeHold.end;
    const vertical = (g: PanResponderGestureState) => Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx);
    return PanResponder.create({
      // A finger landing anywhere on the calendar pauses swiping between tabs, so a drag that
      // drifts sideways stays a calendar drag. Taps still go to the dates and buttons.
      onStartShouldSetPanResponderCapture: () => {
        swipeHold.start();
        return false;
      },
      // Capture, so a vertical drag is the calendar's even when it starts on a date or button.
      onMoveShouldSetPanResponderCapture: (_, g) => vertical(g),
      onMoveShouldSetPanResponder: (_, g) => vertical(g),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () =>
        progress.stopAnimation((value) => {
          drag.start = value;
        }),
      onPanResponderMove: (_, g) =>
        progress.setValue(Math.min(1, Math.max(0, drag.start + g.dy / dragDistance))),
      onPanResponderRelease: (_, g) => {
        endTouch();
        let open = drag.start + g.dy / dragDistance > 0.5;
        if (g.vy > 0.4) open = true;
        if (g.vy < -0.4) open = false;
        onExpandedChange(open);
      },
      onPanResponderTerminate: () => {
        endTouch();
        onExpandedChange(drag.start > 0.5);
      },
    });
  }, [progress, dragDistance, onExpandedChange, swipeHold]);

  const monthRowHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, MONTH_ROW],
    extrapolate: 'clamp',
  });
  const gridHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [DATE_ROW, month.rows.length * DATE_ROW],
    extrapolate: 'clamp',
  });
  const gridShift = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-month.todayRow * DATE_ROW, 0],
    extrapolate: 'clamp',
  });
  const fadeIn = progress.interpolate({
    inputRange: [0.15, 0.85],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={styles.root}
      {...panResponder.panHandlers}
      onTouchEnd={swipeHold.end}
      onTouchCancel={swipeHold.end}
    >
      <View style={styles.sheet}>
        <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
        <View style={[styles.content, { paddingTop: topInset + TOP_GAP }]}>
          <View style={styles.profileRow}>
            <View style={styles.profile}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Your profile"
                hitSlop={6}
                onPress={() => router.navigate('/profile')}
                style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
              >
                {photo ? (
                  <Image
                    source={{ uri: photo }}
                    style={styles.avatarPhoto}
                    contentFit="cover"
                    transition={120}
                    accessible={false}
                  />
                ) : (
                  <ProfileIcon color={colors.onPrimary} size={20} />
                )}
              </HapticPressable>
              <View style={styles.level}>
                <Text style={styles.levelText} maxFontSizeMultiplier={1}>
                  {profile?.displayName || 'Your training'}
                </Text>
              </View>
            </View>

            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`${streak} day streak`}
              accessibilityHint="Opens your profile"
              hitSlop={6}
              onPress={() => router.navigate('/profile')}
              style={({ pressed }) => [styles.streak, pressed && styles.pressed]}
            >
              <FlameIcon size={15} />
              <Text style={styles.streakText} maxFontSizeMultiplier={1}>
                {streak}
              </Text>
            </HapticPressable>
          </View>

          <Animated.View style={[styles.monthRow, { height: monthRowHeight, opacity: fadeIn }]}>
            <Text style={styles.monthTitle} maxFontSizeMultiplier={1}>
              {month.title}
            </Text>
            <HapticPressable
              accessibilityRole="button"
              accessibilityHint="Opens your workout history"
              hitSlop={8}
              onPress={() => router.push('/my-workouts')}
              style={({ pressed }) => [styles.scheduleLink, pressed && styles.pressed]}
            >
              <Text style={styles.scheduleText} maxFontSizeMultiplier={1}>
                View Schedule
              </Text>
              <ChevronRightIcon color={colors.onPrimaryMuted} />
            </HapticPressable>
          </Animated.View>

          <View style={styles.weekdays}>
            {WEEKDAYS.map((day, column) => (
              <Text
                key={day}
                maxFontSizeMultiplier={1}
                style={[styles.weekday, column === month.todayColumn && styles.weekdayToday]}
              >
                {day}
              </Text>
            ))}
          </View>

          <Animated.View style={[styles.grid, { height: gridHeight }]}>
            <Animated.View style={{ transform: [{ translateY: gridShift }] }}>
              {month.rows.map((row, index) => (
                <Animated.View
                  key={row[0].date.toISOString()}
                  style={[styles.dateRow, index !== month.todayRow && { opacity: fadeIn }]}
                  // Other weeks are tucked away while only this week shows.
                  accessibilityElementsHidden={!expanded && index !== month.todayRow}
                  importantForAccessibility={
                    !expanded && index !== month.todayRow ? 'no-hide-descendants' : 'auto'
                  }
                >
                  {row.map(({ date, inMonth, isToday, isStreak }, column) => (
                    <HapticPressable
                      key={date.toISOString()}
                      style={({ pressed }) => [styles.dateCell, pressed && styles.datePressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`${date.toDateString()}${isStreak ? ', workout logged' : ''}`}
                      accessibilityHint={isStreak ? 'Opens this day’s workouts' : undefined}
                      onPress={() => openDay(date)}
                    >
                      <View style={styles.dateBox}>
                        {isStreak ? (
                          <FlameBadge filled={isToday} delay={column * 140} />
                        ) : (
                          isToday && <View style={styles.todayCircle} />
                        )}
                        <Text
                          maxFontSizeMultiplier={1}
                          style={[
                            styles.date,
                            !inMonth && styles.dateOutside,
                            isToday && styles.dateToday,
                          ]}
                        >
                          {date.getDate()}
                        </Text>
                      </View>
                    </HapticPressable>
                  ))}
                </Animated.View>
              ))}
            </Animated.View>
          </Animated.View>
        </View>
      </View>

      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Show this week only' : 'Show the whole month'}
        hitSlop={{ top: 10, bottom: 14, left: 24, right: 24 }}
        onPress={() => onExpandedChange(!expanded)}
        style={styles.notch}
      >
        <Svg width={92} height={NOTCH_HEIGHT} viewBox={`0 0 92 ${NOTCH_HEIGHT}`}>
          <Path
            d={`M0 0H92C78 0 74 ${NOTCH_HEIGHT} 62 ${NOTCH_HEIGHT}H30C18 ${NOTCH_HEIGHT} 14 0 0 0Z`}
            fill={colors.brandGradient[2]}
          />
        </Svg>
        <View style={styles.grabber} />
      </HapticPressable>

      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.toast,
          {
            opacity: toastShown,
            transform: [
              { translateY: toastShown.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
            ],
          },
        ]}
      >
        <Text style={styles.toastText} maxFontSizeMultiplier={1.2}>
          {toast}
        </Text>
      </Animated.View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0 },
  sheet: {
    overflow: 'hidden',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  content: { paddingHorizontal: 16, paddingBottom: BOTTOM_GAP },
  pressed: { opacity: 0.6 },

  profileRow: {
    height: PROFILE_ROW,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  streak: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  streakText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  // Fills the ring inside its border.
  avatarPhoto: { width: 37, height: 37, borderRadius: 18.5 },
  level: { gap: 6 },
  levelText: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    letterSpacing: 0.2,
    color: colors.onPrimary,
  },
  xpTrack: {
    width: 132,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  xpFill: {
    width: '9%',
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.onPrimary,
    boxShadow: '0 0 8px rgba(255, 255, 255, 0.9)',
  },

  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
    paddingHorizontal: 4,
  },
  monthTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 20,
    letterSpacing: -0.3,
    color: colors.onPrimary,
  },
  scheduleLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  scheduleText: { fontFamily: fonts.medium, fontSize: 14, color: colors.onPrimaryMuted },

  weekdays: { height: WEEKDAY_ROW, flexDirection: 'row', alignItems: 'center' },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.onPrimaryMuted,
  },
  weekdayToday: { fontFamily: fonts.semiBold, color: colors.onPrimary },

  grid: { overflow: 'hidden' },
  dateRow: { height: DATE_ROW, flexDirection: 'row' },
  dateCell: { flex: 1, alignItems: 'center', justifyContent: 'flex-start' },
  datePressed: { opacity: 0.6, transform: [{ scale: 0.94 }] },
  toast: {
    position: 'absolute',
    top: '100%',
    alignSelf: 'center',
    marginTop: 8,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: colors.floatingShadow,
  },
  toastText: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  dateBox: { width: FLAME_BADGE_WIDTH, height: FLAME_BADGE_HEIGHT },
  // Centered on the flame's round body, so the number sits in the same place either way.
  todayCircle: {
    position: 'absolute',
    top: FLAME_BADGE_BODY_Y - DATE_CIRCLE / 2,
    left: (FLAME_BADGE_WIDTH - DATE_CIRCLE) / 2,
    width: DATE_CIRCLE,
    height: DATE_CIRCLE,
    borderRadius: DATE_CIRCLE / 2,
    backgroundColor: colors.onPrimary,
    boxShadow: '0 0 14px rgba(255, 255, 255, 0.55)',
  },
  date: {
    position: 'absolute',
    top: FLAME_BADGE_BODY_Y - DATE_CIRCLE / 2,
    left: 0,
    right: 0,
    height: DATE_CIRCLE,
    lineHeight: DATE_CIRCLE,
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 18,
    color: colors.onPrimary,
  },
  dateOutside: { color: 'rgba(255, 255, 255, 0.4)' },
  dateToday: { color: '#0045F5' },

  notch: { alignSelf: 'center', marginTop: -1, alignItems: 'center' },
  grabber: {
    position: 'absolute',
    top: 2,
    width: 30,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
  },
  });
}
