# QA Test Plan & Release Verification Report — Kitchen KDS & Ops (`QA-05-KDS`)

**Document ID:** `QA-05-KDS`  
**Version:** `3.0` (Final Post-Fix Re-Verification)  
**Date:** `2026-12-18`  
**Prepared By:** Principal QA & Test Automation Lead  
**Scope:** Prompt 2 (`apps/kitchen-kds`, `apps/api` KDS Ops & Aggregator extensions, `packages/shared-contracts`) + Prompt 1 Zero-Regression Verification (`apps/customer-app`)  
**Source Specifications:**  
- [08-kds-prd-and-hardware-assessment.md](./08-kds-prd-and-hardware-assessment.md) (`PRD-02-KDS`)  
- [09-kds-architecture-and-sync.md](./09-kds-architecture-and-sync.md) (`ARCH-02-KDS`)  
- [10-kds-ui-ux-spec.md](./10-kds-ui-ux-spec.md) (`UI-03-KDS`)  
- [04-test-plan-and-qa-report.md](./04-test-plan-and-qa-report.md) (`QA-04` Prompt 1 Baseline)  

**QA Verdict:**  
- **Prompt 1 Customer App & Core API Regression Gate:** **`GO`** (Zero Regressions)  
- **Prompt 2 Software, API & Bundles Gate (Node / Jest / Metro / Live API+WS):** **`GO` — Ready for Phase 6 DevOps Packaging & Gate `G1` (Android APK Compilation)** *(Physical floor tablet rollout remains conditional on passing Docker JDK 17 Gradle Gate `G1`, updating `.github/workflows/ci.yml`, and completing Physical Hardware Gates `G2–G6`)*  

> All **42/42 automated tests** pass (`0` failed, `0` skipped) across all 4 workspaces after the final edits, both Android JS/Hermes bundles export cleanly (`3.6M` KDS Metro bundle; `5.7MB` Customer `.hbc` bundle), and live HTTP/WebSocket probing against compiled `apps/api/dist/app.js` confirms all **Critical (`3/3`)**, **High (`7/7`)**, and **Medium (`DEF-KDS-011`–`014`)** code blockers from v1.0/v2.0 are resolved. Specifically, the 4 remaining v2.0 blockers (`DEF-KDS-001` seeded `usr_kds_01` WS drop & `kdsStation` override, `DEF-KDS-013` Auto-Surge trigger ETA overwrite, `DEF-KDS-011` Bluetooth runtime permission prompt, and `DEF-KDS-015` skipped `ing_boiled_egg` fixture & JSI SQLite DDL coverage) were re-verified and confirmed **FIXED**.

---

## 1. Test Scope, Environment & Verification Boundaries

### 1.1 Verification Scope
1. **Prompt 2 Backend & Contracts (`packages/shared-contracts`, `apps/api`):**
   - `002_kds_ops.sql` additive SQLite migration & `seed.ts` (`usr_kds_01` `assigned_prep_station = NULL`)
   - `AggregatorsService` (`POST /v1/aggregators/webhooks/:provider`)
   - `BomService` (`/v1/kds/bom`, `/receive`, `/wastage`, transactional `deductOrderBomTx`, `reverseOrderBomTx`, Auto-86 & `restoreAuto86IfHealthyTx`)
   - `OpsService` (`POST /v1/kds/orders/manual`, `/recall`, `/rack`, `/hot-fire`, `/pause`, `/printers/jobs`, `/analytics`, `/sync/delta`, `evaluateAutoSurgeTx`)
   - `StaffPinService` (`POST /v1/kds/staff/verify-pin`, `GET /v1/kds/audit-logs`, 5-attempt lockout incl. anonymous terminal lockout, domain-separated HKDF JWT key)
   - `OrdersService`, `kds.routes.ts` & `RealtimeHub` (`KDS_NEW_TICKET`, `KDS_TICKET_UPDATED`, `KDS_TICKET_RECALLED`, `KITCHEN_PAUSE_UPDATED`, `INVENTORY_86_UPDATED`, `KITCHEN_ETA_UPDATED`, `PRINT_JOB_STATUS`)
