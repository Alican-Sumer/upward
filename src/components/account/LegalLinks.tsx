import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../providers/ThemeProvider';

const privacy = process.env.EXPO_PUBLIC_PRIVACY_URL;
const terms = process.env.EXPO_PUBLIC_TERMS_URL;

export function LegalLinks({ color }: { color?: string } = {}) {
  const { colors } = useTheme();
  const linkColor = color ?? colors.primary;
  return (
    <View style={styles.row}>
      {terms?.startsWith('https://') && (
        <Link href={terms as `https://${string}`} style={{ color: linkColor }}>Terms of service</Link>
      )}
      {privacy?.startsWith('https://') && (
        <Link href={privacy as `https://${string}`} style={{ color: linkColor }}>Privacy policy</Link>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 16 },
});
