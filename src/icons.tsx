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

export function Moon({ color }: { color: string }) {
  return (
    <Svg width={22.5} height={34} viewBox="990 110 203 308">
      <Path fill={color} d="M1192 118A153 153 0 1 0 1192 410A155 155 0 0 1 1192 118Z" />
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

export function SearchIcon({ color, size = 16, strokeWidth = 2 }: IconProps & { strokeWidth?: number }) {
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

export function GlobeIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="62 796 264 264" strokeWidth={21}>
      <Circle cx={194} cy={928} r={120} />
      <Path d="M134 826V842C134 865 150 880 172 880C190 880 196 892 196 906C196 918 205 928 218 928C231 928 240 918 240 906C240 890 250 880 266 880H302" />
      <Path d="M76 916H108C124 916 134 926 134 942C134 962 146 974 160 976C174 978 182 988 182 1004V1046" />
      <Path d="M230 1042V990C230 972 240 964 256 964H306" />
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

export function ProfileIcon({ color }: IconProps) {
  return (
    <StrokeIcon color={color} width={22} height={22} viewBox="0 0 22 22" strokeWidth={1.75}>
      <Circle cx={11} cy={5.4} r={4.4} />
      <Path d="M11 12.9C6.2 12.9 2.7 15 2.7 17.9C2.7 20.4 5.6 21.1 11 21.1C16.4 21.1 19.3 20.4 19.3 17.9C19.3 15 15.8 12.9 11 12.9Z" />
    </StrokeIcon>
  );
}
