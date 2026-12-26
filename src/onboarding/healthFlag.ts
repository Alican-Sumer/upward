/**
 * Apple Health / Health Connect is switched off until the full integration ships. While false,
 * onboarding skips the Connect step and Settings hides the Health section.
 *
 * HealthKit is also out of the iOS build for now (App Review rejects the entitlement without a
 * visible Health feature). To bring it back: reinstall @kingstinct/react-native-healthkit and
 * react-native-nitro-modules, restore its config plugin in app.json and src/onboarding/health.ios.ts
 * (both at commit 3925960), then set this to true and make a new build.
 */
export const HEALTH_ENABLED = false;
