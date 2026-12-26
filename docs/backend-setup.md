# Sevel iOS backend handoff

Use `feature/backend-integration` for the release candidate. It already contains [PR #13](https://github.com/Alican-Sumer/upward/pull/13) and the App Review fixes from [PR #16](https://github.com/Alican-Sumer/upward/pull/16). Check the exact build commit in TestFlight before submission.

| Item | Value |
| --- | --- |
| Apple app record | [6850734263](https://appstoreconnect.apple.com/apps/6850734263/distribution/ios/version/inflight) |
| Registered iOS bundle ID | `com.alicansumer.upward` |
| Sign in with Apple Services ID | `com.alicansumer.upward.signin` |
| Firebase development project ID | `upward-dev-1259d` |
| RevenueCat project | [Sevel](https://app.revenuecat.com/projects/8948b847/settings) |
| Functions region | `us-east4` |

## Development and production

1. In [Sevel Dev project settings](https://console.firebase.google.com/project/upward-dev-1259d/settings/general), edit the display name to **Sevel Dev** and check the public-facing name and support email. Keep the existing project ID and Apple identifiers. Verify **Build → Authentication → Sign-in method** and **Build → Firestore Database**. Use [the development commands](mvp-dev-status.md) for Spark and local Functions. Spark is useful for limited Auth and Firestore checks. Full onboarding, social triggers and deletion need Functions.
2. Create **Sevel Production** in Firebase under the team's intended Google account. Record the actual project ID before choosing URLs or deployment targets. Enable email/password, Apple, and Google Auth, consistent with the iOS build. Add the iOS app using the registered bundle ID and a Web app for the Firebase JS SDK. Copy the Web SDK public config into the Expo **production** environment. Complete Google OAuth for iOS using that bundle ID and configure the web client ID used by Firebase. Set the public OAuth app name and verify the published consent configuration on an external test user.
3. Have the billing owner select **Sevel Production → Usage and billing → Details & settings → Upgrade** and link the approved billing account. In **Google Cloud → Billing → Budgets & alerts**, create a project-scoped budget and configure alerts. Set appropriate Functions instance limits and Vision quotas. Budget notifications do not cap charges. Dev can stay on Spark unless the team chooses a hosted staging environment.
4. Create the default Firestore database in Native mode. Deploy the checked-in indexes, rules and default Functions to the explicit project. In **Google Cloud → APIs & Services → Library**, enable **Cloud Vision API** for the production photo features. Confirm the Functions runtime service account can call Vision using its identity. Set `AVATAR_URL_SECRET` in Secret Manager through the Firebase CLI and grant the bound runtime service account access. Set Firestore TTL on `deletingAccounts.expiresAt` and verify deletion still denies access during the retention window. Test a real on-device accepted and rejected photo. The emulator stand-in covers logic, while hosted IAM and Vision require a cloud check.

```sh
npx firebase-tools functions:secrets:set AVATAR_URL_SECRET --project <production-project-id>
npx firebase-tools deploy --only firestore:rules,firestore:indexes,functions:default --project <production-project-id>
```

## Apple credentials and subscriptions

1. The Account Holder should replace any Apple credentials shared in chat. In **Apple Developer → Certificates, Identifiers & Profiles → Keys**, create a fresh Sign in with Apple key tied to the existing primary App ID. In **App Store Connect → Users and Access → Integrations → In-App Purchase**, generate a replacement IAP key. If the receipt shared secret is used, regenerate the app-specific secret under **Apps → Sevel → App Information → App-Specific Shared Secret**. Load the replacements directly into Firebase and RevenueCat. Verify the cutover, then revoke the prior keys. Confirm whether another app uses the team-wide IAP key before revoking it. Keep private values out of Git, Expo public variables, and chat. [Apple sign-in key rotation](https://developer.apple.com/help/account/capabilities/create-a-sign-in-with-apple-private-key/) · [Apple purchase key management](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/generate-keys-for-in-app-purchases)
2. In Apple Developer **Identifiers → Services IDs → existing Services ID → Sign in with Apple → Configure**, keep the development domain and return URL. Add the real production `<production-project-id>.firebaseapp.com` and `https://<production-project-id>.firebaseapp.com/__/auth/handler`. In both Firebase projects, open **Authentication → Sign-in method → Apple** and enter the Services ID, Team ID, new Key ID and private key under OAuth code flow. Verify Apple sign-in, recent reauthentication and Apple token revocation during deletion. [Firebase Apple setup](https://firebase.google.com/docs/auth/ios/apple)
3. In **App Store Connect → Apps → Sevel → Subscriptions**, create one subscription group with monthly and annual products. Use the US launch targets of $5.99 monthly and $29.99 yearly. Leave introductory offers empty. Under **In-App Purchases**, create Lifetime as a non-consumable at $119.99. In **Business**, confirm the Paid Apps Agreement and tax/banking status. In **Users and Access → Sandbox**, create a tester if needed. Add the first subscriptions and lifetime purchase to the app version submission. [Apple sandbox requirements](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases/) · [Submit the first subscriptions](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase/)
4. In **RevenueCat → Sevel → Apps**, connect the Apple app with the bundle ID and replacement IAP credential. In **Product Catalog**, attach all three products to `premium` and map them to Monthly, Annual and Lifetime packages in the current offering. Use the Apple public SDK key only in signed iOS builds that test Apple purchases. In Apple **Apps → Sevel → App Information → App Store Server Notifications**, set both Production and Sandbox to V2 with the URL provided by the RevenueCat Apple app. [RevenueCat Apple credentials](https://www.revenuecat.com/docs/service-credentials/itunesconnect-app-specific-shared-secret/in-app-purchase-key-configuration) · [Server notifications](https://www.revenuecat.com/docs/platform-resources/server-notifications/apple-server-notifications)
5. Resolve the dependency finding in the staged RevenueCat Function Kit before deploying it, or document the reachable runtime surface and get an explicit release decision. Re-run `npm --prefix function-kits/firestore-revenuecat-purchases/source audit --omit=dev`. Configure the RevenueCat Firebase integration against the intended Firebase project and set `REVENUECAT_CUSTOMERS_COLLECTION=revenuecatCustomers` and `SET_CUSTOM_CLAIMS=ENABLED`. The kit appends the Firebase UID to the collection path. Keep test events isolated from production entitlement writes. Verify that the real Firebase UID appears in RevenueCat and that a fresh Firebase token gains and later loses `premium` after sandbox lifecycle events. [RevenueCat Function Kit](https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-function-kit)

## Build and review

- EAS production needs the signed iOS bundle ID, Expo project, Firebase JS SDK config, Google client IDs, RevenueCat Apple SDK key, and HTTPS Terms, Privacy and Support URLs. See `.env.example`. `EXPO_PUBLIC_` variables are embedded in the app. Keep the legacy variable names for existing deployment configurations. Validate with `npx eas-cli@latest build --platform ios --profile production` once the team signing and environment are available.
- Assign a moderation owner with daily coverage before enabling Discover. That owner must be able to read Firestore `reports`, review the referenced user/post/comment, remove abusive content and suspend accounts. Verify that blocking hides content, reporting writes a private record, and the support mailbox receives mail. Keep this operational flow aligned with the 24-hour response shown by the app.
- Publish the Sevel legal and support pages. In App Store Connect complete Privacy, age rating, screenshots and review notes. Cover actual collection and handling of identity, body measurements, workout history, social content/photos, push tokens, purchases and vendor processing. Validate privacy manifests and permissions from the final build. Keep Apple Health outside the submission while the feature and entitlement are disabled.
- Run the local checks below. On signed TestFlight hardware confirm sign-in and recovery, onboarding, two-account isolation, offline/reconnected workouts, Party Queue and push, report/block, purchase and restore, expiration, cross-device premium sync, account deletion including Apple revocation, and the final legal/support links. Supply a dedicated reviewer account with seeded, synthetic data and clear instructions for reaching the social and subscription screens. Use the final signed build for screenshots and App Review notes.

```sh
npm ci
npm --prefix functions ci
npm run lint
npm run typecheck
npm test
npx firebase-tools emulators:exec --project demo-upward --only auth,firestore,functions 'npm run test:e2e'
```

[Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) · [App Store privacy disclosures](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy) · [Apple account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion)
