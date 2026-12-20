# Backend Setup Runbook: Firebase + RevenueCat

## Current state

The repository already has Firebase JS SDK initialization, Auth/Firestore/Functions client setup, Firestore rules and indexes, callable Functions, RevenueCat SDK wiring, and emulator configuration. Live Firebase and RevenueCat projects, store products, credentials, and the Function Kit webhook still need to be provisioned.

The app expects Functions in `us-east4`, Firebase Auth custom claims named `revenueCatEntitlements`, and the RevenueCat entitlement identifier `premium`. Its paywall reads the current RevenueCat offering. Firebase UIDs must be used as RevenueCat App User IDs.

## 1. Prepare accounts, IDs, and tooling

1. Have access to Firebase/Google Cloud, Apple Developer and App Store Connect, Google Play Console, RevenueCat, and Expo Build if cloud development builds will be used.
2. Choose a stable iOS bundle identifier and Android application ID. **Neither is currently set in `app.json`**; set them before registering the native apps, configuring OAuth, or creating store products. Keep these IDs consistent across Expo, Firebase, Apple/Google stores, and RevenueCat.
3. Use Node.js 24.12+ for the repository’s Functions toolchain (`functions/package.json` requires it; Firebase deploy config uses Node 24). The Expo app requires Node 22.13+. Java 25 is needed for the repository’s current Firebase emulator test setup.
4. Install dependencies and authenticate the Firebase CLI:

   ```sh
   npm ci
   npx firebase-tools login
   npx firebase-tools projects:list
   ```

5. Create separate Firebase development and production projects. Use the `us-east4` Northern Virginia region for Firestore and Functions, matching the code. Firestore’s default database region is immutable after creation, so verify it before confirming database creation. Enable Blaze billing and budget/alert notifications before deploying Functions or the RevenueCat Function Kit.

## 2. Configure Firebase Authentication and app registrations

For each Firebase project:

1. In Firebase Console, enable Authentication providers: Email/Password, Google, and Apple.
2. Register a Firebase **Web app** to obtain the JS SDK config used by this Expo app.
3. Register iOS and Android apps using the bundle/application IDs chosen above.
4. Configure Google OAuth clients (web, iOS, Android) and set the matching values for `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, and `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`. The Android OAuth client must match the package name and signing certificate fingerprints used by your development/release builds.
5. Configure Apple Sign In in Apple Developer. In Firebase’s Apple provider settings, supply the Service ID, Team ID, Key ID, and private key. Add the Firebase OAuth return URL `https://<firebase-project-id>.firebaseapp.com/__/auth/handler` to the Apple Service ID. Never commit the Apple `.p8` private key.

The app uses Google OAuth ID tokens and Apple identity tokens to create Firebase credentials; it does not use native Firebase config files for client initialization.

## 3. Create and configure Firestore

1. In Firebase Console, create the default Firestore database in **Native mode**, in `us-east4`, using production/deny-by-default rules. Do not select test mode.
2. From the repository root, deploy the source-controlled rules and indexes to the intended project:

   ```sh
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project <project-id>
   ```

3. The current `firestore.rules` limits client access by ownership and premium claim. Social writes are routed through callable Functions, and unmatched RevenueCat collections are denied by default. Do not add broad public read/write rules.

## 4. Set client environment variables

Copy `.env.example` to an ignored local file such as `.env.local` and fill in the values for the selected project:

```dotenv
EXPO_PUBLIC_FIREBASE_API_KEY=
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=
EXPO_PUBLIC_FIREBASE_PROJECT_ID=
EXPO_PUBLIC_FIREBASE_APP_ID=
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false
EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=127.0.0.1
EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY=
EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY=
EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY=
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=
```

Use the Firebase Web app’s config values and RevenueCat **public SDK keys** (one per store). `EXPO_PUBLIC_` values are embedded in the application and are not secrets. Never put a RevenueCat secret API key, webhook shared secret, Apple private key, or service-account key in these variables or source control. `.env*` files are gitignored; use separate development/production environment values in local files or the build environment.

For RevenueCat testing in Expo Go, set `EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY` to the Test Store public SDK key from your RevenueCat project, then restart Expo. This key is selected only in development builds; production builds continue to use the Apple or Google SDK key.

## 5. Deploy the app’s callable Functions

The repository’s Functions use `us-east4`; `firebase.json` declares the Node 24 runtime. Build, then deploy the default Functions codebase and Firestore assets to the selected project:

```sh
npm run build:functions
npx firebase-tools deploy --only functions:default,firestore:rules,firestore:indexes --project <project-id>
```

Current callable names include `completeOnboarding`, `requestFollow`, `respondToFollowRequest`, `removeFollow`, `setSocialConsent`, `setSocialSharingPreferences`, `searchSocialProfiles`, `getFeedPage`, `shareWorkout`, `unshareWorkout`, `setWorkoutKudos`, `setLiveActivity`, `getFollowedPresence`, and `deleteAccount`.

## 6. Configure products and entitlement in RevenueCat

For each store you will support:

