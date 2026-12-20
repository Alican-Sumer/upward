import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';

export async function configureRevenueCatForUser(uid: string) {
  if (Platform.OS === 'web') {
    throw new Error('Purchases can be started in the iOS or Android app; web purchases are not enabled.');
  }

  const testStoreApiKey = process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY?.trim();
  const apiKey =
    __DEV__ && testStoreApiKey
      ? testStoreApiKey
      : Platform.OS === 'ios'
        ? process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY
        : process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY;
  if (!apiKey?.trim()) {
    throw new Error('RevenueCat is not configured for this store. Add the public SDK key before testing purchases.');
  }

  if (!(await Purchases.isConfigured())) {
    Purchases.configure({ apiKey, appUserID: uid });
    return;
  }

  if ((await Purchases.getAppUserID()) !== uid) {
    await Purchases.logIn(uid);
  }
}

export async function signOutRevenueCat() {
  if (await Purchases.isConfigured()) await Purchases.logOut();
}
