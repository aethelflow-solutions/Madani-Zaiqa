# QA Test Plan & Release Verification Report — Multi-Brand Cloud Kitchen Platform (Prompt 1)

**Document ID:** `QA-04`  
**Version:** `2.0` (Post-Remediation Re-Verification)  
**Date:** `2026-12-18`  
**Prepared By:** Principal QA & Test Automation Lead  
**Scope:** Prompt 1 (`packages/shared-contracts`, `apps/api`, `apps/customer-app`) + Prompt 2 Boundary (`apps/kitchen-kds`)  
**Source Specifications:** `docs/pmo/01-discovery-prd.md` (`PRD-01`), `docs/pmo/02-architecture-and-api-contract.md` (`ARCH-02`), `docs/pmo/00-project-charter.md`  
**QA Verdict:** **`CONDITIONAL GO`** — **Automated Verification Gate PASSED (22/22 tests, Android Hermes bundle export, Prompt 2 boundary intact); Production Store Release remains gated on Live Merchant SDKs & Physical-Device Sign-Off (Section 6)**

---

## 1. Test Scope & Environment

### 1.1 Verification Scope
This post-remediation QA re-verification audited all patched files in `packages/shared-contracts`, `apps/api`, and `apps/customer-app`, executed the complete monorepo typecheck, API build, automated unit/integration/component suites, Expo public config & Android Hermes Metro bundle export, live runtime API probes, and confirmed the `apps/kitchen-kds` Prompt 2 boundary.

**Explicitly Out of Scope (Phase 2 / Prompt 2):**
- `US-207` (Group Ordering), `US-405` (Meal Passes), `US-601` (Passkeys), `US-602` (ML Personalization).
- `apps/kitchen-kds` application UI (reserved for Prompt 2).

### 1.2 Environment & Tooling Observed
| Component | Observed Environment / Configuration |
| :--- | :--- |
| **OS / Host** | macOS (`darwin`), zsh |
| **Node.js / npm** | Node `v24.12.0`, npm `11.6.2` |
| **Monorepo TypeScript** | TypeScript `^5.9.3` (`strict: true`, `noUncheckedIndexedAccess: true` in `tsconfig.base.json`) |
| **Contracts Test Runner** | Node built-in test runner (`node --test dist/test/*.test.js`) with `zod ^3.24.4` |
| **API Runtime & Tests** | Fastify `^5.12.10`, `ws ^8.23.3`, `jose ^6.3.1`, Node 24 built-in `node:sqlite`, `tsx --test test/*.test.ts` |
| **Mobile Runtime & Tests** | Expo SDK `58.0.0` (`expo ~58.1.4`), React `19.3.0`, React Native `0.88.2`, Jest `^29.7.0` (`jest-expo ~58.0.17`), `@testing-library/react-native ^14.1.1`, Hermes `.hbc` bundling verified |
| **Linting** | **Not configured** — no `eslint.config.*` file or `lint` script exists in root `package.json` or workspace packages |
| **Database Engine Tested** | SQLite (`SqliteClient` via `node:sqlite`); `PostgresClientPlaceholder` (`apps/api/src/db/postgres-client.ts`) remains an unimplemented stub for multi-node production scaling |

### 1.3 Mocked Boundaries & Sandbox Adapters in Automated Suites
All mocked boundaries in automated runs are explicitly disclosed:
1. **Customer App Jest Setup (`apps/customer-app/jest.setup.ts`):**
   - `react-native-mmkv` (L1–19): In-memory `MockMMKV` `Map`.
   - `expo-secure-store` (L21–32): In-memory `Map`.
   - `expo-location` (L41–46): Stubbed to `(12.9716, 77.6412)`.
   - `expo-notifications` (L48–53): Stubbed permission & `ExponentPushToken[test-token]`.
   - `expo-haptics`, `react-native-reanimated`, `react-native-worklets`, `expo-image`, `@expo/vector-icons` (L34–99): Headless test stubs.
   - `expo-router` (`__tests__/components.test.tsx:15-17`): Mocked `useRouter`.
