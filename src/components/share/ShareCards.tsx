import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, forwardRef } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { brandGradient, fonts } from '../../theme';

const LOGO_WHITE = require('../../../assets/brand/upward-wordmark-white.png');
const LOGO_BLUE = require('../../../assets/brand/upward-wordmark.png');
// The wordmark's width over its height.
const LOGO_RATIO = 1129 / 303;

/** Story-sized: 9 wide by 16 tall. */
export const CARD_ASPECT = 16 / 9;

const INK = '#15181D';
const INK_MUTED = '#7C838E';
const BLUE = '#0045F5';

export type ShareDesign = 'stats' | 'ticket';

/** What a card's ref points at: the view that gets captured as the image. */
export type CardRef = ComponentRef<typeof View>;

/** Everything a share card shows, worked out from the saved workout. */
export type ShareStats = {
  routine: string;
  session: string;
  duration: string;
  sets: number;
  volume: string;
  exercises: number;
  prs: number;
  date: string;
  /** The heaviest set of the workout, e.g. "Barbell Bench Press · 80 kg × 8". */
  topLift: string | null;
  /** First names of the friends in a Party Queue workout. */
  party: string | null;
};

type CardProps = {
  stats: ShareStats;
  /** The card's width in points. Everything inside scales with it. */
  width: number;
  /** A photo behind the overlay. Without one the card is transparent, like a sticker. */
  media: string | null;
};

