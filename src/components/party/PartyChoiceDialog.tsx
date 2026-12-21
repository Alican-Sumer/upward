import { BlurView } from 'expo-blur';
import { type ComponentRef, type RefObject, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CloseIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

export type PartyChoice = {
  label: string;
  onPress: () => void;
  /** Red, like ConfirmDialog's button; otherwise white. */
  destructive?: boolean;
};

/**
 * Like ConfirmDialog, but with a few ways to go: e.g. the leader leaving the lobby can hand
 * the party to someone or end it for everyone. ✕ (or tapping outside) cancels.
 */
export function PartyChoiceDialog({
  visible,
  title,
  detail,
  choices,
  onCancel,
  blurTarget,
}: {
  visible: boolean;
  title: string;
  detail?: string;
  choices: PartyChoice[];
  onCancel: () => void;
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [shown] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    Animated.timing(shown, {
      toValue: visible ? 1 : 0,
      duration: visible ? 220 : 170,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, shown]);

  if (!mounted) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: shown }]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <Pressable accessibilityLabel="Cancel" style={StyleSheet.absoluteFill} onPress={onCancel}>
        <BlurView
          blurTarget={blurTarget}
          blurMethod={blurTarget ? 'dimezisBlurView' : undefined}
          intensity={36}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.scrim} />
      </Pressable>

      <View style={styles.center} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.panel,
            {
              transform: [
                { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
                { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
              ],
            },
          ]}
        >
          <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.2}>
            {title}
          </Text>
          {detail ? (
            <Text style={styles.detail} maxFontSizeMultiplier={1.2}>
              {detail}
            </Text>
          ) : null}

          {choices.map((choice, index) => (
            <HapticPressable
              key={choice.label}
              accessibilityRole="button"
              onPress={choice.onPress}
              style={({ pressed }) => [
                choice.destructive ? styles.danger : styles.plain,
                index === 0 ? styles.first : styles.next,
                pressed && (choice.destructive ? styles.dangerPressed : styles.plainPressed),
              ]}
            >
              <Text
                style={choice.destructive ? styles.dangerText : styles.plainText}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                {choice.label}
              </Text>
            </HapticPressable>
          ))}

          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            hitSlop={8}
            onPress={onCancel}
            style={({ pressed }) => [styles.cancel, pressed && styles.cancelPressed]}
          >
            <CloseIcon color={colors.text} />
          </HapticPressable>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

function createStyles(colors: ThemeColors) {
  const button = {
    width: '100%' as const,
    height: 58,
    paddingHorizontal: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderRadius: 29,
    borderCurve: 'continuous' as const,
  };
  return StyleSheet.create({
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
    center: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    panel: { width: '100%', maxWidth: 440, alignItems: 'center' },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 24,
      letterSpacing: -0.6,
      textAlign: 'center',
      color: colors.onPrimary,
    },
    detail: {
      marginTop: 6,
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 21,
      textAlign: 'center',
      color: 'rgba(255, 255, 255, 0.88)',
    },
    first: { marginTop: 22 },
    next: { marginTop: 10 },
    plain: { ...button, backgroundColor: colors.surface, boxShadow: colors.floatingShadow },
    plainPressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
    plainText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.text },
    danger: {
      ...button,
      borderWidth: 2,
      borderColor: colors.dangerRing,
      backgroundColor: colors.danger,
      boxShadow: `0 12px 32px ${colors.dangerShadow}`,
    },
    dangerPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.dangerPressed },
    dangerText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
    cancel: {
      width: 48,
      height: 48,
      marginTop: 18,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    cancelPressed: { transform: [{ scale: 0.94 }] },
  });
}