2. **Backend External Adapters (`apps/api/src/adapters/*`):**
   - `RazorpayAdapter`, `NotificationAdapter` (SMS/WhatsApp/Expo Push), and `MediaAdapter` (local disk) executed in `SANDBOX` / `local` mode during integration tests.

---

## 2. Exact Commands Executed & Observed Results (Post-Remediation)

All verification commands were executed in `/Users/wasimattari/Food Mobile Android App` after all remediation edits completed.

| # | Command Executed | Exit Code | Observed Duration | Observed Result Summary |
| :--- | :--- | :---: | :---: | :--- |
| **1** | `npm run typecheck` | `0` | `4.317s` real (`8.34s` user) | Built `@kitchenroof/shared-contracts` (`esm` + `cjs`) and typechecked `@kitchenroof/api` (`tsconfig.json` & `tsconfig.test.json`) and `@kitchenroof/customer-app` (`tsc --noEmit`) with **0 errors**. |
| **2** | `npm run build:api` | `0` | `0.859s` real (`1.72s` user) | Compiled `@kitchenroof/api` cleanly into `apps/api/dist/`. |
| **3** | `npm run test` | `0` | `4.862s` real (`7.69s` user) | **22 passed, 0 failed, 0 skipped** across all 3 workspaces (breakdown below). |
| — | `npm run test:contracts` (via `npm run test`) | `0` | `74.80ms` (`node --test`) | **5 tests, 5 passed, 0 failed, 0 skipped**. |
| — | `npm run test:api` (via `npm run test`) | `0` | `551.83ms` (`tsx --test`) | **7 tests, 7 passed, 0 failed, 0 skipped**. |
| — | `npm run test:customer` (via `npm run test`) | `0` | `0.569s` (`jest`) | **2 test suites, 10 tests, 10 passed, 0 failed, 0 skipped**. |
| **4** | `cd apps/customer-app && npx expo config --type public > /dev/null` | `0` | `< 2s` | Public Expo config resolved cleanly (`KitchenRoof`, SDK `58.0.0`, `usesCleartextTraffic="false"` Android manifest plugin active). |
| **5** | `cd apps/customer-app && npx expo export --platform android --output-dir <scratch>` | `0` | `5.094s` real (`4263ms` Metro bundle) | Bundled **2,056 modules** (`node_modules/expo-router/entry.js`), 45 assets, emitted Hermes bytecode `_expo/static/js/android/entry-57f96f9c70f05f8127fc9944fd9b4a89.hbc` (`5.7MB`) cleanly. |
| **6** | `ls -la apps/kitchen-kds/` | `0` | — | Contains **ONLY** `README.md` (`897` bytes) — Prompt 2 boundary intact. |
| **7** | Live Runtime Probe against compiled `apps/api/dist/server.js` (`PORT=45124`, `SQLITE_DB_PATH=:memory:`) | `0` | `< 2s` | Verified `/health/ready` (`ready`), guest `POST /v1/cart/quote` with `addressId` (`401`), `POST /v1/me/push-tokens` (`201`), `POST /v1/media/upload` spoofed PNG bytes (`422`), and `POST /v1/kds/inventory/86` (`MODIFIER_OPTION` -> `affectedMenuItemIds: []`, `affectedModifierOptionIds: ['mo_biryani_extra_salan']`). |

### 2.1 Detailed Automated Test Inventory (22/22 Passing)

#### A. `@kitchenroof/shared-contracts` (`packages/shared-contracts/test/contracts.test.ts` — **5/5 Pass**)
1. `normalizeIndianPhone handles valid and invalid Indian numbers` (L13–21)
2. `formatInrPaise formats Indian rupee groupings accurately` (L23–28)
3. `calculateGstBreakdown enforces GST splits and two-bucket wallet caps` (L30–52)
4. `CartQuoteRequestSchema rejects negative quantities and parses valid payloads` (L54–66)
5. `RealtimeEventEnvelopeSchema validates INVENTORY_86_UPDATED discriminated event` (L68–87)