/** Floating white type straight over the photo: big duration, a stat row, the logo up top. */
export const StatsCard = forwardRef<CardRef, CardProps>(function StatsCard(
  { stats, width, media },
  ref,
) {
  const u = width / 100;
  const shadow = {
    textShadowColor: 'rgba(0, 12, 48, 0.4)',
    textShadowOffset: { width: 0, height: u * 0.4 },
    textShadowRadius: u * 2.4,
  };
  const rows = [
    { label: 'Sets', value: String(stats.sets) },
    { label: 'Volume', value: stats.volume },
    stats.prs > 0
      ? { label: stats.prs === 1 ? 'PR' : 'PRs', value: String(stats.prs) }
      : { label: 'Exercises', value: String(stats.exercises) },
  ];

  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ width, height: width * CARD_ASPECT, overflow: 'hidden' }}
    >
      {media && (
        <>
          <Image source={{ uri: media }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          {/* Darkens the top and bottom just enough for white type to read on any photo. */}
          <LinearGradient
            colors={['rgba(0, 10, 40, 0.42)', 'rgba(0, 10, 40, 0)']}
            style={[styles.fade, { top: 0, height: '26%' }]}
          />
          <LinearGradient
            colors={['rgba(0, 10, 40, 0)', 'rgba(0, 10, 40, 0.72)']}
            style={[styles.fade, { bottom: 0, height: '58%' }]}
          />
        </>
      )}

      <Image
        source={LOGO_WHITE}
        style={{
          position: 'absolute',
          top: u * 9,
          alignSelf: 'center',
          width: u * 36,
          height: (u * 36) / LOGO_RATIO,
        }}
        resizeMode="contain"
      />

      <View style={{ position: 'absolute', left: u * 8, right: u * 8, bottom: u * 10 }}>
        <Text
          style={[styles.eyebrow, shadow, { fontSize: u * 3.4, letterSpacing: u * 0.5 }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1}
        >
          {stats.routine.toUpperCase()}
        </Text>
        <Text
          style={[
            styles.display,
            shadow,
            { fontSize: u * 9.5, lineHeight: u * 11.5, marginTop: u * 1, paddingRight: u * 2 },
          ]}
          numberOfLines={2}
          maxFontSizeMultiplier={1}
        >
          {stats.session}
        </Text>
        <Text
          style={[
            styles.display,
            shadow,
            {
              fontSize: u * 22,
              lineHeight: u * 25,
              letterSpacing: -u * 0.8,
              marginTop: u * 1,
              paddingRight: u * 3,
            },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={1}
        >
          {stats.duration}
        </Text>
        <LinearGradient
          colors={brandGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ width: u * 18, height: u * 1.6, borderRadius: u, marginTop: u * 2.4 }}
        />

        <View style={{ flexDirection: 'row', marginTop: u * 6 }}>
          {rows.map((row, i) => (
            <View
              key={row.label}
              style={[
                { flex: 1, paddingLeft: i === 0 ? 0 : u * 4 },
                i > 0 && {
                  borderLeftWidth: Math.max(1, u * 0.25),
                  borderLeftColor: 'rgba(255, 255, 255, 0.4)',
                },
              ]}
            >
              <Text
                style={[styles.statValue, shadow, { fontSize: u * 6.4 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1}
              >
                {row.value}
              </Text>
              <Text
                style={[styles.statLabel, shadow, { fontSize: u * 2.9, letterSpacing: u * 0.35 }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1}
              >
                {row.label.toUpperCase()}
              </Text>
            </View>
          ))}
        </View>

        <Text
          style={[styles.footer, shadow, { fontSize: u * 3.3, marginTop: u * 6 }]}
          numberOfLines={2}
          maxFontSizeMultiplier={1}
        >
          {stats.date}
          {stats.party ? ` · with ${stats.party}` : ''}
        </Text>
      </View>
    </View>
  );
});

/** A crisp white ticket with a blue duration block, perforated like a race-day stub. */
export const TicketCard = forwardRef<CardRef, CardProps>(function TicketCard(
  { stats, width, media },
  ref,
) {
  const u = width / 100;
  const cells = [
    { label: 'Sets', value: String(stats.sets) },
    { label: 'Volume', value: stats.volume },
    { label: 'Exercises', value: String(stats.exercises) },
    { label: stats.prs === 1 ? 'PR' : 'PRs', value: String(stats.prs) },
  ];
  const hairline = Math.max(1, u * 0.25);

  return (
    <View
      ref={ref}
      collapsable={false}
      style={{
        width,
        height: width * CARD_ASPECT,
        overflow: 'hidden',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      {media && (
        <>
          <Image source={{ uri: media }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 10, 40, 0.18)' }]} />
        </>
      )}

      <View
        style={{
          width: u * 80,
          marginTop: u * 22,
          borderRadius: u * 6,
          borderCurve: 'continuous',
          backgroundColor: '#FFFFFF',
          boxShadow: `0 ${u * 3}px ${u * 9}px rgba(0, 20, 80, 0.28)`,
        }}
      >
        <View style={{ alignItems: 'center', paddingTop: u * 7, paddingHorizontal: u * 6 }}>
          <Image
            source={LOGO_BLUE}
            style={{ width: u * 32, height: (u * 32) / LOGO_RATIO }}
            resizeMode="contain"
          />
          <Text
            style={[
              styles.ticketTitle,
              { fontSize: u * 7, lineHeight: u * 8.6, marginTop: u * 4.5 },
            ]}
            numberOfLines={2}
            maxFontSizeMultiplier={1}
          >
            {stats.session}
          </Text>
          <Text
            style={[styles.ticketMuted, { fontSize: u * 3.2, marginTop: u * 0.8 }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1}
          >
            {stats.routine}
          </Text>
        </View>

        {/* The perforation. */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: u * 5,
            marginHorizontal: u * 5,
          }}
        >
          {Array.from({ length: 18 }, (_, i) => (
            <View
              key={i}
              style={{
                width: u * 1.3,
                height: u * 1.3,
                borderRadius: u,
                backgroundColor: 'rgba(21, 40, 70, 0.14)',
              }}
            />
          ))}
        </View>

        <LinearGradient
          colors={brandGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            marginTop: u * 5,
            marginHorizontal: u * 5,
            paddingVertical: u * 4,
            borderRadius: u * 4,
            alignItems: 'center',
          }}
        >
          <Text
            style={[styles.blockLabel, { fontSize: u * 2.8, letterSpacing: u * 0.5 }]}
            maxFontSizeMultiplier={1}
          >
            DURATION
          </Text>
          <Text
            style={[
              styles.display,
              {
                fontSize: u * 15,
                lineHeight: u * 18,
                letterSpacing: -u * 0.5,
                paddingHorizontal: u * 3,
              },
            ]}
            numberOfLines={1}
            maxFontSizeMultiplier={1}
          >
            {stats.duration}
          </Text>
        </LinearGradient>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            marginTop: u * 3,
            marginHorizontal: u * 5,
          }}
        >
          {cells.map((cell, i) => (
            <View
              key={cell.label}
              style={{
                width: '50%',
                paddingVertical: u * 3,
                paddingLeft: i % 2 === 0 ? u * 1 : u * 5,
                borderLeftWidth: i % 2 === 1 ? hairline : 0,
                borderTopWidth: i >= 2 ? hairline : 0,
                borderColor: 'rgba(21, 40, 70, 0.1)',
              }}
            >
              <Text
                style={[styles.cellValue, { fontSize: u * 6 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1}
              >
                {cell.value}
              </Text>
              <Text
                style={[styles.ticketMuted, { fontSize: u * 2.7, letterSpacing: u * 0.3 }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1}
              >
                {cell.label.toUpperCase()}
              </Text>
            </View>
          ))}
        </View>

        {stats.topLift && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: u * 2,
              marginHorizontal: u * 5,
              marginTop: u * 1,
              paddingVertical: u * 2.6,
              paddingHorizontal: u * 3.4,
              borderRadius: u * 3,
              backgroundColor: 'rgba(0, 69, 245, 0.06)',
            }}
          >
            <Text
              style={[styles.tag, { fontSize: u * 2.6, letterSpacing: u * 0.4 }]}
              maxFontSizeMultiplier={1}
            >
              TOP LIFT
            </Text>
            <Text
              style={[styles.topLift, { fontSize: u * 3.1 }]}
              numberOfLines={1}
              maxFontSizeMultiplier={1}
            >
              {stats.topLift}
            </Text>
          </View>
        )}

        <Text
          style={[
            styles.ticketMuted,
            {
              fontSize: u * 2.9,
              textAlign: 'center',
              marginTop: u * 4,
              marginBottom: u * 5,
              paddingHorizontal: u * 6,
            },
          ]}
          numberOfLines={2}
          maxFontSizeMultiplier={1}
        >
          {stats.date}
          {stats.party ? ` · with ${stats.party}` : ''}
        </Text>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0 },
  eyebrow: { fontFamily: fonts.semiBold, color: 'rgba(255, 255, 255, 0.85)' },
  display: { fontFamily: fonts.display, color: '#FFFFFF' },
  statValue: { fontFamily: fonts.semiBold, color: '#FFFFFF' },
  statLabel: { fontFamily: fonts.semiBold, color: 'rgba(255, 255, 255, 0.78)', marginTop: 2 },
  footer: { fontFamily: fonts.medium, color: 'rgba(255, 255, 255, 0.85)' },

  ticketTitle: { fontFamily: fonts.semiBold, color: INK, textAlign: 'center', letterSpacing: -0.4 },
  ticketMuted: { fontFamily: fonts.medium, color: INK_MUTED },
  blockLabel: { fontFamily: fonts.semiBold, color: 'rgba(255, 255, 255, 0.82)' },
  cellValue: { fontFamily: fonts.semiBold, color: BLUE },
  tag: { fontFamily: fonts.semiBold, color: BLUE },
  topLift: { flex: 1, fontFamily: fonts.semiBold, color: INK },
});
