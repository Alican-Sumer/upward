import { BlurView } from 'expo-blur';
import { type ComponentRef, type RefObject, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from './HapticPressable';
import { CloseIcon } from './icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

type Props = {
  visible: boolean;
  title: string;
  detail?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * The view to blur behind the dialog. Android blurs only a target view; iOS blurs whatever
   * is underneath either way.
   */
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
  /** Red for something destructive (the default), brand blue for a change that isn't. */
  tone?: 'danger' | 'brand';
};

/** A confirmation centered over the blurred screen: a red (or brand) button, ✕ to cancel. */
export function ConfirmDialog({
  visible,
  title,
  detail,
  confirmLabel,
  onConfirm,
  onCancel,
  blurTarget,
  tone = 'danger',
}: Props) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [shown] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  // Mount as soon as it's asked to show; unmount only after the fade-out finishes.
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

          <HapticPressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={({ pressed }) =>
              tone === 'brand'
                ? [styles.confirm, styles.confirmBrand, pressed && styles.confirmBrandPressed]
                : [styles.confirm, pressed && styles.confirmPressed]
            }
          >
            <Text style={styles.confirmText} maxFontSizeMultiplier={1.2}>
              {confirmLabel}
            </Text>
          </HapticPressable>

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

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.scrim,
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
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
  confirm: {
    width: '100%',
    height: 60,
    marginTop: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.dangerRing,
    backgroundColor: colors.danger,
    boxShadow: `0 12px 32px ${colors.dangerShadow}`,
  },
  confirmPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.dangerPressed },
  confirmBrand: {
    borderColor: colors.primaryRim,
    backgroundColor: colors.brandDeep,
    boxShadow: colors.brandShadow,
  },
  confirmBrandPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.primaryPressed },
  confirmText: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimary },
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