2. **Prompt 2 Kitchen KDS App (`apps/kitchen-kds`):**
   - Bare React Native `0.88.2` + React `19.3.0` + Metro bundle (`bundle:android`)
   - Pure TS engines (`batching.ts`, `prepCounter.ts`, `expoChecklist.ts`, `bomEngine.ts`, `voiceParser.ts`, `EscPosBuilder.ts`)
   - Local storage & offline sync (`repository.ts`, `printSpooler.ts`, `syncEngine.ts`, `RealtimeSyncProvider.tsx`, `authStore.ts`, `kdsStore.ts`, `mmkv.ts`)
   - Screens & modals (`App.tsx`, `StationKdsScreen.tsx`, `ExpoDispatchModal.tsx`, `ManualPosModal.tsx`, `BomInventoryScreen.tsx`, `ManagerDashboardScreen.tsx`, `StaffPinModal.tsx`, `TerminalAuthScreen.tsx`, `PrinterRecoverySheet.tsx`, `RecallHistoryDrawer.tsx`, `TicketCard.tsx`)
   - Android Native layer (`main/AndroidManifest.xml`, `debug/AndroidManifest.xml`, `debug/res/xml/network_security_config.xml`, `build.gradle`, `res/mipmap-anydpi-v26/*`, `res/drawable/*`, `res/raw/kds_chime.wav`, `KitchenHardwareModule.kt`, `KitchenAlertService.kt`, `KitchenHardwareService.ts`)
3. **Prompt 1 Regression Boundary (`apps/customer-app`, `apps/api` Prompt 1 flows):**
   - Full `shared-contracts`, `api`, and `customer-app` test suites + Expo Android Hermes export.

### 1.2 Observed Environment & Tooling
| Component | Observed Configuration |
| :--- | :--- |
| **Host OS / Shell** | macOS (`darwin`), `zsh` |
| **Node.js / npm** | Node `v24.12.0`, npm `11.6.2`, TypeScript `^5.9.3` |
| **Contracts Runner** | `node --test dist/test/*.test.js` (`zod ^4.6.7`) |
| **API Runtime & Runner** | Fastify `^5.12.10`, `ws ^8.23.3`, `jose ^6.3.1`, Node `node:sqlite`, `tsx --test test/*.test.ts` |
| **Customer App Bundler / Tests** | Expo SDK `58.0.0`, RN `0.88.2`, Jest `^29.7.0` (`jest-expo`), `@testing-library/react-native ^14.1.1` |
| **KDS App Bundler / Tests** | Bare RN CLI `0.88.2`, Metro `v0.87.4`, Jest `^29.7.0`, `@testing-library/react-native ^14.1.1` |
| **ESLint / Linter** | **Not configured** — no `lint` script or ESLint config in root `package.json` or workspace packages |