1. Create a RevenueCat project and add the iOS and Android apps with the same bundle/application IDs as above. Configure the required App Store Connect and Google Play credentials in RevenueCat.
2. Create the monthly and annual auto-renewing subscription products in App Store Connect and Google Play. The launch price targets are $7/month and $30/year; product IDs are still undecided, so choose and record them before mapping products. Complete store agreements, tax/banking setup, and sandbox tester setup.
3. Configure the one-week introductory trial using each store’s subscription-offer controls. The recommended eligibility policy is to let store account eligibility govern the introductory offer; confirm this before launch. Make sure trial length, renewal price, and terms are clearly disclosed.
4. In RevenueCat, add each store product (including Test Store products used for development), create an entitlement whose ID is exactly `premium`, and attach every product to it.
5. Create an offering, add the monthly and annual packages, and mark the offering as **current**. The app reads `offerings.current` and checks `customerInfo.entitlements.active.premium`.
6. Copy the RevenueCat **public SDK key** for each platform into the matching `.env.local` variables. The app logs in to RevenueCat with the authenticated Firebase UID in `src/backend/revenuecat.ts`.

## 7. Install and deploy RevenueCat’s Firebase Function Kit

Do this separately for development and production, using the corresponding Firebase project and RevenueCat integration. Do **not** use the deprecated RevenueCat Firebase Extension.

1. Confirm the Firebase project is on Blaze, has Firestore created, and that your account can enable APIs and configure IAM/service accounts. The kit uses Cloud Functions, Firestore, Secret Manager, Cloud Build, and Artifact Registry.
2. In RevenueCat, open **Project → Integrations → Firebase** and generate a shared secret. Keep it private; the CLI stores it in Secret Manager.
3. From the repo root, install the current kit (Firebase CLI 15.32.0+ is required; this repository includes 15.40.0):

   ```sh
   npx firebase-tools functions:kits:install \
     --package @revenuecat/firestore-revenuecat-purchases \
     --project <project-id>
   ```

4. In the prompts, use instance ID `revenuecat` and configure:
   - `LOCATION`: `us-east4`
   - `FUNCTION_DEFAULT_REGION`: `us-east4`
   - `SET_CUSTOM_CLAIMS`: `ENABLED`
   - `REVENUECAT_CUSTOMERS_COLLECTION`: `revenuecatCustomers/{app_user_id}`
   - `REVENUECAT_EVENTS_COLLECTION`: `revenuecatEvents`
   - `REVENUECAT_SHARED_SECRET`: enter the generated secret only in the CLI prompt.
5. Keep the generated `function-kits/` source/config and the `firebase.json` changes with the project. Verify generated project config contains no secret before committing it.
6. Deploy the kit:

   ```sh
   npx firebase-tools deploy --only functions:revenuecat --project <project-id>
   ```

7. Copy the deployed handler URL from CLI output (or `npx firebase-tools functions:list --project <project-id>`) into RevenueCat’s Firebase integration **Webhook URL** field. Keep dev and production URLs/secrets separate.

The kit writes customer/event records and sets the Firebase Auth custom claim `revenueCatEntitlements`. The existing Firestore rules do not grant clients access to the selected RevenueCat collections; keep them private unless a reviewed requirement says otherwise.

## 8. Build and verify

1. Build a development client; Expo Go does not include the native RevenueCat purchase module. The project already has `expo-dev-client`, but there is currently no `ios/` or `android/` directory, so Expo’s Continuous Native Generation creates native projects from app config as needed. Use `npx expo run:ios` / `npx expo run:android` locally, or configure an EAS development build. Rebuild whenever native dependencies or app config change.
2. For local Firebase testing, set `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true`. Use `127.0.0.1` for iOS Simulator/web, `10.0.2.2` for Android Emulator, or your machine’s LAN IP for a physical device. Emulator ports are Auth `9099`, Firestore `8080`, Functions `5001`.
   The cloud RevenueCat Function Kit cannot set custom claims on Firebase Auth Emulator users. For end-to-end Test Store purchase/access testing, use the Firebase development project with `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false`, and deploy/configure that project's Function Kit and RevenueCat webhook. Keep emulator mode for local app and rules testing.
3. Run repository checks:

   ```sh
   npm run typecheck
   npm test
   ```

   `npm test` runs unit and Firestore-rules tests; the emulator test needs the configured local Java runtime.
4. In a store sandbox, create/sign in with a Firebase user, complete onboarding, purchase a test subscription, and verify:
   - RevenueCat identifies the customer with the Firebase UID.
   - RevenueCat Customer History shows successful Firebase event delivery.
   - `revenuecatCustomers` / `revenuecatEvents` documents appear in the intended Firebase project.
   - Firebase Authentication user has `revenueCatEntitlements` containing `premium`.
   - Refresh the Firebase ID token (the app’s refresh flow forces a token refresh) and confirm premium routes/features unlock.
   - Restore, cancellation/expiry, and post-expiry history/export behavior match the expected access policy.

## Official setup references

- [RevenueCat Firebase Function Kit](https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-function-kit)
- [RevenueCat Firebase integration](https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-integration)
- [RevenueCat Expo setup](https://www.revenuecat.com/docs/getting-started/installation/expo)
- [Firebase CLI](https://firebase.google.com/docs/cli)
- [Cloud Firestore locations](https://firebase.google.com/docs/firestore/locations)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Expo environment variables](https://docs.expo.dev/guides/environment-variables.md)

I could not create the file in the repo in this session; the draft is ready to save as `docs/backend-setup.md`.