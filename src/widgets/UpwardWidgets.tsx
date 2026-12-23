/**
 * Upward's Home Screen, StandBy and Lock Screen widgets (design: Widgets board, "04 · Widgets,
 * final UI"). Registered with expo-widgets; app.json's expo-widgets plugin lists the same names.
 *
 * The layout below runs in the widget extension's isolated JavaScript runtime, not in the app:
 * only Expo UI SwiftUI components and modifiers exist there, and nothing outside the function
 * (constants, helpers, imports other than those globals) is available. Every value it needs
 * comes in through props, built by ./snapshot.ts. Keep helpers inside the function.
 */
import {
  AccessoryWidgetBackground,
  Capsule,
  Circle,
  HStack,
  Image,
  Label,
  Link,
  Rectangle,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityHidden,
  aspectRatio,
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  italic,
  kerning,
  lineLimit,
  minimumScaleFactor,
  opacity,
  padding,
  renderingMode,
  resizable,
  rotationEffect,
  shapes,
  strokeBorder,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { UpwardWidgetProps } from './types';

const UpwardLayout = (props: UpwardWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const family = environment.widgetFamily ?? 'systemSmall';
  const dark = environment.colorScheme === 'dark';
  const FULL = 9999;
  const WHITE = '#FFFFFF';
  const ORANGE = '#FF8A1F';
  const BLUE = '#0045F5';
  const gradientColors = dark ? ['#0A2C8C', '#0045F5', '#0B7FD6'] : ['#0045F5', '#007BF5', '#12B5F5'];
  const gradient = {
    type: 'linearGradient' as const,
    colors: gradientColors,
    startPoint: { x: 0.3, y: 0 },
    endPoint: { x: 0.7, y: 1 },
  };
  const buttonGradient = {
    type: 'linearGradient' as const,
    colors: ['#0045F5', '#12B5F5'],
    startPoint: { x: 0, y: 0.5 },
    endPoint: { x: 1, y: 0.5 },
  };
  const week = props.week ?? [];
  const friends = props.friends ?? [];
  const signedIn = props.state === 'ready' || props.state === 'empty';

  const text = (value: string, size: number, weight: 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy' | 'black', color: string, extra: any[] = []) => (
    <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1), ...extra]}>{value}</Text>
  );
  const caps = (value: string, color: string, extra: any[] = []) =>
    text(value, 11, 'bold', color, [kerning(0.9), ...extra]);
  const picture = (file: string, width: number, height: number, color: string, extra: any[] = []) =>
    props.img ? (
      <Image
        uiImage={props.img + file}
        modifiers={[
          resizable(),
          renderingMode('template'),
          widgetAccentedRenderingMode('accented'),
          aspectRatio({ contentMode: 'fit' }),
          frame({ width, height }),
          foregroundStyle(color),
          ...extra,
        ]}
      />
    ) : (
      <Spacer modifiers={[frame({ width, height })]} />
    );
  const ring = (size: number, line: number, progress: number, track: string, fill: string, center: any) => {
    const radius = (size - line) / 2;
    const circumference = 2 * Math.PI * radius;
    const part = Math.max(0, Math.min(1, progress));
    return (
      <ZStack modifiers={[frame({ width: size, height: size })]}>
        <Rectangle
          modifiers={[
            foregroundStyle('#00000000'),
            strokeBorder({ content: track, shape: 'circle', style: { lineWidth: line } }),
          ]}
        />
        {part > 0 ? (
          <Rectangle
            modifiers={[
              foregroundStyle('#00000000'),
              strokeBorder({
                content: fill,
                shape: 'circle',
                style:
                  part >= 1
                    ? { lineWidth: line }
                    : { lineWidth: line, lineCap: 'round', dash: [part * circumference, circumference] },
              }),
              rotationEffect(-90),
            ]}
          />
        ) : null}
        {center}
      </ZStack>
    );
  };
  const segments = (height: number, gap: number, track: string) => {
    const target = Math.max(1, props.target || 1);
    const items = [];
    for (let i = 0; i < target; i += 1) {
      const filled = i < props.count;
      const color = filled ? WHITE : props.status === 'atRisk' ? ORANGE : track;
      items.push(<Capsule key={`seg-${i}`} modifiers={[foregroundStyle(color), frame({ maxWidth: FULL, minHeight: height, maxHeight: height })]} />);
    }
    return <HStack spacing={gap}>{items}</HStack>;
  };
  const pill = (label: string, color: string, fill: any, height: number, icon: boolean) => (
    <HStack spacing={6} modifiers={[padding({ horizontal: 14 }), frame({ height }), background(fill, shapes.capsule())]}>
      {icon ? <Image systemName="play.fill" size={10} color={color} /> : null}
      {text(label, 13, 'heavy', color)}
    </HStack>
  );

  // --- Lock Screen ------------------------------------------------------------------------------
  if (family === 'accessoryInline') {
    return (
      <Label
        title={props.inline || 'Upward'}
        systemImage={props.state === 'ready' ? 'flame.fill' : 'arrow.up.right'}
        modifiers={[widgetURL(props.streakUrl || props.url), containerBackground('#00000000', 'widget')]}
      />
    );
  }
  if (family === 'accessoryCircular') {
    const progress = props.target > 0 ? props.count / props.target : 0;
    return (
      <ZStack modifiers={[widgetURL(props.streakUrl || props.url), containerBackground('#00000000', 'widget')]}>
        <AccessoryWidgetBackground />
        {ring(
          58,
          5,
          signedIn ? progress : 0,
          '#FFFFFF47',
          WHITE,
          <VStack spacing={1}>
            {picture('umark.png', 20, 20, WHITE)}
            {signedIn ? text(`${props.count}/${props.target}`, 12, 'heavy', WHITE) : null}
          </VStack>,
        )}
      </ZStack>
    );
  }
  if (family === 'accessoryRectangular') {
    const plan = props.plan;
    return (
      <VStack
        alignment="leading"
        spacing={1}
        modifiers={[
          frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'leading' }),
          widgetURL(plan && signedIn ? plan.url : props.url),
          containerBackground('#00000000', 'widget'),
        ]}>
        <HStack spacing={5}>
          {picture('umark.png', 11, 11, WHITE)}
          {caps(signedIn ? (plan ? plan.label : `${props.count} OF ${props.target} THIS WEEK`) : 'UPWARD', WHITE, [opacity(0.85)])}
        </HStack>
        {text(signedIn ? (plan ? plan.name : props.streakChip) : props.message, 15, 'heavy', WHITE, [minimumScaleFactor(0.8)])}
        {signedIn ? text(plan ? plan.headline || plan.detail : props.weekLine, 12, 'regular', WHITE, [opacity(0.85)]) : null}
      </VStack>
    );
  }

  // --- Signed out, loading: the U and one line ------------------------------------------------
  if (!signedIn) {
    return (
      <VStack
        alignment="leading"
        modifiers={[
          padding({ all: 16 }),
          frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'topLeading' }),
          widgetURL(props.url),
          containerBackground(gradient, 'widget'),
        ]}>
        {family === 'systemSmall' ? picture('umark.png', 34, 34, WHITE) : picture('wordmark.png', 96, 26, WHITE)}
        <Spacer />
        <Text modifiers={[font({ size: family === 'systemSmall' ? 15 : 20, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(3)]}>
          {props.message}
        </Text>
        {props.state === 'signedOut' ? (
          <VStack modifiers={[padding({ top: 8 })]}>{pill('Sign in', BLUE, WHITE, 28, false)}</VStack>
        ) : null}
      </VStack>
    );
  }

  // --- StandBy / week ring small ------------------------------------------------------------------
  if (props.kind === 'ring') {
    return (
      <VStack
        spacing={10}
        modifiers={[
          padding({ all: 14 }),
          frame({ maxWidth: FULL, maxHeight: FULL }),
          widgetURL(props.streakUrl),
          containerBackground('#141922', 'widget'),
        ]}>
        {ring(
          100,
          11,
          props.target > 0 ? props.count / props.target : 0,
          '#12B5F533',
          '#12B5F5',
          <VStack spacing={0}>
            {text(`${props.count}/${props.target}`, 30, 'black', WHITE, [italic()])}
            {text('this week', 11, 'semibold', WHITE, [opacity(0.75)])}
          </VStack>,
        )}
        {text(props.nextLine || props.weekLine, 12, 'bold', WHITE, [minimumScaleFactor(0.75)])}
      </VStack>
    );
  }

  // --- Small: the streak --------------------------------------------------------------------------
  if (family === 'systemSmall') {
    if (props.state === 'empty') {
      return (
        <VStack
          alignment="leading"
          modifiers={[
            padding({ all: 16 }),
            frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'topLeading' }),
            widgetURL(props.plan ? props.plan.url : props.url),
            containerBackground(gradient, 'widget'),
          ]}>
          {picture('umark.png', 34, 34, WHITE)}
          <Spacer />
          <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(3)]}>{props.message}</Text>
          <Spacer />
          {pill('Start', BLUE, WHITE, 28, false)}
        </VStack>
      );
    }
    const atRisk = props.status === 'atRisk';
    const leading = atRisk ? (
      <HStack modifiers={[padding({ horizontal: 8 }), frame({ height: 22 }), background(ORANGE, shapes.capsule())]}>
        {text(props.chip, 11, 'heavy', WHITE)}
      </HStack>
    ) : props.status === 'done' ? (
      <Image systemName="checkmark.circle.fill" size={20} color={WHITE} />
    ) : (
      <Image systemName="flame.fill" size={20} color={WHITE} />
    );
    return (
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[
          padding({ all: 16 }),
          frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'topLeading' }),
          ...(atRisk ? [strokeBorder({ content: ORANGE, shape: 'containerRelativeShape', style: { lineWidth: 3 } })] : []),
          widgetURL(props.streakUrl),
          containerBackground(gradient, 'widget'),
        ]}>
        <HStack>
          {leading}
          <Spacer />
          {picture('umark.png', 18, 18, WHITE, [opacity(0.85)])}
        </HStack>
        <Spacer />
        <VStack alignment="leading" spacing={0}>
          {text(String(props.streak), 50, 'black', WHITE, [italic(), minimumScaleFactor(0.5)])}
          {text('day streak', 13, 'semibold', WHITE, [opacity(0.9)])}
        </VStack>
        <Spacer />
        <VStack alignment="leading" spacing={5}>
          {segments(6, 4, '#FFFFFF4D')}
          {text(props.weekLine, 11.5, props.status === 'onTrack' ? 'semibold' : 'bold', WHITE, [opacity(props.status === 'onTrack' ? 0.9 : 1), minimumScaleFactor(0.8)])}
        </VStack>
      </VStack>
    );
  }

  // --- Medium: today's plan and who's training ----------------------------------------------------
  if (family === 'systemMedium') {
    const ink = dark ? '#F2F5FA' : '#0B1530';
    const muted = dark ? '#A3ACBF' : '#4A5573';
    const accent = dark ? '#4DA3FF' : BLUE;
    const rule = dark ? '#FFFFFF1F' : '#E3E9F5';
    const plan = props.plan;
    return (
      <HStack
        spacing={14}
        alignment="top"
        modifiers={[
          padding({ all: 16 }),
          frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'topLeading' }),
          widgetURL(props.url),
          containerBackground(dark ? '#161B26' : WHITE, 'widget'),
        ]}>
        <VStack alignment="leading" spacing={0} modifiers={[frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'topLeading' })]}>
          <VStack alignment="leading" spacing={3}>
            <HStack spacing={6}>
              <ZStack modifiers={[frame({ width: 18, height: 18 }), background(gradient, shapes.roundedRectangle({ cornerRadius: 5 }))]}>
                {picture('umark.png', 12, 12, WHITE)}
              </ZStack>
              {caps(plan ? plan.label : 'YOUR NEXT WORKOUT', accent)}
            </HStack>
            {text(plan ? plan.name : 'No routine yet', 20, 'heavy', ink, [minimumScaleFactor(0.75)])}
            {text(plan ? plan.detail : 'Make one or pick a program', 13, 'regular', muted)}
          </VStack>
          <Spacer />
          <Link destination={plan ? plan.url : props.url}>
            {pill(plan ? plan.cta || 'Start workout' : 'Choose a routine', WHITE, buttonGradient, 34, !!plan)}
          </Link>
        </VStack>
        {friends.length > 0 ? (
          <HStack spacing={14} alignment="top" modifiers={[frame({ minWidth: 132, maxWidth: 132, maxHeight: FULL, alignment: 'topLeading' })]}>
            <Rectangle modifiers={[foregroundStyle(rule), frame({ minWidth: 1, maxWidth: 1, maxHeight: FULL })]} />
            <VStack alignment="leading" spacing={8} modifiers={[frame({ maxWidth: FULL, alignment: 'leading' })]}>
              {caps('TRAINING NOW', dark ? '#A3ACBF' : '#5B6480')}
              {friends.map((friend) => (
                <Link key={friend.uid} destination={friend.url}>
                  <HStack spacing={8}>
                    <ZStack modifiers={[frame({ width: 26, height: 26 })]}>
                      <Circle modifiers={[foregroundStyle(friend.color)]} />
                      {/* The name beside it says who it is: VoiceOver skips the initial and photo. */}
                      {text(friend.initial, 11, 'bold', WHITE, [accessibilityHidden(true)])}
                      {props.img && friend.photo ? (
                        // Their real photo (src/widgets/avatarFiles.ts); a missing file draws
                        // nothing, so the initial underneath shows instead.
                        <Image
                          uiImage={props.img + friend.photo}
                          modifiers={[
                            resizable(),
                            widgetAccentedRenderingMode('desaturated'),
                            aspectRatio({ contentMode: 'fill' }),
                            frame({ width: 26, height: 26 }),
                            clipShape('circle'),
                            accessibilityHidden(true),
                          ]}
                        />
                      ) : null}
                    </ZStack>
                    <VStack alignment="leading" spacing={0}>
                      {text(friend.name, 12, 'bold', ink)}
                      {text(friend.doing, 12, 'regular', dark ? '#A3ACBF' : '#5B6480')}
                    </VStack>
                  </HStack>
                </Link>
              ))}
            </VStack>
          </HStack>
        ) : null}
      </HStack>
    );
  }

  // --- Large: week, ring, next workout, latest PR -------------------------------------------------
  const plan = props.plan;
  const pr = props.pr;
  const day = (item: UpwardWidgetProps['week'][number], index: number) => {
    const fill = item.done ? WHITE : '#FFFFFF24';
    return (
      <VStack key={`day-${index}`} spacing={4} modifiers={[frame({ width: 40 })]}>
        {text(item.l, 11, 'semibold', WHITE, [opacity(0.75)])}
        <ZStack modifiers={[frame({ width: 36, height: 36 })]}>
          <Circle
            modifiers={[
              foregroundStyle(fill),
              ...(item.today && item.done ? [frame({ width: 30, height: 30 })] : []),
            ]}
          />
          {item.today ? (
            <Rectangle
              modifiers={[
                foregroundStyle('#00000000'),
                strokeBorder({ content: item.done ? '#FFFFFF8C' : WHITE, shape: 'circle', style: { lineWidth: 2 } }),
              ]}
            />
          ) : null}
          {item.done ? <Image systemName="flame.fill" size={14} color={BLUE} /> : text(String(item.n), 13, 'bold', WHITE)}
        </ZStack>
        <Circle modifiers={[foregroundStyle(item.reminder ? WHITE : '#00000000'), frame({ width: 4, height: 4 })]} />
      </VStack>
    );
  };
  return (
    <VStack
      spacing={0}
      modifiers={[
        padding({ all: 16 }),
        frame({ maxWidth: FULL, maxHeight: FULL, alignment: 'top' }),
        widgetURL(props.url),
        containerBackground(gradient, 'widget'),
      ]}>
      <HStack>
        {picture('wordmark.png', 78, 21, WHITE)}
        <Spacer />
        <HStack spacing={5} modifiers={[padding({ horizontal: 10 }), frame({ height: 26 }), background('#FFFFFF2E', shapes.capsule())]}>
          {props.state === 'ready' ? <Image systemName="flame.fill" size={11} color={WHITE} /> : null}
          {text(props.streakChip, 13, 'bold', WHITE)}
        </HStack>
      </HStack>
      <Spacer />
      <HStack>
        {week.map((item, index) => [index > 0 ? <Spacer key={`gap-${index}`} /> : null, day(item, index)])}
      </HStack>
      <Spacer />
      <HStack spacing={16}>
        {ring(
          92,
          9,
          props.target > 0 ? props.count / props.target : 0,
          '#FFFFFF40',
          WHITE,
          <VStack spacing={0}>
            {text(`${props.count}/${props.target}`, 24, 'black', WHITE, [italic()])}
            {text('this week', 10, 'semibold', WHITE, [opacity(0.8)])}
          </VStack>,
        )}
        <VStack alignment="leading" spacing={3} modifiers={[frame({ maxWidth: FULL, alignment: 'leading' })]}>
          {caps(plan ? plan.label : 'YOUR NEXT WORKOUT', WHITE, [opacity(0.8)])}
          {text(plan ? plan.name : 'No routine yet', 20, 'heavy', WHITE, [minimumScaleFactor(0.75)])}
          {text(plan ? plan.detail : 'Make one or pick a program', 13, 'regular', WHITE, [opacity(0.85)])}
          <Link destination={plan ? plan.url : props.url} modifiers={[padding({ top: 6 })]}>
            {pill(plan ? plan.cta || 'Start workout' : 'Choose a routine', BLUE, WHITE, 32, !!plan)}
          </Link>
        </VStack>
      </HStack>
      <Spacer />
      <Link destination={pr ? pr.url : props.url}>
        <HStack
          spacing={10}
          modifiers={[
            padding({ vertical: 10, horizontal: 12 }),
            frame({ maxWidth: FULL }),
            background('#FFFFFF29', shapes.roundedRectangle({ cornerRadius: 16 })),
          ]}>
          {props.img ? (
            <Image
              uiImage={props.img + 'trophy.png'}
              modifiers={[resizable(), renderingMode('original'), frame({ width: 36, height: 36 })]}
            />
          ) : (
            <Image systemName="trophy.fill" size={26} color={WHITE} />
          )}
          <VStack alignment="leading" spacing={1} modifiers={[frame({ maxWidth: FULL, alignment: 'leading' })]}>
            {caps('LATEST PR', WHITE, [opacity(0.8)])}
            {text(pr ? pr.text : 'Beat a best set to see it here', 14, 'bold', WHITE, [minimumScaleFactor(0.8)])}
          </VStack>
          {pr && pr.delta ? text(pr.delta, 13, 'heavy', WHITE) : null}
        </HStack>
      </Link>
    </VStack>
  );
};

