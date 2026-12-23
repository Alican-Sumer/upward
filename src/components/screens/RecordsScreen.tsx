import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HapticPressable } from '../common/HapticPressable';
import { ChevronLeftIcon } from '../common/icons';
import { useBrandRefresh } from '../common/PullRefresh';
import { HERO_RADIUS, HeroBackdrop, useHeroBanner } from '../profile/ProfileBanner';
import { PrGrid } from '../profile/PrPanel';
import { usePersonalRecords } from '../providers/usePersonalRecords';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

type Sort = 'heaviest' | 'newest';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'heaviest', label: 'Heaviest' },
  { value: 'newest', label: 'Newest' },
];

/** Profile → Personal records → View all: every lift's best set, under the Profile hero. */
export function RecordsScreen() {
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const records = usePersonalRecords();
  const [sort, setSort] = useState<Sort>('heaviest');
  // Same pull as Profile and Badges: the hero picture stretches down behind a white spinner.
  const { refreshControl } = useBrandRefresh();
  const hero = useHeroBanner(insets.top + 200);

  // Records arrive heaviest first; "Newest" shows the most recently set ones first.
  const shown =
    records && sort === 'newest' ? [...records].sort((a, b) => b.at - a.at) : records ?? [];
  const count = records?.length ?? 0;

  return (
    <View style={styles.screen}>
      <HeroBackdrop scrollY={hero.scrollY} height={hero.height} />
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        scrollEventThrottle={16}
        onScroll={hero.onScroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 36 }]}
      >
        <View style={[styles.header, { paddingTop: insets.top + 8 }]} onLayout={hero.onLayout}>
          <View style={styles.topBar}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={6}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
              style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
            >
              <ChevronLeftIcon color={colors.onPrimary} size={22} />
            </HapticPressable>
            <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.1}>
              Personal records
            </Text>
            <View style={styles.backSpacer} />
          </View>

          <View style={styles.hero} accessible accessibilityLabel={`${count} personal ${count === 1 ? 'record' : 'records'}`}>
            <Text style={styles.heroValue} maxFontSizeMultiplier={1}>
              {count}
            </Text>
            <Text style={styles.heroTotal} maxFontSizeMultiplier={1.1}>
              {count === 1 ? 'lift with a record' : 'lifts with a record'}
            </Text>
          </View>

          {count > 1 && (
            <View style={styles.sorts} accessibilityRole="radiogroup">
              {SORTS.map((option) => {
                const selected = option.value === sort;
                return (
                  <HapticPressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => setSort(option.value)}
                    style={({ pressed }) => [styles.sort, selected && styles.sortOn, pressed && styles.backPressed]}
                  >
                    <Text style={[styles.sortText, selected && styles.sortTextOn]} maxFontSizeMultiplier={1.1}>
                      {option.label}
                    </Text>
                  </HapticPressable>
                );
              })}
            </View>
          )}
        </View>

        <View style={styles.body}>
          {records === null ? (
            <ActivityIndicator style={styles.loading} />
          ) : count === 0 ? (
            <Text style={styles.empty} maxFontSizeMultiplier={1.15}>
              Log a weighted set and your best lifts show up here.
            </Text>
          ) : (
            <PrGrid records={shown} />
          )}
        </View>
      </Animated.ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1 },
    // Transparent, shaped like the Profile hero: the picture comes from HeroBackdrop behind.
    header: {
      paddingHorizontal: 18,
      paddingBottom: 22,
      borderBottomLeftRadius: HERO_RADIUS,
      borderBottomRightRadius: HERO_RADIUS,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    topBar: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
    },
    back: {
      width: 40,
      height: 40,
      alignItems: 'flex-start',
      justifyContent: 'center',
      // A bare chevron, lined up with the content edge; the tap area stays 40pt.
      marginLeft: -4,
    },
    backPressed: { opacity: 0.5 },
    backSpacer: { width: 40 },
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 17,
      letterSpacing: -0.3,
      color: colors.onPrimary,
    },
    hero: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      marginTop: 22,
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 10,
    },
    heroValue: {
      // The black italic leans past its own box; padding keeps the digits whole.
      paddingHorizontal: 6,
      marginLeft: -6,
      fontFamily: fonts.display,
      fontSize: 64,
      lineHeight: 72,
      letterSpacing: -2,
      color: colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    heroTotal: { fontFamily: fonts.semiBold, fontSize: 17, color: colors.onPrimaryMuted },
    sorts: {
      width: '100%',
      maxWidth: 520,
      alignSelf: 'center',
      marginTop: 16,
      flexDirection: 'row',
      gap: 8,
    },
    sort: {
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.24)',
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    sortOn: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
    sortText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onPrimary },
    sortTextOn: { color: '#0045F5' },
    body: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 20 },
    loading: { marginTop: 48 },
    empty: {
      marginTop: 24,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 15,
      color: colors.iconFaint,
    },
  });
}
