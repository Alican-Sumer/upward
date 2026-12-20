import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import type { EquipmentId } from '../../equipment';

/** A line drawing of each kind of equipment, in one stroke weight so they sit together. */
export function EquipmentArt({
  id,
  color,
  size = 36,
}: {
  id: EquipmentId;
  color: string;
  size?: number;
}) {
  const line = {
    stroke: color,
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {art(id, line, color)}
    </Svg>
  );
}

type Line = {
  stroke: string;
  strokeWidth: number;
  strokeLinecap: 'round';
  strokeLinejoin: 'round';
  fill: string;
};

function art(id: EquipmentId, line: Line, color: string) {
  switch (id) {
    case 'bodyweight':
      return (
        <>
          <Circle cx={12} cy={4} r={2} {...line} fill={color} />
          <Path d="M12 7.5V14M6 8.5l6 1.2 6-1.2M12 14l-3.5 7M12 14l3.5 7" {...line} />
        </>
      );
    case 'dumbbell':
      return (
        <>
          <Rect x={2.5} y={9} width={2.5} height={6} rx={0.8} {...line} />
          <Rect x={5} y={6.5} width={3} height={11} rx={1} {...line} />
          <Rect x={16} y={6.5} width={3} height={11} rx={1} {...line} />
          <Rect x={19} y={9} width={2.5} height={6} rx={0.8} {...line} />
          <Path d="M8 12h8" {...line} />
        </>
      );
    case 'barbell':
      return (
        <>
          <Path d="M1.5 12h21" {...line} />
          <Rect x={4} y={5.5} width={2.5} height={13} rx={0.8} {...line} />
          <Rect x={6.5} y={8} width={2} height={8} rx={0.7} {...line} />
          <Rect x={15.5} y={8} width={2} height={8} rx={0.7} {...line} />
          <Rect x={17.5} y={5.5} width={2.5} height={13} rx={0.8} {...line} />
        </>
      );
    case 'kettlebell':
      return (
        <>
          <Path d="M8.6 10.4C7.6 4.8 16.4 4.8 15.4 10.4" {...line} />
          <Path d="M8 20.5a6.2 6.2 0 1 1 8 0z" {...line} />
        </>
      );
    case 'bands':
      return (
        <>
          <Path d="M4 17.5C4 5 20 5 20 17.5" {...line} />
          <Path d="M7 17.5C7 9.5 17 9.5 17 17.5" {...line} opacity={0.55} />
          <Rect x={2.2} y={17.5} width={3.6} height={4} rx={1.2} {...line} />
          <Rect x={18.2} y={17.5} width={3.6} height={4} rx={1.2} {...line} />
        </>
      );
    case 'ezBar':
      return (
        <>
          <Path d="M5 12h3l1.5-2 1.5 3 1 -1 1 1 1.5-3 1.5 2h3" {...line} />
          <Rect x={2.5} y={6.5} width={2.5} height={11} rx={0.8} {...line} />
          <Rect x={19} y={6.5} width={2.5} height={11} rx={0.8} {...line} />
        </>
      );
    case 'cable':
      return (
        <>
          <Path d="M5 3v18M3 21h6M5 3.5h11" {...line} />
          <Circle cx={16} cy={5.6} r={1.9} {...line} />
          <Path d="M17.9 5.6V14M15.4 17.5l2.5-3.5 2.5 3.5z" {...line} />
        </>
      );
    case 'machine':
      return (
        <>
          <Rect x={5} y={2.5} width={14} height={19} rx={1.8} {...line} />
          <Path d="M12 5v5" {...line} />
          <Rect x={8.5} y={10.5} width={7} height={2.6} rx={0.6} {...line} />
          <Rect x={8.5} y={14} width={7} height={2.6} rx={0.6} {...line} />
          <Rect x={8.5} y={17.5} width={7} height={2.2} rx={0.6} {...line} />
        </>
      );
    case 'medicineBall':
      return (
        <>
          <Circle cx={12} cy={12} r={8.5} {...line} />
          <Path d="M3.5 12h17M12 3.5c-4 3.5-4 13.5 0 17M12 3.5c4 3.5 4 13.5 0 17" {...line} />
        </>
      );
    case 'stabilityBall':
      return (
        <>
          <Circle cx={12} cy={11} r={8} {...line} />
          <Path d="M7.6 9.2A5 5 0 0 1 10.8 6.1M5 21.2h14" {...line} />
        </>
      );
    case 'foamRoller':
      return (
        <>
          <Ellipse cx={6} cy={12} rx={2.6} ry={5} {...line} />
          <Path d="M6 7h12a2.6 5 0 0 1 0 10H6" {...line} />
          <Path d="M10.5 7v10M15 7v10" {...line} opacity={0.55} />
        </>
      );
    case 'specialty':
    case 'strongman':
      return (
        <>
          <Path d="M4.5 20.5L6.8 5.5h10.4l2.3 15z" {...line} />
          <Rect x={9.5} y={9.5} width={5} height={1.8} rx={0.9} {...line} />
        </>
      );
  }
}
