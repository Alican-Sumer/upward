import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '../providers/ThemeProvider';

const privacy = process.env.EXPO_PUBLIC_PRIVACY_URL;
const terms = process.env.EXPO_PUBLIC_TERMS_URL;
const supportUrl = process.env.EXPO_PUBLIC_SUPPORT_URL;
const supportEmail = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || 'support@upward.app';

export function LegalLinks({
  color,
  includeSupport = true,
}: {
  color?: string;
  includeSupport?: boolean;
} = {}) {
  const { colors } = useTheme();
  const linkColor = color ?? colors.primary;
  const supportHref = supportUrl?.startsWith('https://')
    ? (supportUrl as `https://${string}`)
    : (`mailto:${supportEmail}` as `mailto:${string}`);
  return (
    <View style={styles.row}>
      {terms?.startsWith('https://') && (
        <Link href={terms as `https://${string}`} style={{ color: linkColor }}>Terms of service</Link>
      )}
      {privacy?.startsWith('https://') && (
        <Link href={privacy as `https://${string}`} style={{ color: linkColor }}>Privacy policy</Link>
      )}
      {includeSupport && (
        <Link href={supportHref} style={{ color: linkColor }}>Support</Link>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 16 },
});
