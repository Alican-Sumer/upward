import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, type ReactNode, type RefObject, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { HapticPressable } from './HapticPressable';
import { BoltIcon, ChevronRightIcon, ClipboardIcon, CloseIcon, PlusIcon } from './icons';
import { colors, fonts, shadows } from './theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
};

/** The choices shown after tapping Start Workout, centered over a blurred screen. */
export function StartWorkoutMenu({ visible, onClose, blurTarget }: Props) {
  const [progress] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(visible);
  // Mount as soon as it's asked to show; unmount only after the fade-out finishes.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 260 : 200,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, progress]);

  if (!mounted) return null;

  const panel = {
    opacity: progress,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
    ],
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
          <BlurView
            blurTarget={blurTarget}
            blurMethod="dimezisBlurView"
            intensity={32}
            tint="light"
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.scrim} />
        </Pressable>
      </Animated.View>

      <View style={styles.center} pointerEvents="box-none">
        <Animated.View style={[styles.options, panel]}>
          <Option
            icon={<ClipboardIcon color={colors.onPrimary} />}
            title="Choose a Routine"
            description="Pick from your list of existing workout plans."
            onPress={onClose}
          />
          <Option
            icon={<PlusIcon color={colors.onPrimary} />}
            title="Create a Routine"
            onPress={onClose}
          />
          <Option
            icon={<BoltIcon color={colors.onPrimary} />}
            title="Start Empty Workout"
            onPress={onClose}
          />

          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
          >
            <CloseIcon color={colors.text} />
          </HapticPressable>
        </Animated.View>
      </View>
    </View>
  );
}

type OptionProps = { icon: ReactNode; title: string; description?: string; onPress: () => void };

function Option({ icon, title, description, onPress }: OptionProps) {
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityHint={description}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
    >
      <LinearGradient colors={colors.brandGradient} style={styles.badge}>
        {icon}
      </LinearGradient>
      <View style={styles.optionText}>
        <Text style={styles.optionTitle} maxFontSizeMultiplier={1.2}>
          {title}
        </Text>
        {description && (
          <Text style={styles.optionDescription} maxFontSizeMultiplier={1.2}>
            {description}
          </Text>
        )}
      </View>
      <ChevronRightIcon color={colors.iconFaint} />
    </HapticPressable>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(8, 28, 72, 0.16)',
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  options: { width: '100%', maxWidth: 440, gap: 10, alignItems: 'center' },
  option: {
    width: '100%',
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 18,
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.card,
  },
  optionPressed: { transform: [{ scale: 0.98 }], backgroundColor: colors.tile },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 12px rgba(0, 69, 245, 0.3)',
  },
  optionText: { flex: 1, gap: 3 },
  optionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.text,
  },
  optionDescription: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.icon,
  },
  close: {
    width: 48,
    height: 48,
    marginTop: 8,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  closePressed: { transform: [{ scale: 0.94 }] },
});
