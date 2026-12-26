import { Redirect } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { BrandFill } from '../components/common/BrandFill';
import { PaywallScreen } from '../components/onboarding/FinishScreens';
import { useAuth } from '../components/providers/AuthProvider';

/** Get Full Access, between finishing onboarding and the app. */
export default function PaywallRoute() {
  const { hasAccess, user } = useAuth();
  // Subscribed, restored or skipped for testing: on into the app.
  if (hasAccess) return <Redirect href="/workout" />;
  return (
    <View style={styles.root}>
      <BrandFill style={StyleSheet.absoluteFill} />
      <PaywallScreen key={user?.uid} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
