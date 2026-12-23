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
  // The Workout home screen, which is mostly open space: a touch lifted at night so it reads
  // as deep navy rather than a black void.
  homeBackground: '#FFFFFF',

  surface: '#FFFFFF',
  surfaceBorder: 'rgba(21, 40, 70, 0.08)',
  tile: '#F0F5FB',
  tilePressed: '#E3EBF5',
  tabActive: '#E9EDF3',
  // The underline of a bare text field before anything is typed.
  inputRule: '#DCE3EE',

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

  // Gold highlight for progressive overload level-up targets.
  gold: '#D99100',
  goldText: '#8A5A00',
  goldTint: 'rgba(245, 179, 1, 0.14)',
  goldBorder: 'rgba(217, 145, 0, 0.5)',
  goldShadow: '0 6px 18px rgba(245, 179, 1, 0.28)',

  // Depth for cards and floating controls. Light mode lifts white off white with a soft blue
  // shadow; dark mode swaps in a lit top rim and a deeper glow, so cards still read as raised.
  cardShadow: '0 14px 36px rgba(40, 78, 128, 0.14), 0 2px 6px rgba(40, 78, 128, 0.05)',
  floatingShadow: '0 8px 24px rgba(40, 78, 128, 0.13), 0 1px 3px rgba(40, 78, 128, 0.06)',
};

/**
 * Dark mode is the same design at night: the brand gradients, glows and white-on-brand
 * buttons stay as they are, and the white surfaces become deep, cool navy lit from above.
 */
export const darkColors: typeof lightColors = {
  ...lightColors,
  text: '#F2F6FF',
  icon: '#9AA8C6',
  iconFaint: '#6E7C9C',

  background: '#050A18',
  homeBackground: '#0B1530',

  surface: '#0D1630',
  surfaceBorder: 'rgba(140, 180, 255, 0.14)',
  tile: '#152246',
  tilePressed: '#1D2D5A',
  tabActive: '#1C2B55',
  inputRule: '#22325E',

  brandAccent: '#7DB6FF',
  gold: '#FFC83D',
  goldText: '#FFD966',
  goldTint: 'rgba(255, 200, 61, 0.16)',
  goldBorder: 'rgba(255, 200, 61, 0.52)',
  goldShadow: '0 6px 20px rgba(255, 196, 0, 0.3)',
  brandBorder: 'rgba(90, 160, 255, 0.4)',
  brandDashed: 'rgba(110, 170, 255, 0.5)',
  brandTint: 'rgba(30, 110, 255, 0.1)',
  brandSoft: 'rgba(60, 140, 255, 0.45)',
  // Glows read brighter against navy, so they get a little more color to stay as present.
  brandShadow: '0 12px 36px rgba(0, 92, 255, 0.42)',
  cheerShadow: '0 12px 32px rgba(0, 8, 40, 0.5)',
  scrim: 'rgba(0, 6, 26, 0.5)',
  dangerShadow: 'rgba(255, 59, 78, 0.4)',

  cardShadow:
    'inset 0 1px 0 rgba(180, 210, 255, 0.1), 0 16px 40px rgba(0, 2, 14, 0.6), 0 0 32px rgba(0, 90, 255, 0.08)',
  floatingShadow:
    'inset 0 1px 0 rgba(180, 210, 255, 0.12), 0 8px 24px rgba(0, 2, 14, 0.55), 0 1px 3px rgba(0, 2, 14, 0.4)',
};

/** The brand colors swapped for Party Queue pink. Everything else stays as it is. */
export function partyColors(colors: ThemeColors, isDark: boolean): ThemeColors {
  return {
    ...colors,
    brandGradient: partyGradient,
    brandDeep: '#E0106D',
    primaryRim: '#FFB8DA',
    brandShadow: isDark
      ? '0 12px 36px rgba(255, 40, 140, 0.38)'
      : '0 12px 32px rgba(224, 16, 109, 0.28)',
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
          primary: '#FF3D96',
          primaryPressed: '#E62F86',
          brandAccent: '#FF8CC4',
          brandBorder: 'rgba(255, 110, 180, 0.42)',
          brandDashed: 'rgba(255, 130, 190, 0.55)',
          brandTint: 'rgba(255, 61, 150, 0.1)',
          brandSoft: 'rgba(255, 80, 165, 0.45)',
          scrim: 'rgba(30, 0, 16, 0.5)',
          dangerShadow: 'rgba(60, 0, 20, 0.5)',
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
