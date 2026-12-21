import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../components/providers/ThemeProvider';

export default function RankingsRoute() {
  const { colors } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Rankings are coming later</Text>
      <Text style={{ color: colors.icon }}>Track your own sessions in My Workouts.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, gap: 8 },
  title: { fontSize: 25, fontWeight: '700' },
});
