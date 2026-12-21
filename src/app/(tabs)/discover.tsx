import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../components/providers/ThemeProvider';

export default function DiscoverRoute() {
  const { colors } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Discover is coming later</Text>
      <Text style={{ color: colors.icon }}>Your workout sessions are private.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, gap: 8 },
  title: { fontSize: 25, fontWeight: '700' },
});