#### B. `@kitchenroof/api` (`apps/api/test/api.integration.test.ts` — **7/7 Pass**)
1. `Production env guard rejects dev secrets and simulator flags` (L73–97)
2. `Health probes, correlation ID, and metrics work cleanly` (L99–120)
3. `Auth OTP cooldown, 5-attempt lockout, refresh rotation, and token reuse detection` (L122–195)
4. `Catalog filters, unified search, multi-brand quote, best coupon, and two-bucket wallet caps` (L197–264)
5. `Idempotent checkout, Razorpay HMAC webhook capture, KDS seal/OTP delivery, and 5% loyalty award` (L266–555)
6. `WebSocket channel RBAC, live Auto-86 broadcast, scheduled hold-and-fire, and support auto-credit` (L557–757)
7. `Phase 5 security & QA regressions: RBAC, payment lifecycle, webhook validation, media magic bytes, Auto-86 modifier isolation` (L759–1055) — verifies:
   - Guest `POST /v1/cart/quote` with private `addressId` rejected (`401`)
   - Malformed JSON rejected (`400`)
   - Support claim on `PENDING_PAYMENT` order rejected (`409 INVALID_STATE_TRANSITION`)
   - `KDS_OPERATOR` blocked from `GET /v1/orders/:id` (`403`)
   - Razorpay webhook payment amount mismatch rejected (`422`)
   - `POST /v1/orders/:id/cancel` on `PENDING_PAYMENT` cancels order and restores wallet balances (`REFUND_CREDIT` + `LOYALTY_COIN`)
   - Payment confirm on `CANCELLED` order blocked (`409 INVALID_STATE_TRANSITION`)
   - `contactlessDropOverride: true` without customer `contactlessInstruction` rejected (`409 INVALID_DELIVERY_OTP`)
   - `POST /v1/media/upload` magic-byte check rejects spoofed PNG (`422`) & accepts valid PNG (`201`), and `POST /v1/support/tickets` rejects `javascript:alert(1)` (`422`)
   - `MODIFIER_OPTION` Auto-86 returns `affectedMenuItemIds: []` and leaves parent `item_biryani_chicken` `isAvailable: true`

#### C. `@kitchenroof/customer-app` (`apps/customer-app/__tests__/` — **10/10 Pass**)
- `cartStore.test.ts` (**3/3 Pass**):
  1. `tracks multiple virtual brands in one cart and computes combined totals` (L67–94)
  2. `flags Auto-86 items in cart and swaps cleanly while preserving quantity` (L96–116)
  3. `applies pending deep-link promo code once an item enters the cart` (L118–136)
- `components.test.tsx` (**7/7 Pass**):
  4. `renders Auto-86 Sold Out state and disables add button when unavailable` (L116–125)
  5. `computes customizer integer paise total accurately with combo upgrade` (L127–131)
  6. `validates required modifier group before submitting ItemCustomizerSheet` (L133–154)
  7. `renders StickyMultiBrandCartBar when cart has items` (L156–172)
  8. `renders TamperSealZoomModal with Seal ID and digit-by-digit OTP accessibility` (L176–196)
  9. `renders CouponDrawerSheet eligible/ineligible coupons and triggers apply callbacks` (L198–251)
  10. `renders GstInvoiceModal with itemized split GST breakdown` (L253–370)

---

## 3. Defect Remediation Status (`DEF-001` through `DEF-007`)

