import { Link } from 'expo-router';
import type { PurchasesPackage } from 'react-native-purchases';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getOfferingForAccount, manageSubscriptionForAccount, purchaseForAccount, restoreForAccount } from '../backend/revenuecat';
import { LegalLinks } from '../components/account/LegalLinks';
import { useAuth } from '../components/providers/AuthProvider';
import { useTheme } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

const PREMIUM_SYNC_PENDING_MESSAGE =
  'Your purchase was received. If access is still pending, refresh it in a moment.';

export default function PaywallRoute() {
  const mobile = Platform.OS !== 'web';
  const insets = useSafeAreaInsets();
  const { user, hasPremium, refreshEntitlements } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPackage, setBusyPackage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [purchasePendingSync, setPurchasePendingSync] = useState(false);

  useEffect(() => {
    if (!mobile) return;
    let active = true;
    async function loadOffering() {
      try {
        if (!user) throw new Error('Sign in before starting a subscription.');
        const offerings = await getOfferingForAccount(user.uid);
        if (active) {
          setPackages(offerings.current?.availablePackages ?? []);
          if (!offerings.current) {
            setErrorMessage('Subscription plans are not configured in RevenueCat yet.');
          }
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Subscription plans could not be loaded. Please try again.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadOffering();
    return () => {
      active = false;
    };
  }, [mobile, user]);

  async function purchase(selectedPackage: PurchasesPackage) {
    if (!user || busyPackage) return;
    setBusyPackage(selectedPackage.identifier);
    setErrorMessage(null);
    setPurchasePendingSync(false);
    try {
      const { customerInfo } = await purchaseForAccount(user.uid, selectedPackage);
      if (!customerInfo.entitlements.active.premium) {
        throw new Error(
          'The purchase did not activate the "premium" entitlement. Check that this product is attached to "premium" in RevenueCat.',
        );
      }
      const entitlementSynced = await refreshEntitlements();
      setPurchasePendingSync(!entitlementSynced);
      if (!entitlementSynced) setErrorMessage(PREMIUM_SYNC_PENDING_MESSAGE);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'userCancelled' in error &&
        error.userCancelled === true
      ) {
        return;
      }
      setErrorMessage(error instanceof Error ? error.message : 'Purchase could not be completed.');
    } finally {
      setBusyPackage(null);
    }
  }

  async function restore() {
    if (!user || busyPackage) return;
    setBusyPackage('restore');
    setErrorMessage(null);
    setPurchasePendingSync(false);
    try {
      const customerInfo = await restoreForAccount(user.uid);
      if (!customerInfo.entitlements.active.premium) {
        throw new Error('No active Upward subscription was found for this store account.');
      }
      const entitlementSynced = await refreshEntitlements();
      setPurchasePendingSync(!entitlementSynced);
      if (!entitlementSynced) setErrorMessage(PREMIUM_SYNC_PENDING_MESSAGE);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Purchases could not be restored.');
    } finally {
      setBusyPackage(null);
    }
  }

  async function refreshAccess() {
    if (busyPackage) return;
    setBusyPackage('refresh');
    setErrorMessage(null);
    try {
      const entitlementSynced = await refreshEntitlements(purchasePendingSync);
      if (entitlementSynced) setPurchasePendingSync(false);
      else setErrorMessage(purchasePendingSync ? PREMIUM_SYNC_PENDING_MESSAGE : 'No active Upward subscription was found.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Subscription status could not be refreshed.');
    } finally {
      setBusyPackage(null);
    }
  }

  async function manageSubscription() {
    setErrorMessage(null);
    try {
      if (user) await manageSubscriptionForAccount(user.uid);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Subscription settings could not be opened.');
    }
  }

  if (hasPremium) return null;

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 34, paddingBottom: insets.bottom + 28 }]}
      style={styles.screen}
    >
      <Text style={styles.eyebrow}>UPWARD PREMIUM</Text>
      <Text accessibilityRole="header" style={styles.title}>Train with your full plan</Text>
      <Text style={styles.subtitle}>
        Choose a plan to see the billing period, renewal price, and any introductory offer available to your store account.
      </Text>

      <View style={styles.featureList}>
        {[
          'Save your own routines',
          'Log workouts and sync across devices',
        ].map((feature) => (
          <View key={feature} style={styles.feature}>
            <Text style={styles.check}>✓</Text>
            <Text style={styles.featureText}>{feature}</Text>
          </View>
        ))}
      </View>

      {mobile && (loading ? (
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      ) : (
        <View style={styles.packages}>
          {packages.map((item) => (
            <Pressable
              key={item.identifier}
              accessibilityRole="button"
              disabled={busyPackage !== null}
              onPress={() => void purchase(item)}
              style={[styles.package, busyPackage === item.identifier && styles.packageSelected]}
            >
              <View style={styles.packageCopy}>
                <Text style={styles.packageTitle}>{item.product.title}</Text>
                <Text style={styles.packageDetail}>{item.product.description}</Text>
              </View>
              <Text style={styles.price}>{item.product.priceString}</Text>
            </Pressable>
          ))}
          {packages.length === 0 && !errorMessage && (
            <Text style={styles.help}>No subscription plans are available right now.</Text>
          )}
        </View>
      ))}

      {!mobile && <Text style={styles.help}>Subscribe in the iOS or Android app.</Text>}
      {purchasePendingSync && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            Purchase confirmed. Waiting for Firebase to sync your premium access.
          </Text>
          <Pressable accessibilityRole="button" disabled={busyPackage !== null} onPress={() => void refreshAccess()} style={styles.linkButton}>
            <Text style={styles.linkText}>Refresh access</Text>
          </Pressable>
        </View>
      )}
      {errorMessage && <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>}

      {mobile && (
        <>
          <Pressable accessibilityRole="button" disabled={busyPackage !== null}
            onPress={() => void restore()} style={styles.secondaryButton}>
            {busyPackage === 'restore'
              ? <ActivityIndicator color={colors.primary} />
              : <Text style={styles.secondaryText}>Restore purchases</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void manageSubscription()} style={styles.linkButton}>
            <Text style={styles.linkText}>Manage subscription</Text>
          </Pressable>
        </>
      )}
      {!purchasePendingSync && (
        <Pressable accessibilityRole="button" disabled={busyPackage !== null} onPress={() => void refreshAccess()} style={styles.linkButton}>
          <Text style={styles.linkText}>Check subscription access</Text>
        </Pressable>
      )}
      <Link href="/my-workouts" style={styles.linkText}>View or export workout history</Link>
      <Link href="/account" style={styles.linkText}>Account settings</Link>
      <LegalLinks />
    </ScrollView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 16 },
    eyebrow: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 1.8 },
    title: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 30, letterSpacing: -0.8 },
    subtitle: { color: colors.icon, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 },
    featureList: { gap: 12, paddingVertical: 8 },
    feature: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    check: { color: colors.success, fontSize: 17, fontWeight: '700' },
    featureText: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
    spinner: { marginVertical: 24 },
    packages: { gap: 10 },
    package: { minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
    packageSelected: { borderColor: colors.primary },
    packageCopy: { flex: 1, gap: 4 },
    packageTitle: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
    packageDetail: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12 },
    price: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
    secondaryButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 17, borderWidth: 1, borderColor: colors.surfaceBorder },
    secondaryText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 14 },
    linkButton: { alignSelf: 'center', padding: 8 },
    linkText: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 13 },
    help: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18, textAlign: 'center' },
    notice: { padding: 12, borderRadius: 14, backgroundColor: colors.tile, alignItems: 'center' },
    noticeText: { color: colors.text, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center' },
    error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  });
}
