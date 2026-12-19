export const brandGradient = ['#0045F5', '#007BF5', '#12B5F5'] as const;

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

  brandGradient,
  brandDeep: '#0045F5',
  brandAccent: '#0045F5',
  brandBorder: 'rgba(0, 123, 245, 0.28)',
  brandDashed: 'rgba(0, 69, 245, 0.35)',
  brandTint: 'rgba(0, 69, 245, 0.03)',
  brandSoft: 'rgba(0, 123, 245, 0.28)',

  danger: '#FF3B4E',
  dangerPressed: '#E52A3D',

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
