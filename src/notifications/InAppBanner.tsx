// Upward's in-app banner: while the app is open it replaces the iOS banner. A white card that
// drops in under the status bar with the sender's profile photo (their initial until it loads,
// or when they have none; the Upward U tile when it isn't from a person), the title and body,
// and one action. It slides away after 4 seconds, on an upward swipe, or once tapped.

import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMemberPhoto } from '../backend/profile';
import { HapticPressable } from '../components/common/HapticPressable';
import { fonts } from '../theme';
import { useReducedMotion } from '../useReducedMotion';
import type { Banner } from './foreground';

const U_ICON = require('../../assets/brand/upward-u-white.png');
const BRAND = ['#0045F5', '#007BF5', '#12B5F5'] as const;
export const BANNER_VISIBLE_MS = 4000;
const HIDDEN_Y = -180;

export function InAppBanner({
  banner,
  onPress,
  onAction,
  onDismiss,
}: {
  banner: Banner;
  onPress: () => void;
  onAction: () => void;
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(HIDDEN_Y));
  // Set once it starts sliding away, so a swipe and the timer don't both animate it out.
  const [leaving, setLeaving] = useState(false);

  const leave = useCallback(
    (then?: () => void) => {
      if (leaving) return;
      setLeaving(true);
      Animated.timing(y, {
        toValue: HIDDEN_Y,
        duration: reduced ? 0 : 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        then?.();
        onDismiss();
      });
    },
    [leaving, onDismiss, reduced, y],
  );

  useEffect(() => {
    if (Platform.OS === 'ios') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    else if (Platform.OS === 'android') Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key).catch(() => {});
    Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 18, stiffness: 180, mass: 0.9 }).start();
  }, [y]);

  useEffect(() => {
    const timer = setTimeout(() => leave(), BANNER_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [leave]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 6,
        onPanResponderMove: (_, gesture) => y.setValue(Math.min(0, gesture.dy)),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy < -24 || gesture.vy < -0.4) leave();
          else Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [leave, y],
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.wrap, { top: insets.top + 6, transform: [{ translateY: y }] }]}
      {...pan.panHandlers}
    >
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={`${banner.title}. ${banner.body}`}
        accessibilityHint="Opens it"
        // iOS hides the nested action button inside this accessible card, so VoiceOver gets the
        // action as a custom action instead.
        accessibilityActions={banner.action ? [{ name: 'bannerAction', label: banner.action.label }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'bannerAction') leave(onAction);
        }}
        onPress={() => leave(onPress)}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        {banner.avatar ? (
          <SenderAvatar avatar={banner.avatar} />
        ) : (
          <LinearGradient colors={BRAND} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={styles.tile}>
            <Image source={U_ICON} style={styles.tileIcon} contentFit="contain" />
          </LinearGradient>
        )}
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>
            {banner.title}
          </Text>
          {!!banner.body && (
            <Text style={styles.body} numberOfLines={2}>
              {banner.body}
            </Text>
          )}
        </View>
        {banner.action && (
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel={banner.action.label}
            onPress={() => leave(onAction)}
            hitSlop={8}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
          >
            <Text style={styles.actionText}>{banner.action.label}</Text>
          </HapticPressable>
        )}
      </HapticPressable>
    </Animated.View>
  );
}

/** The sender's photo from their profile (shared member cache), over their initial. */
function SenderAvatar({ avatar }: { avatar: NonNullable<Banner['avatar']> }) {
  const photo = useMemberPhoto(avatar.uid);
  return (
    <View style={[styles.avatar, { backgroundColor: avatar.color }]}>
      <Text style={styles.initial}>{avatar.initial}</Text>
      {photo ? (
        <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} accessible={false} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 1000, elevation: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 12,
    boxShadow: '0 14px 36px rgba(0, 40, 140, 0.22)',
  },
  cardPressed: { opacity: 0.94 },
  avatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#FFFFFF', fontFamily: fonts.semiBold, fontSize: 15 },
  tile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileIcon: { width: 26, height: 26 },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: '#0B1530', fontFamily: fonts.semiBold, fontSize: 14.5 },
  body: { color: '#4A5573', fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 18 },
  action: { backgroundColor: '#0045F5', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  actionPressed: { opacity: 0.85 },
  actionText: { color: '#FFFFFF', fontFamily: fonts.semiBold, fontSize: 13.5 },
});
