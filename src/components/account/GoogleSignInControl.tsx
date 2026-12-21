import { Pressable, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { googleConfigured } from '../../backend/googleCredential';

type ButtonStyles = Record<'secondaryButton' | 'disabled', StyleProp<ViewStyle>>
  & Record<'secondaryButtonText', StyleProp<TextStyle>>;

type Props = {
  busy: boolean;
  label?: string;
  onPress: () => void;
  styles: ButtonStyles;
};

export function GoogleSignInControl({ busy, label = 'Continue with Google', onPress, styles }: Props) {
  const disabled = busy || !googleConfigured;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.secondaryButton, disabled && styles.disabled]}>
      <Text style={styles.secondaryButtonText}>
        {googleConfigured ? label : 'Google sign-in unavailable in this build'}
      </Text>
    </Pressable>
  );
}
