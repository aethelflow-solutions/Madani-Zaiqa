# KitchenRoof Security & Compliance Audit Report (Post-Remediation Re-Audit)

**Initial Audit Date:** 2026-12-18  
**Re-Audit Date:** 2026-12-18  
**Auditor Role:** Principal Application Security & Compliance Engineer (Read-Only Auditor)  
**Target Workspace:** `/Users/wasimattari/Food Mobile Android App` (`@kitchenroof/shared-contracts`, `@kitchenroof/api`, `@kitchenroof/customer-app`)  
**Standards Applied:** OWASP Top 10 (2021) / OWASP ASVS v4.0, OWASP Mobile MASVS, India Digital Personal Data Protection (DPDP) Act 2023 & D2C Payment/Tax Integrity

---

## 1. Executive Summary & Release Gate Verdict

### Overall Security Gate Status: **PASS WITH LOWS — HARD SECURITY GATE PASSES (GO FOR STAGING)**

| Severity | Initial Audit | Post-Remediation Re-Audit | Gate Impact |
|---|---:|---:|---|
| **Critical** | 1 | **0** | **PASS** (0 Critical remaining) |
| **High** | 3 | **0** | **PASS** (0 High remaining) |
| **Medium** | 7 | **0** (all core Mediums fixed; minor sub-items tracked as Low) | **PASS** |
| **Low** | 4 | **9** (4 original + 5 minor residual hardening items) | Hardening before Prod Launch |
| **Informational** | 1 | **0** (`SEC-016` resolved) | Resolved |

### Re-Audit Verdict
- **Hard Security Gate (0 Critical / 0 High): PASS (`GO`).** All **4 blocking findings** (`SEC-001` Critical, `SEC-002` High, `SEC-003` High, `SEC-004` High) and all core Medium vulnerabilities (`SEC-005`–`SEC-011`) plus `SEC-012`, `SEC-014`, `SEC-016` have been verified as remediated in source code and regression tests.
- **Automated Verification Confirmed:**
  - `npm run typecheck`: **PASS** (0 TypeScript errors across `shared-contracts`, `api`, `customer-app`)
  - `npm run build:api`: **PASS**
  - `npm test`: **PASS** (`@kitchenroof/shared-contracts`: 5/5 pass; `@kitchenroof/api`: 7/7 pass including Test 7 security regressions; `@kitchenroof/customer-app`: 10/10 Jest tests pass across 2 suites)
  - `npm audit --omit=dev --workspace=@kitchenroof/api`: **0 vulnerabilities** (0 Critical, 0 High, 0 Moderate, 0 Low)
  - `npm audit --omit=dev` (monorepo): **0 Critical, 0 High**, 20 Moderate (`minimatch`/`glob`/`expo`/`jest` toolchain)

---

## 2. Post-Remediation Status Tracker (`SEC-001` – `SEC-016`)

