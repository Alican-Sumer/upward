import { BlurTargetView } from 'expo-blur';
import { Link, router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CheckIcon, ChevronLeftIcon } from '../components/common/icons';
import { HapticPressable } from '../components/common/HapticPressable';
import { useTheme, useThemedStyles } from '../components/providers/ThemeProvider';
import {
  loadShareSetting,
  saveShareSetting,
  setSocialEnabled,
  type ShareSetting,
} from '../backend/social';
import { useSocialEnabled } from '../backend/useSocial';
import { BrandFill } from '../components/common/BrandFill';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useAuth } from '../components/providers/AuthProvider';
import { fonts, shadows, type ThemeColors, type ThemePreference } from '../theme';

const OPTIONS: { value: ThemePreference; label: string; detail: string }[] = [
  { value: 'system', label: 'System', detail: 'Match your device appearance' },
  { value: 'light', label: 'Light', detail: 'Always use the light appearance' },
  { value: 'dark', label: 'Dark', detail: 'Always use the dark appearance' },
];

const SHARING: { value: ShareSetting; label: string; detail: string }[] = [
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
  { value: 'off', label: 'Off', detail: 'Finished workouts stay private' },
];

export default function SettingsRoute() {
  const insets = useSafeAreaInsets();
  const { colors, preference, setPreference } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sharing, setSharing] = useState<ShareSetting | null>(null);

  useEffect(() => {
    let active = true;
    loadShareSetting()
      .then((setting) => {
        if (active) setSharing(setting);
      })
      .catch(() => {
        if (active) setSharing('followers');
      });
    return () => {
      active = false;
    };
  }, []);

  const { user } = useAuth();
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

  function chooseSharing(next: ShareSetting) {
    setSharing(next);
    saveShareSetting(next).catch((error) => console.warn('Could not save sharing setting', error));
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

          <Link href="/account" style={styles.sectionTitle}>
            Account and subscription
          </Link>

          <Text style={styles.sectionTitle}>Appearance</Text>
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

          <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Social</Text>
          <Text style={styles.sectionDescription}>
            Discover, friends and Party Queue. Turn it off to train on your own.
          </Text>
          <HapticPressable
            accessibilityRole="switch"
            accessibilityLabel="Social workouts"
            accessibilityState={{
              checked: social === true,
              disabled: social === undefined || socialBusy,
            }}
            disabled={social === undefined || socialBusy}
            onPress={() => (social ? setConfirmingOff(true) : void switchSocial(true))}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
          >
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>Social workouts</Text>
              <Text style={styles.optionDetail}>
                {social === false
                  ? 'Off: no feed, invites or sharing'
                  : 'On: share workouts, follow friends, party up'}
              </Text>
            </View>
            {socialBusy || social === undefined ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <Toggle on={social} />
            )}
          </HapticPressable>
          {socialError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {socialError}
            </Text>
          )}

          {social !== false && (
            <>
              <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Sharing</Text>
              <Text style={styles.sectionDescription}>
                Who sees your finished workouts on Discover.
              </Text>
              <View style={styles.options} accessibilityRole="radiogroup">
                {SHARING.map(({ value, label, detail }) => {
                  const selected = sharing === value;
                  return (
                    <HapticPressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityLabel={`${label}: ${detail}`}
                      accessibilityState={{ selected }}
                      disabled={sharing === null}
                      onPress={() => chooseSharing(value)}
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
              <HapticPressable
                accessibilityRole="button"
                onPress={() => router.push('/friends')}
                style={({ pressed }) => [
                  styles.option,
                  styles.optionGap,
                  pressed && styles.optionPressed,
                ]}
              >
                <View style={styles.optionCopy}>
                  <Text style={styles.optionTitle}>Friends</Text>
                  <Text style={styles.optionDetail}>Find people, and handle follow requests</Text>
                </View>
              </HapticPressable>
            </>
          )}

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

/** A brand switch: a gradient track with a white knob that slides across. */
function Toggle({ on }: { on: boolean }) {
  const styles = useThemedStyles(createStyles);
  const [position] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    Animated.timing(position, {
      toValue: on ? 1 : 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [on, position]);
  return (
    <View style={styles.toggle}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: position }]}>
        <BrandFill style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View
        style={[
          styles.toggleKnob,
          {
            transform: [
              {
                translateX: position.interpolate({
                  inputRange: [0, 1],
                  outputRange: [3, 23],
                }),
              },
            ],
          },
        ]}
      />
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
    toggle: {
      width: 50,
      height: 30,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 15,
      backgroundColor: colors.tile,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    toggleKnob: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#FFFFFF',
      boxShadow: '0 1px 4px rgba(0, 0, 0, 0.2)',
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
    sectionTitle: {
      fontFamily: fonts.semiBold,
      fontSize: 26,
      letterSpacing: -0.7,
      color: colors.text,
    },
    sectionDescription: {
      marginTop: 6,
      marginBottom: 20,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.icon,
    },
    options: { gap: 10 },
    option: {
      minHeight: 76,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    optionSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.tile,
    },
    optionPressed: { opacity: 0.75 },
    optionGap: { marginTop: 10 },
    optionCopy: { flex: 1, gap: 4 },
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
    error: {
      marginTop: 14,
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
  });
}