| Defect ID | Severity | Summary | Remediation Status & Verification Evidence |
| :--- | :---: | :--- | :--- |
| **`DEF-001`** | High | Auto-86 of optional `MODIFIER_OPTION` / `COMBO_OFFER` disabled entire parent `MenuItem` in live UI/cart (`US-105` AC2) | **FIXED & VERIFIED** — `kds.routes.ts:358-440` isolates `affectedModifierOptionIds` and `affectedComboIds` (`affectedMenuItemIds` stays empty); `packages/shared-contracts/src/realtime.ts:35` adds `affectedComboIds`; `RealtimeProvider.tsx:45-92, 138-153` patches modifiers/combos independently without marking base dish unavailable. Verified by API Test 7 (L1026–1051) and live runtime probe. |
| **`DEF-002`** | High | `checkout.tsx` blindly auto-confirmed payment with hardcoded sandbox signature & lacked cancel/retry flow (`US-206` AC3) | **FIXED & VERIFIED (Sandbox Lifecycle) / RESIDUAL PRODUCTION GATE (Live Native SDK)** — `checkout.tsx:132-254` now transitions to `pendingSession` after UPI/Razorpay order creation with explicit `Authorize Payment` (`SUCCESS`) and `Cancel / Fail` (`FAILED`) controls preserving cart/slot and rotating `idempotencyKey`. Backend `orders.service.ts:760-803, 835-885, 1185-1194` enforces strict HMAC verification, webhook amount/currency validation, and post-cancel capture guard (verified by Test 7). *Residual:* `LIVE` mode still awaits native Razorpay/GPay/Apple Pay SDK integration (`checkout.tsx:179` uses placeholder `'live_sdk_signature'` outside `SANDBOX`). |
| **`DEF-003`** | High | Push token registration (`POST /v1/me/push-tokens`) unwired in customer app (`US-402` AC1) | **FIXED & VERIFIED (Code, Manifest & Bundle) / MANUAL DEVICE GATE (FCM/APNs)** — `app/_layout.tsx:23-71, 83` mounts `PushTokenRegistrar` calling `Notifications.getPermissionsAsync()`, `requestPermissionsAsync()`, `getExpoPushTokenAsync()`, and `registerPushToken(...)` (`POST /v1/me/push-tokens` verified `201` in live probe). `app.config.ts:28-32, 69-74, 86-90` declares `POST_NOTIFICATIONS` and enforces `usesCleartextTraffic="false"`. *Residual:* Physical FCM/APNs receipt requires real hardware. |
| **`DEF-004`** | Medium | Missing masked Call Rider CTA, route track, and Address Edit form (`US-303`, `US-304`) | **FIXED & VERIFIED (Call CTA, Route Track & Address Edit) / RESIDUAL NOTE (Map Tiles)** — `tracking/[orderId].tsx:194-224` adds masked `Call` rider CTA (`tel:` link) and Pod-to-Destination visual route tracker alongside GPS telemetry; `addresses.tsx:43, 93-99, 154-174, 339-344` adds full Edit Address CRUD (`PATCH /v1/addresses/:id`). *Residual:* `react-native-maps` native map tiles are not installed (uses GPS + coordinate pin nudges and route track). |
| **`DEF-005`** | Medium | Support photo attachment used hardcoded Unsplash URL instead of `POST /v1/media/upload` (`US-403` AC1) | **FIXED & VERIFIED (Upload Pipeline & Magic Bytes) / RESIDUAL NOTE (Camera Picker)** — `support/[orderId].tsx:35, 245-279` now calls `useUploadMediaMutation()` (`POST /v1/media/upload`); `media.ts:22-110` enforces 5 MB limit + magic-byte signature validation (`JPEG`/`PNG`/`WEBP`); `common.ts:4-7` (`HttpsUrlSchema`) rejects non-HTTP(S) schemes (verified by Test 7). *Residual:* Client button uploads a deterministic valid 1x1 PNG binary rather than launching `expo-image-picker`. |
| **`DEF-006`** | Medium | Automated test gaps across RBAC, payment lifecycle, webhook amounts, media validation, and UI sheets | **SUBSTANTIALLY REMEDIATED (22/22 Passing) / RESIDUAL COVERAGE NOTES** — Added API Test 7 (`api.integration.test.ts:759-1055`), `CouponDrawerSheet` & `GstInvoiceModal` Jest tests (`components.test.tsx:198-370`), Android Metro Hermes export (`5.7MB` `.hbc`), plus tightened kitchen-pod isolation (`kds.routes.ts:44-55`, `realtime.hub.ts:365-390`), `KDS_OPERATOR` PII boundary (`orders.routes.ts:20-23`), and paid/24h support claim guards (`support.routes.ts:192-218`). *Residual:* Low-risk endpoints (`POST /v1/kds/kitchen-load`, `GET /v1/kds/tickets`, `GET /v1/cart/addons`, `POST /v1/orders/:id/reorder`, `WALLET_ONLY`/`FAILED` confirm, `409 PRICE_CHANGED`, `/v1/addresses` CRUD, SSE replay) lack dedicated unit/integration cases; ESLint is not configured; native RN modules remain mocked in Jest. |
| **`DEF-007`** | Low | Minor UX/infra polish (Search allergen chip subset, `highLoadMessage` display in Cart, reorder snapshot hydration, `PostgresClientPlaceholder`) | **OPEN (Non-Blocking)** — Unchanged in this remediation cycle; deferred to pre-launch polish / production infra cutover (`postgres-client.ts`). |

