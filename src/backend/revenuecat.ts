import Purchases, { INTRO_ELIGIBILITY_STATUS, type PurchasesPackage } from 'react-native-purchases';
import { Platform } from 'react-native';

import { getFirebaseServices } from './firebase';

let operations: Promise<unknown> = Promise.resolve();

function enqueue<T>(operation: () => Promise<T>) {
  const result = operations.catch(() => {}).then(operation);
  operations = result;
  return result;
}

function requireCurrentAccount(uid: string) {
  if (getFirebaseServices().auth.currentUser?.uid !== uid) throw new Error('The signed-in account changed.');
}

async function configure(uid: string) {
  requireCurrentAccount(uid);
  if (Platform.OS === 'web') throw new Error('Purchases are available in the iOS and Android apps.');
  const testStoreApiKey = process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY?.trim();
  const platformApiKey = Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY
    : process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY;
  const apiKey = __DEV__ && testStoreApiKey ? testStoreApiKey : platformApiKey?.trim();
  if (!apiKey || (!__DEV__ && apiKey.startsWith('test_'))) {
    throw new Error('Subscriptions are unavailable in this build.');
  }

  if (!(await Purchases.isConfigured())) {
    Purchases.configure({ apiKey, appUserID: uid });
  } else if ((await Purchases.getAppUserID()) !== uid) {
    await Purchases.logIn(uid);
  }
  requireCurrentAccount(uid);
}

function forAccount<T>(uid: string, operation: () => Promise<T>) {
  return enqueue(async () => {
    await configure(uid);
    const result = await operation();
    requireCurrentAccount(uid);
    return result;
  });
}

export const getOfferingForAccount = (uid: string) => forAccount(uid, () => Purchases.getOfferings());
export function getEligibleTrialProducts(uid: string, productIds: string[]): Promise<string[]> {
  if (Platform.OS !== 'ios' || productIds.length === 0) return Promise.resolve([]);
  return forAccount(uid, async () => {
    const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility(productIds);
    return productIds.filter((id) =>
      eligibility[id]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE);
  });
}
export const purchaseForAccount = (uid: string, item: PurchasesPackage) =>
  forAccount(uid, () => Purchases.purchasePackage(item));
export const restoreForAccount = (uid: string) => forAccount(uid, () => Purchases.restorePurchases());
export const manageSubscriptionForAccount = (uid: string) => forAccount(uid, () => Purchases.showManageSubscriptions());

export function signOutRevenueCat() {
  return enqueue(async () => {
    if (Platform.OS !== 'web' && (await Purchases.isConfigured()) && !(await Purchases.isAnonymous())) {
      await Purchases.logOut();
    }
  });
}
