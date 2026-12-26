const environment = process.env.EXPO_PUBLIC_UPWARD_ENV;
const iosBundleId = process.env.UPWARD_IOS_BUNDLE_ID?.trim();
const androidPackage = process.env.UPWARD_ANDROID_PACKAGE?.trim();
const easProjectId = process.env.UPWARD_EAS_PROJECT_ID?.trim();
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
const owner = process.env.UPWARD_EXPO_OWNER?.trim();

function requireProductionConfiguration() {
  if (process.env.EXPO_PUBLIC_UPWARD_SPARK_PREVIEW === 'true') {
    throw new Error('Spark preview is for development builds only.');
  }
  const firebaseProject = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  if (!firebaseProject || firebaseProject.startsWith('demo-') || firebaseProject === 'upward-dev-1259d' ||
      process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS !== 'false') {
    throw new Error('Production must explicitly use a dedicated Sevel Firebase project.');
  }
  if (process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY ||
      [process.env.EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY, process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY]
        .some((key) => key?.trim().startsWith('test_'))) {
    throw new Error('Remove Test Store credentials from the production environment.');
  }
  for (const name of ['EXPO_PUBLIC_PRIVACY_URL', 'EXPO_PUBLIC_TERMS_URL', 'EXPO_PUBLIC_SUPPORT_URL']) {
    if (!process.env[name]?.startsWith('https://')) {
      throw new Error(`Set ${name} to the published Sevel HTTPS page before building production.`);
    }
  }
}

module.exports = ({ config }) => {
  if (environment === 'production') requireProductionConfiguration();

  return {
    ...config,
    ...(owner ? { owner } : {}),
    ...(easProjectId ? { extra: { ...config.extra, eas: { projectId: easProjectId } } } : {}),
    plugins: [
      ...(config.plugins ?? []),
      ...(googleIosClientId ? [['@react-native-google-signin/google-signin', {
        iosUrlScheme: googleIosClientId.split('.').reverse().join('.'),
      }]] : []),
    ],
    ios: { ...config.ios, ...(iosBundleId ? { bundleIdentifier: iosBundleId } : {}) },
    android: { ...config.android, ...(androidPackage ? { package: androidPackage } : {}) },
  };
};
