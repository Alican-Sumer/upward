import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { workoutStreak } from '../../workoutDays';
import { HapticPressable } from '../common/HapticPressable';
import { ChevronRightIcon, DumbbellIcon, SettingsIcon } from '../common/icons';
import { TAB_BAR_HEIGHT, tabBarBottomOffset } from '../navigation/TabBar';
import { useAuth } from '../providers/AuthProvider';
import { useTheme } from '../providers/ThemeProvider';
import { useWorkoutDays } from '../providers/useWorkoutDays';

export function ProfileScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const summary = useWorkoutDays();
  const name = profile?.displayName || user?.displayName || 'Your profile';
  const count = summary?.count ?? 0;
  const streak = summary ? workoutStreak(summary.days, new Date()) : 0;

  return (
    <ScrollView style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ paddingBottom: tabBarBottomOffset(insets.bottom) + TAB_BAR_HEIGHT + 24 }}>
      <View style={[styles.hero, { paddingTop: insets.top + 12 }]}>
        <LinearGradient colors={colors.brandGradient} style={StyleSheet.absoluteFill} />
        <HapticPressable accessibilityRole="button" accessibilityLabel="Settings" style={styles.settings}
          onPress={() => router.push('/settings')}>
          <SettingsIcon color={colors.onPrimary} />
        </HapticPressable>
        <Text accessibilityRole="header" style={[styles.name, { color: colors.onPrimary }]}>{name}</Text>
        {user?.email && <Text style={{ color: colors.onPrimary }}>{user.email}</Text>}
        <Text style={[styles.summary, { color: colors.onPrimary }]}>
          {count} {count === 1 ? 'workout' : 'workouts'} · {streak} {streak === 1 ? 'day' : 'days'} in a row
        </Text>
      </View>
      <HapticPressable accessibilityRole="button" onPress={() => router.push('/my-workouts')}
        style={[styles.history, { backgroundColor: colors.surface }]}>
        <DumbbellIcon color={colors.primary} />
        <Text style={[styles.historyTitle, { color: colors.text }]}>My Workouts</Text>
        <ChevronRightIcon color={colors.icon} />
      </HapticPressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 24, paddingBottom: 28, gap: 10, overflow: 'hidden', borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  settings: { alignSelf: 'flex-end', padding: 10 },
  name: { fontWeight: '800', fontSize: 32 },
  summary: { fontSize: 16, marginTop: 8 },
  history: { margin: 18, padding: 16, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  historyTitle: { flex: 1, fontWeight: '700', fontSize: 17 },
});