| ID | Original Severity | Category | File:Line | Post-Audit Status | Re-Audit Verification & Residual Notes |
|---|---|---|---|---|---|
| **SEC-001** | **Critical** | Financial Integrity / Support Auto-Credit | [support.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/support/support.routes.ts#L169-L331) | **FIXED (CLOSED)** | Verified `order.payment_status === 'CAPTURED'` and 24h-delivered / >20m-delayed eligibility checks (`lines 192-218`), plus `recentAutoCount` inside `db.withTransaction` (`lines 268-280`). Covered by Test 7 (`api.integration.test.ts:822-833`). |
| **SEC-002** | **High** | Payment Integrity / Wallet Double-Spend | [orders.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.service.ts#L1174-L1282) | **FIXED (CLOSED)** | Verified `capturePaymentForOrder` rejects orders where `order.status !== 'PENDING_PAYMENT'` (`lines 1185-1194`). Covered by Test 7 (`api.integration.test.ts:871-906`). *Low note:* add `AND status = 'PENDING_PAYMENT'` to SQL `UPDATE` (`line 1253`) before future async Postgres rollout. |
| **SEC-003** | **High** | RBAC / Cross-Kitchen & DPDP PII Exposure | [orders.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.routes.ts#L20-L23), [kds.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/kds/kds.routes.ts#L44-L55), [realtime.hub.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/realtime/realtime.hub.ts#L365-L390) | **FIXED (CLOSED)** | Verified `KDS_OPERATOR` removed from `GET /v1/orders/:id` (`403` in Test 7); `assertKdsKitchenAccess` enforced on all 7 `/v1/kds/*` routes; `contactlessDropOverride` requires `order.contactless_instruction` (`kds.routes.ts:193-201`); `RealtimeHub.authorizeSubscription` enforces `assignedKitchenId` for `kdsStation`/`orderId`. *Low note:* also check `auth.assignedKitchenId === row.kitchen_id` in `matchesSubscription` (`realtime.hub.ts:427-429`) and enforce `assignedPrepStation` if station-scoped operators are added. |
| **SEC-004** | **High** | Vulnerable Dependency (`zod`) | [package-lock.json](file:///Users/wasimattari/Food%20Mobile%20Android%20App/package-lock.json), [apps/api/package.json](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/package.json#L20) | **FIXED (CLOSED)** | Verified `zod` upgraded to `4.6.7` across all 3 workspaces (`apps/api`, `packages/shared-contracts`, `apps/customer-app`). `GHSA-mrhx-c7xc-m3w5` resolved; `npm audit --omit=dev` shows **0 Critical, 0 High**. |
| **SEC-005** | **Medium** | Global Error Handler Overwrite & Upload Limit | [realtime.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/realtime/realtime.routes.ts#L1-L77), [media.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/media/media.routes.ts#L21) | **FIXED (Error Handler)** / **LOW (BodyLimit)** | Verified rogue `app.setErrorHandler` removed from `realtime.routes.ts`; malformed JSON returns `400` (`api.integration.test.ts:778-784`). *Residual Low:* `/v1/media/upload` lacks route-level `bodyLimit` (`>1 MiB` hits Fastify default limit and returns `500 INTERNAL_ERROR` instead of `413` or allowing 5 MB). |
| **SEC-006** | **Medium** | Unauthenticated `addressId` IDOR Oracle | [pricing.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/pricing/pricing.service.ts#L309-L328) | **FIXED (CLOSED)** | Verified `computeQuote` requires `userId` (`401 UNAUTHORIZED`) whenever `request.addressId` is supplied (`lines 310-316`), and checks `addr.user_id !== userId`. Covered by Test 7 (`api.integration.test.ts:766-775`). |
| **SEC-007** | **Medium** | Checkout Idempotency & In-TX Validation | [orders.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.service.ts#L313-L378), [orders.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.service.ts#L524-L543) | **FIXED (Idempotency & Stock)** / **LOW (Coupon TX)** | Verified atomic `IN_PROGRESS` lock insertion in `idempotency_keys` before `razorpay.createOrder`, cleanup on failure, and in-TX re-verification of `slot` capacity and `menu_items.is_available`. *Residual Low:* re-verify `coupons.max_uses_per_user` inside `withTransaction` (`line 524`) to prevent concurrent distinct-key coupon limit bypass. |
| **SEC-008** | **Medium** | Prod Guard for `RAZORPAY_KEY_SECRET` | [env.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/config/env.ts#L173-L177) | **FIXED (CLOSED)** | Verified `loadEnv` rejects missing or `<16` char `RAZORPAY_KEY_SECRET` in `NODE_ENV=production`. *Low note:* also reject `rzp_test_*` in `RAZORPAY_KEY_ID` when `NODE_ENV=production`. |
| **SEC-009** | **Medium** | Razorpay Webhook Event/Status/Amount Check | [orders.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.service.ts#L835-L885) | **FIXED (CLOSED)** | Verified event whitelist (`payment.captured`, `payment.failed`), `status === 'captured'`, `amount === order.grand_total_paise`, and `currency === 'INR'`. Covered by Test 7 (`api.integration.test.ts:843-869`). *Low note:* require `paymentEntity.status` and `paymentEntity.amount` to be present (reject if omitted). |
| **SEC-010** | **Medium** | OTP IP Rate Limit & Atomic Consume | [auth.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/auth/auth.service.ts#L166-L179), [auth.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/auth/auth.service.ts#L284-L292) | **FIXED (IP Limit & Consume)** / **LOW (Proxy/Attempts)** | Verified 15 req / 5 min per-IP limit on `requestOtp` and atomic `UPDATE otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL` + `changes === 1` check. *Residual Low:* configure `trustProxy` in `app.ts` when behind an ALB/reverse proxy, and make `attempt_count` increment atomic before Postgres migration. |
| **SEC-011** | **Medium** | Media Magic Bytes & URL Scheme Guard | [media.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/adapters/media.ts#L44-L50), [common.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/packages/shared-contracts/src/common.ts#L4-L7), [kds.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/packages/shared-contracts/src/kds.ts#L64), [wallet-support.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/packages/shared-contracts/src/wallet-support.ts#L63) | **FIXED (CLOSED)** | Verified JPEG/PNG/WebP magic-byte validation (`hasValidMagicBytes`, `media.ts:84-110`) and `HttpsUrlSchema` rejecting `javascript:`/`data:`/`file://` on inputs (`api.integration.test.ts:986-1024`). *Residual Low:* add EXIF stripping + `/uploads/:filename` `Cache-Control: private` & `Content-Security-Policy: default-src 'none'`. |
| **SEC-012** | **Low** | Telemetry Auth & WebSocket `maxPayload` | [app.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/app.ts#L200-L213), [app.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/app.ts#L237), [realtime.routes.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/realtime/realtime.routes.ts#L61-L71) | **FIXED (CLOSED)** | Verified `/metrics` and `/v1/realtime/status` require `KDS_OPERATOR` or `SUPPORT_ADMIN` Bearer auth in `NODE_ENV=production`, and `WebSocketServer` enforces `maxPayload: 64 * 1024`. *Low note:* add WS ping/pong idle timeout eviction. |
| **SEC-013** | **Low** | `CORS_ORIGIN`, `JWT_REFRESH_SECRET` & Claims | [env.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/config/env.ts#L178-L180), [auth.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/auth/auth.service.ts#L499-L543) | **PARTIALLY FIXED (LOW)** | `env.ts:178-180` requires non-empty `CORS_ORIGIN` in prod. Rejecting `localhost`/`*` in `CORS_ORIGIN`, removing unused `JWT_REFRESH_SECRET`, and adding JWT `iss`/`aud` claims remain Low hardening items. |
| **SEC-014** | **Low** | Test Deps in `dependencies` | [apps/customer-app/package.json](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/customer-app/package.json#L39-L45) | **FIXED (CLOSED)** | Verified `@testing-library/react-native` and `jest-expo` moved to `devDependencies` in `package.json` and `package-lock.json`. |
| **SEC-015** | **Low** | Mobile MASVS, Pino Redact & DPDP Rights | [app.config.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/customer-app/app.config.ts#L86-L90), [app.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/app.ts#L68-L81), [checkout.tsx](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/customer-app/app/checkout.tsx#L133-L141) | **PARTIALLY FIXED (LOW)** | Verified `withAndroidManifest` enforces `android:usesCleartextTraffic = 'false'` (`app.config.ts:86-90`) and Pino redaction covers `res.payload.deliveryOtp`, `*.accessToken`, `*.refreshToken`, `*.devOtpPreview` (`app.ts:69-79`). Remaining for public Play Store launch: live Razorpay Checkout SDK integration, real `uploadMedia` attachment in `support/[orderId].tsx`, and DPDP `DELETE /v1/me` erasure + export endpoints. |
| **SEC-016** | **Info** | `getScheduledSlots` Clock Boundary | [orders.service.ts](file:///Users/wasimattari/Food%20Mobile%20Android%20App/apps/api/src/modules/orders/orders.service.ts#L260) | **FIXED (CLOSED)** | `immediateStart = Math.floor(nowMs / halfHourMs) * halfHourMs + halfHourMs` ensures deterministic `< 45m` cutoff on slot[0]; all 7/7 API integration tests pass. |

---

## 3. Updated Dependency & Verification Command Outputs

### 3.1 `npm audit --omit=dev --workspace=@kitchenroof/api --json`
```json
{
  "vulnerabilities": {
    "info": 0,
    "low": 0,
    "moderate": 0,
    "high": 0,
    "critical": 0,
    "total": 0
  }
}
```

### 3.2 Root `npm audit --omit=dev --json` vs Full `npm audit --json`
- **`npm audit --omit=dev --json`:** `0 critical`, `0 high`, `20 moderate`, `0 low` (801 prod deps; 20 moderate advisories trace to Expo CLI/router toolchain `minimatch` / `glob` / `@expo/fingerprint` / `jest` peer chain).
- **`npm audit --json` (full dev + prod):** `0 critical`, `0 high`, `23 moderate`, `0 low` (1,136 total deps; additional 3 moderate advisories are dev-only `@react-native/jest-preset`, `create-jest`, `jest-expo`).

### 3.3 Typecheck, Build & Test Suite Verification
- **`npm run typecheck`**: **PASS** (`@kitchenroof/shared-contracts` build, `@kitchenroof/api` `tsc --noEmit`, `@kitchenroof/customer-app` `tsc --noEmit`)
- **`npm run build:api`**: **PASS**
- **`npm test`**: **PASS**
  - `@kitchenroof/shared-contracts`: **5 / 5 passed**
  - `@kitchenroof/api`: **7 / 7 passed** (including `Phase 5 security & QA regressions`, covering `SEC-001`, `SEC-002`, `SEC-003`, `SEC-005`, `SEC-006`, `SEC-009`, `SEC-011`)
  - `@kitchenroof/customer-app`: **10 / 10 passed** (2 Jest suites)
- **Media Upload Body Limit Probe (`apps/api/dist/app.js`):**
  - `POST /v1/media/upload` with `2,000,000`-char base64 payload still triggers Fastify's default 1 MiB `bodyLimit` and maps to `500 INTERNAL_ERROR` (`app.ts:153-167` lacks `statusCode === 413` handling and `media.routes.ts:21` lacks route `bodyLimit`). Tracked as **Low** residual item under `SEC-005`.

---

## 4. Pre-Production Launch Hardening Checklist (Remaining Low Items)

These items do **not** block the Staging / Phase 5 Hard Security Gate (`0 Critical / 0 High`), but should be completed prior to public Play Store & live payment launch:

1. **Upload Body Limit (`SEC-005`):** Add `{ bodyLimit: 8 * 1024 * 1024 }` on `POST /v1/media/upload` (`media.routes.ts:21`) and handle `413` cleanly in `app.ts:153`.
2. **In-TX Coupon Limit & Postgres Parity (`SEC-002`, `SEC-007`, `SEC-010`):** Re-verify `coupons.max_uses_per_user` inside `orders.service.ts:524`, add `AND status = 'PENDING_PAYMENT'` to `orders.service.ts:1253`, configure `trustProxy` in `app.ts`, and make `verifyOtp` `attempt_count` atomic before deploying multi-pod PostgreSQL.
3. **KDS WS Kitchen Isolation (`SEC-003`):** Enforce `auth.assignedKitchenId === row.kitchen_id` inside `RealtimeHub.matchesSubscription` (`realtime.hub.ts:427-429`) and add `ORDER_STATUS_UPDATED` / `RIDER_LOCATION_UPDATED` kitchen scoping.
4. **Live Mobile Payments & DPDP Rights (`SEC-015`):** Replace `checkout.tsx` sandbox confirmation and `support/[orderId].tsx` placeholder photo URL with live Razorpay Checkout SDK and `uploadMedia`; implement DPDP `DELETE /v1/me` account erasure and data export endpoints; strip EXIF metadata on uploaded images (`SEC-011`).
5. **Config & Telemetry Polish (`SEC-008`, `SEC-009`, `SEC-013`):** Reject `rzp_test_*` and `localhost`/`*` `CORS_ORIGIN` in `NODE_ENV=production`, add JWT `iss`/`aud` claims, and require non-empty `paymentEntity.status` and `paymentEntity.amount` in Razorpay webhooks.
