import * as Haptics from 'expo-haptics';
import { type ComponentProps, type ComponentRef, forwardRef } from 'react';
import { type GestureResponderEvent, Platform, Pressable } from 'react-native';

/** The crisp, light tap every button in the app gives the moment it's touched. */
export function buttonHaptic() {
  if (Platform.OS === 'ios') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } else if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key).catch(() => {});
  }
}

/** Use this instead of Pressable for every button, so they all feel the same. */
export const HapticPressable = forwardRef<
  ComponentRef<typeof Pressable>,
  ComponentProps<typeof Pressable>
>(function HapticPressable({ onPressIn, disabled, ...props }, ref) {
  return (
    <Pressable
      ref={ref}
      disabled={disabled}
      onPressIn={(event: GestureResponderEvent) => {
        if (!disabled) buttonHaptic();
        onPressIn?.(event);
      }}
      {...props}
    />
  );
});
