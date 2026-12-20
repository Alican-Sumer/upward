import * as Haptics from 'expo-haptics';
import { type ComponentRef, memo, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { formatHeightFtIn } from '../../onboarding/answers';
import { fonts } from '../../theme';

const GAP = 12;
const TICK_AREA = 64;

export type RulerKind = 'kg' | 'lb' | 'cm' | 'in';

function tickLabel(kind: RulerKind, value: number) {
  return kind === 'in' ? formatHeightFtIn(value) : String(Math.round(value));
}

/**
 * A ruler you drag sideways to pick a number. It snaps to every tick with a light haptic
 * click, and the value under the centre line is the answer.
 */
export function RulerPicker({
  kind,
  min,
  max,
  step,
  majorEvery,
  value,
  onChange,
  accessibilityLabel,
  format,
}: {
  kind: RulerKind;
  min: number;
  max: number;
  step: number;
  /** A labelled long tick every this many ticks. */
  majorEvery: number;
  value: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
  format: (value: number) => string;
}) {
  const count = Math.round((max - min) / step) + 1;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  // Where the ruler opens; after that the scroll position is the source of truth.
  const [startIndex] = useState(() => Math.round((value - min) / step));
  const lastIndex = useRef(startIndex);
  const placed = useRef(false);
  const clampIndex = (index: number) => Math.min(count - 1, Math.max(0, index));

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = clampIndex(Math.round(event.nativeEvent.contentOffset.x / GAP));
    if (index === lastIndex.current) return;
    lastIndex.current = index;
    Haptics.selectionAsync().catch(() => {});
    onChange(Number((min + index * step).toFixed(2)));
  };

  const nudge = (by: number) => {
    const index = clampIndex(lastIndex.current + by);
    lastIndex.current = index;
    scroll.current?.scrollTo({ x: index * GAP, animated: true });
    onChange(Number((min + index * step).toFixed(2)));
  };

  return (
    <View
      style={styles.root}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: format(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      {width > 0 && (
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={GAP}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={onScroll}
          contentOffset={{ x: startIndex * GAP, y: 0 }}
          // Android ignores contentOffset, so move there once the ticks are laid out.
          onContentSizeChange={() => {
            if (placed.current) return;
            placed.current = true;
            scroll.current?.scrollTo({ x: startIndex * GAP, animated: false });
          }}
          contentContainerStyle={{ paddingHorizontal: width / 2 - GAP / 2 }}
        >
          <TickRow kind={kind} min={min} step={step} count={count} majorEvery={majorEvery} />
        </ScrollView>
      )}
      <View pointerEvents="none" style={styles.needleWrap}>
        <View style={styles.needleCap} />
        <View style={styles.needle} />
      </View>
    </View>
  );
}

const TickRow = memo(function TickRow({
  kind,
  min,
  step,
  count,
  majorEvery,
}: {
  kind: RulerKind;
  min: number;
  step: number;
  count: number;
  majorEvery: number;
}) {
  return (
    <View style={styles.ticks}>
      {Array.from({ length: count }, (_, i) => {
        // Count from zero, not from min, so the long ticks land on round numbers.
        const unit = Math.round((min + i * step) / step);
        const major = unit % majorEvery === 0;
        const half = !major && majorEvery % 2 === 0 && unit % (majorEvery / 2) === 0;
        return (
          <View key={i} style={styles.tickSlot}>
            <View style={[styles.tick, half && styles.tickHalf, major && styles.tickMajor]} />
            {major && (
              <Text style={styles.tickLabel} numberOfLines={1} maxFontSizeMultiplier={1}>
                {tickLabel(kind, min + i * step)}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { height: TICK_AREA + 34, justifyContent: 'flex-start' },
  ticks: { flexDirection: 'row', alignItems: 'flex-start', height: TICK_AREA + 34 },
  tickSlot: { width: GAP, alignItems: 'center', overflow: 'visible' },
  tick: {
    width: 2,
    height: 18,
    marginTop: 10,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  tickHalf: { height: 28, backgroundColor: 'rgba(255, 255, 255, 0.65)' },
  tickMajor: { height: 40, backgroundColor: '#FFFFFF' },
  tickLabel: {
    position: 'absolute',
    top: 56,
    left: (GAP - 60) / 2,
    width: 60,
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.85)',
    fontVariant: ['tabular-nums'],
  },
  needleWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  needleCap: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#FFFFFF' },
  needle: {
    width: 4,
    height: 46,
    marginTop: -4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 0 12px rgba(255, 255, 255, 0.9)',
  },
});
