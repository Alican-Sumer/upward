const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { parseEnv } = require('node:util');

const [target, ...expoArguments] = process.argv.slice(2);
const root = path.resolve(__dirname, '..');

try {
  if (!['spark', 'emulator'].includes(target)) throw new Error('Choose spark or emulator.');
  const source = target === 'spark' ? '.env.local' : '.env.example';
  const config = parseEnv(readFileSync(path.join(root, source), 'utf8'));
  const spark = target === 'spark';
  if (spark && (config.EXPO_PUBLIC_FIREBASE_PROJECT_ID !== 'upward-dev-1259d' ||
    config.EXPO_PUBLIC_USE_FIREBASE_EMULATORS !== 'false')) {
    throw new Error('Set .env.local to the Upward Dev Web SDK configuration with Firebase emulators disabled.');
  }
  if (!spark && (config.EXPO_PUBLIC_FIREBASE_PROJECT_ID !== 'demo-upward' ||
    config.EXPO_PUBLIC_USE_FIREBASE_EMULATORS !== 'true')) {
    throw new Error('Restore the demo-upward emulator settings in .env.example.');
  }

  const testStoreKey = spark ? '' : (process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY?.trim() ?? '');
  if (testStoreKey && !testStoreKey.startsWith('test_')) {
    throw new Error('Use a RevenueCat Test Store key (test_) with the emulator.');
  }

  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.startsWith('EXPO_PUBLIC_') && !key.startsWith('UPWARD_')));
  const result = spawnSync(process.execPath, [require.resolve('expo/bin/cli'), 'start', ...expoArguments], {
    cwd: root,
    env: {
      ...inherited,
      ...config,
      EXPO_NO_DOTENV: '1',
      EXPO_PUBLIC_UPWARD_ENV: 'development',
      EXPO_PUBLIC_UPWARD_SPARK_PREVIEW: String(spark),
      EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY: testStoreKey,
      ...(process.env.UPWARD_EMULATOR_HOST && !spark
        ? { EXPO_PUBLIC_FIREBASE_EMULATOR_HOST: process.env.UPWARD_EMULATOR_HOST }
        : {}),
    },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
