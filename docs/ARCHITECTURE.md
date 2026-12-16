# GoLandly System Architecture

Reference for developers working on the GoLandly platform: the Next.js web app, the Expo native app, the Firebase backend, the payments and inventory ledger, and the Raayonit integration. Every path, route, collection and environment variable named here exists in the repository.

Contents

1. System overview and monorepo topology
2. Environment isolation, security and identity
3. Commerce, payments and ledger inventory
4. Raayonit integration and daily catalog sync
5. Scalability, caching and observability
6. Diagrams
7. Directory map

---

## 1. System overview and monorepo topology

One repository holds three deployable surfaces that share one Firebase backend per environment.

| Surface | Location | Runtime |
|---|---|---|
| Web app and API | `app/`, `components/`, `lib/` | Next.js (App Router, `next` ^16.3), React 19, deployed on Vercel |
| Native app | `landly-mobile/` | Expo SDK 57, React Native 0.86, Expo Router 57, built and updated with EAS |
| Data and rules | `firestore.rules`, `storage.rules`, `firebase.indexes.json`, `firebase.json` | Cloud Firestore, Cloud Storage, Firebase Auth |

The web app serves two roles: the member and public website (mobile web and desktop web in one responsive shell) and the HTTP API (`app/api/**`) that both the website and the native app call.

### 1.1 Web platform

- Framework: Next.js App Router. Pages live under `app/`; shared UI under `components/<area>/`; domain logic and helpers under `lib/<area>/`.
- Rendering: the home page and the sitemap are ISR (`export const revalidate = 3600` in `app/page.tsx` and `app/sitemap.ts`). The language landing pages `app/join/[lang]/page.tsx` are statically generated through `generateStaticParams`. `next.config.js` redirects `/join?lang=xx` to `/join/xx` so those pages stay static.
- Security headers: `next.config.js` sets `Strict-Transport-Security` (two years, `includeSubDomains`, `preload`) and `X-Content-Type-Options: nosniff` on every path. The bare domain `golandly.com` redirects permanently to `www.golandly.com`.
- Routes of note: `app/offers`, `app/categories`, `app/checkout`, `app/order-success`, `app/member`, `app/profile`, `app/wishlist`, `app/business`, `app/admin`, `app/join`, `app/download`, `app/support`, `app/whatsapp`, `app/raayonit`.
- Admin area: `app/admin/**` with API routes in `app/api/admin/**` (businesses, inventory, merchants, newsletter, offers, orphans, payouts, places, pools, prelaunch, raayonit, session, system, uploads, usage, users, verify-password, whatsapp).

### 1.2 Internationalisation and bidirectional layout

- Five languages: `en`, `ru`, `es`, `fr`, `he`. The list is the single source of truth in `lib/i18n/languages.ts`; strings are in `lib/i18n/translations.ts`; the provider is `lib/i18n/LangProvider.tsx`, the hook `lib/i18n/useLang.ts`.
- Hebrew is right-to-left. `lib/i18n/langDirectionScript.ts` sets direction before hydration so the first paint is already correct. Layout uses CSS logical properties (`ps-`, `pe-`, `start`, `end`) rather than `left` and `right`, so one component tree serves both directions.
- Preference sync: `lib/i18n/preferredLanguage.ts` and `lib/i18n/PreferredLanguageSync.tsx` keep the member's language across devices.
- Content translation: offer text is translated on demand (`lib/i18n/contentTranslation.ts`, `lib/i18n/useLocalizedContent.ts`, `lib/translate/`) using Cloud Translation through the Admin service account (`getAdminAccessToken` in `lib/firebase/admin.ts`).
- Native app: `landly-mobile/locales/{en,es,fr,he,ru}.json` with `landly-mobile/src/i18n/LangProvider.tsx`.

### 1.3 Native app (`landly-mobile/`)

