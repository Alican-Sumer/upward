import type { ReactNode } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

type IconProps = { color: string; size?: number };

type StrokeIconProps = {
  color: string;
  width: number;
  height: number;
  viewBox: string;
  strokeWidth: number;
  children: ReactNode;
};

function StrokeIcon({ color, width, height, viewBox, strokeWidth, children }: StrokeIconProps) {
  return (
    <Svg width={width} height={height} viewBox={viewBox} fill="none">
      <G stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </G>
    </Svg>
  );
}

export function ArrowRightIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={13} height={12} viewBox="0 0 13 12" strokeWidth={1.4}>
      <Path d="M1 6H12M7.6 1.6L12 6L7.6 10.4" />
    </StrokeIcon>
  );
}

export function SearchIcon({
  color,
  size = 16,
  strokeWidth = 2,
}: IconProps & { strokeWidth?: number }) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      strokeWidth={(strokeWidth * 16) / size}
    >
      <Circle cx={7} cy={7} r={5.8} />
      <Path d="M11.3 11.3L14.8 14.8" />
    </StrokeIcon>
  );
}

export function PlusIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={16} height={16} viewBox="0 0 16 16" strokeWidth={2.2}>
      <Path d="M8 1.6V14.4M1.6 8H14.4" />
    </StrokeIcon>
  );
}

export function GroupIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={20} height={18} viewBox="0 0 20 18" strokeWidth={1.8}>
      <Circle cx={7.4} cy={5} r={3.2} />
      <Path d="M1.6 16.2C1.6 13 4.2 10.9 7.4 10.9C10.6 10.9 13.2 13 13.2 16.2" />
      <Path d="M12.6 2.1A3.1 3.1 0 0 1 12.6 7.9M15.2 11.4C17.1 12.1 18.4 13.8 18.4 16.2" />
    </StrokeIcon>
  );
}

export function ChevronRightIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={8} height={13} viewBox="0 0 8 13" strokeWidth={1.6}>
      <Path d="M1.5 1.5L6.5 6.5L1.5 11.5" />
    </StrokeIcon>
  );
}

export function PlayIcon({ color, size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18">
      <Path
        fill={color}
        d="M4.6 2.6C4.6 1.6 5.7 1 6.5 1.6L15.3 7.6C16 8.1 16 9.9 15.3 10.4L6.5 16.4C5.7 17 4.6 16.4 4.6 15.4Z"
      />
    </Svg>
  );
}

export function BoltIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={20} height={20} viewBox="1193 796 264 264" strokeWidth={22}>
      <Path d="M1336 810L1220 933Q1208 952 1230 952H1310Q1326 952 1322 967L1299 1039Q1300 1056 1314 1046L1430 923Q1442 904 1420 904H1340Q1324 904 1328 889L1351 817Q1350 800 1336 810Z" />
    </StrokeIcon>
  );
}

export function CloseIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={16} height={16} viewBox="0 0 16 16" strokeWidth={1.9}>
      <Path d="M2.5 2.5L13.5 13.5M13.5 2.5L2.5 13.5" />
    </StrokeIcon>
  );
}

export function ChevronLeftIcon({ color, size = 16 }: IconProps & { size?: number }) {
  return (
    <StrokeIcon color={color} width={size} height={size} viewBox="0 0 16 16" strokeWidth={1.9}>
      <Path d="M10.5 2.5L5 8L10.5 13.5" />
    </StrokeIcon>
  );
}

export function ClipboardIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.6}>
      <Path d="M7.6 3.4H5.8A2 2 0 0 0 3.8 5.4V18.6A2 2 0 0 0 5.8 20.6H16.2A2 2 0 0 0 18.2 18.6V5.4A2 2 0 0 0 16.2 3.4H14.4" />
      <Rect x={7.6} y={1.4} width={6.8} height={4} rx={1.6} />
      <Path d="M7.8 11H14.2M7.8 15H14.2" />
    </StrokeIcon>
  );
}

// Tab bar icons share a 22pt box and a 1.75pt rounded stroke.

export function CompassIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.75}>
      <Circle cx={11} cy={11} r={10} />
      <Path d="M15.1 6.9L12.6 12.6L6.9 15.1L9.4 9.4Z" />
    </StrokeIcon>
  );
}

export function DumbbellIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.75}>
      <Rect x={3.9} y={3.4} width={4.1} height={15.2} rx={1.8} />
      <Rect x={14} y={3.4} width={4.1} height={15.2} rx={1.8} />
      <Path d="M8 11H14M0.9 8.2V13.8M21.1 8.2V13.8" />
    </StrokeIcon>
  );
}

export function ProfileIcon({ color, size = 22 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 22 22"
      strokeWidth={(1.75 * 22) / size}
    >
      <Circle cx={11} cy={5.4} r={4.4} />
      <Path d="M11 12.9C6.2 12.9 2.7 15 2.7 17.9C2.7 20.4 5.6 21.1 11 21.1C16.4 21.1 19.3 20.4 19.3 17.9C19.3 15 15.8 12.9 11 12.9Z" />
    </StrokeIcon>
  );
}

export function TrophyIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.75}>
      <Path d="M6 1.9H16V8.4C16 11.4 13.8 13.6 11 13.6C8.2 13.6 6 11.4 6 8.4Z" />
      <Path d="M6 4.2H3.5C2.5 4.2 1.8 5 1.95 6C2.3 8.3 3.8 9.8 6.3 10.1M16 4.2H18.5C19.5 4.2 20.2 5 20.05 6C19.7 8.3 18.2 9.8 15.7 10.1" />
      <Path d="M11 13.6V17M8 17H14A1.4 1.4 0 0 1 15.4 18.4V20.6H6.6V18.4A1.4 1.4 0 0 1 8 17Z" />
    </StrokeIcon>
  );
}

