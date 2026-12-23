// The Workout Live Activity: one per workout, its content changing with the workout's state
// (rest → go → active → saved) and the progression engine's coach states. Only ever required
// lazily from native.ts: creating the factory needs the ExpoWidgets native module.
//
// The layout below runs in expo-widgets' isolated runtime, not the app: no hooks, imports or
// module-scope values inside it (the 'widget' directive turns it into a string). Everything it
// shows comes from props built in workoutState.ts.

import type { ReactNode } from 'react';
import {
  Button,
  HStack,
  Image,
  ProgressView,
  RoundedRectangle,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  activityBackgroundTint,
  background,
  buttonStyle,
  clipShape,
  font,
  foregroundStyle,
  frame,
  italic,
  kerning,
  labelsHidden,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  opacity,
  padding,
  resizable,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity } from 'expo-widgets';

import type { ActivityControl, CoachTone, WorkoutActivityProps } from './types';

export const WorkoutActivity = createLiveActivity<WorkoutActivityProps>('WorkoutActivity', (props, env) => {
  'widget';
  const NAVY = '#0B1530';
  const BLUE = '#0045F5';
  const MID = '#007BF5';
  const SKY = '#12B5F5';
  const WHITE = '#FFFFFF';
  const W85 = '#FFFFFFD9';
  const W72 = '#FFFFFFB8';
  const W60 = '#FFFFFF99';
  const W18 = '#FFFFFF2E';
  const W14 = '#FFFFFF24';
  const WIDE = 10000;
  const brand = {
    type: 'linearGradient' as const,
    colors: [BLUE, MID, SKY],
    startPoint: { x: 0.2, y: 0 },
    endPoint: { x: 0.8, y: 1 },
  };
  const tones: Record<CoachTone, { fg: string; bg: string }> = {
    gold: { fg: '#FFC94A', bg: '#FFC94A24' },
    amber: { fg: '#FFB36B', bg: '#FF8A1F26' },
    violet: { fg: '#C8B8FF', bg: '#9678FF29' },
    blue: { fg: '#7FD3FF', bg: '#12B5F524' },
  };

  // The board's "rest over" state appears on its own when the rest's stale date passes, so the
  // flip to GO needs no update from the app.
  const resting = props.phase === 'rest' && !env.isStale;
  const go = props.phase === 'ready' || (props.phase === 'rest' && env.isStale === true);
  const idle = (props.phase === 'active' && env.isStale === true);
  const restRange = { lower: new Date(props.restStartedAt), upper: new Date(props.restEndsAt) };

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

  const countdown = (size: number, width: number, color: string) => (
    <Text
      timerInterval={restRange}
      countsDown
      modifiers={[
        font({ size, weight: 'black' }),
        italic(),
        monospacedDigit(),
        foregroundStyle(color),
        multilineTextAlignment('trailing'),
        frame({ width, alignment: 'trailing' }),
      ]}
    />
  );

  // Counts up from a past date: "0:12" after the rest ended, "32:15" since the workout started.
  const countUp = (from: number, size: number, width: number, color: string, weight: 'bold' | 'black') => (
    // A timer interval counting up, not `date` + dateStyle "timer": on the Lock Screen that one
    // rendered as "1 minute" instead of "1:05".
    <Text
      timerInterval={{ lower: new Date(from), upper: new Date(from + 12 * 60 * 60 * 1000) }}
      countsDown={false}
      modifiers={[
        font({ size, weight }),
        ...(weight === 'black' ? [italic()] : []),
        monospacedDigit(),
        foregroundStyle(color),
        multilineTextAlignment('trailing'),
        frame({ width, alignment: 'trailing' }),
      ]}
    />
  );

  const small = (text: string, color: string) => (
    <Text modifiers={[font({ size: 11, weight: 'heavy' }), kerning(0.8), foregroundStyle(color), lineLimit(1)]}>
      {text}
    </Text>
  );

  const pillButton = (control: ActivityControl, fg: string, bg: string, width?: number) => (
    <Button target={control.target} modifiers={[buttonStyle('plain')]}>
      <Text
        modifiers={[
          font({ size: 14, weight: 'heavy' }),
          foregroundStyle(fg),
          lineLimit(1),
          width ? frame({ width }) : frame({ maxWidth: WIDE }),
          padding({ vertical: 9 }),
          background(bg),
          clipShape('capsule'),
        ]}
      >
        {control.label}
      </Text>
    </Button>
  );

  const controls = (primaryFg: string, primaryBg: string) =>
    props.secondary || props.primary ? (
      <HStack spacing={8}>
        {props.secondary ? pillButton(props.secondary, WHITE, W14, 88) : null}
        {props.primary ? pillButton(props.primary, primaryFg, primaryBg) : null}
      </HStack>
    ) : null;

  const effortButtons = (
    <HStack spacing={6}>
      {[
        { rir: 0, label: 'Max', sub: '0 left' },
        { rir: 1, label: 'Tough', sub: '1 left' },
        { rir: 2, label: 'Sweet', sub: '2 left' },
        { rir: 3, label: 'Smooth', sub: '3+ left' },
      ].map((option) => (
        <Button key={option.label} target={`effort-${option.rir}`} modifiers={[buttonStyle('plain')]}>
          <VStack
            spacing={1}
            modifiers={[frame({ maxWidth: WIDE }), padding({ vertical: 7 }), background(W14), clipShape('roundedRectangle', 12)]}
          >
            <Text modifiers={[font({ size: 12.5, weight: 'bold' }), foregroundStyle(WHITE)]}>{option.label}</Text>
            <Text modifiers={[font({ size: 10.5, weight: 'semibold' }), foregroundStyle(W60)]}>{option.sub}</Text>
          </VStack>
        </Button>
      ))}
    </HStack>
  );

  const coachPill = props.coach ? (
    <HStack
      spacing={10}
      modifiers={[
        padding({ horizontal: 12, vertical: 7 }),
        background(tones[props.coach.tone].bg),
        clipShape('roundedRectangle', 14),
      ]}
    >
      <Text modifiers={[font({ size: 13, weight: 'heavy' }), foregroundStyle(tones[props.coach.tone].fg), lineLimit(1)]}>
        {props.coach.pill}
      </Text>
      <Spacer />
      {props.coach.target ? (
        <Text modifiers={[font({ size: 15, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>
          {props.coach.target}
        </Text>
      ) : null}
    </HStack>
  ) : null;

  // "SLEEP SHIELD" stays for the whole workout, beside whatever else the coach says.
  const shieldChip =
    props.shield && (!props.coach || props.coach.kind !== 'sleep') ? (
      <Text
        modifiers={[
          font({ size: 10.5, weight: 'heavy' }),
          kerning(0.6),
          foregroundStyle(tones.violet.fg),
          padding({ horizontal: 8, vertical: 3 }),
          background(tones.violet.bg),
          clipShape('capsule'),
        ]}
      >
        SLEEP SHIELD
      </Text>
    ) : null;

  const header = (label: string, labelColor: string, trailing: ReactNode) => (
    <HStack alignment="top" spacing={10}>
      {logo(30, 8)}
      <VStack alignment="leading" spacing={1}>
        <HStack spacing={6}>
          {small(label, labelColor)}
          {shieldChip}
        </HStack>
        <Text modifiers={[font({ size: 17, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>{props.title}</Text>
        {props.detail ? (
          <Text modifiers={[font({ size: 13 }), foregroundStyle(W72), lineLimit(1)]}>{props.detail}</Text>
        ) : null}
      </VStack>
      <Spacer />
      {trailing}
    </HStack>
  );

  const restBar = (height: number) => (
    <ProgressView
      timerInterval={restRange}
      countsDown={false}
      modifiers={[labelsHidden(), tint(SKY), frame({ height })]}
    />
  );

  const pips = (
    <HStack spacing={6}>
      {Array.from({ length: props.pipsTotal }).map((_, i) => (
        <RoundedRectangle
          key={`pip-${i}`}
          cornerRadius={3}
          modifiers={[foregroundStyle(i < props.pipsDone ? SKY : W18), frame({ height: 5 }), frame({ maxWidth: WIDE })]}
        />
      ))}
    </HStack>
  );

  const card = (children: ReactNode, fill: string) => (
    <VStack
      alignment="leading"
      spacing={8}
      modifiers={[padding({ all: 14 }), frame({ maxWidth: WIDE, alignment: 'leading' }), activityBackgroundTint(fill)]}
    >
      {children}
    </VStack>
  );

  const goCard = card(
    <>
      <HStack spacing={10}>
        {logo(30, 8)}
        <VStack alignment="leading" spacing={1}>
          {small(props.goLabel, W85)}
          <Text modifiers={[font({ size: 16, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>
            {props.goTitle || props.title}
          </Text>
        </VStack>
        <Spacer />
        <HStack spacing={0}>
          <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle(WHITE)]}>+</Text>
          {countUp(props.restEndsAt, 15, 44, WHITE, 'bold')}
        </HStack>
      </HStack>
      {props.goTitle ? pillButton({ label: 'Done set', target: 'done-set' }, BLUE, WHITE) : null}
    </>,
    MID,
  );

  let banner: ReactNode;
  if (props.phase === 'ended') {
    banner = card(
      <>
        <HStack spacing={10}>
          {logo(30, 8)}
          <VStack alignment="leading" spacing={1}>
            {small(props.label, SKY)}
            <Text modifiers={[font({ size: 16, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>{props.title}</Text>
          </VStack>
          <Spacer />
        </HStack>
        <HStack>
          {props.summary.map((stat) => (
            <VStack key={stat.label} alignment="leading" spacing={0} modifiers={[frame({ maxWidth: WIDE, alignment: 'leading' })]}>
              <Text modifiers={[font({ size: 19, weight: 'black' }), italic(), foregroundStyle(WHITE)]}>{stat.value}</Text>
              <Text modifiers={[font({ size: 11.5 }), foregroundStyle(W60)]}>{stat.label}</Text>
            </VStack>
          ))}
        </HStack>
        {coachPill}
      </>,
      NAVY,
    );
  } else if (go) {
    banner = goCard;
  } else if (resting) {
    banner = card(
      <>
        {header(props.label, SKY, countdown(40, 104, WHITE))}
        {props.askEffort ? (
          <>
            <Text modifiers={[font({ size: 12.5 }), foregroundStyle(W72), lineLimit(1)]}>
              {props.coach ? props.coach.reason : ''}
            </Text>
            {effortButtons}
          </>
        ) : (
          <>
            {coachPill ?? restBar(6)}
            {controls(BLUE, WHITE)}
          </>
        )}
      </>,
      NAVY,
    );
  } else if (idle) {
    banner = card(
      <>
        {header(props.label, SKY, countUp(props.startedAt, 30, 110, WHITE, 'black'))}
        <Text modifiers={[font({ size: 13 }), foregroundStyle(W72), lineLimit(2)]}>
          Still training? Open Upward to finish or keep going.
        </Text>
      </>,
      NAVY,
    );
  } else {
    banner = card(
      <>
        {header(props.label, SKY, countUp(props.startedAt, 30, 110, WHITE, 'black'))}
        {props.askEffort ? effortButtons : (
          <>
            {coachPill}
            {controls(BLUE, WHITE)}
          </>
        )}
      </>,
      NAVY,
    );
  }

  // Dynamic Island.
  const islandText = (text: string, color: string, size: number) => (
    <Text modifiers={[font({ size, weight: 'bold' }), foregroundStyle(color), lineLimit(1)]}>{text}</Text>
  );
  const coachIsland = props.coach && props.coach.island ? props.coach.island : '';
  const coachColor = props.coach ? tones[props.coach.tone].fg : SKY;

  let compactTrailing: ReactNode;
  let minimal: ReactNode;
  let bigTimer: ReactNode;
  if (props.phase === 'ended') {
    compactTrailing = islandText(coachIsland || 'Saved', coachIsland ? coachColor : SKY, 15);
    minimal = <Image systemName="checkmark" color={SKY} size={14} />;
    bigTimer = islandText(coachIsland || 'Saved', coachIsland ? coachColor : SKY, 20);
  } else if (go) {
    compactTrailing = islandText('GO', SKY, 15);
    minimal = islandText('GO', SKY, 12);
    bigTimer = (
      <HStack spacing={0}>
        <Text modifiers={[font({ size: 26, weight: 'black' }), italic(), foregroundStyle(SKY)]}>+</Text>
        {countUp(props.restEndsAt, 26, 80, SKY, 'black')}
      </HStack>
    );
  } else if (resting) {
    compactTrailing = coachIsland ? islandText(coachIsland, coachColor, 15) : countdown(15, 46, SKY);
    minimal = countdown(11, 34, SKY);
    bigTimer = countdown(36, 104, WHITE);
  } else {
    compactTrailing = coachIsland ? islandText(coachIsland, coachColor, 15) : countUp(props.startedAt, 15, 56, WHITE, 'bold');
    minimal = logo(22, 11);
    bigTimer = (
      <VStack alignment="trailing" spacing={0}>
        {countUp(props.startedAt, 26, 104, WHITE, 'black')}
        <Text modifiers={[font({ size: 11 }), foregroundStyle(W60)]}>elapsed</Text>
      </VStack>
    );
  }

  const expandedBottom =
    props.phase === 'ended' ? (
      <VStack alignment="leading" spacing={8}>
        <HStack>
          {props.summary.map((stat) => (
            <VStack key={stat.label} alignment="leading" spacing={0} modifiers={[frame({ maxWidth: WIDE, alignment: 'leading' })]}>
              <Text modifiers={[font({ size: 17, weight: 'black' }), italic(), foregroundStyle(WHITE)]}>{stat.value}</Text>
              <Text modifiers={[font({ size: 11 }), foregroundStyle(W60)]}>{stat.label}</Text>
            </VStack>
          ))}
        </HStack>
      </VStack>
    ) : go ? (
      props.goTitle ? pillButton({ label: 'Done set', target: 'done-set' }, '#001A4D', SKY) : null
    ) : (
      <VStack alignment="leading" spacing={10}>
        {resting ? (
          <HStack>
            <Text modifiers={[font({ size: 13 }), foregroundStyle(W72), lineLimit(1)]}>{props.detail}</Text>
            <Spacer />
            <Text modifiers={[font({ size: 13 }), foregroundStyle(W72)]}>{props.restTotal}</Text>
          </HStack>
        ) : props.pipsTotal > 0 ? (
          pips
        ) : null}
        {props.askEffort ? effortButtons : coachPill ?? (resting ? restBar(5) : null)}
        {props.askEffort ? null : (
          <HStack>
            {resting ? null : (
              <Text modifiers={[font({ size: 14 }), foregroundStyle(W85), lineLimit(1)]}>{props.detail}</Text>
            )}
            {resting ? null : <Spacer />}
            {resting ? controls('#001A4D', SKY) : props.primary ? pillButton(props.primary, '#001A4D', SKY, 110) : null}
          </HStack>
        )}
      </VStack>
    );

  return {
    banner,
    compactLeading: logo(24, 12),
    compactTrailing,
    minimal,
    expandedLeading: (
      <HStack spacing={10} modifiers={[padding({ leading: 4 })]}>
        {logo(34, 10)}
        <VStack alignment="leading" spacing={0}>
          {small(go ? props.goLabel : props.shortLabel, SKY)}
          <Text modifiers={[font({ size: 16, weight: 'heavy' }), foregroundStyle(WHITE), lineLimit(1)]}>{props.title}</Text>
        </VStack>
      </HStack>
    ),
    expandedTrailing: <VStack modifiers={[padding({ trailing: 4 }), opacity(idle ? 0.6 : 1)]}>{bigTimer}</VStack>,
    expandedBottom,
  };
});