---

## 4. Updated Acceptance Criteria Traceability Matrix (`US-101` through `US-504`)

| Story ID | MVP Story Title | Automated & Runtime Evidence (Post-Remediation) | Status | Residual / Manual Note |
| :--- | :--- | :--- | :---: | :--- |
| **`US-101`** | Virtual Brand Storefronts & Distinct Visual Themes | `api.integration.test.ts:200-202`; Android Metro bundle compiles `brand/[slug].tsx` | **PASS (Auto-Core)** | Closed-brand (`isOpen: false`) branch lacks dedicated automated test |
| **`US-102`** | Unified Cross-Brand Search & Category Navigation | `api.integration.test.ts:216-221`; `search.tsx` bundled (`FlashList` `drawDistance=450`) | **PASS (Auto-Core)** | 100+ item `60fps` scroll requires physical Android device benchmark (24 items seeded) |
| **`US-103`** | Dietary, Spice, Allergen & Macro Filters | `api.integration.test.ts:204-221` (`vegOnly` + `excludeAllergens=NUTS` + `highProteinOnly`) | **PASS (Auto-Core)** | Search strip omits `SHELLFISH`/`EGG`/`SESAME` & `MEDIUM` spice chips (`DEF-007`) |
| **`US-104`** | Dish Customizer & 1-Tap "Make it a Meal" Combo | `components.test.tsx:127-154`; `cartStore.test.ts:67-94` | **PASS (Auto-Core)** | Server-side non-zero modifier/combo delta API assertion optional |
| **`US-105`** | Real-Time Auto-86 Inventory Sync | `contracts.test.ts:68-87`; `api.integration.test.ts:607-646,1026-1051`; `cartStore.test.ts:96-116`; `components.test.tsx:116-125`; Live probe `mod86` | **PASS (Auto)** | `DEF-001` fixed & verified (`MODIFIER_OPTION` leaves parent dish available) |
| **`US-106`** | Dynamic Kitchen Prep ETA | `catalog.service.ts:182-230`, `pricing.service.ts:365-386`, `kds.routes.ts:431-487` | **PARTIAL** | `POST /v1/kds/kitchen-load` & `KITCHEN_ETA_UPDATED` lack dedicated test; `highLoadMessage` not rendered in Cart (`DEF-007`) |
| **`US-201`** | Cross-Brand Grouped Unified Cart | `contracts.test.ts:30-52`; `api.integration.test.ts:227-260`; `cartStore.test.ts:67-94`; `components.test.tsx:156-172` | **PASS (Auto-Core)** | Native MMKV cold-kill persistence requires device check (mocked in Jest) |
| **`US-202`** | Smart "Best Savings Applied" Coupon Engine | `api.integration.test.ts:225-257`; `cartStore.test.ts:118-136`; `components.test.tsx:198-251` (`CouponDrawerSheet`) | **PASS (Auto)** | Manual downgrade `couponAutoSwappedNotice` API branch not asserted |
| **`US-203`** | Low-Ticket Cross-Brand Checkout Add-Ons | Live probe (`GET /v1/cart/addons` returned `8` items) | **PARTIAL** | No dedicated automated test for `<= ₹99` & complementary brand priority |
| **`US-204`** | 1-Tap Repeat Reorder with Live Validation | Live probe (`POST /v1/orders/ord_seed_delivered_01/reorder` -> `2` items) | **PARTIAL** | No dedicated automated test for Auto-86 / repriced reorder conflict (`DEF-007` minor snapshot lag) |
| **`US-205`** | Scheduled Delivery & KDS Hold-and-Fire Slots | `api.integration.test.ts:648-721` (slots, `409 SLOT_UNAVAILABLE`, `SCHEDULED_HELD`, `fire-scheduled`) | **PASS (Auto-Core)** | Scheduled order cancel before `cancelCutoffAt` not separately asserted (`PENDING_PAYMENT` cancel verified in Test 7) |
| **`US-206`** | India Multi-Rail Checkout (UPI, Razorpay, GPay, Apple Pay, Wallet) | `contracts.test.ts:30-52`; `api.integration.test.ts:297-413,787-906`; `checkout.tsx:132-254` | **PASS (Sandbox) / GATE (Live)** | Sandbox payment lifecycle fixed (`DEF-002`); `LIVE` native SDK + physical UPI handoff gated on vendor credentials & hardware |
| **`US-301`** | Granular 6-Stage KDS Milestone Tracker | `api.integration.test.ts:423-544` | **PASS (Auto)** | Sequential 6-stage progression verified end-to-end |
| **`US-302`** | Tamper-Proof Seal Photo Verification Badge | `api.integration.test.ts:432-461,511`; `components.test.tsx:176-196` | **PASS (Auto)** | `409 SEAL_PHOTO_REQUIRED`, seal upload, and zoom modal verified |
| **`US-303`** | Live Rider Map, Contactless Instructions & 4-Digit OTP | `api.integration.test.ts:463-543,908-983`; `tracking/[orderId].tsx:194-224` | **PASS (Sandbox/UI)** | `DEF-004` Call CTA & route tracker added + Test 7 contactless override guard; native `react-native-maps` tiles deferred |
| **`US-304`** | Saved Addresses & Hostel/Work/Home Tags | Live probe (`distanceKm: 26.22, isServiceable: false`); `addresses.tsx` Edit CRUD | **PASS (Code/Probe)** | Dedicated `/v1/addresses` automated test & physical GPS hardware check deferred; `react-native-maps` not installed |
| **`US-401`** | Cross-Brand Kitchen Wallet & Loyalty Coins | `contracts.test.ts:30-52`; `api.integration.test.ts:259-260,527-551,787-890` | **PASS (Auto)** | Earn, two-bucket redeem caps, and cancel wallet reversal verified |
| **`US-402`** | Transactional Push (FCM/APNs) & WhatsApp Alerts | `app/_layout.tsx:23-71`; `app.config.ts:28-32,69-74`; Live probe (`POST /v1/me/push-tokens` -> `201`) | **PASS (Code/Probe) / GATE (Device)** | `DEF-003` push token registrar wired; physical FCM/APNs & live Meta WhatsApp delivery require hardware + vendor creds |
| **`US-403`** | In-App Self-Service Support & Auto-Credit Engine | `api.integration.test.ts:722-751,821-834,985-1024`; `support/[orderId].tsx:245-279` | **PASS (Auto)** | `DEF-005` media upload + magic bytes + `https://` check verified; native `expo-image-picker` deferred |
| **`US-404`** | GST Tax Invoice & Order History View | `components.test.tsx:253-370` (`GstInvoiceModal`); `orders.service.ts:1429-1436` | **PASS (Auto-Core)** | Invoice modal component & backend hydration verified |
| **`US-501`** | +91 Phone OTP Auth & SecureStore Persistence | `contracts.test.ts:13-21`; `api.integration.test.ts:73-97,122-195` | **PASS (Auto-Core)** | Native Keychain/Keystore persistence mocked in Jest (requires device test) |
| **`US-502`** | Server-Side Authoritative Pricing, GST, Promo & Wallet | `contracts.test.ts:30-66`; `api.integration.test.ts:227-260,843-870` | **PASS (Auto)** | Webhook amount mismatch (`422`) added in Test 7; `409 PRICE_CHANGED` branch not explicitly tested |
| **`US-503`** | Checkout & Payment Webhook Idempotency | `api.integration.test.ts:272-413,891-906` | **PASS (Auto)** | Replay, conflict, HMAC verification, deduplication, and post-cancel block verified |
| **`US-504`** | KDS & Rider Ops Authorization Boundary (Prompt 1 -> 2) | `apps/kitchen-kds/README.md` only; `api.integration.test.ts:414-422,582-595,835-841`; Live probe (`401`/`403`) | **PASS (Auto)** | Prompt 2 boundary intact; KDS kitchen-pod isolation & customer PII `403` guard verified |

