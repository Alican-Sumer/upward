import { LinearGradient } from 'expo-linear-gradient';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '../providers/ThemeProvider';

/**
 * The brand gradient run corner to corner. Shared by the Start Workout options, the wash
 * that follows a tap, and the active workout background, so they all line up seamlessly.
 * It follows the theme, so inside Party Queue it turns pink.
 */
export function BrandFill({ style }: { style: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <LinearGradient
      colors={colors.brandGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={style}
    />
  );
}
