import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { BlurTargetView } from 'expo-blur';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from '../components/common/icons';
import { LegalLinks } from '../components/account/LegalLinks';
import { HapticPressable } from '../components/common/HapticPressable';
import { useTheme, useThemedStyles } from '../components/providers/ThemeProvider';
import {
  loadPostSettings,
  type PostMode,
  savePostMode,
  savePostVisibility,
  setSocialEnabled,
  type Visibility,
} from '../backend/social';
import { useSocialEnabled } from '../backend/useSocial';
import { BrandFill } from '../components/common/BrandFill';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useAuth } from '../components/providers/AuthProvider';
import { usePush } from '../components/providers/PushProvider';
import { PUSH_LABELS, PUSH_TYPES, SOCIAL_PUSH_TYPES, type PushType } from '../backend/push';
import { useTrainingSchedule } from '../backend/trainingSchedule';
import { TrainingScheduleSheet } from '../components/profile/TrainingScheduleSheet';
import { type CardioPlacement, WEEKDAYS, type Weekday } from '../../shared/contracts';
import { CARDIO_MINUTES, cleanCardioMinutes } from '../../shared/trainingPlan';
import {
  type CardioSetting,
  requestTrainingPlan,
  saveCardioSetting,
  trainingPreferencesFrom,
} from '../backend/trainingPlan';
import { updateProfile, type WeightUnit } from '../backend/profile';
import {
  HEALTH_SOURCE,
  requestSleepAccess,
  SLEEP_SUPPORTED,
  sleepAccessAsked,
} from '../onboarding/health';
import { fonts, type ThemeColors, type ThemePreference } from '../theme';
import { useReducedMotion } from '../useReducedMotion';

const OPTIONS: { value: ThemePreference; label: string; detail: string }[] = [
  { value: 'system', label: 'System', detail: 'Match your device appearance' },
  { value: 'light', label: 'Light', detail: 'Always use the light appearance' },
  { value: 'dark', label: 'Dark', detail: 'Always use the dark appearance' },
];

const UNITS: { value: WeightUnit; label: string; detail: string }[] = [
  { value: 'kg', label: 'Kilograms (kg)', detail: 'Log and show weights in kilograms' },
  { value: 'lb', label: 'Pounds (lb)', detail: 'Log and show weights in pounds' },
];

const POSTING: { value: PostMode; label: string; detail: string }[] = [
  {
    value: 'auto',
    label: 'Automatic',
    detail: 'Your workouts post to Discover when you finish',
  },
  {
    value: 'manual',
    label: 'Manual',
    detail: 'Choose which workouts to post from the workout page',
  },
  { value: 'off', label: 'Off', detail: 'Finished workouts stay private' },
];

const VISIBILITY: { value: Visibility; label: string; detail: string }[] = [
  {
    value: 'followers',
    label: 'Followers',
    detail: 'People you approve see your workouts',
  },
  {
    value: 'public',
    label: 'Everyone',
    detail: 'Any Upward member can see your workouts',
  },
];