- Stack: `expo` ~57, `react-native` 0.86, `expo-router` ~57, `react-native-reanimated` 4.5, `@shopify/flash-list` 2.0, `expo-secure-store`, `expo-local-authentication`, `expo-updates` (versions from `landly-mobile/package.json`).
- Navigation (Expo Router, file based, `landly-mobile/src/app`): tabs `index`, `perks`, `raayonit`, `wallet`, `profile` under `(tabs)` with platform variants (`_layout.tsx`, `_layout.android.tsx`, `_layout.web.tsx`); `(auth)/login`; stacks `category`, `checkout`, `offer`, `order-success`, `settings`, `voucher`; `wishlist.tsx`; `raayonit-card.tsx`; `+native-intent.tsx` for deep links.
- Platform splitting uses file suffixes: `appleSignIn.ts` and `appleSignIn.web.ts`, `biometricLock.ts` and `biometricLock.web.ts`, `googleSignIn.ts`, `.android.ts` and `.web.ts`.
- Biometric app lock (`landly-mobile/src/auth/biometricLock.ts`, `AppLock.tsx`): the lock sits in front of the Firebase session already stored on the device. No secret is stored. Only a per-account flag is kept in the Keychain or Keystore through `expo-secure-store` (`keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY`), under keys `landly.applock.<uid>`, `landly.applock.delay.<uid>` and `landly.applock.lastEntry.<uid>`. The flag is per uid, survives sign-out, and is never inherited by another account on the same device. "Sign out of all devices" turns it off. Policy helpers are shared in `lib/auth/appLockPolicy.ts`.
- Builds and updates: `landly-mobile/eas.json` defines profiles `development` (dev client, simulator), `preview` (channel `preview`, Android APK), `testflight` (channel `testflight`, store distribution, auto-increment) and `production` (channel `production`, store distribution, auto-increment). Node 22.14.0 is pinned in the `base` profile. `landly-mobile/app.config.js` computes the `updates` block from the EAS channel; Expo Go and local runs have updates disabled. Release steps are in `docs/STORE_RELEASE.md`.
- Configuration: `landly-mobile/app.config.js` reads `EXPO_PUBLIC_FIREBASE_*` (falling back to the repo-root `NEXT_PUBLIC_FIREBASE_*` for local runs), `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.

### 1.4 Code shared between web and native

The native app imports web domain code directly rather than duplicating it.

- Alias `@shared/*` maps to `../lib/*` (`landly-mobile/tsconfig.json`; `landly-mobile/metro.config.js` implements it through `resolveRequest`, which also resolves package imports from shared code against the app's own `node_modules`). `@/*` maps to the repository root.
- Shared and client-safe modules include `lib/offers/offersStore.ts`, `lib/payments/orderNumber.ts`, `lib/offers/raayonitCategories.ts`, `lib/auth/otp.ts`, `lib/auth/appLockPolicy.ts`, `lib/firebase/envGuard.ts` and the i18n word lists. Modules suffixed `.server.ts` are server-only and are never imported by the app.
- Firebase client config has per-platform files: `lib/firebase/config.web.ts`, `config.native.ts`, `config.ts`.
- API access: the native app calls the same `app/api/**` routes as the website, with the Firebase ID token in the `Authorization` header. `lib/apiOrigin.ts` and `landly-mobile/src/lib/env.ts` choose the origin. The app avoids redirects on API calls because a redirect drops the `Authorization` header.

---

## 2. Environment isolation, security and identity

### 2.1 DEV and PROD separation

Two Firebase projects exist and must never mix.

| Environment | Firebase project | Where it runs |
|---|---|---|
| DEV | `landly-dev` | local `next dev`, local Expo, Vercel Preview |
| PROD | `landly-be752` | Vercel Production, store builds of the app |

`lib/firebase/envGuard.ts` turns a mismatch into an error at Firebase initialisation:

- `firebaseDeployTarget` classifies the build as `production`, `preview`, `local` or `unchecked` (unit tests, Expo release builds that EAS configures). `next.config.js` inlines `LANDLY_VERCEL` and `LANDLY_VERCEL_ENV` from `VERCEL` and `VERCEL_ENV` so the browser bundle and the server make the same decision.
- `assertFirebaseProjectForTarget`: a local build may not use `landly-be752`; Vercel Preview must use `landly-dev`; Vercel Production must use `landly-be752`.
- `assertFirebaseConfigConsistent`: the storage bucket and any `firebaseapp.com` or `web.app` auth domain must belong to the configured project. This catches the case where `.env` and `.env.local` merge key by key and one DEV key silently falls back to its PROD value.
- `assertAdminCredentials`: the Admin service account's project must match `NEXT_PUBLIC_FIREBASE_PROJECT_ID` and the target, and `FIREBASE_ADMIN_CLIENT_EMAIL` and `FIREBASE_ADMIN_PRIVATE_KEY` must be present.

`getAdminDb()`, `getAdminAuth()` and `getAdminBucket()` in `lib/firebase/admin.ts` are the only way server code reaches Firestore, Auth and Storage with Admin privileges. Because every call goes through them, a DEV deployment reads DEV and a PROD deployment reads PROD with no per-call project selection. The Admin SDK bypasses Security Rules, which is why the guard checks its credentials.

Environment boundaries:

- `.env` and `.env.local` hold local values; `.env.local` carries the `landly-dev` values and must be complete.
- Production secrets live in Vercel's Production environment. `.env.production.local` contains placeholders and is not a source of truth.
- Client caches are keyed by project (see `offersStore` in section 5) so a DEV copy cannot show in PROD.
- Parity: indexes, TTL policies and rules in `firebase.indexes.json` and `firestore.rules` are deployed to both projects. Scripts that mutate data are suffixed `-dev` unless explicitly a promotion (`scripts/promote-raayonit-prod.mts`).

### 2.2 Firestore Security Rules (`firestore.rules`)

The rule file ends with a default deny (`match /{document=**}`). Access is deny-by-default and opened per collection. Representative groups:

| Group | Collections | Access model |
|---|---|---|
| Member data | `users`, `users/{uid}/pushTokens` (server-written), `users/{uid}/sessions`, `vouchers`, `orders` | owner reads and limited writes, keyed by auth UID; email, phone and pending changes are server-only fields |
| Order internals | `orders/{orderId}/internal` | server-only |
| Public catalogue | `offers`, `businesses` | read per rules; writes through Admin routes |
| Auth state | `passkeys`, `webauthnChallenges`, `phoneVerifications`, `signupEmailVerifications`, `emailChangeRequests`, `adminLoginThrottle`, `rateLimits` | server-only |
| Counters and caches | `orderCounter`, `apiUsageStats`, `geoCache`, `system_config` | server-only |
| Inventory ledger | `suppliers`, `inventoryProducts`, `inventoryVouchers`, `importBatches`, `voucherEvents`, `reconciliationRuns`, `businessChanges`, `inventoryAlerts`, `raayonit_sync_logs` | server-only |
| Legacy and finance | `couponPools`, `merchantInvites`, `merchantInviteBatches`, `businessFinancials`, `businessContracts`, `payoutBatches`, `adminAuditLog` | server-only |
| Messaging | `whatsappInbound`, `whatsappConversations` (and `messages`), `newsletterCampaigns`, `newsletter_sends`, `newsletter_suppressions`, `prelaunch_*` | server-only |

Email and password sign-ups remain unverified until the emailed link is used; Google sign-ins are verified. Customer-only data is gated on verification. Business logins are admin-created and never touch customer-only data.

### 2.3 Authentication layers

1. Firebase Auth is the identity root. Server routes call `getDecodedTokenFromRequest` in `lib/firebase/verifyRequestUser.ts`, which runs `getAdminAuth().verifyIdToken(token, true)`. The second argument is `checkRevoked`, so a revoked session is rejected at the API even while its token has not expired. Helpers on top: `requireCustomer`, `requireVerifiedCustomer`, `requireVerifiedCustomerUid`, `requireBusinessUid`. Session revocation ("sign out of all devices") is in `lib/auth/sessionRevocation.ts`.
2. Sign-in providers: email and password, Google (`landly-mobile/src/auth/googleSignIn*.ts`, `lib/auth/oauthWebSignIn.ts`), Apple (`appleSignIn*.ts`, `lib/auth/appleWebRevocation.ts`).
3. Passkeys (WebAuthn / FIDO2): routes `app/api/auth/passkey/{register-options,register-verify,login-options,login-verify}`. Logic in `lib/auth/webauthn/` (`config.ts`, `challenges.ts`, `passkeys.ts`, `recentSignIn.ts`, `passkeyNames.ts`), browser side in `lib/auth/passkeyClient.ts`. Credentials are stored in `passkeys`, one-time challenges in `webauthnChallenges` (TTL on `expiresAt`). The relying party comes from `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS`, falling back to `APP_URL`; without either the routes answer 503 and the website hides passkey controls. Passkey endpoints are rate limited by `lib/auth/passkeyRateLimit.ts`.
4. One-time codes:
   - Signup email code: `app/api/auth/send-signup-otp` and `verify-signup-otp`. The salted hash is stored in `signupEmailVerifications/{uid}` (server-only); the code itself exists only in the email. At most one code per minute; issuing a new code invalidates the previous one and resets attempts. Verification runs inside `db.runTransaction`, so attempt counting and acceptance are atomic.
   - Phone change code: `lib/auth/phoneVerification.ts`. A six digit code from `randomInt`, hashed as `sha256("<uid>:<code>")` (`hashOtp`, salted with the uid so equal codes for two members never hash alike), compared with `timingSafeEqual` (`otpMatches`), at most `OTP_MAX_ATTEMPTS` (5) attempts. Stored in `phoneVerifications/{uid}`.
   - Channel selection (`lib/auth/otpChannel.ts`): SMS for Israeli (+972) numbers through the 019 gateway (`lib/otp/gateway019.ts`, `gateway019Contract.ts`, credentials `SMS_019_USERNAME`, `SMS_019_TOKEN`, `SMS_019_SENDER`); WhatsApp for all other countries through the Graph API (`lib/whatsapp/graph.ts`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`). Live sending is gated by `OTP_019_LIVE` and `WHATSAPP_OTP_LIVE`; otherwise a development provider prints the code.
5. Admin session: password verification (`app/api/admin/verify-password`, `app/api/admin/session`), session logic in `lib/admin/adminSession.ts`, brute-force throttle in `lib/auth/adminLoginThrottle.ts` backed by `adminLoginThrottle` (TTL).
6. Cron authentication: `Authorization: Bearer $CRON_SECRET`, fail-closed when unset (`lib/inventory/ledger/cronAuth.ts`).
7. Payment webhook authentication: `TRANZILA_WEBHOOK_SECRET` (`lib/payments/verifyWebhookSecret.ts`) plus signed notify URLs (`lib/payments/notifyToken.ts`).

### 2.4 Wallet passes

- Apple Wallet: `lib/wallet/applePass.ts` builds and signs the `.pkpass`; route `app/api/wallet/apple/[voucherId]`. Signing material from `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_PEM`, `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID`; the link ticket is signed with `APPLE_PASS_TICKET_SECRET` (`lib/wallet/passTicket.ts`). `next.config.js` (`outputFileTracingIncludes`) ships `lib/wallet/assets/**` and `public/categories/**` with that serverless function because they are read from disk at runtime. Setup notes: `docs/apple-wallet-configuration.md`.
- Google Wallet: `lib/wallet/googlePass.ts` and `googleWalletApi.ts`; route `app/api/wallet/google/[voucherId]`; issuer from `GOOGLE_WALLET_ISSUER_ID`; class bootstrap in `scripts/setupGoogleWalletClass.ts`. Setup notes: `docs/google-cloud-configuration.md`.
- Availability checks per platform: `lib/payments/walletAvailability.ts`, `lib/wallet/walletSupport.ts`.

### 2.5 Per-UID biometric lock

See section 1.3. The lock is a device-local gate keyed by uid; it adds no server state and does not replace Firebase Auth.

---

## 3. Commerce, payments and ledger inventory

### 3.1 Checkout and idempotent settlement

Routes: `app/api/payments/initiate`, `app/api/payments/confirm`, `app/api/payments/tranzila-webhook`, `app/api/payments/dev-sandbox`.

1. Initiate (`lib/payments/initiateOrder.ts`): validates the member and the offer, creates a `pending` order document with a frozen terminal and amount, and reserves stock. A reload of the same pending order (same member, offer, terminal and price) reuses it. Behind the durable rate limiter because it costs money.
2. Payment: Tranzila hosted fields (`lib/payments/hostedFields*.ts`, `hostedPayment.ts`, `tranzilaHandshake.ts`, `handshakeBudget.ts`). Configuration in `lib/payments/tranzilaConfig.ts` (`TRANZILA_TERMINAL`, `TRANZILA_WEBHOOK_SECRET`).
3. Settlement entry points: the Tranzila notify trigger (`tranzila-webhook`, parsed by `parseTranzilaNotification.ts` and `parseNotifyTrigger.ts`) and the client-forwarded `confirm` route. Both call `settleVerifiedPayment` (`lib/payments/settleVerifiedPayment.ts`), the single path from "Tranzila may have charged this" to a voucher. Tranzila is asked what it holds for the order (`verifyTranzilaTransaction.ts`, `reportsVerifier.ts`); the settled event is built from Tranzila's own record after it matches, and `expectedAmountAgorot` from the signed notify URL must also agree. A `response_hash` mode settles from the signed charge response (`responseHashVerifier.ts`).
4. Claim (`lib/payments/claimOfferForOrder.ts`): one Firestore transaction that re-checks terminal, currency, amount and the receipt, runs every read before every write, issues the voucher and the order number, and moves the ledger code `RESERVED -> SOLD -> DELIVERED`. No email or network call runs inside it, because Firestore may retry the whole transaction on contention. Replays of the same notification find the order already settled and change nothing, which makes settlement idempotent.
5. Outcomes returned by settlement: `paid`, `declined` (retryable: the order stays `pending` and its code stays held, the declined attempt is kept as an audit receipt), `failed` (final decline, dev sandbox only), `pending`.
6. Confirmation email: `lib/payments/orderConfirmation.ts` and `lib/email/`, sent after the transaction.
7. Archived sandbox orders move to `supersededOrders`, removed by TTL (`initiateOrder.ts`).

Dev sandbox (`lib/payments/devSandbox.ts`): a payment simulator for environments with no live gateway. It stamps orders with a sandbox terminal and settles them through `app/api/payments/dev-sandbox` using the same `claimOfferForOrder` transaction as the webhook.

| Environment | Sandbox |
|---|---|
| Local `next dev` without Tranzila credentials | on by default |
| Vercel Preview | on only with `PAYMENT_SANDBOX=1` and both client and Admin project IDs equal to `landly-dev` |
| Vercel Production | never |
| Any environment with a real `TRANZILA_TERMINAL` | never |

Order numbers (`lib/payments/orderNumber.ts`): `#1001`, `#1002`, ... A single counter document would cap checkout near one settlement per second, so the sequence is sharded over `orderCounter/{0..9}`. A shard issues `legacyLast + count * 10 + shard + 1`; shards never collide, the shard is chosen from the order id so a retry lands on the same one, and the legacy counter in `metadata/counters` is read-only. The module is shared with the app and the confirmation email.

### 3.2 Distributed ledger inventory

Source of truth for voucher stock. Code in `lib/inventory/ledger/`.

Collections (`lib/inventory/ledger/types.ts`): `suppliers`, `inventoryProducts`, `inventoryVouchers`, `importBatches`, `voucherEvents`, `reconciliationRuns`, `businessChanges`, `inventoryAlerts`.

- `inventoryProducts`: a sellable product and its stock policy.
- `inventoryVouchers`: one document per code with a `status`, optional `reservedUntil`, `expiresAt`, balance in agorot.
- `voucherEvents`: append-only audit log; one event per transition, named by supplier and `externalEventId` where a supplier event is the cause, which makes supplier callbacks idempotent.
- `importBatches`: uploaded code sheets (`lib/inventory/parseCodeSheet.ts`, `readCodeSheetFile.ts`, `ledger/importBatch.ts`).

State machine (`lib/inventory/ledger/transitions.ts`, table `ALLOWED`):

```
STAGED -> IN_STOCK | VOID
IN_STOCK -> RESERVED | EXPIRED | VOID
RESERVED -> IN_STOCK | SOLD | VOID
SOLD -> DELIVERED | CANCELLED | VOID
DELIVERED -> PARTIALLY_REDEEMED | REDEEMED | CANCELLED | EXPIRED | VOID
PARTIALLY_REDEEMED -> PARTIALLY_REDEEMED | REDEEMED | EXPIRED | VOID
CANCELLED -> IN_STOCK (only after supplier-confirmed void) | VOID
REDEEMED, EXPIRED, VOID: terminal
```

Iron rule: nothing but `transitions.ts` writes `status` on `inventoryVouchers`. `planTransition` is pure (validates the edge and guards, builds the patch and event); `commitPlan` writes the patch and its `voucherEvents` document in one transaction. `tests/unit/ledgerIronRule.test.ts` searches the code base to enforce it.

Reservation and release:

- Checkout holds a code for 15 minutes (`RESERVATION_MINUTES = 15` in `types.ts`), with at most `MAX_HOLDS_PER_MEMBER = 3` holds per member (`stock.ts`).
- Candidate ids are chosen in random order so concurrent buyers rarely pick the same code. Available count uses an aggregation count, so there is no hot counter document.
- `app/api/cron/inventory-release` runs every 5 minutes (`vercel.json`) and returns `RESERVED` codes past their hold to `IN_STOCK`.
- `app/api/cron/inventory-daily` runs daily at 05:00 UTC: expires codes past their date, raises stock, balance and supplier alerts (`ledger/alerts.ts`, `alertEmail.ts`), and sends member reminders (`ledger/customerReminders.ts`).

Supplier adapters (`lib/inventory/suppliers/`): `SupplierAdapter.ts` interface, `RaayonitAdapter.ts`, `MultipassAdapter.ts`, `raayonitDirectory.ts`.

Legacy pools: `couponPools` (with subcollections) and `lib/inventory/poolAllocation.ts`, `poolAdmin.ts` are the earlier stock model. `lib/inventory/ledger/migratePools.ts` and `scripts/migrate-pools-dev.mts` move a pool into the ledger; `ledger/stock.ts` decides per product whether stock lives in the ledger. Admin routes: `app/api/admin/pools`, `app/api/admin/inventory`.

### 3.3 Merchants and settlement

- Onboarding: invite tokens (`lib/merchants/inviteToken.ts`, `invites.ts`, `inviteInput.ts`) stored as `merchantInvites` and `merchantInviteBatches`; onboarding flow and copy in `lib/merchants/onboarding.ts`; contract PDF and email (`contractPdf.ts`, `contractEmail.ts`) stored in `businessContracts`; financial profile in `businessFinancials`.
- Settlement: monthly merchant settlement in `lib/finance/settlement.ts` producing `payoutBatches`. `lib/finance/masavGenerator.ts` produces the Israeli MASAV clearing flat file: fixed width, 128 characters per line, record types `K` (header), `1` (detail per payee), `5` (trailer with count and control sum). It is pure, has no I/O, and is not yet connected to a bank. Admin route: `app/api/admin/payouts`.
- Audit: privileged admin actions are written to `adminAuditLog`.

---

## 4. Raayonit integration and daily catalog sync

Raayonit ("תו על") is an external multi-brand gift-card network. GoLandly lists its brands as offers and sells Raayonit codes through the ledger.

### 4.1 Catalogue and taxonomy

- Canonical catalogue: `lib/inventory/raayonitCatalog.ts`, `raayonitCanonicalCatalog.ts`, snapshot `raayonitCatalog.snapshot.json`, venue geodata `raayonitVenueGeo.json`. `raayonitCatalog.ts` builds one multi-chain card plus one card per participating brand or business.
- 18-category taxonomy: `lib/offers/raayonitCategories.ts` defines the 18 categories of Raayonit's own "מיין לפי תחומים" filter in the source page's order; each listing section maps to exactly one, and every network page belongs to `networks`. The file is client-safe so the sync, the offers API, the website and the app share it. Brand-to-category assignment is data in `lib/offers/raayonitCategoryMembership.json` (keyed by Raayonit category id) and `raayonitCategoryByKey.json`; GoLandly's own category mapping is in `lib/offers/landlyRaayonitCategories.ts`. Filtering helpers: `lib/offers/brandCategoryFilter.ts`, `raayonitFilterMemory.ts`, `raayonitRegions.ts`.
- Display gate: `isRaayonitDisplayEnabled()` (`lib/flags/raayonitDisplayStore.ts`, `featureFlags.server.ts`; public flags at `app/api/public/flags`) controls whether Raayonit cards are shown and whether sync changes may be approved.

### 4.2 Daily sync and diff

Files: `lib/inventory/raayonitDailySync.ts`, `raayonitCatalogSync.ts`, `raayonitLiveDiff.ts`, `raayonitPrintList.ts`, `raayonitPrintReconcile.ts`, `raayonitSyncAlert.ts`. Entry points: the cron route `app/api/cron/raayonit-sync`, the admin button (`app/api/admin/raayonit/sync`) and the CLI `scripts/raayonit-daily-sync.mts`.

Behaviour:

1. Reads Raayonit's live directory page and its print page. The print page is the source of truth for which businesses are listed and under which section; it fixes each card's categories and hides a card whose business it no longer lists.
2. Diffs against the cards held and writes only the difference. Unchanged cards cause no offer write and no translation call.
3. Added, returned, removed and redemption-method-changed entries are recorded in `businessChanges` as `PENDING`. The sync never publishes, archives or rewrites a card itself. An admin approves each change (`lib/inventory/ledger/businessChangeApproval.ts`, `businessChanges.ts`; review UI backed by `app/api/admin/raayonit/review`). Approving an addition publishes a known brand or stages an unknown one as a draft; approving a removal soft-archives the card, never deletes it, so issued vouchers keep working. Archived cards can be restored from the admin changed-businesses tab (`raayonitCardTabs.ts`, `raayonitCardActions.ts`, `raayonitChangedList.ts`).
4. Safety guard: the run stops with no offer written when the page looks wrong, the print list has fewer than `MIN_PRINT_ROWS` rows, the response is non-HTML or an HTTP error, or the change set is implausibly large.
5. Concurrency: a Firestore lock on `raayonit_sync_logs/{day}` (stale after `LOCK_STALE_MS`, 15 minutes) makes repeated triggers a no-op.
6. Schedule: `vercel.json` fires `/api/cron/raayonit-sync` at 01:00 and 02:00 UTC. The route runs only when it is 04:00 in `Asia/Jerusalem` (the 02:00 UTC firing in winter, the 01:00 UTC firing in summer); the other firing answers `{ skipped: 'wrong-hour' }`. Fail-closed on a missing `CRON_SECRET`.
7. Alerts: failures raise `lib/inventory/raayonitSyncAlert.ts`.

Operational scripts (all DEV-targeted unless named otherwise): `scripts/raayonit-scrape.mts`, `raayonit-snapshot.mts`, `raayonit-images.mts`, `raayonit-geo.mts`, `raayonit-category-membership.mts`, `raayonit-print-classify.mts`, `seed-raayonit-dev.mts`, `audit-raayonit-dev.mts`, `recategorize-raayonit-dev.mts`, `sync-raayonit-categories-dev.mts`, and the guarded promotion `promote-raayonit-prod.mts` (library `lib/inventory/raayonitPromote.ts`).

### 4.3 Brand assets

- `components/ui/BrandMedia.tsx` (web) and `landly-mobile/src/components/BrandMedia.tsx` (native) render a brand's picture filling its frame edge to edge. A venue photo (`cover`) stretches across all four edges. A logo is stacked in three layers: a blurred copy at one eighth size scaled up, a soft tint, then the crisp logo centred and whole. A small-tile variant draws one crisp logo on a white ground with no blur layer.
- `components/home/BrandLogoWall.tsx` and `landly-mobile/src/components/BrandLogoWall.tsx` build the logo wall; `components/offers/BrandStrip.tsx` and `landly-mobile/src/components/BrandStrip.tsx` the brand rail.
- Image URL normalisation: `lib/offers/imageUrl.ts`, `merchantLogo.ts`, `dealImage.ts`, `imageFit.ts`; ingest helpers `lib/inventory/raayonitImageUtils.ts`; native `landly-mobile/src/lib/raayonitBrandImages.ts`, `merchantLogo.ts`.
- Landing marquee photos are self-hosted in `public/images/hero-marquee`; licences in `docs/IMAGE_LICENSES.md` and `docs/CATEGORY_IMAGES_LICENSES.md`.

---

## 5. Scalability, caching and observability

### 5.1 Catalogue read path

```
Firestore offers
   |  lib/firebase/offerPages.server.ts   (paged by document id, hard ceiling, warns before it)
   v
lib/firebase/offersCache.server.ts        (unstable_cache, tag, single-flight recompute, stale-if-error)
   v
GET /api/public/offers                    (Cache-Control: public, s-maxage=60, stale-while-revalidate=300)
   v
lib/offers/offersStore.ts                 (client SWR store + persisted copy, max age 24 h)
```

- `offerPages.server.ts` is the one bounded way the server reads `offers` for anything a visitor sees (cached list, home page, sitemap). A single unordered `limit(n)` silently drops documents past `n`, and retired cards count toward it, so the collection is read in pages by document id up to a ceiling. Unpublished documents are filtered there; a missing `published` field means published.
- `offersCache.server.ts` wraps the recompute in `unstable_cache` (`revalidate: PUBLIC_OFFERS_REVALIDATE_SECONDS`, one tag). A module-level `inflight` promise gives single-flight recomputation: concurrent requests share one Firestore pass instead of repeating the list, the batched gets and the stock counts. If a recompute fails, the last good catalogue is served (stale-if-error). `revalidatePublicOffers()` calls `revalidateTag(tag, 'max')` after an admin change, so the next request gets the previous list while one recompute runs behind it.
- Checkout never reads the cache: `initiateOrder` and `claimOfferForOrder` re-read the offer inside their transactions, so a briefly stale price or stock count is never charged.
- Client store (`lib/offers/offersStore.ts`, wired in `lib/firebase/offers.ts`): renders the held copy immediately and refreshes quietly when it is older than `freshMs`; all subscribed screens update together. The last good list is persisted on the device (AsyncStorage in the app, `localStorage` on the web) under a key scoped to the Firebase project, and dropped after `OFFERS_MAX_AGE_MS` (24 hours). The persisted list is split into parts under `<key>:0`, `<key>:1`, ... because Android's AsyncStorage cannot read a single row over 2 MB. Lists too large for a browser's `localStorage` are not saved. Storage failures never surface.
- ISR: `app/page.tsx` and `app/sitemap.ts` revalidate hourly.

### 5.2 Sharded counters

| Counter | Where | Why sharded |
|---|---|---|
| Order number | `orderCounter/{0..9}` (`lib/payments/orderNumber.ts`) | one document sustains about one write per second |
| Offer claims for unlimited offers | `offers/{id}/claimShards/{0..9}` (`lib/offers/claimShards.ts`) | every sale of a popular offer would queue on one document; a limited offer keeps a strict single-document count because its stock check must read and write atomically; readers add the shards to `claimedCount` |
| API usage | `apiUsageStats/{YYYY-MM}_{0..9}` (`lib/usage/recordUsage.ts`, `usageTypes.ts`) | one merge write with `FieldValue.increment` per event and no read; the shard is picked at random |

Usage reporting and cost accounting: `lib/usage/loadUsageReport.server.ts`, `quota.ts`, `quota.server.ts`, `pricing.ts`, `exchangeRate.server.ts`, `tranzilaCost.server.ts`, `monthlyCostsReport.server.ts`; monthly email through `app/api/cron/monthly-costs-report` (05:00 UTC on the 1st); admin route `app/api/admin/usage`.

### 5.3 Durable rate limiting

- `lib/auth/durableRateLimit.server.ts`: fixed-window counters in `rateLimits/*` (server-only). The key is hashed, never stored. Used on routes that cost money or send mail: payment start, OTP and email changes, password reset, verification, contact mail. A request over the limit writes nothing. It fails open: if Firestore is unreachable the request proceeds to the in-memory limit the caller already applied, rather than locking everyone out.
- `lib/auth/windowCounter.ts`: a per-process fixed-window counter placed in front of the durable one. It only refuses early, sparing a Firestore transaction for a caller already over budget. Sweeps run at most every `SWEEP_MS` and the map is capped, so a flood of unique keys cannot stall a request or grow memory.
- Scope-specific wrappers: `lib/auth/uidRateLimit.ts`, `passkeyRateLimit.ts`, `passwordResetRateLimit.ts`, `verificationRateLimit.ts`, `contactFormRateLimit.ts`, `lib/maps/reverseGeocodeLimit.ts`, `lib/prelaunch/throttle.server.ts` (the `prelaunch_throttle` collection).
- Cheap reads stay on the in-memory limiters, since a Firestore write per request would cost more than the abuse it stops.

### 5.4 Composite indexes (`firebase.indexes.json`)

| Collection | Fields |
|---|---|
| `offers` | `businessId`, `title`, `__name__` |
| `vouchers` | `businessId`, `status`, `takenAt` desc; `businessId`, `status`, `redeemedAt` desc; `fulfillmentType`, `status`, `expiresAt` |
| `orders` | `status`, `paidAt` |
| `inventoryVouchers` | `status`, `reservedUntil` (hold release); `status`, `expiresAt` (expiry sweep) |
| `voucherEvents` | `voucherId`, `occurredAt` |
| `importBatches` | `supplierId`, `importedAt` desc |
| `businessChanges` | `status`, `detectedAt` desc |
| `inventoryAlerts` | `resolvedAt`, `createdAt` desc |

Indexes and TTL policies must be deployed to both projects (`landly-dev` and `landly-be752`) in the same change.

### 5.5 TTL cleanup policies (`fieldOverrides` in `firebase.indexes.json`)

All use the `expiresAt` field.

| Collection group | Holds |
|---|---|
| `webauthnChallenges` | one-time passkey challenges |
| `adminLoginThrottle` | admin sign-in throttle |
| `rateLimits` | durable rate-limit windows |
| `prelaunch_throttle` | pre-launch form throttle |
| `messages` | WhatsApp conversation messages |
| `whatsappInbound` | inbound WhatsApp message ids |
| `whatsappConversations` | WhatsApp conversation state |
| `geoCache` | reverse-geocode cache (`lib/geo.ts`, `app/api/geo/reverse`) |
| `supersededOrders` | archived sandbox orders |
| `newsletter_sends` | per-recipient newsletter send records |

### 5.6 Other scheduled work (`vercel.json`)

| Path | Schedule (UTC) | Purpose |
|---|---|---|
| `/api/cron/whatsapp-idle` | every 5 minutes | idle WhatsApp conversation sweep (`lib/whatsapp/idleSweep.ts`) |
| `/api/cron/inventory-release` | every 5 minutes | release expired checkout holds |
| `/api/cron/inventory-daily` | 05:00 daily | expire, alert, remind |
| `/api/cron/raayonit-sync` | 01:00 and 02:00 daily | Raayonit diff, gated to 04:00 Asia/Jerusalem |
| `/api/cron/monthly-costs-report` | 05:00 on the 1st | usage and cost email |

### 5.7 Observability

- Request telemetry: `lib/auth/requestContext.ts`, `clientIp.ts`.
- Cost and quota usage: `apiUsageStats` (section 5.2).
- Inventory alerts: `inventoryAlerts` collection and `ledger/alertEmail.ts`.
- Sync status: `raayonit_sync_logs/{day}`, `raayonitSyncAlert.ts`.
- Audit: `adminAuditLog`, `voucherEvents`.
- Support inbox: `lib/whatsapp/` (`adminInbox.ts`, `conversationLog.ts`, `supportBot.ts`, `escalation.ts`, `signature.ts`) with the webhook at `app/api/webhooks/whatsapp`.
- Verification: unit tests under `tests/unit`, ledger tests under `tests/inventory`, Firestore emulator tests under `tests/emulator` (`npm run test:emulator`), native tests in `landly-mobile/tests`.

---

## 6. Diagrams

### 6.1 System topology

```mermaid
flowchart LR
  subgraph Clients
    W[Website: mobile web and desktop web]
    A[Expo app: iOS and Android]
  end
  subgraph Vercel
    P[Next.js pages: app/]
    API[API routes: app/api/**]
    CRON[Cron routes: app/api/cron/*]
  end
  subgraph Firebase
    AUTH[Firebase Auth]
    FS[(Cloud Firestore)]
    ST[(Cloud Storage)]
  end
  subgraph External
    TZ[Tranzila]
    RY[Raayonit]
    G019[019 SMS gateway]
    WA[WhatsApp Graph API]
    RS[Resend email]
    WL[Apple and Google Wallet]
  end
  W --> P
  W --> API
  A --> API
  W --> AUTH
  A --> AUTH
  W -. rules-checked reads .-> FS
  A -. rules-checked reads .-> FS
  API -->|Admin SDK via getAdminDb| FS
  API --> AUTH
  API --> ST
  CRON --> FS
  API <--> TZ
  CRON --> RY
  API --> G019
  API <--> WA
  API --> RS
  API --> WL
```

### 6.2 Checkout and settlement

```mermaid
sequenceDiagram
  participant C as Client (web or app)
  participant I as POST /api/payments/initiate
  participant T as Tranzila
  participant N as tranzila-webhook / confirm
  participant S as settleVerifiedPayment
  participant X as claimOfferForOrder (transaction)
  participant L as Ledger (inventoryVouchers, voucherEvents)
  C->>I: ID token + offer
  I->>L: reserve code (IN_STOCK -> RESERVED, 15 min)
  I-->>C: pending order, signed notify URL
  C->>T: card details (hosted fields)
  T->>N: notify trigger / client forwards result
  N->>S: order id
  S->>T: ask what Tranzila holds for the order
  S->>X: verified settlement event
  X->>L: RESERVED -> SOLD -> DELIVERED, order number, voucher
  X-->>S: paid / declined / pending
  S-->>C: result, confirmation email afterwards
```

### 6.3 Raayonit daily sync

```
Vercel Cron 01:00 and 02:00 UTC
  -> /api/cron/raayonit-sync   (Bearer CRON_SECRET; runs only at 04:00 Asia/Jerusalem)
       -> lock raayonit_sync_logs/{day}
       -> read print page + live directory
       -> safety guard (row count, HTML, change size)
       -> diff against held cards
       -> businessChanges (PENDING) ---> admin review ---> publish / stage draft / soft-archive
                                                      \--> restore (changed-businesses tab)
```

### 6.4 Voucher state machine

```
STAGED -> IN_STOCK -> RESERVED -> SOLD -> DELIVERED -> PARTIALLY_REDEEMED -> REDEEMED
             ^           |                    |
             +-----------+ (hold expiry)      +-> CANCELLED -> IN_STOCK (supplier-confirmed void)
IN_STOCK, DELIVERED, PARTIALLY_REDEEMED -> EXPIRED
any non-terminal -> VOID
```

### 6.5 Catalogue read path

```
Admin edit -> revalidatePublicOffers() -> tag invalidated ("max": serve stale, recompute behind)
Visitor -> CDN (s-maxage=60, swr=300) -> /api/public/offers -> unstable_cache -> single-flight recompute -> offerPages.server.ts -> Firestore
Client  -> offersStore (fresh/stale, 24 h persisted copy keyed by Firebase project)
```

---

## 7. Directory map

```
.
├── app/                    Next.js App Router: pages and API routes
│   ├── api/
│   │   ├── account/        profile, email and phone change
│   │   ├── admin/          admin APIs (businesses, inventory, merchants, newsletter, offers, orphans,
│   │   │                   payouts, places, pools, prelaunch, raayonit, session, system, uploads,
│   │   │                   usage, users, verify-password, whatsapp)
│   │   ├── auth/           signup OTP, verification, password reset, passkey/*
│   │   ├── business/       merchant-facing APIs
│   │   ├── cron/           inventory-daily, inventory-release, monthly-costs-report,
│   │   │                   raayonit-sync, whatsapp-idle
│   │   ├── geo/            reverse geocoding
│   │   ├── newsletter/, prelaunch/, support/, vouchers/
│   │   ├── payments/       initiate, confirm, tranzila-webhook, dev-sandbox
│   │   ├── public/         offers, flags
│   │   ├── wallet/         apple, google
│   │   └── webhooks/       whatsapp
│   ├── admin/, business/, member/, profile/, checkout/, order-success/,
│   │   offers/, categories/, join/, wishlist/, support/, whatsapp/, raayonit/ ...
│   └── page.tsx, layout.tsx, sitemap.ts, robots.ts, manifest.ts
├── components/             UI by area: admin, auth, business, checkout, discover, home, landing,
│                           layout, member, navigation, offers, perks, profile, raayonit, ui ...
├── lib/                    domain logic (shared with the app through @shared/*)
│   ├── firebase/           admin.ts, envGuard.ts, verifyRequestUser.ts, offersCache.server.ts,
│   │                       offerPages.server.ts, providers and hooks
│   ├── auth/               OTP, passkeys (webauthn/), rate limits, session revocation
│   ├── payments/           initiate, claim, settle, Tranzila, sandbox, order numbers
│   ├── inventory/          ledger/ (state machine, stock, alerts), suppliers/, Raayonit sync and catalog
│   ├── offers/             offersStore, claimShards, categories, image helpers
│   ├── wallet/             Apple and Google pass generation
│   ├── merchants/, finance/ onboarding, contracts, settlement, MASAV
│   ├── usage/              API usage, quota, cost reports
│   ├── whatsapp/, otp/, email/, newsletter/, push/, maps/, i18n/, flags/, ...
├── landly-mobile/          Expo app
│   ├── src/app/            Expo Router screens: (tabs), (auth), offer, voucher, checkout ...
│   ├── src/auth/           biometric lock, Apple and Google sign-in, onboarding
│   ├── src/components/, src/lib/, src/i18n/, locales/, modules/, plugins/
│   ├── eas.json, app.config.js, metro.config.js
│   └── tests/
├── scripts/                operational and migration scripts (DEV-targeted unless named otherwise)
├── tests/                  unit/, inventory/, emulator/, fixtures/, helpers/
├── docs/                   ARCHITECTURE.md, STORE_RELEASE.md, wallet and payment configuration, image licences
├── firestore.rules         Firestore Security Rules
├── storage.rules           Cloud Storage rules
├── firebase.indexes.json   composite indexes and TTL policies
├── firebase.json, firebase.test.json
├── vercel.json             cron schedules
├── next.config.js          redirects, headers, env inlining, wallet asset tracing
└── eas.json                (root) EAS configuration; the app's own is landly-mobile/eas.json
```
