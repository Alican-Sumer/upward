import { StyleSheet, Text, View } from 'react-native';

import { CheckIcon } from '../common/icons';
import { HapticPressable } from '../common/HapticPressable';
import { useTheme } from '../providers/ThemeProvider';
import { fonts } from '../../theme';

type Props = {
  accepted: boolean;
  onToggle: (next: boolean) => void;
  /** 'brand' renders white text/border for use on the blue onboarding background. */
  tone?: 'surface' | 'brand';
};

/**
 * Mandatory Guideline 1.2 zero-tolerance EULA / Terms agreement checkbox presented before
 * sign-up or login completes. Always starts unchecked; users must actively opt in.
 */
export function TermsAgreement({ accepted, onToggle, tone = 'surface' }: Props) {
  const { colors } = useTheme();
  const onBrand = tone === 'brand';

  return (
    <HapticPressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: accepted }}
      accessibilityLabel="I agree to the Terms of Use and Privacy Policy. Upward has zero tolerance for objectionable content or abusive users."
      onPress={() => onToggle(!accepted)}
      style={styles.row}
    >
      <View
        style={[
          styles.box,
          {
            borderColor: onBrand
              ? accepted
                ? '#FFFFFF'
                : 'rgba(255, 255, 255, 0.72)'
              : accepted
                ? colors.primary
                : colors.iconFaint,
            backgroundColor: accepted
              ? onBrand
                ? '#FFFFFF'
                : colors.primary
              : 'transparent',
          },
        ]}
      >
        {accepted && <CheckIcon color={onBrand ? '#0045F5' : colors.onPrimary} size={12} />}
      </View>
      <Text
        style={[
          styles.text,
          { color: onBrand ? 'rgba(255, 255, 255, 0.9)' : colors.icon },
        ]}
        maxFontSizeMultiplier={1.2}
      >
        I agree to the Terms of Use and Privacy Policy. Upward has zero tolerance for objectionable
        content or abusive users.
      </Text>
    </HapticPressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  box: {
    width: 22,
    height: 22,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 1.75,
  },
  text: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
  },
});