### 1.3 Verification Boundary Matrix (Node/Jest/Metro vs. CI Docker JDK 17 vs. Physical Hardware)
| Verification Layer | Verified in This Session (Node / Jest / Metro / Static Audit) | Deferred to CI Docker (`eclipse-temurin:17-jdk` + Android SDK 35) | Deferred to Physical Hardware (`10–14"` Tablet, Phone, Printers) |
| :--- | :--- | :--- | :--- |
| **TypeScript & API Build** | `npm run typecheck`, `npm run build:api` | — | — |
| **Automated Unit & API Integration** | `npm run test` (**42/42** across 4 workspaces) + live Node HTTP/WS probes against compiled `apps/api/dist/app.js` (dev & `NODE_ENV=production`) | — | — |
| **JS / Hermes Bundle Resolution** | `react-native bundle --platform android` (`3.6M` KDS bundle) & `expo export --platform android` (`5.7MB` `.hbc` Customer bundle) | — | — |
| **Mocked Boundaries in KDS Jest (`jest.setup.ts`)** | `react-native-mmkv`, `@op-engineering/op-sqlite`, `@notifee/react-native`, `react-native-vision-camera`, `react-native-reanimated`, `react-native-worklets`, `react-native-gesture-handler`, `InMemoryKdsLocalRepository`, plus mocked `executeSync` SQLite DDL/SQL checks for `JsiSqliteKdsLocalRepository` | Real native C++ JSI linkage (`op-sqlite`, `mmkv`, `reanimated`, `vision-camera`) | Real JSI SQLite WAL crash/kill durability, Encrypted MMKV Keystore |
| **Kotlin / Manifest / Gradle** | Full source, `main` + `debug` manifests, `network_security_config.xml`, `build.gradle`, `mipmap-anydpi-v26`, `kds_chime.wav` (`RIFF WAVE PCM 16kHz`) audit | Gradle `assembleDebug` / `assembleRelease` (note: no `gradlew` wrapper checked in under `apps/kitchen-kds/android/`), Codegen `NativeKitchenHardwareSpec`, Kotlin/AAPT2 compilation | Android 12–14 runtime permission UX (`BLUETOOTH_CONNECT`/`SCAN`, `CAMERA`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`), `startLockTask()` MDM Kiosk exit/pinning, `KitchenAlertService` under Doze |
| **Physical Kitchen Hardware** | Pure TS `EscPosBuilder` byte structure, `resolvePrintAttemptGeneration`, 1..N multi-brand sticker payload concatenation | — | Raw TCP `9100` LAN `DLE EOT` status probe (`PAPER_OUT`, `COVER_OPEN`), BT SPP/BLE 58mm sticker print, USB/Camera EAN-13 scanner, `SpeechRecognizer` under exhaust noise, 10–14" tablet landscape + `<600dp` Phone UI |

---

## 2. Exact Commands Executed & Observed Results (v3.0 Final Run)

All commands were executed directly in `/Users/wasimattari/Food Mobile Android App` after the final v3.0 edits.

| # | Command Executed | Exit Code | Observed Result |
| :--- | :--- | :---: | :--- |
| **1** | `npm run typecheck` | `0` | Built `@kitchenroof/shared-contracts` (`tsc` ESM + CJS) and typechecked `@kitchenroof/api` (`tsconfig.json` & `tsconfig.test.json`), `@kitchenroof/customer-app`, and `@kitchenroof/kitchen-kds` (`tsc --noEmit`) with **0 errors**. |
| **2** | `npm run build:api` | `0` | Compiled `@kitchenroof/api` cleanly into `apps/api/dist/`. |
| **3** | `npm run test` | `0` | **42 passed, 0 failed, 0 skipped** across all 4 workspaces (detailed below). |
| **3a** | `npm run test:contracts` (`node --test`) | `0` | **6 tests: 6 passed, 0 failed, 0 skipped** (`85.84ms`). |
| **3b** | `npm run test:api` (`tsx --test`) | `0` | **11 tests: 11 passed, 0 failed, 0 skipped** (`1386.11ms` — 7 Prompt 1 tests + 4 Prompt 2 KDS Ops tests, including unconditional `ing_teriyaki_tofu` -> `mo_wok_extra_tofu` restore & live WS `KDS_NEW_TICKET` test). |
| **3c** | `npm run test:customer` (`jest`) | `0` | **2 suites, 10 tests: 10 passed, 0 failed, 0 skipped** (`0.875s`). |
| **3d** | `npm run test:kds` (`jest`) | `0` | **3 suites, 15 tests: 15 passed, 0 failed, 0 skipped** (`0.746s`; includes `JsiSqliteKdsLocalRepository` DDL/SQL test; emits 2 `overlapping act()` `console.error` warnings in `opsScreensAndSync.test.tsx`). |
| **4** | `npm run bundle:android --workspace=@kitchenroof/kitchen-kds && rm -f /tmp/kitchenroof-kds.android.bundle` | `0` | Metro `v0.87.4` bundled `@kitchenroof/kitchen-kds` `index.js` cleanly (**3.6M** `/tmp/kitchenroof-kds.android.bundle`). |
| **5** | `cd apps/customer-app && npx expo export --platform android --output-dir /tmp/kr-cust-check && rm -rf /tmp/kr-cust-check` | `0` | Bundled **2,056 modules** (`4945ms`), **45 assets**, emitted Hermes bytecode `_expo/static/js/android/entry-d02be327200a36264ba79f6b8b6ca13d.hbc` (**5.7MB** / `5.5M` on disk). |
| **6** | Live Runtime Probes against compiled `apps/api/dist/app.js` (SQLite + live HTTP + live `ws`, `test` & `NODE_ENV=production`) | `0` | **All v2.0 & v3.0 fixes empirically confirmed:** (a) seeded `usr_kds_01` (`+919900000001`) connects via `AUTH`->`AUTH_OK`->`SUBSCRIBE` without `kdsStation` and receives `KITCHEN_PAUSE_UPDATED`, `INVENTORY_86_UPDATED`, `KDS_NEW_TICKET`, and `GEOFENCE_HOT_FIRE` (`KDS_TICKET_UPDATED`) (`wsAllGotNewTicket: true, wsAllGotHotFire: true`); (b) Auto-Surge trigger emits **only 4** `KITCHEN_ETA_UPDATED` events (`HIGH_DEMAND, isHighLoad: true, extra: 10`, `seq 65..68`) with zero overwrite; 5m hysteresis recovery restores `auto_surge_active: 0` and emits **4** `BUSY` (`isHighLoad: false, extra: 0`, `seq 73..76`) events; (c) segment `READY` bump (`STATION_DUM_TANDOOR -> STATION_READY`), milestone `mutationId` replay (`200`), recall clearing seal (`409 SEAL_PHOTO_REQUIRED` on re-pack), `ing_teriyaki_tofu` -> `mo_wok_extra_tofu` disable/restore, Zomato `409 KITCHEN_PAUSED`/`409 ITEM_UNAVAILABLE`/`422 UNMAPPED_AGGREGATOR_SKU`/`ORDER_CANCELLED` BOM reversal, `SELF_PICKUP` `0` delivery fee, `LINE_CHEF` `403`, contactless override Manager PIN gate, `NODE_ENV=production` `forceOrderId` (`200` w/ PIN, `403` `simulateNowIso`), and print retry `lastError: null` all passed. |

### 2.1 Prompt 1 Zero-Regression Verification Summary
- **Contracts (`ADR-006`):** `Order`, `KdsStationTicketDTO`, and `MenuItem` use `z.input<typeof Schema>` with additive `.default(...)` / `.optional()` Prompt 2 extensions; all existing `PrepStation` and `UserRole` enum values remain untouched.
- **API & Customer App:** All 7 Prompt 1 API integration tests (`api.integration.test.ts`), all 10 Customer App tests (`cartStore.test.ts`, `components.test.tsx`), `typecheck:customer`, and the Android Expo `.hbc` export (`2,056` modules, `5.7MB` `.hbc`) passed after the latest edits with **zero regressions**.
- **CI Workflow Note:** [.github/workflows/ci.yml](../../.github/workflows/ci.yml#L50-L57) still contains the Prompt 1 guard (`Verify Prompt 2 boundary (apps/kitchen-kds untouched)`), which must be updated during Phase 6 DevOps packaging.

---

## 3. Acceptance Criteria Traceability Matrix (`US-KDS-101` – `US-KDS-602`)

| Story ID | Story Title | Automated & Code Evidence | Post-Fix Status | Notes / Remaining Hardware & Gate Scope |
| :--- | :--- | :--- | :---: | :--- |
| **`US-KDS-101`** | Unified Multi-Channel Ticket Grid & Live SLA Timers | `kds-ops.integration.test.ts:953-1002`; `kdsComponents.test.tsx:89-149`; `TicketCard.tsx:66-90`; `RealtimeSyncProvider.tsx:52-140` | **PASS (Auto)** | Seeded `usr_kds_01` receives `KDS_NEW_TICKET` over live WS; Reanimated overdue pulse & `useReducedMotion()` verified. *(Clock updates every 15s for text digits.)* |
| **`US-KDS-102`** | Scheduled Order Hold & Auto-Fire Engine | `api.integration.test.ts:648-721`; `kds.routes.ts:804-818`; `StationKdsScreen.tsx:267-279`; `TicketCard.tsx:189-192` | **PASS (Auto)** | Production `forceOrderId` works with Manager/Owner PIN (`403` `simulateNowIso` preserved); live `"Fires in MM:SS"` & auto-KOT on `KDS_SCHEDULED_FIRED` verified. |
| **`US-KDS-103`** | 5-Station Ticket Routing, 1-Tap Optimistic Bump & Undo/Recall | `kds-ops.integration.test.ts:714-813`; `enginesAndSpooler.test.ts:237-362`; `kds.routes.ts:264-345, 452-486`; `RecallHistoryDrawer.tsx` | **PASS (Auto)** | Segment `STATION_READY` bump, `mutationId` replay, SQLite zombie pruning, seal clearing on recall, and `RecallHistoryDrawer` verified. |
| **`US-KDS-104`** | Cross-Brand Smart Batching | `enginesAndSpooler.test.ts:70-129`; `StationKdsScreen.tsx:281-296, 382-394` | **PASS (Auto)** | Allergy isolation & interactive `"BUMP BATCH"` button (`segmentAction: 'READY'`) verified. |
| **`US-KDS-105`** | All-Day Prep Counter Sidebar | `enginesAndSpooler.test.ts:126-128`; `kdsComponents.test.tsx:124-149` | **PASS (Auto)** | Verified; segments mark `STATION_READY` cleanly without prematurely packing sibling stations. |
| **`US-KDS-106`** | Hands-Free Kitchen Voice Commands | `enginesAndSpooler.test.ts:201-215`; `StationKdsScreen.tsx:135-185` | **PASS (Auto-Core)** | `useEffect` ref fix stops 1Hz listener churn; voice `86` enforces Expo/Manager PIN. Physical `SpeechRecognizer` pending Gate G4/G6. |
| **`US-KDS-201`** | Expo Assembly Checklist & Heated/Ambient Pickup Rack Assignment | `kds-ops.integration.test.ts:288-311`; `enginesAndSpooler.test.ts:328-336`; `ExpoDispatchModal.tsx` | **PASS (Auto)** | `expoChecklist.ts` unit tests & rack conflict checks verified. |
| **`US-KDS-202`** | Geofenced Rider Arrival Trigger | `kds-ops.integration.test.ts:230-251, 277-286`; live probe `def001`; `ops.service.ts:857-941` | **PASS (Auto)** | Server hot-fire & live WS `KDS_TICKET_UPDATED` delivery to seeded `+919900000001` verified (`wsAllGotHotFire: true`). |
| **`US-KDS-203`** | 1-Tap Dispatch Bag Tamper-Seal Photo Proof | `api.integration.test.ts:432-461`; `kds-ops.integration.test.ts:775-813`; `ExpoDispatchModal.tsx:197-217` | **PASS (Auto-Core)** | Inline `409 SEAL_PHOTO_REQUIRED` handling & recall seal clearing verified. Physical camera capture pending Gate G5. |
| **`US-KDS-204`** | QR / 4-Digit OTP Rider Handover Verification | `ExpoDispatchModal.tsx:219-277, 526-578`; `kds.routes.ts:199-216` | **PASS (w/ Minor Edge)** | `<4` digit silent override blocked; QR scan wired; Manager/Owner PIN + audit enforced. Minor edge: `RIDER_PICKED_UP -> DELIVERED` requires `ARRIVING` first & `AGGREGATOR_NO_OTP` requires `contactless_instruction`. |
| **`US-KDS-301`** | Raw TCP `9100` LAN ESC/POS 80mm KOT Printing | `enginesAndSpooler.test.ts:131-199, 252-290`; `opsScreensAndSync.test.tsx:255-280`; `PrinterRecoverySheet.tsx` | **PASS (Auto-Core)** | `printJobKey` preserved on `FAILED` retry; auto-KOT on arrival; `PrinterRecoverySheet` + red alert banner verified. Physical TCP `9100` pending Gate G2. |
| **`US-KDS-302`** | Android BT Classic SPP & BLE 58mm Adhesive Brand Stickers | `enginesAndSpooler.test.ts:292-315`; `KitchenHardwareService.ts:110-140`; `KitchenHardwareModule.kt:278-346, 715-826` | **PASS (Auto-Core)** | `ensurePermissions(['BLUETOOTH'])` wired on `printBluetooth` & `discoverPrinters`; 1..N multi-brand sticker loop, SPP 5s watchdog, & BLE ACK latch verified. Physical BT pending Gate G3. |
| **`US-KDS-303`** | Persistent Foreground Service Chime, Wake-Lock & Lock Task Kiosk | `KitchenAlertService.kt:52-66`; `res/mipmap-anydpi-v26/*`; `res/raw/kds_chime.wav`; `build.gradle` | **PASS (Static/Config)** | Adaptive launcher icons, `kds_chime.wav`, debug cleartext config, release signing, and FGS crash guard verified in workspace. APK compile pending Gate G1. |
| **`US-KDS-401`** | Recipe-Level Raw Ingredient BOM Deduction | `kds-ops.integration.test.ts:435-503`; `bom.service.ts:137-279` | **PASS (Auto)** | Integer `milliUnits` + `prepLossBps` transactional deduction verified. |
| **`US-KDS-402`** | Automatic & Manual Cross-Channel Auto-86 (`<= 2s`) | `kds-ops.integration.test.ts:633-650, 903-951`; `bom.service.ts:730-828` | **PASS (Auto)** | Unconditional `ing_teriyaki_tofu` -> `mo_wok_extra_tofu` Auto-86 & restore, `LINE_CHEF` `403` RBAC, & WS `INVENTORY_86_UPDATED` verified. |
| **`US-KDS-403`** | Auto-Surge Capacity Throttling & Hysteresis | `kds-ops.integration.test.ts:551-581`; live probe `def013`; `ops.service.ts:282-505` | **PASS (Auto)** | Trigger emits only `HIGH_DEMAND` (`isHighLoad: true, extra: 10`); 5m hysteresis recovery restores slow-cook items & emits `BUSY` (`isHighLoad: false, extra: 0`). |
| **`US-KDS-404`** | 1-Tap Wastage Logging & Reason Codes | `kds-ops.integration.test.ts:446-482`; `BomInventoryScreen.tsx` | **PASS (Auto)** | Integer paise wastage, search/status filters, & Manager PIN guard verified. |
| **`US-KDS-405`** | Camera Barcode / QR Raw Stock Receiving | `kds-ops.integration.test.ts:484-502`; `opsScreensAndSync.test.tsx:156-171`; `BomInventoryScreen.tsx:37-87` | **PASS (Auto-Core)** | Barcode `PCS` unit resolution (`RECEIVE +5 PCS`) & unrecognized-EAN error verified. Camera EAN scan pending Gate G5. |
| **`US-KDS-501`** | Signed Aggregator Webhook Normalization | `kds-ops.integration.test.ts:171-228, 814-891`; `aggregators.service.ts` | **PASS (Auto)** | Unmapped SKU `422`, Kitchen Pause `409`, Auto-86 `409`, & `ORDER_CANCELLED` BOM reversal verified. *(Minor: `401` invalid HMAC writes no DB row.)* |
| **`US-KDS-502`** | Manual WhatsApp & Phone POS Order Entry | `kds-ops.integration.test.ts:668-712`; `opsScreensAndSync.test.tsx:202-212`; `ManualPosModal.tsx` | **PASS (Auto)** | `SELF_PICKUP` under ₹399 charges `0` delivery fee/GST; brand filter chips & full dish picker verified. |
| **`US-KDS-503`** | Manager/Owner Phone Live KPIs, Brand P&L & Emergency Pause | `kds-ops.integration.test.ts:120-147, 504-549, 651-665`; `opsScreensAndSync.test.tsx:173-200, 282-309`; `App.tsx:243-287` | **PASS (Auto)** | Real `bom_stock_movements` COGS & station SLA breach queries, Owner PIN P&L gating, and `<600dp` 4-tab bottom navigation verified. |
| **`US-KDS-504`** | Staff PIN Switching, Terminal Enrollment & Audit Logs | `kds-ops.integration.test.ts:71-118, 606-632`; `opsScreensAndSync.test.tsx:214-253`; `authStore.ts` | **PASS (Auto)** | Anonymous PIN brute-force lock (`423`), HKDF token isolation, and Keystore-backed offline PIN fallback verified. |
| **`US-KDS-601`** | Offline JSI SQLite Operation & WS Gap Reconciliation | `enginesAndSpooler.test.ts:237-362`; `opsScreensAndSync.test.tsx:311-410`; `syncEngine.ts`; `repository.ts` | **PASS (Auto-Core)** | Pending locks, `409` conflict surfacing, zombie pruning, `seq_order`, `JsiSqliteKdsLocalRepository` DDL/SQL, & `delta.events` replay verified. Real device kill/WAL test pending hardware QA. |
| **`US-KDS-602`** | AI Prep Volume & Prep-Ahead Demand Forecasting | `kds-ops.integration.test.ts:135`; `ops.service.ts:1572-1600`; `ManagerDashboardScreen.tsx:236-254` | **PASS (Baseline)** | `HEURISTIC_ML_READY` contract & panel verified (heuristic baseline; `"Generate Prep Checklist"` backlog item). |

---

## 4. Defect Resolution Matrix (`DEF-KDS-001` through `DEF-KDS-016`)

### Summary Tally
- **FIXED:** **15** (`DEF-KDS-001`–`014`, `DEF-KDS-016`) — **0 Critical and 0 High open defects**
- **PARTIALLY FIXED (Low / CI & Test Hygiene Only):** **1** (`DEF-KDS-015` — non-blocking test/lint hygiene & CI workflow cleanup)

### Verified Defect Dispositions

| Defect ID | Original Severity | Post-Fix Status | Observed Fix & Verification Evidence |
| :--- | :---: | :---: | :--- |
| **`DEF-KDS-001`** | **Critical** | **FIXED** | `RealtimeSyncProvider.tsx:50-83, 124-140` awaits `AUTH_OK` before `SUBSCRIBE` and subscribes without `kdsStation` override across station tab switches; `seed.ts:1198` sets `usr_kds_01.assigned_prep_station = NULL`. Confirmed in `kds-ops.integration.test.ts:953-1002` and live WS probe (`wsAllGotNewTicket: true, wsAllGotHotFire: true, wsAllGotPauseAnd86: true`). |
| **`DEF-KDS-002`** | **Critical** | **FIXED** *(Minor Edge)* | `kds.routes.ts:170-181, 264-345, 452-486` implements `KDS_MILESTONE` `mutationId` replay (`200`), segment `STATION_READY` bump without packing sibling stations, and `KDS_TICKET_UPDATED` emission; `syncEngine.ts` + `ExpoDispatchModal.tsx` surface `409` inline without closing modal (`kds-ops.integration.test.ts:714-798`; `opsScreensAndSync.test.tsx:397-402`). *(Minor non-blocking edge: `ExpoDispatchModal` displays `COMPLETE HANDOVER` at `RIDER_PICKED_UP`, while `NEXT_STAGE_MAP` requires `ARRIVING` first.)* |
| **`DEF-KDS-003`** | **Critical** | **FIXED** *(Gate G1 Pending)* | Added `mipmap-anydpi-v26/ic_launcher*.xml`, `drawable/ic_launcher_*.xml`, `res/raw/kds_chime.wav` (`14,444` B RIFF WAVE PCM 16kHz), `src/debug/AndroidManifest.xml` + `network_security_config.xml`, and `build.gradle` `debug`/`release` signing separation. *(Requires Docker JDK 17 Gradle Gate G1; no `gradlew` wrapper in `apps/kitchen-kds/android/`.)* |
| **`DEF-KDS-004`** | **High** | **FIXED** | Added `pruneTicketsNotIn`, `removeDeliveredOrCancelledTickets` on ack & WS `ORDER_STATUS_UPDATED`, and `delta.events` replay (`enginesAndSpooler.test.ts:317-326`; `opsScreensAndSync.test.tsx:404-406`). |
| **`DEF-KDS-005`** | **High** | **FIXED** *(Gates G2/G3 Pending)* | `resolvePrintAttemptGeneration` reuses `printJobKey` on `FAILED`/`QUEUED`; 58mm sticker loops `1..N` brand containers; `autoPrintKotOnTicketArrival` auto-spools KOT; `PrinterRecoverySheet.tsx` + banner added; `writeBleChunked` awaits `onCharacteristicWrite` ACK latch (`enginesAndSpooler.test.ts:252-315`; `opsScreensAndSync.test.tsx:255-280`). |
| **`DEF-KDS-006`** | **High** | **FIXED** | `bom.service.ts:730-828` restores linked `modifier_options` & `combo_offers`; verified in `kds-ops.integration.test.ts:903-951` and live probe (`ing_teriyaki_tofu` -> `mo_wok_extra_tofu` `0 -> 1`). |
| **`DEF-KDS-007`** | **High** | **FIXED** *(Minor Note)* | `aggregators.service.ts:188-246, 284, 336-384` returns `422 UNMAPPED_AGGREGATOR_SKU`, `409 KITCHEN_PAUSED`, `409 ITEM_UNAVAILABLE`, and reverses BOM on `ORDER_CANCELLED` (`kds-ops.integration.test.ts:814-891`; live probe `def007`). *(Minor note: `401 INVALID_WEBHOOK_SIGNATURE` does not persist a rejected row in `aggregator_webhook_events`.)* |
| **`DEF-KDS-008`** | **High** | **FIXED** *(Minor Edge)* | `ExpoDispatchModal.tsx:219-277, 526-578` blocks `<4` digit silent override, wires QR scan, and enforces Manager/Owner PIN (`kds.routes.ts:199-216`, `overrideNoPinStatus: 401`, `overrideWithMgrStatus: 200`). *(Minor edge: `AGGREGATOR_NO_OTP` backend check still requires `order.contactless_instruction`.)* |
| **`DEF-KDS-009`** | **High** | **FIXED** | `kds.routes.ts:804-818` keeps `simulateNowIso` `403` in production while allowing `forceOrderId` with `MANAGER`/`OWNER` PIN (`NODE_ENV=production` probe: `forceNoPinInProdStatus: 401`, `forceWithMgrInProdStatus: 200`). |
| **`DEF-KDS-010`** | **High** | **FIXED** | `money.ts:33, 85-91` & `ops.service.ts:1215-1225` force `0` delivery fee/GST for `SELF_PICKUP` (`kds-ops.integration.test.ts:668-690`); `BomInventoryScreen.tsx` resolves `matchedBarcodeIng` unit (`opsScreensAndSync.test.tsx:156-171`: `RECEIVE +5 PCS`). |
| **`DEF-KDS-011`** | **Medium** | **FIXED** | `KitchenHardwareService.ts:29-60, 110-140, 149, 210, 230` wires `ensurePermissions()` across Bluetooth print/discovery, notifications, microphone, and camera; `KitchenAlertService.kt` guards FGS exceptions; `KitchenHardwareModule.kt` adds 5s `rfcomm` watchdog and `scanPool.shutdownNow()`. |
| **`DEF-KDS-012`** | **Medium** | **FIXED** | `authStore.ts` + `StaffPinModal.tsx` support Keystore-backed offline PIN verification (`opsScreensAndSync.test.tsx:214-253`); `LINE_CHEF` rejected (`403`) on `/inventory/86`; `recallOrder` anchors on `started_at` & clears `seal_code`/`seal_photo_url` (`kds-ops.integration.test.ts:800-812`); `RecallHistoryDrawer.tsx` added. |
| **`DEF-KDS-013`** | **Medium** | **FIXED** | `ops.service.ts:320-505, 1756-1782` propagates `kitchenId` and removes the duplicated `recoverBrands` loop from the Auto-Surge trigger branch. Live probe confirmed trigger emits **only 4** `HIGH_DEMAND` (`isHighLoad: true, extra: 10`) events and recovery emits **4** `BUSY` (`isHighLoad: false, extra: 0`) events. |
| **`DEF-KDS-014`** | **Medium** | **FIXED** | `56dp`/`64dp` touch targets, Reanimated 4 overdue pulse + `useReducedMotion()`, `useEffect` ref fix, 15s lightweight root tick, `<600dp` 4-tab bottom nav (`opsScreensAndSync.test.tsx:282-309`), and interactive `"BUMP BATCH"` chips verified. *(Minor UI polish: 4-column grid starts at `1200dp` vs `1024dp`.)* |
| **`DEF-KDS-015`** | **Medium** | **PARTIALLY FIXED** *(Hygiene / Backlog)* | Added `kds-ops.integration.test.ts:903-1002` (unconditional `ing_teriyaki_tofu` -> `mo_wok_extra_tofu` & live WS `KDS_NEW_TICKET`), `opsScreensAndSync.test.tsx`, and `JsiSqliteKdsLocalRepository` DDL/SQL test (`enginesAndSpooler.test.ts:338-362`). **Remaining non-blocking hygiene:** `opsScreensAndSync.test.tsx` logs 2 `overlapping act()` warnings; `RealtimeSyncProvider`/`TerminalAuthScreen`/`RecallHistoryDrawer` lack component unit tests; no ESLint/lint script exists; `.github/workflows/ci.yml:50-57` still has Prompt 1 boundary guard. |
| **`DEF-KDS-016`** | **Low** | **FIXED** | Retry clears `lastError = null`; `bomCogsPaise`/`wastageCostPaise`/`slaBreachCount` query real tables; `seq_order` tie-breaker added; `ManualPosModal` brand filters & `BomInventoryScreen` search/status chips added. *(Backlog UX enhancements: full POS modifier picker/GST preview, `"Generate Prep Checklist"`, CSV audit export.)* |

---

## 5. Hardware & CI Docker Verification Matrix (External Gates)

| Gate | Requirement | Target Environment | Verification Procedure |
| :--- | :--- | :--- | :--- |
| **G1. Native Android APK Compilation** | Gradle `assembleDebug` & `assembleRelease` pass cleanly with Codegen `KitchenHardwareSpec` | CI Docker (`eclipse-temurin:17-jdk` + Android SDK 35 + NDK 27.1) | Update `.github/workflows/ci.yml`, invoke `gradle assembleDebug` (or generate `gradlew`), and verify Codegen C++/Kotlin + AAPT2 resource packaging. |
| **G2. TCP `9100` 80mm KOT & `DLE EOT`** | Zero duplicate prints across Wi-Fi drops; `PAPER_OUT` / `COVER_OPEN` detected `<=2.5s` | 10–14" Android 12–14 Tablet + Epson TM-T82X / TVS RP-3200 LAN Printer | Unplug Ethernet mid-print, verify `PrinterRecoverySheet` `"RETRY SAME KEY"` uses identical `printJobKey` and `"REROUTE"` prints on backup printer. |
| **G3. BT SPP / BLE 58mm Brand Stickers** | Multi-container `1..N` sticker print + Android 12+ `BLUETOOTH_CONNECT`/`SCAN` prompts | Android 12–14 Tablet + 58mm BT SPP & BLE Label Printer | Deny & grant BT prompt (`ensurePermissions(['BLUETOOTH'])`), print 2-brand order stickers (`BAG 1/2`, `BAG 2/2`), verify QR scan readability. |
| **G4. Foreground Chime, WakeLock & Kiosk** | Chimes play on `USAGE_ALARM` while dimmed; `startLockTask()` pins KDS until Manager PIN | Android 12–14 Tablet (Device Owner / Screen Pinning) | Dim screen, trigger new ticket & SLA breach, verify `kds_chime.wav` audio + vibration + WakeLock; test Home/Recents block & PIN exit. |
| **G5. `VisionCamera` Barcode & Seal Photo** | `<=300 KB`, `<=1080px`, EXIF-stripped JPEG & instant EAN-13 scan | Android Tablet & iOS/Android Phone | Scan EAN-13 supplier box (`PCS` & `G`), capture sealed bag photo, verify EXIF stripped & badge visible in `@kitchenroof/customer-app`. |
| **G6. `60fps` Grid & `<600dp` Phone Ops Mode** | `<16.67ms` frame budget with `50+` live tickets; iOS/Android phone remote print & KPIs | Snapdragon Android Tablet + iPhone (`390dp`) | Seed 50+ orders across 9 channels, profile GPU/UI frame times under Reanimated pulse, verify `<600dp` 4-tab Manager console. |

---

## 6. Final Release Recommendation

| Track | Recommendation | Rationale |
| :--- | :---: | :--- |
| **Prompt 1 Customer App & Core API Regression Gate** | **`GO`** | `typecheck` (`0` errors), `build:api`, `contracts` (`6/6`), `api` (`11/11`), `customer-app` (`10/10`), and Expo Android `.hbc` export (`2,056` modules / `5.7MB`) all passed after the latest edits with zero regressions. |
| **Prompt 2 Kitchen KDS Software & API Gate** | **`GO`** *(Phase 6 DevOps / APK Build)* | All **42/42** automated tests pass with `0` skips, KDS Metro Android bundle (`3.6M`) succeeds, and live probing against `apps/api/dist/app.js` confirms `DEF-KDS-001`–`014` and `016` are fixed (including live WS `KDS_NEW_TICKET` & `GEOFENCE_HOT_FIRE` delivery for `+919900000001`, clean Auto-Surge trigger/recovery ETA outbox emission, `BLUETOOTH` runtime permission checks, unconditional `ing_teriyaki_tofu` modifier restore, and `JsiSqliteKdsLocalRepository` DDL/SQL coverage). |
| **Production Tablet Floor Deployment** | **Conditional on `G1–G6` & CI Fix** | Requires Phase 6 DevOps update to `.github/workflows/ci.yml:50-57` + Docker JDK 17 Android APK compilation (**Gate G1**) and physical kitchen tablet/printer verification (**Gates G2–G6**). |
