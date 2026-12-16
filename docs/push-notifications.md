# Push notifications

Transactional only: **voucher ready** when a purchase settles, and **expiry reminders** 30 and 7 days before expiry (same vouchers and schedule as the reminder emails, so `raayonit_pool` vouchers only). Marketing stays on email.

## How it works

| | Token | Delivery |
|---|---|---|
| iOS app | Expo push token | Expo push service → APNs |
| Android app | FCM registration token | Firebase Admin SDK, data-only message |
| Web | FCM web token (`public/firebase-messaging-sw.js`) | Firebase Admin SDK |

- The switch is per device. Clients register and unregister through `/api/push/tokens`; they cannot write `users/{uid}/pushTokens` themselves.
- `pushTokenOwners/{sha256(token)}` holds the one member a token belongs to. Registering it for another member moves it.
- `pushDeliveries/{id}` deduplicates sends and holds Expo receipt ids. Server-only, TTL on `expiresAt`.
- `/api/cron/push-receipts` reads Expo receipts every 30 minutes and removes dead tokens. Vercel runs crons on Production only; on Preview call it with the cron secret.
- `LANDLY_PUSH_ENABLED` must be exactly `true`. Otherwise nothing registers or sends and the UI hides the feature.

## Setup, per environment

Do all of it in `landly-dev` first, then `landly-be752`.

1. Google Cloud: enable **Firebase Cloud Messaging API (V1)**. Confirm the existing Admin service account may send messages.
2. Firebase console: register the Android app (same package name in both projects) and download its `google-services.json`.
3. EAS: add that file as a **file** environment variable named `GOOGLE_SERVICES_JSON` in the matching EAS environment. An Android EAS build fails without it, or if its `project_id` is the other project's.
4. EAS credentials (iOS): upload an APNs `.p8` key and make sure the App ID has the Push Notifications capability. If Expo "enhanced push security" is on, create an access token.
5. Firebase console → Cloud Messaging → Web Push certificates: generate the key pair.
6. Vercel env (Preview = DEV, Production = PROD):
   - `NEXT_PUBLIC_FIREBASE_VAPID_KEY` = that project's public key (without it, web push is hidden)
   - `LANDLY_PUSH_ENABLED` = `true` on Preview, `false` on Production until the store builds are out
   - `EXPO_ACCESS_TOKEN` only if enhanced push security is on
7. Firestore rules and TTL:
   ```sh
   firebase deploy --only firestore:rules,firestore:indexes -P dev
   firebase deploy --only firestore:rules,firestore:indexes -P default
   ```
   Then confirm the TTL policy on `pushDeliveries.expiresAt` is active.
8. Ship new store builds. This is a native change and `runtimeVersion` is now 1.1.0: an OTA update cannot add push to 1.0.x installs.

## Before turning it on in Production

- Update the privacy policy, App Store privacy labels and Play Data safety (device push token, linked to the account).
- Test on a physical iPhone, a physical Android phone and each supported browser. Unit tests and the simulator do not prove delivery.
- Send a test to one member's devices: `POST /api/admin/users/{uid}/push-test` as an admin (audited).

## Turning it off

Set `LANDLY_PUSH_ENABLED=false` and redeploy. Stored tokens stay but nothing is sent.
