# Store release (iOS App Store, Google Play)

The native app is `landly-mobile/` (Expo SDK 57, EAS managed credentials). iPhone only in v1. Push notifications arrive with 1.1.0 and need the setup in `docs/push-notifications.md` before building. Google Wallet (website and Android) is covered below.

## Identifiers and where they live (never in the repo)

| Value | Where |
|---|---|
| EAS project id, owner | written to `landly-mobile/app.json` by `eas init` (not secret); `EAS_PROJECT_ID` / `EAS_OWNER` in the build environment override them (`landly-mobile/app.config.js`). Do not keep `extra.firebase` or `extra.googleClientIds` in `app.json`: `eas init` can dump the resolved config there, and the DEV Firebase values would travel with a PROD build. Those come from the EAS environment variables. |
| Apple Team ID | EAS credentials (Apple login), and `APPLE_TEAM_ID` on the website deployment for `/.well-known/apple-app-site-association` |
| Android signing | EAS managed keystore / Play App Signing; the SHA-256 fingerprint(s) go in `ANDROID_SHA256_CERT_FINGERPRINTS` on the website deployment for `/.well-known/assetlinks.json` |
| App Store id, Play live | `NEXT_PUBLIC_APP_STORE_ID`, `NEXT_PUBLIC_GOOGLE_PLAY_LIVE` on the website deployment (lib/appLinks.ts) |
| Firebase and Google client ids | EAS environment variables per profile: `EXPO_PUBLIC_FIREBASE_*`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` |

Profiles (`landly-mobile/eas.json`):

| Profile | Distribution | EAS environment | Firebase project | API origin |
|---|---|---|---|---|
| `development` | dev client (internal, iOS simulator) | `development` | `landly-dev` | LAN `next dev` unless `EXPO_PUBLIC_API_BASE_URL` is set (localhost, LAN or the DEV https URL; never PROD) |
| `preview` | internal (Android APK, iOS ad-hoc) | `preview` | `landly-dev` | explicit DEV https URL |
| `testflight` | store (iOS TestFlight, Android AAB) | `preview` | `landly-dev` | explicit DEV https URL |
| `production` | store (App Store, Play) | `production` | `landly-be752` | `https://www.golandly.com` |

`landly-mobile/config/buildGuard.js` (run from `app.config.js`) **fails the build** when the profile's Firebase project or API origin does not match: `production` needs `landly-be752` and `https://www.golandly.com`; `preview` and `testflight` need `landly-dev` and an explicit https DEV API URL (never localhost or a LAN address, never PROD, never unset, which would fall back to PROD); `development` needs `landly-dev` and rejects the PROD origin (`https://www.golandly.com` or bare `golandly.com`), while unset, localhost, LAN and DEV URLs stay allowed for local work. A build that names its profile (`EAS_BUILD_PROFILE`) ignores the root `.env.local`, so even `eas build --local` cannot bake DEV values into a production binary. The dev-server `NSLocalNetworkUsageDescription` string is removed from every non-development profile. `npm run check:store-readiness` checks the profile shape and the guard.

### EAS environment variables (same names in each environment)

| Variable | `production` (`landly-be752`) | `preview` / `development` (`landly-dev`) |
|---|---|---|
| `EXPO_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID` | the PROD web app's values; `_PROJECT_ID` must be `landly-be752` | the DEV values; `_PROJECT_ID` must be `landly-dev` |
| `EXPO_PUBLIC_API_BASE_URL` | `https://www.golandly.com` | the DEV web app's https URL (required for `preview`/`testflight`) |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | PROD web client id | DEV web client id |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | PROD iOS OAuth client id | DEV iOS OAuth client id |

None of these is secret (they ship in the binary); real secrets (Apple `.p8`, Play service-account key, App Store Connect API key) stay in EAS credentials or the web deployment, never in the repo.

### Credentials checklist

