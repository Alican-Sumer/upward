export const colors = {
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

  // Upward brand gradient, applied top to bottom.
  brandGradient: ['#0045F5', '#007BF5', '#12B5F5'] as const,
  brandDeep: '#0045F5',

  // Destructive or ending actions, like finishing a workout.
  danger: '#FF3B4E',
  dangerPressed: '#E52A3D',
};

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