export default function SettingsRoute() {
  const insets = useSafeAreaInsets();
  const { colors, preference, setPreference } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [posting, setPosting] = useState<{ mode: PostMode; visibility: Visibility } | null>(null);

  useEffect(() => {
    let active = true;
    loadPostSettings()
      .then((settings) => {
        if (active) setPosting(settings);
      })
      .catch(() => {
        if (active) setPosting({ mode: 'auto', visibility: 'followers' });
      });
    return () => {
      active = false;
    };
  }, []);

  const { user, profile, reloadProfile } = useAuth();
  const savedUnit: WeightUnit = profile?.weightUnit === 'lb' ? 'lb' : 'kg';
  const [unit, setUnit] = useState<WeightUnit | null>(null);
  const [unitBusy, setUnitBusy] = useState(false);
  const [unitError, setUnitError] = useState<string | null>(null);
  const shownUnit = unit ?? savedUnit;

  async function chooseUnit(next: WeightUnit) {
    if (unitBusy || next === shownUnit) return;
    setUnit(next);
    setUnitBusy(true);
    setUnitError(null);
    try {
      await updateProfile({ weightUnit: next });
      await reloadProfile().catch(() => undefined);
    } catch (error) {
      console.warn('Could not save weight unit', error);
      setUnitError('That didn’t save. Check your connection and try again.');
      setUnit(null);
      setUnitBusy(false);
      return;
    }
    // The reloaded profile now carries the saved unit.
    setUnit(null);
    setUnitBusy(false);
  }

  const social = useSocialEnabled();
  const [socialBusy, setSocialBusy] = useState(false);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);

  async function switchSocial(next: boolean) {
    if (!user || socialBusy) return;
    setSocialBusy(true);
    setSocialError(null);
    try {
      await setSocialEnabled(user.uid, next);
    } catch (error) {
      console.warn('Could not change the social setting', error);
      setSocialError('That didn’t save. Check your connection and try again.');
    } finally {
      setSocialBusy(false);
    }
  }

  function choosePostMode(mode: PostMode) {
    setPosting((current) => current && { ...current, mode });
    savePostMode(mode).catch((error) => console.warn('Could not save posting setting', error));
  }

  function choosePostVisibility(visibility: Visibility) {
    setPosting((current) => current && { ...current, visibility });
    savePostVisibility(visibility).catch((error) =>
      console.warn('Could not save who sees posts', error),
    );
  }

  async function chooseTheme(next: ThemePreference) {
    if (saving || next === preference) return;
    setSaving(true);
    setSaveError(null);
    try {
      await setPreference(next);
    } catch (error) {
      console.warn('Could not save theme preference', error);
      setSaveError('Could not save your appearance preference. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <ScrollView
          style={styles.screen}
          contentContainerStyle={{
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 32,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Back to profile"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
            >
              <ChevronLeftIcon color={colors.text} />
            </HapticPressable>
            <Text accessibilityRole="header" style={styles.title}>
              Settings
            </Text>
            <View style={styles.headerSpacer} />
          </View>

          <Text style={[styles.sectionTitle, styles.sectionTitleAlone]}>Account</Text>
          <HapticPressable
            accessibilityRole="button"
            onPress={() => router.push('/account')}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
          >
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Account and subscription</Text>
              <Text style={styles.optionDetail}>Sign out, manage Premium, delete your account</Text>
            </View>
            <ChevronRightIcon color={colors.icon} />
          </HapticPressable>

          <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Appearance</Text>
          <Text style={styles.sectionDescription}>Choose how Upward looks on this device.</Text>

          <View style={styles.options} accessibilityRole="radiogroup">
            {OPTIONS.map(({ value, label, detail }) => {
              const selected = preference === value;
              return (
                <HapticPressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={`${label}: ${detail}`}
                  accessibilityState={{ selected, disabled: saving }}
                  disabled={saving}
                  onPress={() => void chooseTheme(value)}
                  style={({ pressed }) => [
                    styles.option,
                    selected && styles.optionSelected,
                    pressed && !saving && styles.optionPressed,
                  ]}
                >
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>{label}</Text>
                    <Text style={styles.optionDetail}>{detail}</Text>
                  </View>
                  <View style={[styles.radio, selected && styles.radioSelected]}>
                    {selected && <CheckIcon color={colors.onPrimary} size={13} />}
                  </View>
                </HapticPressable>
              );
            })}
          </View>
          {saveError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {saveError}
            </Text>
          )}

          <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Units</Text>
          <Text style={styles.sectionDescription}>Used when you log sets and on your records.</Text>
          <View style={styles.options} accessibilityRole="radiogroup">
            {UNITS.map(({ value, label, detail }) => {
              const selected = shownUnit === value;
              return (
                <HapticPressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityHint={detail}
                  accessibilityState={{ selected, disabled: unitBusy }}
                  disabled={unitBusy}
                  onPress={() => void chooseUnit(value)}
                  style={({ pressed }) => [
                    styles.option,
                    selected && styles.optionSelected,
                    pressed && !unitBusy && styles.optionPressed,
                  ]}
                >
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>{label}</Text>
                    <Text style={styles.optionDetail}>{detail}</Text>
                  </View>
                  <View style={[styles.radio, selected && styles.radioSelected]}>
                    {selected && <CheckIcon color={colors.onPrimary} size={13} />}
                  </View>
                </HapticPressable>
              );
            })}
          </View>
          {unitError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {unitError}
            </Text>
          )}

          <TrainingSection />

          <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Social</Text>
          <Text style={styles.sectionDescription}>
            Discover, friends and Party Queue. Turn it off to train on your own.
          </Text>
          <View style={styles.card}>
            <SwitchRow
              label="Social workouts"
              detail={
                social === false
                  ? 'Off: no feed, invites or sharing'
                  : 'On: share workouts, follow friends, party up'
              }
              on={social === true}
              busy={socialBusy || social === undefined}
              onPress={() => (social ? setConfirmingOff(true) : void switchSocial(true))}
            />
          </View>
          {socialError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {socialError}
            </Text>
          )}

          {social !== false && (
            <>
              <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Sharing</Text>
              <Text style={styles.sectionDescription}>
                How your finished workouts get to Discover, and who sees them.
              </Text>
              <Text style={styles.subheading}>Posting</Text>
              <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel="Posting">
                {POSTING.map(({ value, label, detail }) => {
                  const selected = posting?.mode === value;
                  return (
                    <HapticPressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityLabel={`${label}: ${detail}`}
                      accessibilityState={{ selected }}
                      disabled={posting === null}
                      onPress={() => choosePostMode(value)}
                      style={({ pressed }) => [
                        styles.option,
                        selected && styles.optionSelected,
                        pressed && styles.optionPressed,
                      ]}
                    >
                      <View style={styles.optionCopy}>
                        <Text style={styles.optionTitle}>{label}</Text>
                        <Text style={styles.optionDetail}>{detail}</Text>
                      </View>
                      <View style={[styles.radio, selected && styles.radioSelected]}>
                        {selected && <CheckIcon color={colors.onPrimary} size={13} />}
                      </View>
                    </HapticPressable>
                  );
                })}
              </View>
              {posting?.mode !== 'off' && (
                <>
                  <Text style={[styles.subheading, styles.subheadingSpaced]}>
                    Who can see your posts
                  </Text>
                  <View
                    style={styles.options}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Who can see your posts"
                  >
                    {VISIBILITY.map(({ value, label, detail }) => {
                      const selected = posting?.visibility === value;
                      return (
                        <HapticPressable
                          key={value}
                          accessibilityRole="radio"
                          accessibilityLabel={`${label}: ${detail}`}
                          accessibilityState={{ selected }}
                          disabled={posting === null}
                          onPress={() => choosePostVisibility(value)}
                          style={({ pressed }) => [
                            styles.option,
                            selected && styles.optionSelected,
                            pressed && styles.optionPressed,
                          ]}
                        >
                          <View style={styles.optionCopy}>
                            <Text style={styles.optionTitle}>{label}</Text>
                            <Text style={styles.optionDetail}>{detail}</Text>
                          </View>
                          <View style={[styles.radio, selected && styles.radioSelected]}>
                            {selected && <CheckIcon color={colors.onPrimary} size={13} />}
                          </View>
                        </HapticPressable>
                      );
                    })}
                  </View>
                </>
              )}

              <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Friends</Text>
              <Text style={styles.sectionDescription}>
                Follow people to see their workouts, whether or not you post your own.
              </Text>
              <HapticPressable
                accessibilityRole="button"
                onPress={() => router.push('/friends')}
                style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
              >
                <View style={styles.optionCopy}>
                  <Text style={styles.optionTitle}>Friends</Text>
                  <Text style={styles.optionDetail}>Find people, and handle follow requests</Text>
                </View>
              </HapticPressable>
            </>
          )}

          <NotificationsSection social={social !== false} />

          {SLEEP_SUPPORTED && <HealthSection />}

          <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Getting started</Text>
          <Text style={styles.sectionDescription}>
            See the start flow again, from the logo. Your answers and program stay as they are.
          </Text>
          <HapticPressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/start', params: { preview: '1' } })}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
          >
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Replay onboarding</Text>
              <Text style={styles.optionDetail}>A preview: nothing you pick is saved</Text>
            </View>
          </HapticPressable>

          <View style={styles.legalLinks}>
            <LegalLinks color={colors.icon} />
          </View>
        </ScrollView>
      </BlurTargetView>
      <ConfirmDialog
        visible={confirmingOff}
        title="Turn off social?"
        detail="Discover and Party Queue switch off, and your shared workouts come off the feed. You keep the people you follow."
        confirmLabel="Turn Off"
        blurTarget={blurTarget}
        onCancel={() => setConfirmingOff(false)}
        onConfirm={() => {
          setConfirmingOff(false);
          void switchSocial(false);
        }}
      />
    </View>
  );
}