export function SettingsIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.75}>
      <Circle cx={11} cy={11} r={3.2} />
      <Path d="M9.2 2.4H12.8L13.4 4.7C14 4.9 14.6 5.2 15.1 5.6L17.4 4.9L19.2 8L17.5 9.7C17.6 10.1 17.7 10.5 17.7 11C17.7 11.5 17.6 11.9 17.5 12.3L19.2 14L17.4 17.1L15.1 16.4C14.6 16.8 14 17.1 13.4 17.3L12.8 19.6H9.2L8.6 17.3C8 17.1 7.4 16.8 6.9 16.4L4.6 17.1L2.8 14L4.5 12.3C4.4 11.9 4.3 11.5 4.3 11C4.3 10.5 4.4 10.1 4.5 9.7L2.8 8L4.6 4.9L6.9 5.6C7.4 5.2 8 4.9 8.6 4.7Z" />
    </StrokeIcon>
  );
}

export function CheckIcon({ color, size = 14 }: IconProps) {
  return (
    <StrokeIcon color={color} width={size} height={size} viewBox="0 0 16 16" strokeWidth={2.4}>
      <Path d="M3 8.5L6.5 12L13 4.5" />
    </StrokeIcon>
  );
}

export function MinusIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={14} height={14} viewBox="0 0 16 16" strokeWidth={2.2}>
      <Path d="M2.5 8H13.5" />
    </StrokeIcon>
  );
}

export function TrashIcon({ color, size = 16 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      strokeWidth={(1.7 * 16) / size}
    >
      <Path d="M2.4 4.2H13.6M6.2 4.2V2.6H9.8V4.2M3.8 4.2L4.6 13.4H11.4L12.2 4.2M6.6 7V10.8M9.4 7V10.8" />
    </StrokeIcon>
  );
}

/** The upload-arrow-out-of-a-box share glyph. */
export function ShareIcon({ color, size = 20 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      strokeWidth={(1.8 * 20) / size}
    >
      <Path d="M10 12.4V2.2M6.4 5.6L10 2L13.6 5.6" />
      <Path d="M6.8 8.2H5.2A1.6 1.6 0 0 0 3.6 9.8V16.2A1.6 1.6 0 0 0 5.2 17.8H14.8A1.6 1.6 0 0 0 16.4 16.2V9.8A1.6 1.6 0 0 0 14.8 8.2H13.2" />
    </StrokeIcon>
  );
}

export function DownloadIcon({ color, size = 22 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 22 22"
      strokeWidth={(1.8 * 22) / size}
    >
      <Path d="M11 3V13.6M6.8 9.6L11 13.8L15.2 9.6" />
      <Path d="M3.6 14.6V16.4A2 2 0 0 0 5.6 18.4H16.4A2 2 0 0 0 18.4 16.4V14.6" />
    </StrokeIcon>
  );
}

export function CopyIcon({ color, size = 22 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 22 22"
      strokeWidth={(1.8 * 22) / size}
    >
      <Rect x={7.4} y={7.4} width={11} height={11} rx={2.4} />
      <Path d="M14.6 4.4V4.2A1.8 1.8 0 0 0 12.8 2.4H5.2A1.8 1.8 0 0 0 3.4 4.2V11.8A1.8 1.8 0 0 0 5.2 13.6H5.4" />
    </StrokeIcon>
  );
}

export function ImageIcon({ color, size = 20 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      strokeWidth={(1.8 * 20) / size}
    >
      <Rect x={2.4} y={3.4} width={15.2} height={13.2} rx={2.6} />
      <Circle cx={7.2} cy={8} r={1.5} />
      <Path d="M3 14.6L7.4 10.8L10.6 13.4L13.4 11L17.2 14.2" />
    </StrokeIcon>
  );
}

export function ClockIcon({ color, size = 16 }: IconProps) {
  return (
    <StrokeIcon color={color} width={size} height={size} viewBox="0 0 16 16" strokeWidth={1.7}>
      <Circle cx={8} cy={8} r={6.2} />
      <Path d="M8 4.6V8L10.3 9.5" />
    </StrokeIcon>
  );
}

/** A loaded barbell, side on: the mark for the big barbell lifts. */
export function BarbellIcon({ color, size = 22 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      strokeWidth={(1.8 * 24) / size}
    >
      <Rect x={5} y={6} width={3} height={12} rx={1.2} />
      <Rect x={8} y={8.5} width={2.5} height={7} rx={1} />
      <Rect x={13.5} y={8.5} width={2.5} height={7} rx={1} />
      <Rect x={16} y={6} width={3} height={12} rx={1.2} />
      <Path d="M1.5 12H5M10.5 12H13.5M19 12H22.5" />
    </StrokeIcon>
  );
}

/** A barbell held overhead with an arrow pushing it up: overhead and shoulder presses. */
export function OverheadPressIcon({ color, size = 22 }: IconProps) {
  return (
    <StrokeIcon
      color={color}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      strokeWidth={(1.8 * 24) / size}
    >
      <Rect x={4.5} y={2.5} width={2.6} height={8} rx={1.1} />
      <Rect x={16.9} y={2.5} width={2.6} height={8} rx={1.1} />
      <Path d="M1.5 6.5H4.5M7.1 6.5H16.9M19.5 6.5H22.5" />
      <Path d="M12 21.5V11.5M8.5 15L12 11.5L15.5 15" />
    </StrokeIcon>
  );
}
