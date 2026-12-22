import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  BLOCKED_HANDLE_MESSAGE,
  checkHandleForSignup,
  handleProblem,
  HANDLE_FORMAT_MESSAGE,
  HANDLE_MAX,
  HANDLE_TAKEN_MESSAGE,
  type HandleStatus,
  parseHandle,
} from '../../backend/profile';
import { typedUsername } from '../../onboarding/answers';
import { fonts } from '../../theme';
import { CheckIcon } from '../common/icons';
import { MAX_FONT_SCALE } from './parts';

/** Where the typed username stands: still being looked up, or what the lookup said. */
export type UsernameStatus = HandleStatus | 'checking' | 'error' | 'blocked';

/**
 * The onboarding username, checked as they type (shortly after they stop), the same rules
 * Edit Profile uses. `handle` is the normalized username, or null while empty or invalid.
 * `markTaken` records a "taken" the server reported when saving, so the field shows it.
 */
export function useUsernameCheck(text: string, enabled = true) {
  const typed = typedUsername(text);
  const parsed = parseHandle(typed);
  // A username with words we don't allow is refused here, with no lookup.
  const blocked = parsed !== null && handleProblem(parsed) !== null;
  const handle = blocked ? null : parsed;
  const [checked, setChecked] = useState<{ handle: string; status: HandleStatus | 'error' } | null>(null);

  useEffect(() => {
    if (!enabled || !handle) return;
    let active = true;
    const timer = setTimeout(() => {
      checkHandleForSignup(handle)
        .then((status) => active && setChecked({ handle, status }))
        .catch(() => active && setChecked({ handle, status: 'error' }));
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enabled, handle]);

  let status: UsernameStatus | null = null;
  if (typed) status = blocked ? 'blocked' : !handle ? 'invalid' : checked?.handle === handle ? checked.status : 'checking';
  return {
    handle,
    status,
    /** Whether Next can go on. A failed lookup doesn't block: completeOnboarding checks again. */
    usable: status === 'available' || status === 'yours' || status === 'error',
    markTaken: (taken: string) => setChecked({ handle: taken, status: 'taken' }),
  };
}

/** The username field on the brand blue: an "@" prefix, a live check and a hint under it. */
export function UsernameField({
  value,
  onChangeText,
  handle,
  status,
  onSubmitEditing,
}: {
  value: string;
  onChangeText: (text: string) => void;
  handle: string | null;
  status: UsernameStatus | null;
  onSubmitEditing: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const bad = status === 'invalid' || status === 'taken' || status === 'blocked';

  let hint = 'Letters, numbers and underscores. It’s your name on Upward too.';
  if (status === 'invalid') hint = HANDLE_FORMAT_MESSAGE;
  else if (status === 'blocked') hint = BLOCKED_HANDLE_MESSAGE;
  else if (status === 'taken') hint = HANDLE_TAKEN_MESSAGE;
  else if ((status === 'available' || status === 'yours') && handle) hint = `@${handle} is available.`;
  else if (status === 'error') hint = 'Couldn’t check it right now. We’ll check again when you finish.';

  return (
    <View style={styles.block}>
      <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Username
      </Text>
      <View style={[styles.box, focused && styles.boxFocused, bad && styles.boxBad]}>
        <Text style={styles.at} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          @
        </Text>
        <TextInput
          accessibilityLabel="Username"
          value={value}
          // Spaces and a typed @ never belong in it; capitals are kept for the display name.
          onChangeText={(text) => onChangeText(typedUsername(text))}
          placeholder="username"
          placeholderTextColor="rgba(255, 255, 255, 0.5)"
          selectionColor="#FFFFFF"
          autoCapitalize="none"
          autoComplete="username-new"
          textContentType="username"
          autoCorrect={false}
          spellCheck={false}
          maxLength={HANDLE_MAX}
          returnKeyType="next"
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus
          style={styles.input}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
        {status === 'checking' ? <ActivityIndicator color="rgba(255, 255, 255, 0.8)" /> : null}
        {status === 'available' || status === 'yours' ? (
          <View style={styles.available} accessibilityElementsHidden importantForAccessibility="no">
            <CheckIcon color="#0045F5" size={12} />
          </View>
        ) : null}
      </View>
      <Text
        accessibilityRole={bad ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        style={[styles.hint, bad && styles.hintBad]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {hint}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8 },
  label: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: 'rgba(255, 255, 255, 0.78)',
  },
  box: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  boxFocused: { borderColor: '#FFFFFF', backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  boxBad: { borderColor: '#FFB3C1' },
  at: { fontFamily: fonts.semiBold, fontSize: 18, color: 'rgba(255, 255, 255, 0.7)' },
  input: { flex: 1, height: '100%', fontFamily: fonts.semiBold, fontSize: 18, color: '#FFFFFF' },
  available: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  hint: {
    paddingHorizontal: 4,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: 'rgba(255, 255, 255, 0.78)',
  },
  hintBad: { color: '#FFFFFF', fontFamily: fonts.semiBold },
});
