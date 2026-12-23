// A clean, scrubbable line chart in the style of a portfolio chart: one smooth brand-gradient
// line over a fading dot grid, a big number above it and time-range pills underneath.

import * as Haptics from 'expo-haptics';
import { useEffect, useId, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  type LayoutChangeEvent,
  PanResponder,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient as SvgGradient,
  Mask,
  Path,
  Pattern,
  Rect,
  Stop,
} from 'react-native-svg';

import { HapticPressable } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_FONT_SCALE = 1.15;
const PAD_X = 8;
const PAD_TOP = 16;
const PAD_BOTTOM = 14;
const GRID = 11;

export type TrendChartPoint = {
  /** Time of the sample, in ms since the epoch. */
  t: number;
  value: number;
};

export type TrendRange = '1W' | '1M' | '3M' | '6M' | '1Y' | '3Y' | 'All';

const RANGE_MS: Record<TrendRange, number> = {
  '1W': 7 * DAY_MS,
  '1M': 30.5 * DAY_MS,
  '3M': 91.5 * DAY_MS,
  '6M': 183 * DAY_MS,
  '1Y': 365.25 * DAY_MS,
  '3Y': 3 * 365.25 * DAY_MS,
  All: Number.POSITIVE_INFINITY,
};

const RANGE_CAPTION: Record<TrendRange, string> = {
  '1W': 'Past week',
  '1M': 'Past month',
  '3M': 'Past 3 months',
  '6M': 'Past 6 months',
  '1Y': 'Past year',
  '3Y': 'Past 3 years',
  All: 'All time',
};

export const DEFAULT_RANGES: TrendRange[] = ['1M', '3M', '6M', '1Y', 'All'];

export type TrendChartProps = {
  /** Samples in any order; they're sorted by `t`. Two or more are needed to draw a line. */
  points: TrendChartPoint[];
  /** Unit shown after the big number, e.g. "kg". */
  unit: string;
  /** Small label above the big number, e.g. "Estimated max". */
  title?: string;
  /** Range pills to offer, left to right. Default 1M 3M 6M 1Y All. Pass [] to hide them. */
  ranges?: TrendRange[];
  /** Range selected on mount. Default: the last entry of `ranges` (usually All). */
  initialRange?: TrendRange;
  /** Height of the plot area only (header and pills are extra). Default 170. */
  height?: number;
  /** Lets a finger scrub the line. Default true. */
  interactive?: boolean;
  /**
   * Drives the scrub from outside (e.g. an onboarding replay), with or without `interactive`.
   * 0..1 maps across the plot width and snaps to the nearest point exactly like a finger
   * would (no haptics); any value below 0 releases it back to the latest point.
   * Animate it with `useNativeDriver: false`, since the chart reads it in a listener.
   */
  scrubTo?: Animated.Value;
  /** "Now" for the range cut-offs. Default Date.now(). */
  now?: number;
  /** Formats the big number and accessibility text. Default: 1 decimal under 100, else whole. */
  formatValue?: (value: number) => string;
  /** Called when a finger starts (true) and stops (false) scrubbing, e.g. to lock a parent scroll. */
  onScrubChange?: (scrubbing: boolean) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

function defaultFormat(value: number) {
  if (Math.abs(value) >= 100) return String(Math.round(value));
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatDate(t: number) {
  const date = new Date(t);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? null : { year: 'numeric' }),
  });
}

function formatPct(pct: number) {
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(1)}%`;
}

/** A smooth path through the points that never overshoots them (monotone cubic, Fritsch–Carlson). */
function monotonePath(xs: number[], ys: number[]): string {
  const n = xs.length;
  if (n === 0) return '';
  if (n === 1) return `M${xs[0]},${ys[0]}`;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1] - xs[i];
    d.push(h > 0 ? (ys[i + 1] - ys[i]) / h : 0);
  }
  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  let path = `M${xs[0].toFixed(2)},${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1] - xs[i];
    path +=
      ` C${(xs[i] + h / 3).toFixed(2)},${(ys[i] + (m[i] * h) / 3).toFixed(2)}` +
      ` ${(xs[i + 1] - h / 3).toFixed(2)},${(ys[i + 1] - (m[i + 1] * h) / 3).toFixed(2)}` +
      ` ${xs[i + 1].toFixed(2)},${ys[i + 1].toFixed(2)}`;
  }
  return path;
}

