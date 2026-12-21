# Upward MVP backend handoff

For the billing-free setup that is already live and the local emulator commands, see [Upward MVP development status](mvp-dev-status.md). The remaining sections cover a later hosted deployment and store setup.

Use the existing [backend PR #13](https://github.com/Alican-Sumer/upward/pull/13) for review and deployment. The backend serves account onboarding, private workout and routine sync, history/export, account deletion, and subscription access. Discover, Rankings, HealthKit/Health Connect imports, and Party Queue are outside this deployment.

The iOS and Android app IDs, app-store products, legal URLs, and service credentials belong to the Upward account owners. The code reads their values from build configuration. Keep SuraLink's project IDs, accounts, store records, and keys out of Upward.

## 1. Firebase and Google Cloud owner

1. In [Firebase Console](https://console.firebase.google.com/), create an Upward development project and a separate production project. Record the two project IDs and assign access to the Upward deployment operator under **Project settings → Users and permissions**.
2. In each project, open **Usage and billing → Details & settings**, upgrade to Blaze, and link the Upward billing account. In [Google Cloud Billing](https://console.cloud.google.com/billing), go to **Budgets & alerts → Create budget**, scope the budget to the Upward project and choose recipients. Give the deployment operator permission to enable services and provision the Functions and RevenueCat runtime service accounts. Review the functions, enabled APIs, and requested roles at first deploy.
3. In Firebase **Build → Firestore Database → Create database**, select Standard edition/Native mode, database ID `(default)`, region **us-east4**, and production rules. In **Authentication → Get started → Sign-in method**, enable **Email/Password**, **Google**, and **Apple** for the applicable platforms. In Authentication **Settings**, use a minimum password length of eight and enable enumeration protection where available. Review the password reset template and set the public web host in **Authorized domains** if shipping web.
4. Under **Project settings → General → Your apps** register a Web app in each Firebase project. Its API key, auth domain, project ID, app ID and messaging sender ID initialize the Firebase JS SDK. Register the signed Android/iOS app IDs for OAuth and Google sign-in as required. For Android enter SHA fingerprints for the signing certificates used by the tested EAS and Play builds. Include the Play app-signing certificate for builds distributed by Play.
5. In Google Auth Platform configure the Upward consent screen, authorized test users, web OAuth client and iOS OAuth client. The Android OAuth entry must match the Android package and its certificate SHA. The Android SDK receives the **web** OAuth client ID as the token audience. The iOS SDK uses the iOS client ID and registers its reversed URL scheme from Expo config. Keep account linking and provider collisions on the same Firebase UID.
6. In Google Cloud **Firestore → Time-to-live**, create an expiration policy on collection group `deletingAccounts`, field `expiresAt`. This removes completed account-deletion markers after their 24-hour retention window. Failed deletions keep their marker for retry. Only the deployment operator should manage these markers.

## 2. Store, EAS and legal owners

1. In [Apple Developer](https://developer.apple.com/account/resources/identifiers/list), register the final explicit Upward App ID, enable **Sign in with Apple** and In-App Purchase, and authorize EAS signing. Configure Apple provider **OAuth code flow** in Firebase with Upward's Services ID, Team ID, Key ID, and private key. Register the Firebase return URL `https://<project-id>.firebaseapp.com/__/auth/handler` on the Services ID for redirect/web use. Verify reauthentication and Apple token revocation on a signed build before submitting. [Firebase Apple sign-in and revocation](https://firebase.google.com/docs/auth/ios/apple)
2. In [App Store Connect](https://appstoreconnect.apple.com/), create the app, accept Paid Apps terms, finish tax/banking, create a subscription group and monthly/annual products. Confirm the one-week introductory trial and launch prices. The previous proposal was $7/month and $30/year. Create a sandbox tester and an In-App Purchase key under **Users and Access → Integrations → In-App Purchase**. Upload the key and Issuer ID directly in Upward's RevenueCat App Store app. Set the App Store Server Notifications V2 URLs to the RevenueCat URLs for production and sandbox. [RevenueCat Apple credentials](https://www.revenuecat.com/docs/service-credentials/itunesconnect-app-specific-shared-secret/in-app-purchase-key-configuration) · [Apple notifications](https://www.revenuecat.com/docs/platform-resources/server-notifications/apple-server-notifications)
3. If Android ships, use [Play Console](https://play.google.com/console/) to create the Upward app, subscriptions, base plans and trial offer. Set up license testers and an internal track. Grant an Upward Google Play service account access to the relevant Play app, upload the key directly to RevenueCat, and configure Play real-time notifications through Pub/Sub. [RevenueCat Play setup](https://www.revenuecat.com/docs/service-credentials/creating-play-service-credentials)
4. Create or select the Upward project under the Upward Expo organization. Add environment variables under **Expo dashboard → Project → Environment variables** for development, preview and production. Use matching Upward app IDs across Expo, Firebase OAuth and the stores. Prefer development app IDs separate from store builds. Configure the production EAS environment with `EXPO_PUBLIC_UPWARD_ENV=production`. The production build profile and worker also enforce this mode. Use signed Expo development builds to test providers and subscriptions.
5. Publish the Upward terms, privacy policy and, for Play where applicable, the public account-deletion request URL. Supply the legal HTTPS URLs to EAS, and complete store privacy declarations for private workout history, onboarding measurements, identity, and purchases. Define retention for store and RevenueCat records. The callable deletes the Firebase profile, private user data, Auth identity and mirrored RevenueCat customer document. The app clears workout data and onboarding cache on the device that requested deletion. Store billing records and the RevenueCat customer account on RevenueCat's platform follow the published retention/deletion policy. The store continues billing until the subscription is canceled there. A later billing event can recreate a private customer mirror. Use RevenueCat **Customers → select the deleted Firebase UID → customer actions** for a verified deletion request when the retention policy permits. [Apple account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) · [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)

### Build inputs

| Input | Variable |
| --- | --- |
| Firebase JS web config | `EXPO_PUBLIC_FIREBASE_API_KEY`, `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_APP_ID`, `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` |
| Google | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` on iOS |
| RevenueCat public SDK keys | `EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY` and/or `EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY`. Use `EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY` for dev-client Metro testing only |
| EAS and native IDs | `UPWARD_EXPO_OWNER`, `UPWARD_EAS_PROJECT_ID`, `UPWARD_IOS_BUNDLE_ID`, `UPWARD_ANDROID_PACKAGE` as applicable |
| Environment | `EXPO_PUBLIC_UPWARD_ENV` and `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false` for Upward cloud builds |
| Legal | `EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_TERMS_URL` |

`EXPO_PUBLIC_` variables are in the bundle. Store private keys, service account JSON, and webhook secrets directly in the destination service or Secret Manager. Project identifiers and public SDK config can be shared safely with the engineering operator.

## 3. RevenueCat owner and engineering deploy

1. Create the Upward RevenueCat project and connect the signed store app(s). Confirm the project plan includes the Firebase integration. Set entitlement ID to **premium**, attach the monthly and annual store products, package them into an offering and mark it **current**. Configure restore/transfer behavior intentionally for two Upward accounts using one store account. Keep Test Store purchases and development integration separate from production access.
2. In **RevenueCat → Project → Integrations → Firebase**, generate the Upward dev secret. Run the commands below against the explicit Upward dev project. For the existing kit instance choose **Configure an existing instance for this project** and choose **revenuecat**. Use values from `function-kits/firestore-revenuecat-purchases/config-revenuecat/.env.example`. Paste the secret into the protected prompt only. A fresh Firebase auth token must carry `revenueCatEntitlements: ["premium"]` for an entitled user.
3. The official Function Kit wrapper and lockfile are staged in the repo. Its upstream package includes a shrinkwrap with a critical transitive advisory in `websocket-driver` and two moderate findings. Check the current upstream release and rerun `npm --prefix function-kits/firestore-revenuecat-purchases/source audit --omit=dev` before deploying the webhook to production. An ordinary audit fix and root overrides did not update the nested upstream shrinkwrap.
4. After deploying the instance, copy the deployed `kit-revenuecat-handler` URL into the matching RevenueCat **Firebase → Webhook URL** and save. Verify a fresh sandbox purchase in Customer History and the private `revenuecatCustomers/{uid}` document, then force-refresh the app's Firebase claim. This setup omits an extra Firestore copy of every billing event. Repeat with production-specific project values, secret and URL after verification.

```sh
npm ci
npm ci --prefix functions
npm ci --prefix function-kits/firestore-revenuecat-purchases/source
npx firebase-tools login
npx firebase-tools projects:list
npx firebase-tools deploy --only firestore:rules,firestore:indexes,functions:default --project <upward-dev-project-id>
npx firebase-tools functions:kits:install --config firebase.revenuecat.json --package @revenuecat/firestore-revenuecat-purchases@1.0.0 --project <upward-dev-project-id>
npx firebase-tools deploy --config firebase.revenuecat.json --only functions:revenuecat --project <upward-dev-project-id>
npx eas-cli@latest build --profile development --platform <ios-or-android>
```

The kit uses its own Firebase CLI config so local emulator and core backend deployment remain usable before a live secret is available. If the installer requests a location, use `us-east4` for both parameters. Enable custom claims, enter `revenuecatCustomers/{app_user_id}` for customer documents, and omit the events collection. [Official Function Kit procedure](https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-function-kit)

## 4. Verification

Local review passed TypeScript, Functions compilation, lint, web export, ten unit tests and five Firestore rules tests. A Chrome run against the Auth, Firestore and Functions emulators covered registration, onboarding, simulated premium claim refresh, logged workout upload with lb units, offline logging and reconnect, expired-account history export, and recent-auth deletion. The claim was set by the test operator in the Auth emulator. Store billing and the live RevenueCat integration still need Upward-owned sandbox verification.

Use Node 24 and Java 25. For local Firebase, copy `.env.example` to ignored `.env.local` and run `npm run build:functions` and `npx firebase-tools emulators:start --project demo-upward --only auth,firestore,functions`. For Android emulator use `10.0.2.2`. On a physical device use the workstation LAN IP and locally configured emulator bindings. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

In signed Upward dev builds, exercise email reset and linking; Apple and Google provider sign-in; purchase, restore, and ineligible trial checkout; Firebase claim propagation after a delayed event; account A→B isolation; offline logging/reconnect and second-device history; revocation and expiry followed by history export; and account deletion including Apple revocation. Put the signed-device results in PR #13. Firebase claims may remain in an already-issued token until app refresh or token expiration. For offline use, the cached premium authorization expires with its verified Firebase token.
