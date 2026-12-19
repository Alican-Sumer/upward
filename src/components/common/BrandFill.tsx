import { LinearGradient } from 'expo-linear-gradient';
import type { StyleProp, ViewStyle } from 'react-native';

import { brandGradient } from '../../theme';

/**
 * The brand gradient run corner to corner. Shared by the Start Workout options, the wash
 * that follows a tap, and the active workout background, so they all line up seamlessly.
 */
export function BrandFill({ style }: { style: StyleProp<ViewStyle> }) {
  return (
    <LinearGradient
      colors={brandGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={style}
    />
  );
}
