import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArrowRightIcon, ClipboardIcon, PlusIcon, SearchIcon } from './icons';
import { SkyBackground } from './SkyBackground';
import { TAB_BAR_HEIGHT, TabBar } from './TabBar';
import { colors, fonts, shadows } from './theme';

// The layout is tightly sized, so limit how far system font scaling can stretch it.
const MAX_FONT_SCALE = 1.15;

export function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const compact = width < 385;
  const tabBarBottom = Math.max(insets.bottom - 12, 12);

  return (
    <View style={styles.screen}>
      <SkyBackground topInset={insets.top} />

      <ScrollView
        alwaysBounceVertical={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insets.top + 15,
          paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 16,
        }}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Your profile"
            hitSlop={8}
            style={({ pressed }) => [styles.avatar, pressed && styles.dimmed]}
          >
            <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
              A
            </Text>
          </Pressable>
        </View>

        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1}
          style={[styles.title, compact && styles.titleCompact]}
        >
          {'Leave your\nlimits behind.'}
        </Text>

        <View style={styles.card}>
          <Text
            accessibilityRole="header"
            style={styles.sectionTitle}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            Routines
          </Text>
          <View style={styles.tiles}>
            <Tile icon={<ClipboardIcon color={colors.text} />} label="New Routine" />
            <Tile
              icon={<SearchIcon color={colors.text} size={22} strokeWidth={1.6} />}
              label="Explore Routines"
            />
          </View>

          <Pressable accessibilityRole="button" style={styles.start}>
            {({ pressed }) => (
              <LinearGradient
                colors={[colors.primaryRim, colors.primary, colors.primaryRim]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.startRim}
              >
                <View style={[styles.startFill, pressed && styles.startFillPressed]}>
                  <PlusIcon color={colors.onPrimary} />
                  <Text style={styles.startText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Start Empty Workout
                  </Text>
                </View>
              </LinearGradient>
            )}
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [styles.guide, pressed && styles.guidePressed]}
        >
          <Text style={styles.guideText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            How to get started
          </Text>
          <ArrowRightIcon color={colors.icon} />
        </Pressable>
      </ScrollView>

      <TabBar bottom={tabBarBottom} />
    </View>
  );
}

function Tile({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
    >
      {icon}
      <Text style={styles.tileText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.skyBottom },
  dimmed: { opacity: 0.55 },

  header: { flexDirection: 'row', paddingHorizontal: 21 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarText: { fontFamily: fonts.semiBold, fontSize: 12, color: '#FFFFFF' },

  title: {
    marginTop: 70,
    fontFamily: fonts.display,
    fontSize: 37,
    lineHeight: 47,
    letterSpacing: -1.6,
    textAlign: 'center',
    color: colors.text,
  },
  titleCompact: { fontSize: 33, lineHeight: 42, letterSpacing: -1.4 },

  card: {
    alignSelf: 'center',
    width: '94.6%',
    maxWidth: 480,
    marginTop: 18.5,
    padding: 8,
    borderRadius: 32,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.card,
  },
  start: { marginTop: 8 },
  startRim: { height: 52, padding: 1, borderRadius: 26 },
  startFill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 11,
    borderRadius: 25,
    backgroundColor: colors.primary,
  },
  startFillPressed: { backgroundColor: colors.primaryPressed },
  startText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.onPrimary },

  sectionTitle: {
    marginTop: 12,
    marginBottom: 12,
    marginLeft: 14,
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.text,
  },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    minHeight: 96,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 11,
    paddingHorizontal: 6,
    borderRadius: 24,
    borderCurve: 'continuous',
    backgroundColor: colors.tile,
  },
  tilePressed: { backgroundColor: colors.tilePressed },
  tileText: {
    fontFamily: fonts.medium,
    fontSize: 15,
    letterSpacing: -0.2,
    textAlign: 'center',
    color: colors.text,
  },

  guide: {
    alignSelf: 'center',
    height: 40,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  guidePressed: { backgroundColor: colors.tile },
  guideText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: -0.2,
    color: colors.text,
  },
});
