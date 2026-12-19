import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChevronRightIcon, SettingsIcon } from '../../components/common/icons';
import { HapticPressable } from '../../components/common/HapticPressable';
import { useTheme, useThemedStyles } from '../../components/providers/ThemeProvider';
import { fonts, shadows, type ThemeColors } from '../../theme';

export default function ProfileRoute() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 18 }]}>
      <Text accessibilityRole="header" style={styles.title}>
        Profile
      </Text>
      <Link href="/settings" asChild>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          style={({ pressed }) => [styles.settingsLink, pressed && styles.settingsLinkPressed]}
        >
          <View style={styles.settingsIcon}>
            <SettingsIcon color={colors.brandAccent} />
          </View>
          <View style={styles.settingsCopy}>
            <Text style={styles.settingsTitle}>Settings</Text>
            <Text style={styles.settingsDescription}>Appearance and app preferences</Text>
          </View>
          <ChevronRightIcon color={colors.icon} />
        </HapticPressable>
      </Link>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background },
    title: {
      marginBottom: 24,
      fontFamily: fonts.semiBold,
      fontSize: 28,
      letterSpacing: -0.8,
      color: colors.text,
    },
    settingsLink: {
      minHeight: 76,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: shadows.floating,
    },
    settingsLinkPressed: { backgroundColor: colors.tilePressed },
    settingsIcon: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.tile,
    },
    settingsCopy: { flex: 1, gap: 4 },
    settingsTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
    settingsDescription: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
  });
}
