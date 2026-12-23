// The Party Queue Live Activity: you and the friends training with you, one row each, the newest
// moment on top. Required lazily from native.ts only (see workoutActivity.tsx for the rules the
// 'widget' layout follows).

import type { ReactNode } from 'react';
import { Button, HStack, Image, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  aspectRatio,
  background,
  buttonStyle,
  clipShape,
  font,
  foregroundStyle,
  frame,
  italic,
  kerning,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  resizable,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity } from 'expo-widgets';

import type { PartyActivityProps, PartyRow } from './types';

export const PartyActivity = createLiveActivity<PartyActivityProps>('PartyActivity', (props, env) => {
  'widget';
  const NAVY = '#0B1530';
  const BLUE = '#0045F5';
  const MID = '#007BF5';
  const SKY = '#12B5F5';
  const PINK = '#FF2D55';
  const PINK_TEXT = '#FF5C7E';
  const WHITE = '#FFFFFF';
  const W85 = '#FFFFFFD9';
  const W75 = '#FFFFFFBF';
  const W65 = '#FFFFFFA6';
  const WIDE = 10000;
  const brand = {
    type: 'linearGradient' as const,
    colors: [BLUE, MID, SKY],
    startPoint: { x: 0.2, y: 0 },
    endPoint: { x: 0.8, y: 1 },
  };
  // Your rest ends on its own: the activity's stale date is the rest's end (usePartyLiveActivity),
  // so once it passes your row reads "Lifting" instead of sitting on "Resting 0:00" until the app
  // next runs.
  const resting = props.myRestEndsAt > 0 && env.isStale !== true;

  const logo = (size: number, radius: number) => (
    <ZStack modifiers={[frame({ width: size, height: size }), background(brand), clipShape('roundedRectangle', radius)]}>
      {props.img ? (
        <Image
          uiImage={`${props.img}umark.png`}
          modifiers={[resizable(), frame({ width: size * 0.72, height: size * 0.72 })]}
        />
      ) : (
        <Text modifiers={[font({ size: size * 0.62, weight: 'black' }), italic(), foregroundStyle(WHITE)]}>U</Text>
      )}
    </ZStack>
  );

  // Their real photo over the initial (a missing file draws nothing, so the initial shows).
  const face = (row: PartyRow, size: number) => (
    <ZStack key={`face-${row.uid}`} modifiers={[frame({ width: size, height: size }), background(row.color), clipShape('circle')]}>
      <Text modifiers={[font({ size: size * 0.42, weight: 'heavy' }), foregroundStyle(WHITE)]}>{row.initial}</Text>
      {props.img && row.photo ? (
        <Image
          uiImage={`${props.img}${row.photo}`}
          modifiers={[resizable(), aspectRatio({ contentMode: 'fill' }), frame({ width: size, height: size }), clipShape('circle')]}
        />
      ) : null}
    </ZStack>
  );

  const statusColor = (row: PartyRow) =>
    row.tone === 'you' ? SKY : row.tone === 'done' ? PINK_TEXT : row.tone === 'left' ? W65 : W75;

  const restTimer = (size: number, width: number) => (
    <Text
      timerInterval={{ lower: new Date(props.myRestStartedAt), upper: new Date(props.myRestEndsAt) }}
      countsDown
      modifiers={[
        font({ size, weight: 'bold' }),
        monospacedDigit(),
        foregroundStyle(SKY),
        multilineTextAlignment('trailing'),
        frame({ width, alignment: 'trailing' }),
      ]}
    />
  );

  const row = (item: PartyRow) => (
    <HStack key={`row-${item.uid}`} spacing={10}>
      {face(item, 26)}
      <HStack spacing={4}>
        <Text modifiers={[font({ size: 13.5, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(1)]}>{item.name}</Text>
        {item.where ? (
          <Text modifiers={[font({ size: 13.5 }), foregroundStyle(W65), lineLimit(1)]}>{item.where}</Text>
        ) : null}
      </HStack>
      <Spacer />
      <Text modifiers={[font({ size: 12.5, weight: 'bold' }), foregroundStyle(statusColor(item)), lineLimit(1)]}>
        {item.tone === 'you' && item.status === 'Resting' && !resting ? 'Lifting' : item.status}
      </Text>
      {item.tone === 'you' && resting ? restTimer(12.5, 36) : null}
    </HStack>
  );

  const moment = props.momentLead ? (
    <HStack
      spacing={8}
      modifiers={[padding({ horizontal: 12, vertical: 8 }), frame({ maxWidth: WIDE, alignment: 'leading' }), background('#FF2D5529'), clipShape('roundedRectangle', 14)]}
    >
      <Image systemName="chevron.up" color={PINK_TEXT} size={13} />
      <Text modifiers={[font({ size: 13 }), foregroundStyle(WHITE), lineLimit(1)]}>{props.momentLead}</Text>
      <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(WHITE), lineLimit(1)]}>{props.momentBold}</Text>
    </HStack>
  ) : null;

  const cheer = (fill: string) =>
    props.cheer ? (
      <Button target={props.cheer.target} modifiers={[buttonStyle('plain')]}>
        <Text
          modifiers={[
            font({ size: 14, weight: 'heavy' }),
            foregroundStyle(WHITE),
            frame({ maxWidth: WIDE }),
            padding({ vertical: 9 }),
            background(fill),
            clipShape('capsule'),
          ]}
        >
          {props.cheer.label}
        </Text>
      </Button>
    ) : null;

  const header: ReactNode = (
    <HStack spacing={10}>
      {logo(30, 8)}
      <VStack alignment="leading" spacing={1}>
        <Text modifiers={[font({ size: 11, weight: 'heavy' }), kerning(0.8), foregroundStyle(PINK_TEXT), lineLimit(1)]}>
          {props.label}
        </Text>
        <Text modifiers={[font({ size: 16, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>{props.title}</Text>
      </VStack>
      <Spacer />
    </HStack>
  );

  // Lock Screen height is capped (160 pt): the moment replaces the "+N more" line when there is one.
  const banner = (
    <VStack
      alignment="leading"
      spacing={8}
      modifiers={[padding({ all: 14 }), frame({ maxWidth: WIDE, alignment: 'leading' }), activityBackgroundTint(NAVY)]}
    >
      {header}
      <VStack alignment="leading" spacing={6}>
        {props.rows.map((item) => row(item))}
      </VStack>
      {moment ??
        (props.more ? <Text modifiers={[font({ size: 12 }), foregroundStyle(W65)]}>{props.more}</Text> : null)}
      {cheer(PINK)}
    </VStack>
  );

  const faces = (
    <HStack spacing={-7}>
      {props.rows.map((item) => face(item, 22))}
    </HStack>
  );

  return {
    banner,
    compactLeading: faces,
    compactTrailing: (
      <Text modifiers={[font({ size: 14, weight: 'heavy' }), foregroundStyle(PINK_TEXT), lineLimit(1)]}>
        {`${props.liveCount} live`}
      </Text>
    ),
    minimal: (
      <ZStack modifiers={[frame({ width: 24, height: 24 }), background(PINK), clipShape('circle')]}>
        <Text modifiers={[font({ size: 10, weight: 'heavy' }), foregroundStyle(WHITE)]}>{String(props.liveCount)}</Text>
      </ZStack>
    ),
    expandedLeading: (
      <VStack alignment="leading" spacing={0} modifiers={[padding({ leading: 4 })]}>
        <Text modifiers={[font({ size: 11, weight: 'heavy' }), kerning(0.8), foregroundStyle(PINK_TEXT)]}>PARTY QUEUE</Text>
        <Text modifiers={[font({ size: 16, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>
          {props.momentLead ? props.momentLead : `${props.liveCount} training`}
        </Text>
      </VStack>
    ),
    expandedTrailing: (
      <Text
        // A timer interval, not dateStyle "timer" (that rendered as "1 minute" on device).
        timerInterval={{ lower: new Date(props.startedAt), upper: new Date(props.startedAt + 12 * 60 * 60 * 1000) }}
        countsDown={false}
        modifiers={[
          font({ size: 14, weight: 'bold' }),
          monospacedDigit(),
          foregroundStyle(W75),
          multilineTextAlignment('trailing'),
          frame({ width: 64, alignment: 'trailing' }),
          padding({ trailing: 4 }),
        ]}
      />
    ),
    expandedBottom: (
      <VStack alignment="leading" spacing={10}>
        {props.momentBold ? (
          <Text modifiers={[font({ size: 14 }), foregroundStyle(W85), lineLimit(1)]}>{props.momentBold}</Text>
        ) : (
          faces
        )}
        {cheer(PINK)}
      </VStack>
    ),
  };
});
