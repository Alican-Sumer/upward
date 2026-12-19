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

/** A firm thump for something being removed, like a deleted routine popping away. */
export function deleteHaptic() {
  if (Platform.OS === 'ios') {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  } else if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject).catch(() => {});
  }
}

/** The celebratory double tap, for finishing every set in a workout. */
export function successHaptic() {
  if (Platform.OS === 'ios') {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } else if (Platform.OS === 'android') {
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => {});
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
