import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../components/providers/AuthProvider';
import { useTheme } from '../../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

export default function RankingsRoute() {
  const { profile } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = createStyles(colors);
  const leaderboardOptIn = profile?.socialSettings?.leaderboardOptIn === true;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 42, paddingBottom: insets.bottom + 110 }]}>
      <Text style={styles.eyebrow}>RANKINGS</Text>
      <Text accessibilityRole="header" style={styles.title}>
        {leaderboardOptIn ? 'Leaderboard coming soon' : 'Rankings are private'}
      </Text>
      <Text style={styles.body}>
        {leaderboardOptIn
          ? 'Your leaderboard choice is saved. Rankings will appear here when the community leaderboard is available.'
          : 'Leaderboard visibility is separate from social participation. You can opt in or out at any time.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/social-consent')}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Manage privacy choices</Text>
      </Pressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, gap: 16, backgroundColor: colors.background },
    eyebrow: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 1.8 },
    title: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 28, letterSpacing: -0.5 },
    body: { color: colors.icon, fontFamily: fonts.medium, fontSize: 15, lineHeight: 23 },
    button: { minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 18, backgroundColor: colors.primary },
    buttonText: { color: colors.onPrimary, fontFamily: fonts.semiBold, fontSize: 14 },
  });
}