// Every switch from the push contract, in its order; the social ones hide with social off.
const SOCIAL_ROWS = new Set<PushType>([...SOCIAL_PUSH_TYPES, 'partyInvites']);
const ROW_DETAILS: Partial<Record<PushType, string>> = {
  coaching: 'Targets, recharge week and sleep shield',
  weeklyRecap: 'Sunday evening, if you trained. Off by default',
};
const PUSH_ROWS: { type: PushType; label: string; detail: string; social: boolean }[] = PUSH_TYPES.map(
  (type) => ({
    type,
    ...PUSH_LABELS[type],
    ...(ROW_DETAILS[type] ? { detail: ROW_DETAILS[type] } : {}),
    social: SOCIAL_ROWS.has(type),
  }),
);
const DAY_LETTERS = WEEKDAYS.map((day) => ({ day, letter: day.charAt(0) }));

/**
 * Settings → Apple Health: lets people who connected Health before sleep was part of it turn
 * on the sleep shield. HealthKit never reveals whether read access was granted, so after
 * asking this can only say where to change it.
 */
function HealthSection() {
  const styles = useThemedStyles(createStyles);
  const [asked, setAsked] = useState<boolean | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void sleepAccessAsked().then((value) => {
      if (active) setAsked(value);
    });
    return () => {
      active = false;
    };
  }, []);

  if (asked === null) return null; // Health isn't available on this device.

  const ask = async () => {
    setBusy(true);
    try {
      if (await requestSleepAccess()) setAsked(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Text style={[styles.sectionTitle, styles.sectionSpaced]}>{HEALTH_SOURCE}</Text>
      <Text style={styles.sectionDescription}>
        After two short nights, big lifts hold their weight for the day instead of climbing.
      </Text>
      {asked ? (
        <View style={styles.option}>
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>Sleep</Text>
            <Text style={styles.optionDetail}>
              {`To change access, open the Health app, tap your picture, then Apps → Upward.`}
            </Text>
          </View>
        </View>
      ) : (
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel={`Use sleep from ${HEALTH_SOURCE}`}
          disabled={busy || asked === undefined}
          onPress={() => void ask()}
          style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
        >
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>Use sleep to adjust targets</Text>
            <Text style={styles.optionDetail}>{`Read your sleep from ${HEALTH_SOURCE}`}</Text>
          </View>
          {busy && <ActivityIndicator />}
        </HapticPressable>
      )}
    </>
  );
}

const CARDIO_OPTIONS: { value: CardioPlacement; label: string; detail: string }[] = [
  { value: 'none', label: 'Off', detail: 'Just lifting' },
  { value: 'start', label: 'Before lifting', detail: 'A cardio warm-up to start every workout' },
  { value: 'end', label: 'After lifting', detail: 'A cardio finisher once the last set is done' },
];

/** Settings → Training: the cardio timer, and a plan built from the onboarding answers. */
function TrainingSection() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { profile } = useAuth();
  const saved = trainingPreferencesFrom(profile);
  // Shown straight away; the account catches up once the save lands.
  const [pending, setPending] = useState<CardioSetting | null>(null);
  const [cardioError, setCardioError] = useState<string | null>(null);
  const shown: CardioSetting = pending ?? {
    cardioPlacement: saved.cardioPlacement,
    cardioMinutes: saved.cardioMinutes,
  };

  async function chooseCardio(update: Partial<CardioSetting>) {
    const next = { ...shown, ...update };
    // Turning it on picks the usual length for where it goes, as the server does.
    if (update.cardioPlacement && update.cardioPlacement !== 'none' && shown.cardioPlacement === 'none') {
      next.cardioMinutes = cleanCardioMinutes(undefined, update.cardioPlacement);
    }
    if (next.cardioPlacement === shown.cardioPlacement && next.cardioMinutes === shown.cardioMinutes) return;
    setPending(next);
    setCardioError(null);
    try {
      // Both fields, so quick taps can't land out of order and undo each other.
      await saveCardioSetting(next);
      // The account's snapshot lands a moment after the save: keep showing the pick until then.
      setTimeout(() => setPending(null), 1200);
    } catch (error) {
      console.warn('Could not save the cardio setting', error);
      setCardioError('That didn’t save. Check your connection and try again.');
      setPending(null);
    }
  }

  const [planBusy, setPlanBusy] = useState(false);
  const [planNote, setPlanNote] = useState<string | null>(null);
  async function buildPlan() {
    if (planBusy) return;
    setPlanBusy(true);
    setPlanNote(null);
    try {
      const { routines } = await requestTrainingPlan();
      // The workout tab adds them once the account shows the new plan.
      setPlanNote(`${routines} ${routines === 1 ? 'routine' : 'routines'} on the way to Your Routines.`);
    } catch (error) {
      console.warn('Could not build a plan', error);
      setPlanNote('Your plan couldn’t be built. Check your connection and try again.');
    } finally {
      setPlanBusy(false);
    }
  }

  return (
    <>
      <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Cardio</Text>
      <Text style={styles.sectionDescription}>
        A timer at the start or end of every workout. You can skip it any time.
      </Text>
      <View style={styles.options} accessibilityRole="radiogroup">
        {CARDIO_OPTIONS.map(({ value, label, detail }) => {
          const selected = shown.cardioPlacement === value;
          return (
            <HapticPressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityHint={detail}
              accessibilityState={{ selected, disabled: pending !== null }}
              disabled={pending !== null}
              onPress={() => void chooseCardio({ cardioPlacement: value })}
              style={({ pressed }) => [
                styles.option,
                selected && styles.optionSelected,
                pressed && pending === null && styles.optionPressed,
              ]}
            >
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>{label}</Text>
                <Text style={styles.optionDetail}>{detail}</Text>
              </View>
              <View style={[styles.radio, selected && styles.radioSelected]}>
                {selected && <CheckIcon color={colors.onPrimary} size={13} />}
              </View>
            </HapticPressable>
          );
        })}
      </View>
      {shown.cardioPlacement !== 'none' && (
        <>
          <Text style={[styles.subheading, styles.cardioLengthHeading]}>Length</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {CARDIO_MINUTES.map((minutes) => {
              const selected = shown.cardioMinutes === minutes;
              return (
                <HapticPressable
                  key={minutes}
                  accessibilityRole="radio"
                  accessibilityLabel={`${minutes} minutes`}
                  accessibilityState={{ selected, disabled: pending !== null }}
                  disabled={pending !== null}
                  onPress={() => void chooseCardio({ cardioMinutes: minutes })}
                  style={({ pressed }) => [
                    styles.chip,
                    selected && styles.chipSelected,
                    pressed && pending === null && styles.optionPressed,
                  ]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]} maxFontSizeMultiplier={1.2}>
                    {`${minutes} min`}
                  </Text>
                </HapticPressable>
              );
            })}
          </View>
        </>
      )}
      {cardioError && (
        <Text accessibilityRole="alert" style={styles.error}>
          {cardioError}
        </Text>
      )}

      <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Your plan</Text>
      <Text style={styles.sectionDescription}>
        Routines built from your goal, experience, equipment, schedule and session length.
      </Text>
      <HapticPressable
        accessibilityRole="button"
        accessibilityHint="Adds a routine for each session of your plan to Your Routines"
        disabled={planBusy}
        onPress={() => void buildPlan()}
        style={({ pressed }) => [styles.option, pressed && !planBusy && styles.optionPressed]}
      >
        <View style={styles.optionCopy}>
          <Text style={styles.optionTitle}>Build my plan</Text>
          <Text style={styles.optionDetail}>Adds them next to the routines you already have</Text>
        </View>
        {planBusy ? <ActivityIndicator /> : <ChevronRightIcon color={colors.icon} />}
      </HapticPressable>
      {planNote && (
        <Text accessibilityLiveRegion="polite" style={styles.planNote}>
          {planNote}
        </Text>
      )}
    </>
  );
}