function visibleFor(sorted: TrendChartPoint[], range: TrendRange, now: number) {
  const span = RANGE_MS[range];
  if (!Number.isFinite(span)) return sorted;
  const cutoff = now - span;
  return sorted.filter((p) => p.t >= cutoff);
}

function TrendArrow({ up, color }: { up: boolean; color: string }) {
  return (
    <Svg width={10} height={10} viewBox="0 0 10 10">
      <Path d={up ? 'M5 1.2 9.2 8.6H0.8z' : 'M5 8.8 0.8 1.4h8.4z'} fill={color} />
    </Svg>
  );
}

/**
 * The strength-trend chart. Drag across it to lock onto each session (with a selection tick
 * per point); the header follows the finger with that session's value, date and the change
 * since the start of the range, and the line to the right of the finger greys out. Release
 * and it glides back to the latest value. Range pills underneath refilter and cross-fade.
 */
export function TrendChart({
  points,
  unit,
  title,
  ranges = DEFAULT_RANGES,
  initialRange,
  height = 170,
  interactive = true,
  scrubTo,
  now,
  formatValue = defaultFormat,
  onScrubChange,
  style,
  testID,
}: TrendChartProps) {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');

  const sorted = useMemo(() => [...points].sort((a, b) => a.t - b.t), [points]);
  const [nowAtMount] = useState(() => Date.now());
  const reference = now ?? nowAtMount;
  const enabledRanges = useMemo(
    () => new Set(ranges.filter((r) => visibleFor(sorted, r, reference).length >= 2)),
    [ranges, sorted, reference],
  );
  const [pickedRange, setPickedRange] = useState<TrendRange>(initialRange ?? ranges[ranges.length - 1] ?? 'All');
  // A range that has gone empty (new data, different lift) falls back to the widest one that works.
  const range: TrendRange =
    ranges.length === 0 || enabledRanges.has(pickedRange)
      ? pickedRange
      : ([...ranges].reverse().find((r) => enabledRanges.has(r)) ?? 'All');
  const visible = useMemo(() => visibleFor(sorted, range, reference), [sorted, range, reference]);

  const [width, setWidth] = useState(0);
  // The locked point, tagged with the geometry it was picked on, so it lapses on its own when
  // the range, data or size changes.
  const [lock, setLock] = useState<{ index: number; on: object } | null>(null);

  // ── Geometry ──
  const geometry = useMemo(() => {
    if (width <= 0 || visible.length < 2) return null;
    const values = visible.map((p) => p.value);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (max - min < 1e-6) {
      min -= 1;
      max += 1;
    }
    const pad = (max - min) * 0.12;
    min -= pad;
    max += pad;
    const t0 = visible[0].t;
    const t1 = visible[visible.length - 1].t;
    const tSpan = Math.max(t1 - t0, 1);
    const innerW = width - PAD_X * 2;
    const innerH = height - PAD_TOP - PAD_BOTTOM;
    const xs = visible.map((p) => PAD_X + ((p.t - t0) / tSpan) * innerW);
    const ys = visible.map((p) => PAD_TOP + (1 - (p.value - min) / (max - min)) * innerH);
    const line = monotonePath(xs, ys);
    const area = `${line} L${xs[xs.length - 1].toFixed(2)},${height} L${xs[0].toFixed(2)},${height} Z`;
    return { xs, ys, line, area, baseY: ys[0], t0, tSpan, innerW };
  }, [visible, width, height]);
  const active = lock && lock.on === geometry ? lock.index : null;

  // ── Animated values (scrub position, dot height, hairline opacity, range cross-fade) ──
  const [scrubX] = useState(() => new Animated.Value(10000));
  const [dotY] = useState(() => new Animated.Value(0));
  const [cursor] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));

  // New data or size: snap back to "not scrubbing" (the scrub callbacks below start afresh too).
  useEffect(() => {
    if (width > 0) scrubX.setValue(width);
    cursor.setValue(0);
  }, [geometry, width, scrubX, cursor]);

  // A finger on the chart, reported to the parent (e.g. to pause its scroll view).
  const [fingerDown, setFingerDown] = useState(false);
  useEffect(() => {
    onScrubChange?.(fingerDown);
  }, [fingerDown, onScrubChange]);

  // Cross-fade the line in when the range or the data changes.
  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [range, sorted, fade]);

  const scrub = useMemo(() => {
    // Gesture bookkeeping for this geometry: the locked index, and where the touch began.
    const track = {
      active: null as number | null,
      cursorOn: false,
      originX: 0,
      originPageX: 0,
      day: null as number | null,
      lastTick: 0,
    };
    // The calendar day under the finger, so dragging clicks once per day crossed.
    const dayAt = (x: number) => {
      const geo = geometry;
      if (!geo) return null;
      const f = Math.min(Math.max((x - PAD_X) / Math.max(geo.innerW, 1), 0), 1);
      return Math.floor((geo.t0 + f * geo.tSpan) / 86_400_000);
    };
    const nearest = (x: number) => {
      const geo = geometry;
      if (!geo) return null;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < geo.xs.length; i++) {
        const dist = Math.abs(geo.xs[i] - x);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
      return best;
    };
    const lockTo = (x: number, haptics: boolean) => {
      const geo = geometry;
      const index = nearest(x);
      if (!geo || index === null) return;
      const day = dayAt(x);
      const newPoint = index !== track.active;
      if (haptics) {
        const nowMs = Date.now();
        if (newPoint) {
          // Locking onto a workout: a firmer tick than the per-day clicks.
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          track.lastTick = nowMs;
        } else if (day !== null && day !== track.day && nowMs - track.lastTick > 14) {
          Haptics.selectionAsync().catch(() => {});
          track.lastTick = nowMs;
        }
      }
      track.day = day;
      if (newPoint) {
        track.active = index;
        setLock({ index, on: geo });
        const spring = { speed: 40, bounciness: 0, useNativeDriver: true } as const;
        Animated.parallel([
          Animated.spring(scrubX, { toValue: geo.xs[index], ...spring }),
          Animated.spring(dotY, { toValue: geo.ys[index], ...spring }),
        ]).start();
      }
      if (!track.cursorOn) {
        track.cursorOn = true;
        Animated.timing(cursor, { toValue: 1, duration: 120, useNativeDriver: true }).start();
      }
    };
    const release = () => {
      if (track.active === null) return;
      track.active = null;
      track.day = null;
      track.cursorOn = false;
      setLock(null);
      Animated.parallel([
        Animated.timing(scrubX, {
          toValue: width,
          duration: 460,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(cursor, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start();
    };
    // Moves are measured from where the touch began, so they stay relative to the plot even
    // when the finger strays off it.
    const touchStart = (locationX: number, pageX: number) => {
      track.originX = locationX;
      track.originPageX = pageX;
      setFingerDown(true);
      lockTo(locationX, true);
    };
    const touchMove = (pageX: number) => lockTo(track.originX + (pageX - track.originPageX), true);
    const touchEnd = () => {
      setFingerDown(false);
      release();
    };
    return { lockTo, release, touchStart, touchMove, touchEnd };
  }, [geometry, width, scrubX, dotY, cursor]);

  // ── Finger scrubbing ──
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only a sideways drag scrubs, so a vertical swipe that starts on the chart still
        // scrolls the page. Once it has the finger it keeps it.
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          interactive && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (event) => scrub.touchStart(event.nativeEvent.locationX, event.nativeEvent.pageX),
        onPanResponderMove: (event) => scrub.touchMove(event.nativeEvent.pageX),
        onPanResponderRelease: () => scrub.touchEnd(),
        onPanResponderTerminate: () => scrub.touchEnd(),
      }),
    [interactive, scrub],
  );

  // ── External scrubbing (onboarding replays) ──
  useEffect(() => {
    if (!scrubTo) return;
    const id = scrubTo.addListener(({ value }) => {
      if (value < 0 || Number.isNaN(value)) scrub.release();
      else scrub.lockTo(Math.min(Math.max(value, 0), 1) * width, false);
    });
    return () => scrubTo.removeListener(id);
  }, [scrubTo, scrub, width]);

  // ── Header numbers ──
  const first = visible[0];
  const last = visible[visible.length - 1];
  const shown = active !== null && visible[active] ? visible[active] : last;
  const pct = first && shown && first.value !== 0 ? ((shown.value - first.value) / first.value) * 100 : 0;
  const delta = first && shown ? shown.value - first.value : 0;
  const up = pct >= 0;
  const changeColor = up ? colors.brandAccent : colors.icon;

  // ── SVG layers (memoised so scrubbing only re-renders the header) ──
  const [g0, g1, g2] = colors.brandGradient;
  const muted = isDark ? 'rgba(154, 168, 198, 0.55)' : 'rgba(124, 131, 142, 0.45)';
  const ids = {
    dots: `dots${uid}`,
    brandDots: `bdots${uid}`,
    fade: `fade${uid}`,
    mask: `mask${uid}`,
    stroke: `stroke${uid}`,
    area: `area${uid}`,
    clip: `clip${uid}`,
  };

  const greyLayer = useMemo(() => {
    if (!geometry || width <= 0) return null;
    return (
      <Svg width={width} height={height}>
        <Defs>
          <Pattern id={ids.dots} width={GRID} height={GRID} patternUnits="userSpaceOnUse">
            <Circle cx={GRID / 2} cy={GRID / 2} r={0.85} fill={colors.icon} />
          </Pattern>
          <SvgGradient id={ids.fade} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.9} />
            <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity={0.45} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </SvgGradient>
          <Mask id={ids.mask}>
            <Rect width={width} height={height} fill={`url(#${ids.fade})`} />
          </Mask>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${ids.dots})`} opacity={isDark ? 0.28 : 0.22} mask={`url(#${ids.mask})`} />
        <Line
          x1={PAD_X}
          x2={width - PAD_X}
          y1={geometry.baseY}
          y2={geometry.baseY}
          stroke={muted}
          strokeWidth={1}
          strokeDasharray="1.5 5"
          strokeLinecap="round"
        />
        <Path d={geometry.line} stroke={muted} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
    // ids derive from uid only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, width, height, colors.icon, isDark, muted, uid]);

  const brandLayer = useMemo(() => {
    if (!geometry || width <= 0) return null;
    const lastX = geometry.xs[geometry.xs.length - 1];
    const lastY = geometry.ys[geometry.ys.length - 1];
    return (
      <Svg width={width} height={height}>
        <Defs>
          <SvgGradient id={ids.stroke} x1={0} y1={0} x2={width} y2={0} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={g0} />
            <Stop offset="0.55" stopColor={g1} />
            <Stop offset="1" stopColor={g2 ?? g1} />
          </SvgGradient>
          <SvgGradient id={ids.area} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={g1} stopOpacity={isDark ? 0.26 : 0.14} />
            <Stop offset="1" stopColor={g1} stopOpacity={0} />
          </SvgGradient>
          <Pattern id={ids.brandDots} width={GRID} height={GRID} patternUnits="userSpaceOnUse">
            <Circle cx={GRID / 2} cy={GRID / 2} r={1.05} fill={g1} />
          </Pattern>
          <SvgGradient id={ids.fade} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
            <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity={0.55} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </SvgGradient>
          <Mask id={ids.mask}>
            <Rect width={width} height={height} fill={`url(#${ids.fade})`} />
          </Mask>
          <ClipPath id={ids.clip}>
            <Path d={geometry.area} />
          </ClipPath>
        </Defs>
        <Path d={geometry.area} fill={`url(#${ids.area})`} />
        <G clipPath={`url(#${ids.clip})`}>
          <Rect
            width={width}
            height={height}
            fill={`url(#${ids.brandDots})`}
            opacity={isDark ? 0.6 : 0.42}
            mask={`url(#${ids.mask})`}
          />
        </G>
        <Path
          d={geometry.line}
          stroke={`url(#${ids.stroke})`}
          strokeWidth={2.8}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx={lastX} cy={lastY} r={7} fill={g2 ?? g1} opacity={0.18} />
        <Circle cx={lastX} cy={lastY} r={3.6} fill={g2 ?? g1} stroke={colors.surface} strokeWidth={1.5} />
      </Svg>
    );
    // ids derive from uid only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometry, width, height, g0, g1, g2, isDark, colors.surface, uid]);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next !== width) setWidth(next);
  };

  const shownValue = shown ? formatValue(shown.value) : '–';
  const caption = active !== null && shown ? formatDate(shown.t) : RANGE_CAPTION[range];
  const a11y = shown
    ? `${title ? `${title}, ` : ''}${shownValue} ${unit}, ${up ? 'up' : 'down'} ${Math.abs(Math.round(pct * 10) / 10)} percent, ${RANGE_CAPTION[range].toLowerCase()}`
    : 'Not enough sessions to chart yet';

  return (
    <View style={style} testID={testID}>
      {/* Header */}
      <View accessible accessibilityLabel={a11y} style={styles.header}>
        {title ? (
          <Text style={styles.title} maxFontSizeMultiplier={1}>
            {title.toUpperCase()}
          </Text>
        ) : null}
        <View style={styles.valueRow}>
          <Text style={styles.value} numberOfLines={1} maxFontSizeMultiplier={1}>
            {shownValue}
          </Text>
          <Text style={styles.unit} maxFontSizeMultiplier={1}>
            {unit}
          </Text>
        </View>
        {first && shown ? (
          <View style={styles.changeRow}>
            <TrendArrow up={up} color={changeColor} />
            <Text style={[styles.change, { color: changeColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`${delta >= 0 ? '+' : '−'}${formatValue(Math.abs(delta))} ${unit} (${formatPct(pct)})`}
            </Text>
            <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {caption}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Plot */}
      <View style={[styles.plot, { height }]} onLayout={onLayout}>
        {geometry ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: fade,
                transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
              },
            ]}
            pointerEvents="none"
          >
            {greyLayer}
            {/* The brand layer is revealed from the left up to the scrub position. */}
            <Animated.View
              style={[
                styles.reveal,
                { width, height, transform: [{ translateX: Animated.subtract(scrubX, width) }] },
              ]}
            >
              <Animated.View style={{ width, height, transform: [{ translateX: Animated.subtract(width, scrubX) }] }}>
                {brandLayer}
              </Animated.View>
            </Animated.View>
            {/* Hairline and locked dot. */}
            <Animated.View
              style={[
                styles.hairline,
                { height, backgroundColor: muted, opacity: cursor, transform: [{ translateX: scrubX }] },
              ]}
            />
            <Animated.View
              style={[
                styles.dot,
                {
                  backgroundColor: g1,
                  opacity: cursor,
                  transform: [
                    { translateX: Animated.add(scrubX, -7) },
                    { translateY: Animated.add(dotY, -7) },
                    { scale: cursor.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                  ],
                },
              ]}
            />
          </Animated.View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Log this lift twice to see its trend.
            </Text>
          </View>
        )}
        {interactive && geometry ? <View style={StyleSheet.absoluteFill} {...responder.panHandlers} /> : null}
      </View>

      {/* Range pills */}
      {ranges.length > 0 ? (
        <View style={styles.ranges} accessibilityRole="tablist">
          {ranges.map((item) => {
            const selected = item === range;
            const enabled = enabledRanges.has(item);
            return (
              <HapticPressable
                key={item}
                accessibilityRole="tab"
                accessibilityState={{ selected, disabled: !enabled }}
                accessibilityLabel={RANGE_CAPTION[item]}
                disabled={!enabled}
                hitSlop={4}
                onPress={() => setPickedRange(item)}
                style={({ pressed }) => [
                  styles.rangePill,
                  selected && styles.rangePillSelected,
                  !enabled && styles.rangePillDisabled,
                  pressed && styles.rangePillPressed,
                ]}
              >
                <Text
                  style={[styles.rangeText, selected && styles.rangeTextSelected]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {item}
                </Text>
              </HapticPressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: { gap: 2 },
    title: { fontFamily: fonts.semiBold, fontSize: 10.5, letterSpacing: 1.1, color: colors.icon },
    valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
    value: {
      // The black italic leans past its box; padding keeps the last digit whole.
      paddingRight: 4,
      fontFamily: fonts.display,
      fontSize: 36,
      lineHeight: 42,
      letterSpacing: -1.2,
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    unit: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.icon },
    changeRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
    change: { fontFamily: fonts.semiBold, fontSize: 13.5, fontVariant: ['tabular-nums'] },
    caption: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    plot: { marginTop: 10, marginHorizontal: -4 },
    reveal: { position: 'absolute', top: 0, left: 0, overflow: 'hidden' },
    hairline: { position: 'absolute', top: 0, left: 0, width: StyleSheet.hairlineWidth * 2 },
    dot: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: 14,
      height: 14,
      borderRadius: 7,
      borderWidth: 2.5,
      borderColor: colors.surface,
      boxShadow: colors.brandShadow,
    },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    emptyText: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    ranges: { marginTop: 10, flexDirection: 'row', justifyContent: 'space-between' },
    rangePill: {
      minWidth: 44,
      alignItems: 'center',
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 999,
    },
    rangePillSelected: { backgroundColor: colors.tile },
    rangePillDisabled: { opacity: 0.35 },
    rangePillPressed: { opacity: 0.7 },
    rangeText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.icon },
    rangeTextSelected: { color: colors.text },
  });
}
