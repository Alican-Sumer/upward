const { getConfig } = require('@expo/config');

const profile = process.env.EAS_BUILD_PROFILE;
const platform = process.env.EAS_BUILD_PLATFORM;
if (profile && platform) {
  if (profile === 'production') process.env.EXPO_PUBLIC_UPWARD_ENV = 'production';
  const { exp } = getConfig(process.cwd());
  const id = platform === 'ios' ? exp.ios?.bundleIdentifier : exp.android?.package;
  if (!id || !exp.extra?.eas?.projectId) {
    throw new Error('Set the signed Upward app identifier and UPWARD_EAS_PROJECT_ID in this EAS environment.');
  }
  if (profile === 'production') {
    const required = [
      'EXPO_PUBLIC_FIREBASE_API_KEY', 'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN', 'EXPO_PUBLIC_FIREBASE_APP_ID',
      'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID', 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
      ...(platform === 'ios' ? ['EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID'] : []),
      platform === 'ios' ? 'EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY' : 'EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY',
    ];
    const missing = required.filter((name) => !process.env[name]?.trim());
    if (missing.length) throw new Error(`Missing production app configuration: ${missing.join(', ')}.`);
  }
}
