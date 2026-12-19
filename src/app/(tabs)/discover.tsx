import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../components/providers/AuthProvider';
import { useTheme } from '../../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

export default function DiscoverRoute() {
  const { profile } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = createStyles(colors);
  const optedIn = profile?.socialSettings?.optedIn === true;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 42, paddingBottom: insets.bottom + 110 }]}>
      <Text style={styles.eyebrow}>DISCOVER</Text>
      <Text accessibilityRole="header" style={styles.title}>
        {optedIn ? 'Your social profile is active' : 'Train alongside others'}
      </Text>
      <Text style={styles.body}>
        {optedIn
          ? 'Your account is opted in, but your workouts stay private unless you choose to share an individual workout. Social discovery is being connected.'
          : 'Joining is optional. Your name and workouts stay private and cannot be searched until you opt in.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/social-consent')}
        style={styles.button}
      >
        <Text style={styles.buttonText}>{optedIn ? 'Manage social privacy' : 'Choose social settings'}</Text>
      </Pressable>
      {!optedIn && (
        <Text style={styles.privacyNote}>
          Joining social and appearing on leaderboards are separate choices.
        </Text>
      )}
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
    privacyNote: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 },
  });
}
