import { httpsCallable } from 'firebase/functions';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getFirebaseServices } from '../backend/firebase';
import { useAuth } from '../components/providers/AuthProvider';
import { useTheme } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

export default function SocialConsentRoute() {
  const insets = useSafeAreaInsets();
  const { profile, hasPremium, reloadProfile } = useAuth();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const settings = profile?.socialSettings ?? {};
  const [enabled, setEnabled] = useState(settings.optedIn === true);
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(settings.leaderboardOptIn === true);
  const [handle, setHandle] = useState(
    typeof settings.handle === 'string' ? settings.handle.replace(/^@/, '') : '',
  );
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(nextEnabled: boolean) {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    setSaved(false);
    try {
      const functions = getFirebaseServices().functions;
      const updateConsent = httpsCallable(functions, 'setSocialConsent');
      await updateConsent({
        enabled: nextEnabled,
        leaderboardOptIn: nextEnabled && leaderboardOptIn,
        ...(nextEnabled ? { handle: handle.trim().replace(/^@/, '') } : {}),
      });
      setEnabled(nextEnabled);
      if (!nextEnabled) setLeaderboardOptIn(false);
      await reloadProfile();
      setSaved(true);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Your privacy settings could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.screen, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
    >
      <Text style={styles.eyebrow}>PRIVACY</Text>
      <Text accessibilityRole="header" style={styles.title}>Choose what others can see</Text>
      <Text style={styles.body}>
        Social is off by default. When you opt in, only your display name and handle can appear in
        search. Your workouts remain private unless you explicitly share them with accepted followers.
      </Text>

      <View style={styles.choiceRow}>
        <View style={styles.choiceCopy}>
          <Text style={styles.choiceTitle}>Join social</Text>
          <Text style={styles.choiceDetail}>Let people search for your opted-in profile.</Text>
        </View>
        <Switch
          accessibilityLabel="Join social"
          disabled={busy || (!enabled && !hasPremium)}
          onValueChange={setEnabled}
          trackColor={{ true: colors.primary }}
          value={enabled}
        />
      </View>

      {enabled && (
        <>
          <Text style={styles.label}>Searchable handle</Text>
          <TextInput
            accessibilityLabel="Searchable handle"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={20}
            onChangeText={setHandle}
            placeholder="your_handle"
            placeholderTextColor={colors.icon}
            style={styles.input}
            value={handle}
          />
          <View style={styles.choiceRow}>
            <View style={styles.choiceCopy}>
              <Text style={styles.choiceTitle}>Show me on leaderboards</Text>
              <Text style={styles.choiceDetail}>This is separate from joining social.</Text>
            </View>
            <Switch
              accessibilityLabel="Show me on leaderboards"
              disabled={busy}
              onValueChange={setLeaderboardOptIn}
              trackColor={{ true: colors.primary }}
              value={leaderboardOptIn}
            />
          </View>
          {!hasPremium && (
            <Text style={styles.help}>An active subscription is required to join social.</Text>
          )}
        </>
      )}

      {errorMessage && <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>}
      {saved && <Text style={styles.success}>Your privacy choices have been saved.</Text>}

      <Pressable
        accessibilityRole="button"
        disabled={busy || (enabled && !hasPremium)}
        onPress={() => void save(enabled)}
        style={[styles.button, (busy || (enabled && !hasPremium)) && styles.buttonDisabled]}
      >
        {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>Save choices</Text>}
      </Pressable>
      {enabled && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void save(false)}
          style={styles.optOutButton}
        >
          <Text style={styles.optOutText}>Opt out and hide my profile</Text>
        </Pressable>
      )}
      {!hasPremium && !enabled && (
        <Text style={styles.help}>Subscribing is required to opt in. You can still change privacy choices.</Text>
      )}
    </ScrollView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scroll: { flex: 1, backgroundColor: colors.background },
    screen: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 16 },
    eyebrow: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 1.8 },
    title: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 26, letterSpacing: -0.5 },
    body: { color: colors.icon, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 },
    choiceRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.surfaceBorder },
    choiceCopy: { flex: 1, gap: 4 },
    choiceTitle: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
    choiceDetail: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17 },
    label: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 13 },
    input: { minHeight: 50, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.surface, color: colors.text, fontFamily: fonts.medium, borderWidth: 1, borderColor: colors.surfaceBorder },
    button: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: colors.primary },
    buttonDisabled: { opacity: 0.55 },
    buttonText: { color: colors.onPrimary, fontFamily: fonts.semiBold, fontSize: 14 },
    optOutButton: { alignSelf: 'center', padding: 8 },
    optOutText: { color: colors.danger, fontFamily: fonts.semiBold, fontSize: 13 },
    help: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18, textAlign: 'center' },
    error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
    success: { color: colors.success, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center' },
  });
}