function trainingDaysLabel(days: readonly Weekday[]) {
  return days.length > 0 ? `Training days: ${days.join(', ')}` : 'No training days chosen: reminders come every day';
}

/** Settings → Notifications: the master switch, one per alert type, and the workout reminder. */
function NotificationsSection({ social }: { social: boolean }) {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark } = useTheme();
  const push = usePush();
  const { permission, prefs, reminder, active, busy } = push;
  const schedule = useTrainingSchedule();
  const [editingSchedule, setEditingSchedule] = useState(false);
  const loading = permission === undefined || prefs === undefined;
  const pushRows = PUSH_ROWS.filter((row) => social || !row.social);
  const denied = permission === 'denied';
  const reminderTime = new Date();
  reminderTime.setHours(reminder?.hour ?? 7, reminder?.minute ?? 0, 0, 0);
  const pickTime = (date?: Date) => {
    if (date) void push.setReminderTime(date.getHours(), date.getMinutes());
  };

  return (
    <>
      <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Notifications</Text>
      <Text style={styles.sectionDescription}>
        Hear from friends and Party Queue, and get reminders, records and coaching on this device.
      </Text>

      {permission === 'unavailable' ? (
        <Text style={styles.optionDetail}>Notifications aren’t available on this device.</Text>
      ) : (
        <>
          {denied && (
            <View style={[styles.option, styles.notice]} accessibilityRole="alert">
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>Notifications are off for Upward</Text>
                <Text style={styles.optionDetail}>
                  {Platform.OS === 'ios'
                    ? 'Turn on notifications in iOS Settings to hear from friends.'
                    : 'Turn on notifications in system settings to hear from friends.'}
                </Text>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel="Open notification settings"
                  onPress={push.openSystemSettings}
                  style={({ pressed }) => [styles.noticeButton, pressed && styles.optionPressed]}
                >
                  <BrandFill style={StyleSheet.absoluteFill} />
                  <Text style={styles.noticeButtonText}>Open Settings</Text>
                </HapticPressable>
              </View>
            </View>
          )}

          <View style={styles.card}>
            <SwitchRow
              label="Push notifications"
              detail={active ? 'On for this account' : denied ? 'Blocked in system settings' : 'Off'}
              on={active}
              busy={loading || busy}
              disabled={denied}
              onPress={() => void push.setEnabled(!active)}
            />
          </View>

          {active && prefs && (
            <>
              {pushRows.length > 0 && (
                <View style={[styles.card, styles.cardGap]}>
                  {pushRows.map(
                    ({ type, label, detail }, index) => (
                      <View key={type}>
                        {index > 0 && <View style={styles.divider} />}
                        <SwitchRow
                          label={label}
                          detail={detail}
                          on={prefs[type]}
                          // Saves are optimistic, so the rows stay crisp while one is in flight.
                          locked={busy}
                          onPress={() => void push.setPref(type, !prefs[type])}
                        />
                      </View>
                    ),
                  )}
                </View>
              )}

              <Text style={[styles.subheading, styles.subheadingSpaced]}>Workout reminders</Text>
              <View style={styles.card}>
                <SwitchRow
                  label="Today’s workout reminder"
                  detail={
                    schedule.trainingDays.length > 0
                      ? 'On your training days. Skipped if you already trained'
                      : 'Every day. Skipped if you already trained'
                  }
                  on={reminder?.enabled === true}
                  locked={busy}
                  disabled={!reminder}
                  onPress={() => void push.setReminderEnabled(!reminder?.enabled)}
                />
                {reminder?.enabled && (
                  <>
                    <View style={styles.divider} />
                    <View style={styles.row}>
                      <View style={styles.optionCopy}>
                        <Text style={styles.optionTitle}>Time</Text>
                        <Text style={styles.optionDetail}>When the reminder arrives</Text>
                      </View>
                      {Platform.OS === 'ios' ? (
                        <DateTimePicker
                          accessibilityLabel="Reminder time"
                          value={reminderTime}
                          mode="time"
                          display="compact"
                          minuteInterval={5}
                          accentColor={colors.primary}
                          themeVariant={isDark ? 'dark' : 'light'}
                          onValueChange={(_, date) => pickTime(date)}
                          style={styles.timePicker}
                        />
                      ) : (
                        <HapticPressable
                          accessibilityRole="button"
                          accessibilityLabel="Reminder time"
                          onPress={() =>
                            DateTimePickerAndroid.open({
                              value: reminderTime,
                              mode: 'time',
                              onValueChange: (_, date) => pickTime(date),
                            })
                          }
                          style={({ pressed }) => [
                            styles.timeButton,
                            pressed && styles.timeButtonPressed,
                          ]}
                        >
                          <Text style={styles.timeButtonText}>
                            {reminderTime.toLocaleTimeString(undefined, {
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </Text>
                        </HapticPressable>
                      )}
                    </View>
                  </>
                )}
                <View style={styles.divider} />
                <View style={styles.row}>
                  <View style={styles.optionCopy}>
                    <Text style={styles.optionTitle}>Reminders only on your training days</Text>
                    <View style={styles.dayChips} accessible accessibilityLabel={trainingDaysLabel(schedule.trainingDays)}>
                      {DAY_LETTERS.map(({ day, letter }) => {
                        const on = schedule.trainingDays.includes(day);
                        return (
                          <View key={day} style={[styles.dayChip, on && styles.dayChipOn]}>
                            <Text style={[styles.dayChipText, on && styles.dayChipTextOn]}>{letter}</Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                  <HapticPressable
                    accessibilityRole="button"
                    accessibilityLabel="Edit schedule"
                    onPress={() => setEditingSchedule(true)}
                    hitSlop={8}
                    style={({ pressed }) => pressed && styles.optionPressed}
                  >
                    <Text style={styles.editSchedule}>Edit schedule</Text>
                  </HapticPressable>
                </View>
              </View>
              <Text style={styles.reminderCaption}>
                Days come from Profile → This week → Schedule. They only time reminders and never affect
                your streak.
              </Text>
              <TrainingScheduleSheet
                visible={editingSchedule}
                schedule={schedule}
                onClose={() => setEditingSchedule(false)}
              />
            </>
          )}
        </>
      )}
      {push.error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {push.error}
        </Text>
      )}
    </>
  );
}

// The switch's geometry. The knob sits PAD in from every edge, so it slides from PAD to
// TRACK_WIDTH - KNOB - PAD and the gap is identical at both ends, top and bottom.
const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 30;
const KNOB_PAD = 2;
const KNOB = TRACK_HEIGHT - KNOB_PAD * 2;
const KNOB_TRAVEL = TRACK_WIDTH - KNOB - KNOB_PAD * 2;

/**
 * A toggle row: title and detail on the left, wrapping freely, and a fixed-size switch on the
 * right that never gets squeezed. The whole row is the switch for VoiceOver and TalkBack.
 * `busy` spins the knob while a save is in flight; `disabled` dims the switch; `locked` only
 * blocks taps, for optimistic saves that shouldn't flash the row.
 */
function SwitchRow({
  label,
  detail,
  on,
  onPress,
  busy = false,
  disabled = false,
  locked = false,
}: {
  label: string;
  detail: string;
  on: boolean;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  locked?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const blocked = busy || disabled || locked;
  return (
    <HapticPressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={detail}
      accessibilityState={{ checked: on, disabled: blocked, busy }}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.optionCopy}>
        <Text style={styles.optionTitle}>{label}</Text>
        <Text style={styles.optionDetail}>{detail}</Text>
      </View>
      <Toggle on={on} busy={busy} disabled={disabled} />
    </HapticPressable>
  );
}

/**
 * A brand switch, iOS-style: a rounded track that fills with the brand gradient, and a white
 * knob that glides across. The fill is clipped to the track, while the knob sits outside the
 * clip so its shadow is never cut off.
 */
function Toggle({ on, busy, disabled }: { on: boolean; busy: boolean; disabled: boolean }) {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const [position] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(position, {
      toValue: on ? 1 : 0,
      duration: reduced ? 0 : 220,
      easing: Easing.bezier(0.3, 0, 0.2, 1),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [on, position, reduced]);

  return (
    <View
      style={[styles.toggle, disabled && !busy && styles.toggleDisabled]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View style={[styles.toggleTrack, isDark ? styles.toggleTrackDark : styles.toggleTrackLight]}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: position }]}>
          <BrandFill style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
      <Animated.View
        style={[
          styles.toggleKnob,
          {
            transform: [
              {
                translateX: position.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, KNOB_TRAVEL],
                }),
              },
            ],
          },
        ]}
      >
        {busy && <ActivityIndicator size="small" color={colors.brandDeep} style={styles.toggleSpinner} />}
      </Animated.View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    screen: {
      flex: 1,
      paddingHorizontal: 20,
      backgroundColor: colors.background,
    },
    // A fixed box that never shrinks, whatever the text beside it does.
    toggle: {
      width: TRACK_WIDTH,
      height: TRACK_HEIGHT,
      flexShrink: 0,
      flexGrow: 0,
    },
    toggleDisabled: { opacity: 0.4 },
    // The clip for the gradient: rounded, and only as big as the track.
    toggleTrack: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      overflow: 'hidden',
      borderRadius: TRACK_HEIGHT / 2,
      borderCurve: 'circular',
    },
    // A neutral, see-through grey reads as "off" on white cards and on dark ones alike.
    toggleTrackLight: { backgroundColor: 'rgba(120, 130, 146, 0.24)' },
    toggleTrackDark: { backgroundColor: 'rgba(168, 180, 198, 0.24)' },
    toggleKnob: {
      position: 'absolute',
      top: KNOB_PAD,
      left: KNOB_PAD,
      width: KNOB,
      height: KNOB,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: KNOB / 2,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 2px 6px rgba(0, 20, 60, 0.18), 0 0 1px rgba(0, 20, 60, 0.16)',
    },
    toggleSpinner: { transform: [{ scale: 0.8 }] },
    // A group of rows sharing one card, split by hairlines.
    card: {
      overflow: 'hidden',
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    cardGap: { marginTop: 10 },
    row: {
      minHeight: 68,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    rowPressed: { backgroundColor: colors.tilePressed },
    divider: {
      height: StyleSheet.hairlineWidth,
      marginLeft: 16,
      backgroundColor: colors.surfaceBorder,
    },
    header: {
      height: 48,
      marginBottom: 26,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    backButtonPressed: { backgroundColor: colors.tilePressed },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 21,
      letterSpacing: -0.4,
      color: colors.text,
    },
    headerSpacer: { width: 42 },
    sectionSpaced: { marginTop: 34 },
    legalLinks: { marginTop: 8, paddingHorizontal: 4, alignItems: 'center' },
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 26,
      letterSpacing: -0.7,
      color: colors.text,
    },
    // A title with no description under it still needs room before its card.
    sectionTitleAlone: { marginBottom: 16 },
    sectionDescription: {
      marginTop: 6,
      marginBottom: 20,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.icon,
    },
    options: { gap: 10 },
    subheading: {
      marginBottom: 10,
      fontFamily: fonts.semiBold,
      fontSize: 13,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      color: colors.icon,
    },
    subheadingSpaced: { marginTop: 22 },
    option: {
      minHeight: 76,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    optionSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.tile,
    },
    optionPressed: { opacity: 0.75 },
    notice: { marginBottom: 10, paddingVertical: 16, alignItems: 'flex-start' },
    noticeButton: {
      marginTop: 8,
      alignSelf: 'flex-start',
      height: 40,
      paddingHorizontal: 18,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 20,
    },
    noticeButtonText: { fontFamily: fonts.semiBold, fontSize: 15, color: '#FFFFFF' },
    timePicker: { flexShrink: 0 },
    dayChips: { flexDirection: 'row', gap: 5, marginTop: 6 },
    dayChip: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.tile,
    },
    dayChipOn: { backgroundColor: colors.primary },
    dayChipText: { fontFamily: fonts.semiBold, fontSize: 11.5, color: colors.icon },
    dayChipTextOn: { color: '#FFFFFF' },
    editSchedule: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.brandAccent },
    reminderCaption: {
      fontFamily: fonts.medium,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.icon,
      marginTop: 8,
      paddingHorizontal: 4,
    },
    timeButton: {
      flexShrink: 0,
      minHeight: 36,
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: 18,
      borderCurve: 'continuous',
      backgroundColor: colors.tile,
    },
    timeButtonPressed: { backgroundColor: colors.tilePressed },
    timeButtonText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.brandAccent },
    optionCopy: { flex: 1, minWidth: 0, gap: 3 },
    optionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 16,
      color: colors.text,
    },
    optionDetail: {
      fontFamily: fonts.medium,
      fontSize: 13,
      color: colors.icon,
    },
    radio: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.iconFaint,
    },
    radioSelected: { borderWidth: 0, backgroundColor: colors.primary },
    cardioLengthHeading: { marginTop: 18 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      minWidth: 52,
      height: 38,
      paddingHorizontal: 11,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.inputRule,
      backgroundColor: colors.surface,
    },
    chipSelected: { borderColor: colors.primary, backgroundColor: colors.tile },
    chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
    chipTextSelected: { color: colors.brandAccent },
    planNote: { marginTop: 12, fontFamily: fonts.medium, fontSize: 14, color: colors.icon },
    error: {
      marginTop: 14,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
  });
}
