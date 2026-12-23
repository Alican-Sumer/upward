import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WEEKDAYS, type Weekday } from '../../../shared/contracts';
import { readableMessage } from '../../backend/callableError';
import { saveTrainingSchedule, type TrainingSchedule } from '../../backend/trainingSchedule';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { HapticPressable } from '../common/HapticPressable';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_FONT_SCALE = 1.3;
const DAY_NAMES: Record<Weekday, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** The confirmation's wording: days only move reminders; a new goal also changes the streak. */
function confirmDetail(before: TrainingSchedule, after: TrainingSchedule) {
  const reminders = 'This will change which days you get your workout reminders.';
  if (after.sessionsPerWeek === before.sessionsPerWeek) return reminders;
  const when = after.sessionsPerWeek < before.sessionsPerWeek ? 'from this week' : 'from next week';
  return `${reminders} Your streak will need ${plural(after.sessionsPerWeek, 'workout', 'workouts')} a week ${when}.`;
}

/**
 * Profile → This week → Edit schedule: how many workouts a week (that keeps the streak going)
 * and which days (those only time reminders). Confirm asks once more before saving.
 */
export function TrainingScheduleSheet({
  visible,
  schedule,
  onClose,
}: {
  visible: boolean;
  schedule: TrainingSchedule;
  onClose: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [goal, setGoal] = useState(schedule.sessionsPerWeek);
  const [days, setDays] = useState<Weekday[]>(schedule.trainingDays);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each opening starts from what's saved.
  const [open, setOpen] = useState(visible);
  if (visible !== open) {
    setOpen(visible);
    if (visible) {
      setGoal(schedule.sessionsPerWeek);
      setDays(schedule.trainingDays);
      setConfirming(false);
      setError(null);
    }
  }

  const changeGoal = (next: number) => {
    const clamped = Math.min(7, Math.max(1, next));
    setGoal(clamped);
    // Too many days for the new goal: keep the earliest ones in the week.
    setDays((current) => WEEKDAYS.filter((day) => current.includes(day)).slice(0, clamped));
    setError(null);
  };

  const toggleDay = (day: Weekday) => {
    setError(null);
    setDays((current) => {
      if (current.includes(day)) return current.filter((d) => d !== day);
      if (current.length >= goal) return current;
      return WEEKDAYS.filter((d) => d === day || current.includes(d));
    });
  };

  const sameDays =
    days.length === schedule.trainingDays.length && days.every((day) => schedule.trainingDays.includes(day));
  const changed = goal !== schedule.sessionsPerWeek || !sameDays;
  const ready = days.length === goal && changed && !saving;
  const left = goal - days.length;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveTrainingSchedule({ sessionsPerWeek: goal, trainingDays: days });
      setConfirming(false);
      onClose();
    } catch (saveError) {
      console.warn('Could not save the training schedule', saveError);
      setConfirming(false);
      setError(
        saveError instanceof Error && saveError.message
          ? readableMessage(saveError.message)
          : 'That didn’t save. Check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={styles.scrim} />
        </Pressable>
        <View accessibilityViewIsModal style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.grabber} />
          <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Your training week
          </Text>

          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Workouts per week
          </Text>
          <View style={styles.stepper}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Fewer workouts per week"
              disabled={goal <= 1}
              onPress={() => changeGoal(goal - 1)}
              style={({ pressed }) => [styles.step, goal <= 1 && styles.stepDisabled, pressed && styles.stepPressed]}
            >
              <Text style={styles.stepText} maxFontSizeMultiplier={1}>−</Text>
            </HapticPressable>
            <Text
              style={styles.goal}
              accessibilityLabel={plural(goal, 'workout a week', 'workouts a week')}
              maxFontSizeMultiplier={1}
            >
              {goal}
            </Text>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="More workouts per week"
              disabled={goal >= 7}
              onPress={() => changeGoal(goal + 1)}
              style={({ pressed }) => [styles.step, goal >= 7 && styles.stepDisabled, pressed && styles.stepPressed]}
            >
              <Text style={styles.stepText} maxFontSizeMultiplier={1}>+</Text>
            </HapticPressable>
          </View>
          <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Hit this each week to keep your streak going. Rest days never break it.
          </Text>

          <Text style={[styles.label, styles.labelSpaced]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Training days
          </Text>
          <View style={styles.days}>
            {WEEKDAYS.map((day) => {
              const on = days.includes(day);
              const full = !on && days.length >= goal;
              return (
                <HapticPressable
                  key={day}
                  accessibilityRole="checkbox"
                  accessibilityLabel={DAY_NAMES[day]}
                  accessibilityState={{ checked: on, disabled: full }}
                  onPress={() => toggleDay(day)}
                  style={({ pressed }) => [
                    styles.day,
                    on && styles.dayOn,
                    full && styles.dayFull,
                    pressed && styles.dayPressed,
                  ]}
                >
                  <Text style={[styles.dayText, on && styles.dayTextOn]} maxFontSizeMultiplier={1}>
                    {day.slice(0, 1)}
                  </Text>
                </HapticPressable>
              );
            })}
          </View>
          <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {left > 0
              ? `Pick ${plural(left, 'more day', 'more days')}. You’ll get workout reminders on these days.`
              : 'You’ll get workout reminders on these days. They don’t affect your streak.'}
          </Text>

          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {error}
            </Text>
          ) : null}

          <HapticPressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={() => setConfirming(true)}
            style={({ pressed }) => [styles.confirm, !ready && styles.confirmDisabled, pressed && styles.confirmPressed]}
          >
            <Text style={styles.confirmText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {saving ? 'Saving…' : 'Confirm'}
            </Text>
          </HapticPressable>
        </View>

        <ConfirmDialog
          visible={confirming}
          tone="brand"
          title="Change your training days?"
          detail={confirmDetail(schedule, { sessionsPerWeek: goal, trainingDays: days })}
          confirmLabel={saving ? 'Saving…' : 'Change schedule'}
          onConfirm={() => {
            if (!saving) void save();
          }}
          onCancel={() => setConfirming(false)}
        />
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    scrim: { flex: 1, backgroundColor: colors.scrim },
    panel: {
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      borderCurve: 'continuous',
      backgroundColor: colors.background,
      boxShadow: colors.floatingShadow,
    },
    grabber: {
      alignSelf: 'center',
      width: 40,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.surfaceBorder,
      marginBottom: 14,
    },
    title: { fontFamily: fonts.display, fontSize: 26, color: colors.text, marginBottom: 18 },
    label: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
    labelSpaced: { marginTop: 22 },
    hint: { marginTop: 8, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.icon },
    stepper: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 18 },
    step: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.tile,
    },
    stepPressed: { backgroundColor: colors.tilePressed, transform: [{ scale: 0.95 }] },
    stepDisabled: { opacity: 0.4 },
    stepText: { fontFamily: fonts.semiBold, fontSize: 24, color: colors.brandDeep, marginTop: -2 },
    goal: { minWidth: 40, textAlign: 'center', fontFamily: fonts.display, fontSize: 40, color: colors.brandDeep },
    days: { marginTop: 10, flexDirection: 'row', justifyContent: 'space-between' },
    day: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.tile,
    },
    dayOn: { backgroundColor: colors.brandDeep, boxShadow: colors.brandShadow },
    dayFull: { opacity: 0.45 },
    dayPressed: { transform: [{ scale: 0.94 }] },
    dayText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
    dayTextOn: { color: colors.onPrimary },
    error: { marginTop: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.danger },
    confirm: {
      marginTop: 24,
      height: 56,
      borderRadius: 28,
      borderCurve: 'continuous',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.brandDeep,
      boxShadow: colors.brandShadow,
    },
    confirmDisabled: { opacity: 0.4, boxShadow: 'none' },
    confirmPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.primaryPressed },
    confirmText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
  });
}