function initialProps(kind: UpwardWidgetProps['kind'], message: string): UpwardWidgetProps {
  // plan and pr are left out, not null: the native side can't store null in widget props.
  return {
    v: 1,
    kind,
    state: 'loading',
    img: '',
    url: 'upward://',
    streakUrl: 'upward://',
    message,
    streak: 0,
    streakChip: '',
    count: 0,
    target: 0,
    remaining: 0,
    status: 'onTrack',
    weekLine: '',
    chip: '',
    inline: 'Open Upward',
    week: [],
    nextLine: '',
    friends: [],
  };
}

/** Small (streak), Medium (today's plan, friends training) and Large (the week) on the Home Screen. */
export const upwardWidget = createWidget<UpwardWidgetProps>(
  'UpwardWidget',
  UpwardLayout,
  initialProps('main', 'Open Upward to see your streak'),
);

/** The weekly ring as a small widget, made for StandBy. */
export const upwardWeekRingWidget = createWidget<UpwardWidgetProps>(
  'UpwardWeekRing',
  UpwardLayout,
  initialProps('ring', 'Open Upward to see your week'),
);

/** Lock Screen: inline (streak), circular (weekly ring with the U), rectangular (next workout). */
export const upwardLockWidget = createWidget<UpwardWidgetProps>(
  'UpwardLock',
  UpwardLayout,
  initialProps('lock', 'Open Upward'),
);