iOS: `eas credentials -p ios` (distribution certificate + provisioning profile, managed by EAS); the `com.amitbd.landlyapp` App ID needs Sign in with Apple and Associated Domains; create the App Store Connect record and give `eas submit` an App Store Connect API key (the numeric app id goes in `eas submit --id`, or the prompt); `APPLE_TEAM_ID` on the website deployment; `npm run check:apple-key` for the Firebase Apple provider of that project.

Android: `eas credentials -p android` shows the upload keystore SHA-1 and SHA-256. In the Google Cloud project of the Firebase project, create an Android OAuth client (package `com.amitbd.landlyapp`) for the upload key's SHA-1. After the first upload, Play App Signing re-signs the app with its own key: add **that** key's SHA-1 as a second Android client, and its SHA-256 to `ANDROID_SHA256_CERT_FINGERPRINTS` on the website deployment (`assetlinks.json`). The first AAB must be uploaded by hand in Play Console; after that `eas submit` needs a service-account key stored in EAS credentials.

### Android Google sign-in checklist (`landly-dev` and `landly-be752`, the same steps in each)

Android's "Continue with Google" (`landly-mobile/src/auth/googleSignIn.android.ts`) opens Google's native sheet, then hands the ID token to Firebase. It fails with `auth/google-config-error` (Google's `DEVELOPER_ERROR`) or `auth/internal-error` when any of the following is off. A DEV store build (`testflight`) is installed from Play, so it is signed by the **Play App Signing key**, not the EAS upload key: both keys need an entry.

1. **Both SHA-1s on Android OAuth clients.** Google Cloud project of the Firebase project (`landly-dev` for `preview`/`testflight`, `landly-be752` for `production`) → APIs & Services → Credentials → an Android OAuth client for package `com.amitbd.landlyapp` with the **EAS upload keystore SHA-1** (`eas credentials -p android`), and a second one with the **Play App Signing SHA-1** (Play Console → Test and release → App integrity → App signing key certificate). Local `development` builds use the debug keystore: add its SHA-1 to the DEV project too.
2. **Same project everywhere.** The Android clients, the web client and the Firebase app all belong to the one Google Cloud project of that profile. The two projects never share a client.
3. **Web client ID per environment.** `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in the EAS `preview` environment (used by `development`, `preview` and `testflight`) is the `landly-dev` web client; in the `production` environment it is the `landly-be752` web client. Check with `eas env:list preview` and `eas env:list production`, and compare each with Firebase → Authentication → Sign-in method → Google → Web SDK configuration.
4. **Google provider enabled** in Firebase Authentication for both projects, with the Android app and both SHA-1s registered under Project settings → Your apps.
5. **Firebase API key not restricted to Android apps.** The Firebase JS SDK calls Identity Toolkit without an Android certificate header, so an Android-only restriction makes Firebase refuse the sign-in. Restrict it to HTTP referrers or leave it to the Firebase-recommended defaults.

Reading a failure on a device (no USB): the Google sign-in error banner on iOS and Android ends with the masked client ID baked into the binary, e.g. `auth/google-config-error · client 8400...u6i9` (project-number prefix, last four characters). Compare it with the EAS value (`eas env:list preview --format long`): a mismatch means the binary was built before the variable was fixed, or the EAS value has a typo. Note: on iOS, a Google-side `401 invalid_client` page appears inside the browser sheet and the app only sees the sheet closing, so no banner is shown for that case; confirm the iOS ID in EAS character by character instead. `app.config.js` trims quotes and whitespace from the client IDs, and the build guard fails a profile whose Google client IDs are malformed, identical, or from a project other than the Firebase `messagingSenderId`.

Reading a failure: the app logs `[auth] sign-in failed: { code, message }` (logcat tag `ReactNativeJS`). `auth/google-config-error` with `code=10` in the message is items 1 and 2; `[auth] Firebase rejected the Google credential` is items 3 to 5 (the message says which audience Firebase expected). A change to a key or client takes a few minutes to propagate.

### Release variables reported by `npm run check:store-readiness`

The script prints `unset <NAME> (this shell)` for each of these four; they are not repo values and are expected to be unset locally. Set them where they belong before a store release:

| Variable | Where | Used for |
|---|---|---|
| `APPLE_TEAM_ID` | website deployment (DEV and PROD) | `apple-app-site-association` (universal links) |
| `ANDROID_SHA256_CERT_FINGERPRINTS` | website deployment (DEV and PROD) | `assetlinks.json` (Android app links): upload key and Play App Signing key |
| `NEXT_PUBLIC_APP_STORE_ID` | website deployment, after the iOS listing is public | App Store badge and link (`lib/appLinks.ts`) |
| `EAS_PROJECT_ID` | shell or CI that runs EAS (set by `eas init`) | links the build to the EAS project (`app.config.js`) |

## Release steps

1. `npx eas-cli@latest login`, then `eas init` (links the project; export `EAS_PROJECT_ID`).
2. Create the EAS environment variables for `development`, `preview` and `production`.
3. Set `APPLE_TEAM_ID` and `ANDROID_SHA256_CERT_FINGERPRINTS` on the website deployments (DEV and PROD), then check `https://www.golandly.com/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` return JSON.
4. DEV testing: `eas build --profile testflight --platform all`, then `eas submit --profile testflight`. PROD: `eas build --profile production --platform all`, then `eas submit --profile production`.
5. After the listings are public, set the store variables above.

## Over-the-air updates (EAS Update)

JavaScript, asset and string changes can ship without a store release; native changes cannot. Updates apply silently on the next cold start (`checkAutomatically: ON_LOAD`, `fallbackToCacheTimeout: 0`); there is no in-app prompt. A launch crash falls back to the embedded bundle.

| | DEV | PROD |
|---|---|---|
| Build profile / channel | `testflight` (and `preview`, which keeps its own `preview` channel and gets no updates) / `testflight` | `production` / `production` |
| Publish | `npm run update:testflight -- --message "..."` | `npm run update:production -- --message "..."` |
| Branch, EAS environment | `testflight`, `preview` (`landly-dev`, `https://dev.golandly.com`) | `production`, `production` (`landly-be752`, `https://www.golandly.com`) |

- `runtimeVersion` uses the `appVersion` policy: it equals `version` in `landly-mobile/app.json` (`1.0.0`), the same on every machine and builder. (`fingerprint` was tried first and dropped: `Configure expo-updates` aborts the build whenever the hash computed on the developer machine differs from the builder's, and a local `node_modules` (leftover Gradle output, install differences) made it differ.) An update reaches only binaries with the same `version` and channel, so DEV and PROD stay apart by channel and branch, not by runtime version.
- **Bump `version` in `landly-mobile/app.json` whenever native code changes** (an Expo or React Native upgrade, a new native dependency, a config plugin, native config such as permissions or entitlements), then build new binaries before publishing updates. `appVersion` does not detect native changes: an update published for a version whose installed binaries lack the native code crashes them. Pure JavaScript, asset and string changes ship over the air under the same version. Binaries built before `expo-updates` was added never receive updates.
- Always publish with the npm scripts: they set `LANDLY_UPDATE_PROFILE`, which makes `app.config.js` skip the root `.env.local` and run the build guard. A bare `eas update` throws. `npm run update:testflight` also sets the DEV values itself (`EXPO_PUBLIC_FIREBASE_PROJECT_ID=landly-dev`, `EXPO_PUBLIC_API_BASE_URL=https://dev.golandly.com`), so it runs directly, whatever `landly-mobile/.env.local` holds (a LAN API URL, no project id); no manual prefix. `update:production` is unchanged and still needs the PROD values (`ota:production` supplies them) under the build guard.
- One-time: `eas channel:create testflight` and `eas channel:create production`, then check `eas channel:view` links each to the branch of the same name.
- Roll back with `eas update:rollback` (or republish a previous update with `eas update:republish`). Updates must stay compatible with the live web API and Firestore rules.
- Updates are disabled in Expo Go, development builds and local runs (no EAS project id), and `expo-updates` does nothing on web.

## Payments in v1

A perk is listed but cannot be bought while no payment gateway is live (no `TRANZILA_TERMINAL`, no dev sandbox): the server marks every public offer `comingSoon` (`lib/offers/purchaseAvailability.ts`), and the website and the app replace Buy with a "purchases open very soon" notice and a disabled button. Setting `TRANZILA_TERMINAL` turns purchases on with no app update.

There is no free-claim flow: every purchase goes through a gateway (`/api/payments/initiate`, Tranzila or the dev sandbox). While PROD has no terminal, a reviewer can browse perks, sign in with Apple or Google, view the profile and delete the account, but cannot buy. Say so in the App Review notes (purchases open once the payment provider is activated; vouchers are redeemed outside the app) and provide a demo account.

## App Review notes (when live checkout is wired)

Vouchers bought in the app are redeemed at physical merchants outside the app (in-store or on the merchant's own site), so they are goods and services consumed outside the app (Guideline 3.1.3(e)); payment is by card through Tranzila, not In-App Purchase. Say this in the review notes, and provide a demo account.

## Store forms

- Privacy Nutrition Label / Play Data Safety: email, name, phone number, approximate and precise location (when in use, optional), photos (optional profile picture), Firebase Auth identifiers. No tracking. Keep consistent with `/privacy`.
- Account deletion: in-app (Settings > Delete account) and on the web (`/settings/delete-account`). The request is recorded in `accountDeletionRequests/{uid}` and emailed to the team; the confirmation tells the member the account is deleted and confirmed by email within 30 days, matching the Privacy Policy.

## Google Wallet (Android, website)

Vouchers can be added to Google Wallet as a GenericObject of a GenericClass (`lib/wallet/googlePass.ts`: navy card, the offer as its title, issuer line, hero, a two-column row of issuer | redemption and order | valid until), next to Apple Wallet. Shown on Android and on desktop browsers, never on iPhone or iPad. A static snapshot, like the Apple pass.

| Value | Where |
|---|---|
| `GOOGLE_WALLET_ISSUER_ID` | website deployment, dev and prod (the same issuer). Unset: the badge stays hidden and the route answers 503. |
| Signing | the Firebase Admin service account of the deployment's own project (`FIREBASE_ADMIN_CLIENT_EMAIL` / `FIREBASE_ADMIN_PRIVATE_KEY`), which must be an issuer user in the Google Pay & Wallet Console, with the Wallet API enabled in its project |
| Class ids | `<issuer>.golandly_generic_prod` (production only) and `<issuer>.golandly_generic_dev` (preview, local); the older Offer classes `golandly_voucher_*` stay registered for passes already saved; created on first use, or ahead of time with `scripts/setupGoogleWalletClass.ts` (`--target dev`, or `--target prod --confirm-production`; `--update` patches an existing class, e.g. after changing the row layout) |
| Images | the pass's logo and hero are `public/wallet/google/logo.png` and `hero.png`, fetched by Google when a pass is saved, so they must be deployed first. They always come from a public https origin: the deployment, else `WALLET_ASSET_ORIGIN`, else `https://www.golandly.com`, never localhost |

The issuer (`3388000000023245879`) has been granted production access in the Google Pay & Wallet Console and is Active: it is no longer restricted to Demo-mode test users, so any member can save a pass (production class `3388000000023245879.golandly_voucher_prod`, dev class `3388000000023245879.golandly_voucher_dev`). The badge artwork in `public/wallet/google/` and `landly-mobile/assets/wallet/` is Google's own, unmodified (README.txt there).
