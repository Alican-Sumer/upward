import { LinearGradient } from 'expo-linear-gradient';
import { Fragment } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { ProfileIcon } from '../common/icons';
import { OverscrollBackdrop, useBrandRefresh } from '../common/PullRefresh';
import {
  COMPETITORS,
  CURRENT_LEAGUE,
  type Competitor,
  DAYS_LEFT,
  DEMOTION_SLOTS,
  HOURS_LEFT,
  LEAGUES,
  PROMOTION_SLOTS,
} from '../../leaderboardData';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

// Matches HomeScreen: the layout is tightly sized, so cap system font scaling.
const MAX_FONT_SCALE = 1.15;

const AVATAR_TINTS = ['#E4ECFF', '#DDF1FD', '#E8EDF6'];
const AVATAR_TINTS_DARK = ['#263A53', '#253F45', '#34344F'];

// Pointy-top hexagon in a 100×100 box.
const HEX = 'M50 3L91 26.5V73.5L50 97L9 73.5V26.5Z';
const HEX_INNER = 'M50 19L77 34.5V65.5L50 81L23 65.5V34.5Z';
const STAR = 'M50 33L54.5 45.5L67 50L54.5 54.5L50 67L45.5 54.5L33 50L45.5 45.5Z';

function formatPoints(points: number) {
  return String(points).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2);
}

