// Moves things out of the keyboard's way in step with it: same duration, same curve, on the
// native animation thread. KeyboardAvoidingView re-lays out the screen instead, which inside a
// modal lands late and in jumps; this only animates a transform, so it stays smooth.

import { useEffect, useRef } from 'react';
import { Animated, Easing, Keyboard, type KeyboardEvent, Platform } from 'react-native';

// Close to the curve iOS animates its keyboard with, so what moves stays glued to its top edge.
const KEYBOARD_EASING = Easing.bezier(0.38, 0.7, 0.125, 1);
const FALLBACK_MS = 250;

export type KeyboardChange = {
  /** How tall the keyboard is about to be (0 when it's going away). */
  height: number;
  /** How long the keyboard takes to get there, in ms. */
  duration: number;
};

/**
 * Calls `onChange` as the keyboard starts to show, change height (iOS sends "will show" again
 * for the predictive bar or emoji keyboard) or hide. `onChange` may change between renders.
 */
export function useKeyboardChanges(onChange: (change: KeyboardChange) => void) {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event: KeyboardEvent) =>
      latest.current({ height: event.endCoordinates.height, duration: event.duration || FALLBACK_MS }),
    );
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (event: KeyboardEvent) =>
      latest.current({ height: 0, duration: event?.duration || FALLBACK_MS }),
    );
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
}

/** Animates `value` to `toValue` the way the keyboard is moving. */
export function followKeyboard(value: Animated.Value, toValue: number, duration: number) {
  Animated.timing(value, {
    toValue,
    duration,
    easing: KEYBOARD_EASING,
    useNativeDriver: true,
  }).start();
}