---

## 5. Manual & Physical Device Verification Matrix (Deferred Outside Headless CI)

These validations require physical Android/iOS Expo Development Builds and live vendor credentials prior to public Play Store / App Store production release:

| Item | Story | Hardware / External Dependency | Verification Procedure |
| :--- | :--- | :--- | :--- |
| **1. Live Razorpay / UPI Intent / GPay / Apple Pay** | `US-206` | Live `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET`, native merchant SDK bridge, physical Android UPI apps / iOS Wallet | Wire native Razorpay Checkout / GPay / Apple Pay sheet in `checkout.tsx`; test `upi://pay?...` handoff, app-switch return, cancellation, and live HMAC webhook settlement. |
| **2. Physical FCM/APNs Push & Live WhatsApp/SMS** | `US-402`, `US-501` | Physical Android/iOS Dev Build + `EXPO_ACCESS_TOKEN`, Meta WhatsApp Business & MSG91 DLT templates | Grant `POST_NOTIFICATIONS`, verify token persistence (`POST /v1/me/push-tokens`), verify push banner + WhatsApp milestone alerts + DLT SMS OTP arrival. |
| **3. Real GPS Hardware & Permissions** | `US-304` | Physical Android/iOS GPS sensor | Test location permission prompt, deny fallback, and live GPS pin accuracy inside/outside Indiranagar 7 km radius. |
| **4. Native MMKV & SecureStore Persistence** | `US-201`, `US-501` | Physical Android/iOS Dev Build | Populate multi-brand cart, force-kill app, toggle Airplane Mode, cold-relaunch, confirm cart & Keychain/Keystore JWT session survive and reconcile. |
| **5. Mid-Range Android Cold-Start & 60fps Scroll** | `US-102`, NFR 7.1 | Snapdragon 695 / 6GB RAM Android 12+ device | Seed 100+ items; profile cold startup (`< 2.0s` target under Hermes) and FlashList scroll frame times (`< 16.67 ms`). |
| **6. Dark Mode & TalkBack/VoiceOver Accessibility** | NFR 7.1 | Physical iOS VoiceOver & Android TalkBack | Audit contrast ratios, `44/48` touch targets, FSSAI dietary labels, and digit-by-digit Delivery OTP announcements. |