export function LeaderboardScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const tabBarBottom = tabBarBottomOffset(insets.bottom);

  const league = LEAGUES[CURRENT_LEAGUE];
  const nextLeague = LEAGUES[CURRENT_LEAGUE + 1];
  const youIndex = COMPETITORS.findIndex((c) => c.isYou);
  const you = COMPETITORS[youIndex];
  const promotionCutoff = COMPETITORS[PROMOTION_SLOTS - 1].points;
  const toPromotion = Math.max(0, promotionCutoff - you.points + 1);
  const demotionStart = COMPETITORS.length - DEMOTION_SLOTS;
  const { refreshControl, contentStyle } = useBrandRefresh();

  return (
    <View style={styles.screen}>
      <OverscrollBackdrop />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          contentStyle,
          { flexGrow: 1, paddingBottom: tabBarBottom + TAB_BAR_HEIGHT + 24 },
        ]}
        refreshControl={refreshControl}
      >
        {/* League header */}
        <View style={styles.sheet}>
          <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
          <View style={[styles.sheetContent, { paddingTop: insets.top + 14 }]}>
            <View style={styles.topRow}>
              <Text accessibilityRole="header" style={styles.screenTitle} maxFontSizeMultiplier={1}>
                Rankings
              </Text>
              <View style={styles.timer}>
                <Text style={styles.timerText} maxFontSizeMultiplier={1}>
                  Ends in {DAYS_LEFT}d {HOURS_LEFT}h
                </Text>
              </View>
            </View>

            <View style={styles.emblem} accessibilityElementsHidden importantForAccessibility="no">
              <Svg width={96} height={96} viewBox="0 0 100 100">
                <Path
                  d={HEX}
                  fill="rgba(255, 255, 255, 0.14)"
                  stroke="rgba(255, 255, 255, 0.85)"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                />
                <Path d={HEX_INNER} fill={colors.onPrimary} />
                <Path d={STAR} fill={colors.brandDeep} />
              </Svg>
            </View>

            <Text style={styles.leagueName} maxFontSizeMultiplier={1}>
              {league.name} League
            </Text>
            <Text style={styles.leagueHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {nextLeague
                ? `Top ${PROMOTION_SLOTS} advance to ${nextLeague.name} League`
                : `Top of the ladder: hold your place`}
            </Text>

            <View
              style={styles.tiers}
              accessible
              accessibilityLabel={`League ${CURRENT_LEAGUE + 1} of ${LEAGUES.length}`}
            >
              {LEAGUES.map(({ name }, index) => {
                const current = index === CURRENT_LEAGUE;
                const passed = index < CURRENT_LEAGUE;
                return (
                  <Fragment key={name}>
                    {index > 0 && (
                      <View style={[styles.tierLine, index <= CURRENT_LEAGUE && styles.tierLineOn]} />
                    )}
                    <Svg
                      width={current ? 22 : 14}
                      height={current ? 22 : 14}
                      viewBox="0 0 100 100"
                    >
                      <Path
                        d={HEX}
                        fill={current || passed ? colors.onPrimary : 'transparent'}
                        stroke={current || passed ? colors.onPrimary : 'rgba(255, 255, 255, 0.45)'}
                        strokeWidth={10}
                        strokeLinejoin="round"
                      />
                    </Svg>
                  </Fragment>
                );
              })}
            </View>

            <View style={styles.stats}>
              <Stat label="Your rank" value={`#${youIndex + 1}`} />
              <View style={styles.statDivider} />
              <Stat label="Points" value={formatPoints(you.points)} />
              <View style={styles.statDivider} />
              <Stat
                label={toPromotion > 0 ? 'To promotion' : 'Promotion'}
                value={toPromotion > 0 ? `${formatPoints(toPromotion)} pts` : 'Secured'}
              />
            </View>
          </View>
        </View>

        {/* Rankings list */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text
              accessibilityRole="header"
              style={styles.sectionTitle}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              This week
            </Text>
            <Text style={styles.sectionMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COMPETITORS.length} athletes
            </Text>
          </View>

          {COMPETITORS.map((competitor, index) => (
            <Fragment key={competitor.id}>
              {index === PROMOTION_SLOTS && <ZoneDivider label="Promotion zone" direction="up" />}
              {index === demotionStart && <ZoneDivider label="Demotion zone" direction="down" />}
              <RankRow competitor={competitor} rank={index + 1} />
            </Fragment>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue} maxFontSizeMultiplier={1}>
        {value}
      </Text>
      <Text style={styles.statLabel} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </View>
  );
}

function ZoneDivider({ label, direction }: { label: string; direction: 'up' | 'down' }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const color = direction === 'up' ? colors.brandGradient[1] : colors.iconFaint;
  return (
    <View style={styles.zone} accessibilityRole="text" accessibilityLabel={label}>
      <View style={[styles.zoneLine, { backgroundColor: color }]} />
      <View style={styles.zoneLabel}>
        <Arrow direction={direction} color={color} />
        <Text style={[styles.zoneText, { color }]} maxFontSizeMultiplier={1}>
          {label.toUpperCase()}
        </Text>
      </View>
      <View style={[styles.zoneLine, { backgroundColor: color }]} />
    </View>
  );
}

function Arrow({ direction, color }: { direction: 'up' | 'down'; color: string }) {
  return (
    <Svg width={8} height={6} viewBox="0 0 8 6">
      <Path d={direction === 'up' ? 'M4 0.5L7.5 5.5H0.5Z' : 'M4 5.5L0.5 0.5H7.5Z'} fill={color} />
    </Svg>
  );
}

function Movement({ value }: { value: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  if (value === 0) {
    return <View style={styles.movementFlat} />;
  }
  const up = value > 0;
  const color = up ? colors.brandGradient[1] : colors.iconFaint;
  return (
    <View style={styles.movement}>
      <Arrow direction={up ? 'up' : 'down'} color={color} />
      <Text style={[styles.movementText, { color }]} maxFontSizeMultiplier={1}>
        {Math.abs(value)}
      </Text>
    </View>
  );
}

function RankRow({ competitor, rank }: { competitor: Competitor; rank: number }) {
  const { colors, isDark } = useTheme();
  const styles = useStyles();
  const { name, points, movement, isYou } = competitor;
  const podium = rank <= 3;
  const movementLabel =
    movement === 0 ? 'no change' : `${movement > 0 ? 'up' : 'down'} ${Math.abs(movement)}`;

  return (
    <View
      style={[styles.row, isYou && styles.rowYou]}
      accessible
      accessibilityLabel={`Rank ${rank}, ${name}, ${points} points, ${movementLabel}`}
    >
      <View style={styles.rankCell}>
        {podium ? (
          <LinearGradient colors={colors.brandGradient} style={styles.podiumBadge}>
            <Text style={styles.podiumText} maxFontSizeMultiplier={1}>
              {rank}
            </Text>
          </LinearGradient>
        ) : (
          <Text style={[styles.rank, isYou && styles.rankYou]} maxFontSizeMultiplier={1}>
            {rank}
          </Text>
        )}
      </View>

      {isYou ? (
        <LinearGradient colors={colors.brandGradient} style={styles.avatar}>
          <ProfileIcon color={colors.onPrimary} size={18} />
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.avatar,
            {
              backgroundColor: (isDark ? AVATAR_TINTS_DARK : AVATAR_TINTS)[
                rank % AVATAR_TINTS.length
              ],
            },
          ]}
        >
          <Text style={styles.avatarText} maxFontSizeMultiplier={1}>
            {initials(name)}
          </Text>
        </View>
      )}

      <Text
        style={[styles.name, isYou && styles.nameYou]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {name}
      </Text>

      <Movement value={movement} />

      <View style={styles.pointsCell}>
        <Text style={[styles.points, isYou && styles.pointsYou]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {formatPoints(points)}
        </Text>
        <Text style={styles.pointsUnit} maxFontSizeMultiplier={1}>
          pts
        </Text>
      </View>
    </View>
  );
}

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },

  sheet: {
    overflow: 'hidden',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    borderCurve: 'continuous',
    boxShadow: colors.brandShadow,
  },
  sheetContent: { paddingHorizontal: 20, paddingBottom: 18, alignItems: 'center' },

  topRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  screenTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 20,
    letterSpacing: -0.3,
    color: colors.onPrimary,
  },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  timerText: { fontFamily: fonts.medium, fontSize: 13, color: colors.onPrimary },

  emblem: { marginTop: 14 },
  leagueName: {
    marginTop: 10,
    paddingHorizontal: 6,
    fontFamily: fonts.display,
    fontSize: 32,
    letterSpacing: -1.2,
    color: colors.onPrimary,
  },
  leagueHint: {
    marginTop: 4,
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.onPrimaryMuted,
    textAlign: 'center',
  },

  tiers: { marginTop: 16, flexDirection: 'row', alignItems: 'center' },
  tierLine: {
    width: 22,
    height: 2,
    marginHorizontal: 4,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  tierLineOn: { backgroundColor: colors.onPrimary },

  stats: {
    alignSelf: 'stretch',
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontFamily: fonts.semiBold, fontSize: 18, letterSpacing: -0.3, color: colors.onPrimary },
  statLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.onPrimaryMuted },
  statDivider: { width: 1, height: 28, backgroundColor: 'rgba(255, 255, 255, 0.24)' },

  card: {
    alignSelf: 'center',
    width: '94.6%',
    maxWidth: 480,
    marginTop: 18,
    padding: 8,
    borderRadius: 32,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: colors.cardShadow,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 8,
    marginHorizontal: 14,
  },
  sectionTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    letterSpacing: -0.3,
    color: colors.text,
  },
  sectionMeta: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },

  row: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    borderRadius: 20,
    borderCurve: 'continuous',
  },
  rowYou: {
    backgroundColor: colors.tile,
    borderWidth: 1,
    borderColor: colors.brandBorder,
  },
  rankCell: { width: 26, alignItems: 'center' },
  rank: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.icon },
  rankYou: { color: colors.brandAccent },
  podiumBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.onPrimary },

  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.brandAccent },

  name: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 15,
    letterSpacing: -0.2,
    color: colors.text,
  },
  nameYou: { fontFamily: fonts.semiBold, color: colors.brandAccent },

  movement: { width: 24, flexDirection: 'row', alignItems: 'center', gap: 3 },
  movementText: { fontFamily: fonts.semiBold, fontSize: 11 },
  movementFlat: { width: 24 },

  pointsCell: { minWidth: 72, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 3 },
  points: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  pointsYou: { color: colors.brandAccent },
  pointsUnit: { fontFamily: fonts.medium, fontSize: 12, color: colors.iconFaint },

  zone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 6,
    paddingHorizontal: 10,
  },
  zoneLine: { flex: 1, height: 1, opacity: 0.35 },
  zoneLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  zoneText: { fontFamily: fonts.semiBold, fontSize: 11, letterSpacing: 0.8 },
  });
}
