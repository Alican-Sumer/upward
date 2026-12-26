# Sevel MVP backend — development handoff

Use `feature/backend-integration` or its reviewed release descendant. The existing [PR #13](https://github.com/Alican-Sumer/upward/pull/13) contains the original backend work and both run modes. The [development Firebase project](https://console.firebase.google.com/project/upward-dev-1259d/overview) was provisioned on Spark with email/password Auth, a Web SDK registration and the default Standard Firestore database in `us-east4`. The full iOS candidate needs hosted Functions or the local emulators.

## Run the MVP locally

Install Node 24 and Java 25, then from the candidate checkout run:

```sh
npm ci
npm ci --prefix functions
npm run emulators
```

In a second terminal:

```sh
npm run dev:emulator -- --web
```

The app, Auth, database and Functions all use the isolated project `demo-upward`. The latest functions are compiled before the suite starts. Test data stays local. To test premium flows without a purchase, use a local QA account with the Auth emulator claim `{"revenueCatEntitlements":["premium"]}`. The same account can exercise onboarding, offline workout logging, reconnect, export and deletion. Set `UPWARD_EMULATOR_HOST` when an Android emulator or physical device needs an emulator host other than localhost. Emulator instances on another machine need the corresponding network bindings to be reachable.

## Run the live Spark preview

In [Sevel Dev → Project settings → General](https://console.firebase.google.com/project/upward-dev-1259d/settings/general/), open the existing Web SDK app and copy its Web SDK config into an ignored `.env.local`:

| Firebase field | Local environment variable |
| --- | --- |
| `apiKey` | `EXPO_PUBLIC_FIREBASE_API_KEY` |
| `authDomain` | `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` |
| `projectId` | `EXPO_PUBLIC_FIREBASE_PROJECT_ID` |
| `appId` | `EXPO_PUBLIC_FIREBASE_APP_ID` |
| `messagingSenderId` | `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` |

Add `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=false` and run `npm run dev:spark -- --web`. Use a disposable QA email/password account. The preview confirms live sign-in and an authorized Firestore profile lookup. Its screen is limited to the Spark workflow so it does not attempt any hosted Functions or store calls. Teammates who need Console access can ask the project owner for a scoped role. An ordinary app tester only needs the public SDK config.

## Verification

| Target | Result |
| --- | --- |
| Previous Spark preview | The built app created an Auth QA account, signed out and back in, and read its owner-only profile path without calling Cloud Functions. Cloud rules denied another UID's profile, private billing data and a non-entitled workout write. The QA Auth account was removed after testing. |
| Local Firebase emulators | The current candidate passed 177 serial integration tests, including onboarding, workout sync, social, moderation, push event processing, and account deletion. Browser QA verified the consent gate and emulator email login. |
| Repository | TypeScript, lint, Functions compilation, web/iOS bundle export, 437 unit tests and 88 Firestore rules tests passed. |

## Try RevenueCat before the store accounts are ready

Open the Sevel RevenueCat project with **Test Store** products for monthly and annual subscriptions. Attach both to entitlement `premium` and to the current offering. Use a native Expo development build and run:

```sh
EXPO_PUBLIC_REVENUECAT_TEST_STORE_API_KEY="test_REPLACE_ME" npm run dev:emulator
```

Replace `test_REPLACE_ME` with the Test Store SDK key. Keep Auth, Firestore and Functions on `demo-upward`. The SDK uses the emulator user's Firebase UID as the RevenueCat App User ID. Check that the offering loads, the test checkout succeeds and CustomerInfo shows the entitlement. The app may show a pending-access message because the local Firebase claim is still set separately for emulator testing. Verify the live purchase-to-Firebase claim and native store restore in a separate signed sandbox run. This workflow keeps Upward Dev on Spark. [RevenueCat Test Store](https://www.revenuecat.com/docs/test-and-launch/sandbox/test-store) · [Expo setup](https://www.revenuecat.com/docs/getting-started/installation/expo)

## What remains and when it matters

1. **Before a shared cloud MVP pilot** — Decide when to enable Blaze and deploy only the two core Functions for onboarding and account deletion. Run the device-to-cloud smoke test against the deployed functions. Email/password Auth and Firestore can stay on Spark until that step. [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
2. **Before taking payments** — Confirm final app identifiers and prices, configure Apple and Google store products, connect RevenueCat and map entitlement `premium`, and verify signed builds, sandbox purchase/restore, cancellation, expiry, and webhook-to-Firebase claim propagation. Resolve the outstanding transitive advisory in the official RevenueCat kit before production deployment. Use the [console handoff](backend-setup.md) for the exact account-owner steps.
3. **As usage grows** — Add a dedicated production project, signed provider verification and policy review, then measure Firestore reads against expected usage. Prioritize incremental sync and clear conflict behavior before larger workout histories. Set up operational monitoring, retention, and budget alerts before exposing a paid cloud workflow. Keep social features, Rankings, Party Queue, and health imports behind their own feature and privacy reviews.