---

## 6. Updated QA Verdict (`CONDITIONAL GO`)

### 6.1 Automated Verification Gate (Prompt 1 / Phase 6 DevOps Handoff): **PASSED (`GO` for Sandbox & CI/CD)**
- **0 compiler or bundle errors:** `npm run typecheck` (`4.317s`), `npm run build:api` (`0.859s`), `npx expo config --type public`, and Android Hermes Metro export (`5.094s`, 2,056 modules -> `5.7MB` `.hbc`) all succeeded cleanly.
- **22/22 automated tests passing (0 failed, 0 skipped):** `@kitchenroof/shared-contracts` (**5/5**), `@kitchenroof/api` (**7/7**), `@kitchenroof/customer-app` (**10/10**).
- **All Critical & High QA defects (`DEF-001`, `DEF-002`, `DEF-003`) and security regressions (`DEF-006`) resolved** in code and verified across automated tests and live API runtime probes.
- **Prompt 2 Boundary Gate intact:** `apps/kitchen-kds` contains ONLY `README.md` (`897` bytes).

### 6.2 Production App Store Release Gate: **Deferred Pending Physical Device & Live Vendor Cutover**
Production release sign-off remains **`NO-GO` until**:
1. Native live payment SDK (`react-native-razorpay` / Apple Pay / Google Pay) replaces the placeholder `'live_sdk_signature'` path in `checkout.tsx:179` (`DEF-002` live mode).
2. Production `PostgreSQL` + `Redis` persistence replaces `PostgresClientPlaceholder` (`apps/api/src/db/postgres-client.ts`) and live vendor secrets (`RAZORPAY_*`, `MSG91_*`, `WHATSAPP_*`, `EXPO_ACCESS_TOKEN`) are provisioned.
3. Physical iOS/Android hardware sign-off completes for Section 5 (plus optional `react-native-maps` / `expo-image-picker` / ESLint additions).
