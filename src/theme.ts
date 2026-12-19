export const brandGradient = ['#0045F5', '#007BF5', '#12B5F5'] as const;
/** Party Queue's pink, used everywhere the brand blue would be during a party workout. */
export const partyGradient = ['#E0106D', '#FF3D96', '#FF7DBE'] as const;
type Gradient = readonly [string, string, ...string[]];
/** Confetti for party moments: mostly white, with a little pink. */
export const partyConfetti = [
  '#FFFFFF',
  '#FFFFFF',
  'rgba(255, 255, 255, 0.75)',
  '#FFD1E6',
  '#FFA6CF',
];

export const lightColors = {
  text: '#15181D',
  icon: '#7C838E',
  iconFaint: '#9AA1AB',

  background: '#FFFFFF',

  surface: '#FFFFFF',
  surfaceBorder: 'rgba(21, 40, 70, 0.08)',
  tile: '#F0F5FB',
  tilePressed: '#E3EBF5',
  tabActive: '#E9EDF3',

  primary: '#3F8EF8',
  primaryPressed: '#2F7DE6',
  primaryRim: '#7FE3FF',
  onPrimary: '#FFFFFF',
  onPrimaryMuted: 'rgba(255, 255, 255, 0.72)',

  brandGradient: brandGradient as Gradient,
  brandDeep: '#0045F5',
  brandAccent: '#0045F5',
  brandBorder: 'rgba(0, 123, 245, 0.28)',
  brandDashed: 'rgba(0, 69, 245, 0.35)',
  brandTint: 'rgba(0, 69, 245, 0.03)',
  brandSoft: 'rgba(0, 123, 245, 0.28)',
  // The glow under brand-filled buttons and cards.
  brandShadow: '0 12px 32px rgba(0, 69, 245, 0.28)',
  // The frosted bubble the after-set cheers pop up in.
  cheerTint: 'rgba(0, 72, 235, 0.55)',
  cheerShadow: '0 12px 32px rgba(0, 40, 140, 0.3)',
  // Darkens the screen behind a dialog on a brand-colored background.
  scrim: 'rgba(0, 18, 64, 0.32)',

  danger: '#FF3B4E',
  dangerPressed: '#E52A3D',
  // An outline for red buttons, for backgrounds red alone doesn't stand out against.
  dangerRing: 'transparent',
  dangerShadow: 'rgba(255, 59, 78, 0.35)',

  // Positive, wrapping-up actions, like finishing an exercise.
  success: '#16C26B',
  successPressed: '#10A95C',
};

export const darkColors = {
  ...lightColors,
  text: '#F3F6FA',
  icon: '#A8B2C0',
  iconFaint: '#7F8B9B',

  background: '#0B1018',

  surface: '#141C27',
  surfaceBorder: 'rgba(219, 231, 248, 0.12)',
  tile: '#1A2635',
  tilePressed: '#26364A',
  tabActive: '#26364B',

  primary: '#286DCE',
  primaryPressed: '#2157A4',
  brandAccent: '#8CBDFF',
  brandBorder: 'rgba(140, 188, 255, 0.4)',
  brandDashed: 'rgba(140, 188, 255, 0.55)',
  brandTint: 'rgba(140, 188, 255, 0.1)',
  brandSoft: 'rgba(90, 160, 255, 0.4)',
};

/** The brand colors swapped for Party Queue pink. Everything else stays as it is. */
export function partyColors(colors: ThemeColors, isDark: boolean): ThemeColors {
  return {
    ...colors,
    brandGradient: partyGradient,
    brandDeep: '#E0106D',
    primaryRim: '#FFB8DA',
    brandShadow: '0 12px 32px rgba(224, 16, 109, 0.28)',
    cheerTint: 'rgba(214, 12, 104, 0.55)',
    cheerShadow: '0 12px 32px rgba(120, 0, 50, 0.3)',
    scrim: 'rgba(70, 0, 32, 0.32)',
    // Red sits too close to pink, so red buttons get a white ring and a deeper red.
    danger: '#E8162B',
    dangerPressed: '#C70F22',
    dangerRing: 'rgba(255, 255, 255, 0.95)',
    dangerShadow: 'rgba(90, 0, 30, 0.38)',
    ...(isDark
      ? {
          primary: '#D02A7A',
          primaryPressed: '#A9215F',
          brandAccent: '#FF9CCB',
          brandBorder: 'rgba(255, 156, 203, 0.4)',
          brandDashed: 'rgba(255, 156, 203, 0.55)',
          brandTint: 'rgba(255, 156, 203, 0.1)',
          brandSoft: 'rgba(255, 110, 180, 0.4)',
        }
      : {
          primary: '#FF3D96',
          primaryPressed: '#E62F86',
          brandAccent: '#E0106D',
          brandBorder: 'rgba(255, 61, 150, 0.3)',
          brandDashed: 'rgba(224, 16, 109, 0.35)',
          brandTint: 'rgba(224, 16, 109, 0.03)',
          brandSoft: 'rgba(255, 61, 150, 0.3)',
        }),
  };
}

export type ThemeColors = typeof lightColors;
export type ThemePreference = 'system' | 'light' | 'dark';

export const fonts = {
  medium: 'Inter_500Medium',
  semiBold: 'Inter_600SemiBold',
  display: 'Inter_900Black_Italic',
};

export const shadows = {
  card: '0 14px 36px rgba(40, 78, 128, 0.14), 0 2px 6px rgba(40, 78, 128, 0.05)',
  brand: '0 12px 32px rgba(0, 69, 245, 0.28)',
  floating: '0 8px 24px rgba(40, 78, 128, 0.13), 0 1px 3px rgba(40, 78, 128, 0.06)',
};
