# Product Requirements Document & Hardware Assessment — Kitchen KDS & Ops App (`PRD-02-KDS`)

**Document ID:** `PRD-02-KDS`  
**Version:** `1.0`  
**Companion To:** `PRD-01` (`docs/pmo/01-discovery-prd.md`) & Charter `07-kds-charter.md`  
**Scope Focus:** Prompt 2 — Kitchen KDS & Operations Mobile/Tablet App (`apps/kitchen-kds`, Bare React Native `0.88.2` + Kotlin TurboModules), Shared Contract Extensions (`packages/shared-contracts`), and Backend KDS Ops Extensions (`apps/api`, `002_kds_ops.sql`).  
**Primary Hardware Target:** **10–14" Android Kitchen Tablets** (Landscape Station KDS & Expo Dispatch Mode)  
**Secondary Hardware Target:** **Android & iOS Manager/Owner Phones** (Portrait Responsive Ops Control Mode)  
**Currency & Precision:** INR (`₹`) in **integer paise** (`MoneyPaise`); raw inventory BOM quantities in **integer micro-units** (`milliUnits`, e.g., `1000 = 1g / 1ml / 1pc`, zero floats).

---

## 1. Executive Summary, Scope A1 & Cross-Prompt Alignment

### 1.1 Problem Statement
Prompt 1 (`@kitchenroof/customer-app` + `@kitchenroof/api`) launched a unified D2C multi-brand ordering storefront serving four virtual brands out of one physical cloud kitchen roof (`kitchen_blr_01`). Without a dedicated native-grade Kitchen Display System (KDS) and Kitchen Operations app, the kitchen suffers from four operational bottlenecks:
1. **Channel Fragmentation ("Tablet Hell"):** Kitchen staff juggle separate Zomato, Swiggy, Uber Eats, ONDC, WhatsApp, Phone, and D2C tablets—causing missed KOTs, manual re-keying errors, and delayed station firing.
2. **Scheduled & Multi-Brand Timing Desync:** Combining items from *Nizam's Dum House* (`18 min`), *Smash & Stack* (`10 min`), *Wok & Flame* (`12 min`), and *Sweet Vault* (`5 min`) in one order causes hot fries to sit soggy while biryani finishes—or scheduled orders to fire too early or too late.
3. **Cross-Brand Inventory Blind Spots & Chargebacks:** Running out of a shared base ingredient (e.g., paneer, peri-peri seasoning, chicken tikka, brioche buns) causes cancellations across multiple virtual brands, while missing tamper-seal bag verification exposes the pod to fraudulent missing-item claims.
4. **Consumer Hardware Fragility:** Browser-based KDS tools fail during kitchen Wi-Fi drops, dim/lock tablets mid-rush, drop audio chimes in noisy exhaust-hood environments, and cannot speak directly to LAN TCP `9100` 80mm thermal printers or Bluetooth 58mm adhesive labelers.

### 1.2 Product Vision & Scope A1 Confirmation
`apps/kitchen-kds` unifies **multi-channel order ingestion, 5-station KDS orchestration, cross-brand prep batching, native thermal printing, recipe-level BOM inventory, geofenced expo dispatch, tamper-seal photo shield, and manager/owner profitability KPIs** onto one Bare React Native codebase (`react-native` `0.88.2`, `react` `19.3.0`, Hermes, New Architecture Fabric + TurboModules + JSI).

> [!IMPORTANT]
> **Approved Delivery Scope (Decision A1):**  
> While Section 2.3 organizes features into a disciplined **3-Phase Commercial Roadmap** (Phase 1 Core KDS + Printing, Phase 2 BOM/Photo/Geofencing/Manager Ops, Phase 3 Voice + AI Forecasting), **Confirmed Scope A1** explicitly requires implementing **Phase 1 + Phase 2 + Phase 3 Voice/Forecasting interfaces, working native/TypeScript parsers, and forecasting dashboards end-to-end in this delivery track**, gated by kitchen feature flags and zero-regression guards against Prompt 1 (`@kitchenroof/shared-contracts`, `@kitchenroof/api`, `@kitchenroof/customer-app`).

### 1.3 Canonical Station Routing Alignment (Prompt 1 Lock)
All Prompt 1 `PrepStation` enum keys in `packages/shared-contracts/src/common.ts` remain **100% locked and unchanged** so D2C live milestone tracking and KDS station routing share identical contracts:

| Canonical `PrepStation` Enum (Locked) | KDS Station Tab Display Label | Primary Virtual Brand(s) Served | Physical Kitchen Zone & Equipment | Default SLA Green / Amber / Red |
| :--- | :--- | :--- | :--- | :--- |
| `STATION_DUM_TANDOOR` | **Grill / Tandoor** *(Dum & Tandoor)* | *Nizam's Dum House* (`brand_biryani`) | Charcoal Tandoor, Dum Handi Range, Kebab Grill | `0–10m` / `10–15m` / `>15m` |
| `STATION_GRILL_FRY` | **Fryer / Smash Grill** *(Grill & Fryer)* | *Smash & Stack* (`brand_burgers`) | Flat-Top Plancha, Twin Deep Fryers, Bun Toaster | `0–7m` / `7–11m` / `>11m` |
| `STATION_WOK` | **Curry-Wok** *(Curry & Wok)* | *Wok & Flame* (`brand_asian`) | High-BTU Wok Burners, Gravy Simmer & Steamer | `0–8m` / `8–12m` / `>12m` |
| `STATION_COLD_DESSERT` | **Cold-Dessert** *(Cold & Dessert)* | *Sweet Vault* (`brand_desserts`) | Cold Make-Line, Blender Bank, Freezer & Plater | `0–4m` / `4–7m` / `>7m` |
| `STATION_PACKING` | **Expo** *(Expo & Packing)* | **All Brands** (Unified Order Bag) | Heated & Ambient Pickup Racks, Scale, Seal Camera, 58mm Labeler | `0–3m` / `3–5m` / `>5m` |

### 1.4 Supported Multi-Channel Order Sources
Every incoming order—whether from Prompt 1's D2C app, third-party marketplace webhooks, or walk-in/phone operators—normalizes into one canonical `Order` + `KdsStationTicketDTO` envelope tagged with `sourceChannel`:
- `D2C` — Native `@kitchenroof/customer-app` (existing Prompt 1 rail)
- `ZOMATO` — Zomato Aggregator Webhook
- `SWIGGY` — Swiggy Aggregator Webhook
- `UBER_EATS` — Uber Eats Webhook
- `DOORDASH` — DoorDash Webhook
- `ONDC` — ONDC Buyer-App Beckn/Webhook Adapter
- `URBANPIPER` — UrbanPiper / Petpooja Middleware Aggregation Hub
- `WHATSAPP_POS` — Manual WhatsApp Chat Order Entry (KDS / Manager POS screen)
- `PHONE_POS` — Manual Phone Call Order Entry (KDS / Manager POS screen)

---

## 2. Deliverable 1 — React Native Hardware & Feasibility Assessment

### 2.1 Architecture Breakdown: TypeScript / Community RN Modules vs. Custom Kotlin TurboModules

`apps/kitchen-kds` uses **Bare React Native CLI (`0.88.2`)** with **New Architecture enabled (Fabric + TurboModules + JSI)** rather than managed Expo Go, because direct raw TCP `9100` sockets, Bluetooth Classic SPP RFCOMM streams, Android Foreground Service audio loops, and DevicePolicyManager Lock Task pinning require deterministic Kotlin native code inside `apps/kitchen-kds/android/`.

| Capability / Subsystem | Layer Ownership | Concrete Package / Native Implementation | Threading, Bridge & Failure-Mode Rationale | Primary Android Tablet vs. Manager Phone Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **High-Density Ticket Grid & Order History** | **TypeScript / JS + Community RN** | `@shopify/flash-list` (`^2.3.3`) | Cell recycling eliminates mount/unmount GC spikes when rendering 50–150 active/completed tickets on landscape tablets. | **Tablet:** 3–4 column adaptive ticket grid.<br>**Phone:** Single-column KPI/order cards. |
| **60fps SLA Tickers, Pulse & Bump Transitions** | **TypeScript / JS + Community RN** | `react-native-reanimated` (`4.7.1`) + `react-native-worklets` (`0.13.3`) | Single shared Reanimated clock drives 50+ live elapsed timers & red SLA pulse borders directly on the UI thread (`<16.67ms`), avoiding JS-thread `setInterval` storms. | Identical UI-thread performance on Android Tablet & iOS/Android Phone. |
| **Offline-First KOT Cache, Idempotent Bump & Print Queues** | **TypeScript + JSI SQLite** | `op-sqlite` / `react-native-quick-sqlite` (JSI C++ SQLite) + deterministic repository & in-memory test driver | Synchronous/ultra-fast JSI writes guarantee `<150ms` optimistic Bump/Recall latency during Wi-Fi blackouts; persists `mutation_queue` (`mutationId`) and `print_job_queue` (`printJobKey`) across app kills. | **Tablet:** Full offline ticket & print queue.<br>**Phone:** Cached KPI snapshot & offline alert banner. |
| **Cross-Brand Smart Batching & All-Day Prep Counter** | **Pure TypeScript Engine** | `@kitchenroof/kitchen-kds/src/engines/batching.ts` & `prepCounter.ts` | Deterministic pure functions aggregate identical SKU + modifier keys across active `QUEUED`/`IN_PREP` segments across brands (`brand_biryani`, `brand_burgers`, etc.) with unit-tested order-binding integrity. | **Tablet:** Live left/right All-Day Prep sidebar & Batch tabs.<br>**Phone:** Read-only station queue count summary. |
| **BOM Deduction & Auto-86 Arithmetic** | **Pure TypeScript Engine + Server Authority** | `bomEngine.ts` (integer `milliUnits`) synced with `apps/api` transaction engine | Prevents floating-point drift when deducting `180g` patty or `25ml` truffle oil across multiple virtual brands; local estimate reconciles authoritatively with server ledger. | **Tablet & Phone:** Manager receives low-stock / Auto-86 triggers identically. |
| **Server State, Ephemeral UI & Config Persistence** | **TypeScript / JS + Community RN** | `@tanstack/react-query` (`^5.108.8`), `zustand` (`^5.1.0`), `react-native-mmkv` (`^3.3.3`) | TanStack Query manages REST catch-up & optimistic mutations; Zustand manages station tabs, active batch filter, and voice state; MMKV persists enrolled `terminalId`, active printer profiles, and dark/contrast preferences synchronously. | Shared identically across Android Tablet & Android/iOS Phone. |
| **Adaptive Tablet Split vs. Phone Responsive Nav** | **TypeScript / JS + Community RN** | `@react-navigation/native`, `native-stack`, `bottom-tabs`, `react-native-gesture-handler`, `react-native-screens` | Window-width breakpoint (`>= 768dp` landscape -> Persistent Station Rail + Ticket Grid + All-Day Sidebar; `< 600dp` -> Manager/Owner Bottom Tabs + Portrait Stack). | **Tablet:** Station/Expo KDS + POS/BOM tabs.<br>**Phone:** Auto-switches to Manager/Owner Ops Mode. |
| **Voice Command Parser & AI Forecasting UI** | **TypeScript / JS** | `voiceParser.ts` (deterministic intent grammar + fuzzy order `#` match) & `ForecastDashboard` | Pure TS intent grammar parses *"Bump order 104"*, *"Recall last order"*, *"86 Chicken Tikka"* deterministically with `<10ms` latency and emits undoable dispatch intents; AI forecasting renders hourly prep cards from API/local fallback. | **Tablet:** Active Hands-Free Voice bar + Prep Cards.<br>**Phone:** AI Prep Forecast view only. |
| **Raw TCP `9100` LAN ESC/POS Printing + Status Probe** | **Custom Kotlin TurboModule** | `KitchenHardwareModule.kt` (`java.net.Socket`, `DLE EOT 1..4` status probe, `ESC/POS` byte encoder) | JS cannot open raw TCP `9100` sockets cleanly in RN without native code. Kotlin opens bounded-timeout socket (`2500ms` connect, `3000ms` write), probes paper/cover/offline flags, executes exponential retry, and enforces `printJobKey` idempotency. | **Android Tablet:** Direct LAN socket printing.<br>**iOS/Android Phone:** Dispatches remote print job via API (`POST /v1/kds/print-jobs`) to tablet spooler. |
| **Bluetooth Classic SPP & BLE ESC/POS Printing (80mm KOT + 58mm Brand Stickers)** | **Custom Kotlin TurboModule** | `KitchenHardwareModule.kt` (`BluetoothAdapter`, RFCOMM SPP UUID `00001101-...`, BLE GATT write, Android 12+ `BLUETOOTH_CONNECT` & `BLUETOOTH_SCAN`) | Needed for portable 58mm adhesive brand-sticker printers at Expo and backup Bluetooth 80mm KOT printers. Handles Android 12+ runtime permissions (`neverForLocation`) and chunked MTU writes for BLE. | **Android Tablet:** Direct SPP/BLE printing.<br>**iOS Phone:** Intentionally excluded (iOS blocks non-MFi SPP); uses remote API print queue. |
| **Persistent Loud Audio Alarm & Dimmed/Background Chimes** | **Custom Kotlin Foreground Service + Notifee** | `KitchenAlertService.kt` (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `AudioAttributes.USAGE_ALARM`, `MediaPlayer`) + `@notifee/react-native` | Standard React Native sound/push audio gets throttled by Android Doze or silenced when tablet screen dims. A sticky Foreground Service plays loud, un-throttled new-ticket & SLA-breach chimes on the Alarm stream plus heads-up Notifee banners. | **Android Tablet:** Sticky Foreground Service chime.<br>**iOS/Android Phone:** Standard APNs/FCM + Notifee high-priority manager push alerts. |
| **Screen Wake-Lock (`FLAG_KEEP_SCREEN_ON`)** | **Custom Kotlin TurboModule** | `KitchenHardwareModule.kt` (`WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON` + `PARTIAL_WAKE_LOCK`) | Ensures line-station tablets never sleep mid-service while allowing clean toggle off during overnight cleaning. | **Android Tablet:** Enforced active during shift.<br>**Phone:** Not locked awake (preserves battery). |
| **Android Lock Task / Kiosk Mode Pinning** | **Custom Kotlin TurboModule** | `KitchenHardwareModule.kt` (`Activity.startLockTask()` / `stopLockTask()`, `DevicePolicyManager` check) | Prevents kitchen staff from exiting KDS into system settings/browsers; unlocked strictly via `MANAGER`/`OWNER` PIN exit hatch. | **Android Tablet:** Active in Station Kiosk mode.<br>**Phone:** Disabled (Manager phones are personal/multi-app). |
| **Hands-Free Continuous / PTT Voice Listener** | **Custom Kotlin TurboModule** | `KitchenHardwareModule.kt` (`android.speech.SpeechRecognizer`, `RECORD_AUDIO`, audio-focus ducking, `DeviceEventEmitter`) | Streams live partial & final transcripts from Android speech engine to TS `voiceParser.ts`, supporting both Push-to-Talk (`>= 64dp` mic button) and Continuous Station Listening mode. | **Android Tablet:** Native `SpeechRecognizer` bridge.<br>**iOS Phone:** Optional disabled/stubbed in Manager mode. |
| **QR / Barcode Scanner & 1-Tap Dispatch Photo Proof Compression** | **Community Native + Kotlin Helper** | `react-native-vision-camera` + ML Kit Barcode/QR frame processor + Kotlin `Bitmap` JPEG compressor (`<= 300 KB`, max `1080px`, EXIF stripped) | Enables instant EAN-13/Code-128 stock receiving, Rider QR handover scan, and fast 1-tap Expo bag seal photo capture compressed on native background thread before S3 upload. | **Android Tablet:** Full Expo Camera + Barcode.<br>**iOS/Android Phone:** Supported via `VisionCamera` for Manager stock receiving / seal audit fallback. |

### 2.2 iOS Fallbacks & Manager Phone Mode Scope Notes
1. **Primary Production Hardware:** All physical kitchen stations (`STATION_DUM_TANDOOR`, `STATION_GRILL_FRY`, `STATION_WOK`, `STATION_COLD_DESSERT`, `STATION_PACKING`) deploy exclusively on **10–14" Android Tablets (Android 12+ / API 31+)** mounted on heat/splash-resistant arms with Ethernet/5GHz Wi-Fi and LAN/Bluetooth thermal printers.
2. **Manager/Owner Phone Dual-Platform Parity:** Owners and pod managers frequently monitor operations off-site on **iOS iPhones or Android Phones**. Rather than maintaining two repositories, `apps/kitchen-kds` detects device class (`Platform.OS` + `Dimensions` + `isTablet`) and renders the **Manager/Owner Portrait Ops Mode** cleanly on iOS and Android phones.
3. **Graceful Native Bridge Fallbacks on iOS:** The TypeScript `KitchenHardware` service wraps `NativeKitchenHardwareSpec` (Codegen TurboModule). On `ios` (or when native Android permissions/hardware are absent in Jest/Simulator), hardware methods resolve cleanly through typed capability descriptors (`capabilities.supportsDirectTcpPrint === false`, `capabilities.supportsKioskLock === false`):
   - **Printing from Phone:** Triggers `POST /v1/kds/print-jobs` so the pod's enrolled Android KDS Master Tablet executes the physical ESC/POS print over LAN `9100`.
   - **Alerts on Phone:** Uses standard APNs/FCM + Notifee alerts instead of sticky Foreground Service alarms.
   - **Kiosk & WakeLock:** Clean no-op on iOS (`{ supported: false, active: false }`) without crashing or throwing unhandled native rejections.

### 2.3 3-Phase Roadmap Classification Table

| Feature / Capability | Phase Classification | Effort | Operational / Margin Impact | External / Native Dependencies | Implementation Status (Scope A1) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Unified Multi-Channel Ticket Grid (`D2C`, `ZOMATO`, `SWIGGY`, `UBER_EATS`, `DOORDASH`, `ONDC`, `URBANPIPER`, `WHATSAPP_POS`, `PHONE_POS`)** | **Phase 1** *(Core KDS + Printing)* | Med–High | Eliminates multi-tablet clutter & missed orders across all 9 channels | Aggregator webhook adapters + WS/SSE hub | **Built End-to-End** |
| **Scheduled Order Hold & Auto-Fire (`fireAt = deliveryTime - (prep + riderBuffer)`)** | **Phase 1** *(Core KDS + Printing)* | Med | Prevents cold food on pre-booked orders & smooths prep spikes | Server scheduler + KDS held drawer | **Built End-to-End** |
| **5-Station Routing (`STATION_*`), 1-Tap Bump & Undo/Recall** | **Phase 1** *(Core KDS + Printing)* | Med | Aligns D2C milestones & multi-brand station prep with `<150ms` responsiveness | Locked Prompt 1 `PrepStationSchema` | **Built End-to-End** |
| **Cross-Brand Smart Batching & All-Day Prep Counter Sidebar** | **Phase 1** *(Core KDS + Printing)* | Med | Cuts redundant fryer/wok cycles across brands by 20–30% | Pure TS aggregation engine | **Built End-to-End** |
| **Live SLA Timers (`Green`/`Amber`/`Red` + Flash + Chime)** | **Phase 1** *(Core KDS + Printing)* | Low–Med | Keeps ticket cook times visible under rush conditions at 60fps | Reanimated 4 worklets + `KitchenAlertService.kt` | **Built End-to-End** |
| **Bare RN `KitchenHardware` Kotlin TurboModule (TCP `9100` 80mm KOT, BT SPP/BLE 58mm Sticker, Foreground Chime, WakeLock, Kiosk)** | **Phase 1** *(Core KDS + Printing)* | High | Deterministic industrial thermal printing & kitchen-proof tablet uptime | `android/` Kotlin TurboModule + ESC/POS printer | **Built End-to-End** |
| **Offline JSI SQLite KOT Cache & Idempotent Print/Bump Queues** | **Phase 1** *(Core KDS + Printing)* | High | Zero lost bumps & zero duplicate KOTs across Wi-Fi drops | JSI SQLite + `mutationId` / `printJobKey` | **Built End-to-End** |
| **Staff PIN RBAC (`LINE_CHEF`, `EXPO`, `MANAGER`, `OWNER`)** | **Phase 1** *(Core KDS + Printing)* | Med | Fast shift handoffs on shared tablets with accountable action trails | Salted PIN auth + `kds_audit_logs` | **Built End-to-End** |
| **Recipe-Level Raw Ingredient BOM Deduction across Virtual Brands** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | High | Real-time ingredient visibility & automated COGS tracking | Integer `milliUnits` BOM table (`002_kds_ops.sql`) | **Built End-to-End** |
| **Automatic Cross-Channel Auto-86 (`<= 2s` D2C + Aggregator Sync)** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med–High | Eliminates post-order stockout cancellations across D2C & aggregators | WS/SSE + outbound Aggregator 86 webhook | **Built End-to-End** |
| **Auto-Surge Capacity Throttling (`activeTickets >= threshold`)** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Protects prep SLA during rush by extending ETA `+10m` / pausing slow items | Station load trigger + `KITCHEN_ETA_UPDATED` | **Built End-to-End** |
| **1-Tap Wastage Logging & Camera Barcode Stock Receiving** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Tightens food cost leakage & auto-restores 86'd items on restock | `VisionCamera` / ML Kit Barcode + ledger | **Built End-to-End** |
| **Expo Assembly Checklist & Heated/Ambient Pickup Rack Assignment (`Rack B-3`)** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Eliminates missing sides/sauces across multi-brand bags | `STATION_PACKING` checklist + `pickup_rack_slots` | **Built End-to-End** |
| **Geofenced Rider Arrival Trigger (2–3 min Fire Crisp Items)** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Ensures fries, naan & shakes stay crisp until rider walks in | Rider telemetry distance/ETA event | **Built End-to-End** |
| **1-Tap Dispatch Bag Photo Proof (Chargeback Shield -> D2C Seal Badge)** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Cuts missing-item chargebacks & drives D2C customer hygiene trust | `VisionCamera` + native JPEG compression + S3 | **Built End-to-End** |
| **QR / 4-Digit OTP Rider Handover & Manual WhatsApp/Phone POS Entry** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med | Eliminates wrong-bag handoffs & captures direct phone/WhatsApp revenue | QR scanner + POS intake API | **Built End-to-End** |
| **Emergency Kitchen Pause (`"20 mins"`), Manager Phone Live KPIs & Brand P&L** | **Phase 2** *(Inventory, Photo, Geofencing, Ops)* | Med–High | Instant overload relief & mobile visibility into margins, wait times & audit logs | Responsive Phone Nav + analytics SQL queries | **Built End-to-End** |
| **Hands-Free Kitchen Voice Commands (*"Bump order 104"*, *"Recall last"*, *"86..."*)** | **Phase 3** *(Voice + AI Forecasting)* | High | Allows wet/gloved chefs to bump/recall/86 without touching glass | Android `SpeechRecognizer` + TS `voiceParser.ts` | **Interfaces, Kotlin STT Bridge & Working Parser Built (Scope A1)** |
| **AI Prep Volume & Prep-Ahead Demand Forecasting Dashboard** | **Phase 3** *(Voice + AI Forecasting)* | High | Optimizes morning mise-en-place & cuts perishable over-prep waste | Historical order aggregates + forecast service/card | **Forecast Contracts, Heuristic/ML Hook & Interactive Dashboard Built (Scope A1)** |

---

## 3. User Personas & Staff PIN RBAC Matrix

### 3.1 Target Kitchen & Operations Personas

| Persona | Profile & Shift Context | Core Goals | Key Pain Points | Primary App Mode & Features |
| :--- | :--- | :--- | :--- | :--- |
| **K1: Vikram** (`LINE_CHEF`)<br>*"Station Lead — Grill / Tandoor / Wok / Fry / Cold"* | 29, handles hot tandoor or twin fryers during 12:30–3:00 PM rush with wet, oiled, or gloved hands under loud exhaust hoods. | Read items instantly at arm's length, batch identical dishes across virtual brands, bump with 1 giant tap or voice, never miss a loud chime. | Tiny web buttons causing accidental bumps, soggy fries waiting on slow biryani, losing ticket order during Wi-Fi glitches. | **Tablet Landscape Station Mode**: Giant `64dp` Bump, Batch Cards, All-Day Prep Sidebar, Audio Chime, Voice Commands. |
| **K2: Sneha** (`EXPO`)<br>*"Expo & Dispatch Consolidator"* | 26, manages the central heated/ambient pass at `STATION_PACKING` where all 4 brands converge into one bag. | Verify every brand segment & dip, print 58mm adhesive brand stickers, assign `Rack H-2`/`Rack B-3`, snap tamper-seal photo in 1 tap, verify rider QR/OTP. | Missing items in multi-brand orders, riders taking wrong bags, manually typing seal codes, soggy crisp items if fried too early. | **Tablet Landscape Expo Mode**: Multi-Brand Checklist, Rack Slot Picker, 58mm Sticker Print, Geofenced Rider Alert, 1-Tap Seal Camera, QR/OTP Handover. |
| **K3: Arjun S.** (`MANAGER`)<br>*"Cloud Kitchen Pod Manager"* | 33, runs floor staffing, vendor stock deliveries, aggregator outages, and emergency surge surges inside `kitchen_blr_01`. | Receive supplier stock via barcode, log wastage, toggle Auto-86 across D2C + aggregators in 2s, take WhatsApp/Phone POS orders, hit Emergency Pause if fryer trips. | Walking between vendor gate and stations, aggregator cancellations during stockouts, slow support overrides, printer paper-out blind spots. | **Tablet Ops Tabs + Manager Phone Portrait Mode**: BOM Stock/Wastage, Manual Auto-86, Emergency Pause, WhatsApp/Phone POS, Live Station Bottlenecks. |
| **K4: Kavita** (`OWNER`)<br>*"Multi-Brand Cloud Kitchen Founder"* | 38, oversees 4 virtual brands remotely from her iPhone/Android phone while reviewing daily unit economics. | Track Food Cost %, Order Accuracy, KOT-to-Start, Cook Time, Ready-to-Pickup Wait, and Virtual Brand P&L; audit every handover override and wastage entry. | Blind spots on food cost leakage, staff overriding OTPs without trace, lack of brand-by-brand margin clarity. | **Manager/Owner Phone Portrait Mode (iOS/Android)**: Executive KPIs, Virtual Brand P&L, AI Demand Forecasts, Immutable Staff PIN Audit Logs. |

### 3.2 Staff PIN RBAC Matrix

On shared station tablets, the **Kitchen Terminal** remains bound via a long-lived enrolled `KDS_DEVICE` token (`kitchenId` scoped), while operators switch accountability in `<2 seconds` via a **4–6 digit Staff PIN** modal. Every privileged action records `(staffId, staffRole, deviceId, actionType, targetId, occurredAt)` in `kds_audit_logs`.

| Action / Capability | `LINE_CHEF` | `EXPO` | `MANAGER` | `OWNER` | Operational Rule & Enforcement |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. Bump Ticket / Line Item** | ✅ *(Assigned Station Only)* | ✅ *(Expo / Packing Consolidation)* | ✅ *(All Stations)* | ✅ *(All Stations)* | Line chefs cannot bump another station's segment or mark final dispatch. |
| **2. Undo / Recall Ticket** | ✅ *(Own Station, `<= 5 min` window)* | ✅ *(Packing, `<= 5 min` window)* | ✅ *(Unrestricted + Audit Note)* | ✅ *(Unrestricted + Audit Note)* | Recalling after `5 min` or post-seal requires `MANAGER`/`OWNER` PIN. |
| **3. Print Reprint / Test / 58mm Sticker** | ✅ *(Station KOT Reprint)* | ✅ *(KOT + 58mm Sticker + Test)* | ✅ *(All + Queue Purge/Reroute)* | ✅ *(All + Queue Purge/Reroute)* | Every reprint logs `revision` increment while preserving idempotency. |
| **4. Capture & Upload Tamper-Seal Photo** | ❌ Forbidden | ✅ *(Primary Actor)* | ✅ *(Allowed)* | ✅ *(Allowed)* | Required gate before transitioning order to `PACKED_AND_SEALED`. |
| **5. Rider Handover Verify & Override** | ❌ Forbidden | ✅ *(QR/OTP Verify only; Contactless override only if customer note exists)* | ✅ *(Verified + Audited Manual Override)* | ✅ *(Verified + Audited Manual Override)* | Unverified manual override requires `MANAGER`/`OWNER` PIN + mandatory reason code. |
| **6. Wastage Log & BOM Stock Receiving / Adjust** | ❌ *(View Only / Flag Request)* | ❌ *(View Only)* | ✅ *(Full Log, Barcode Receive & Adjust)* | ✅ *(Full Log, Barcode Receive & Adjust)* | Prevents unverified inventory shrinkage adjustments on the line. |
| **7. Manual Auto-86 Toggle (Cross-Channel)** | ❌ *(1-Tap "Request 86" Alert to Expo/Manager)* | ✅ *(Item-Level Quick 86)* | ✅ *(Item / Modifier / Raw Ingredient 86)* | ✅ *(Full Cross-Channel 86)* | Guards against accidental line-chef shutdowns across Zomato/Swiggy/D2C; Expo/Manager confirms in 1 tap. |
| **8. Emergency Kitchen Pause (`"20 mins"`) & Auto-Surge Override** | ❌ Forbidden | ❌ Forbidden | ✅ *(Allowed + Audit Logged)* | ✅ *(Allowed + Audit Logged)* | Immediately pauses D2C checkout slots & emits aggregator store-pause webhooks. |
| **9. Financials, Food Cost % & Virtual Brand P&L** | ❌ Hidden | ❌ Hidden | ⚠️ *(Pod Food Cost % & Wastage ₹ Only; No Full Margin/Payouts)* | ✅ *(Full Brand P&L, Gross Margins & Payouts)* | Protects sensitive unit-economics and vendor margin data on floor tablets. |
| **10. Staff PIN Audit Log View & Export** | ❌ Forbidden | ❌ Forbidden | ✅ *(Pod-Level Audit View)* | ✅ *(Full Immutable Audit View & CSV/JSON Export)* | `kds_audit_logs` is append-only; no role can delete or edit audit entries. |

### 3.3 Staff PIN Authentication & Session Rules
- **PIN Storage & Hashing:** 4–6 digit PINs hashed server-side using salted `scrypt` / `argon2id`; trusted enrolled tablets cache an encrypted offline verifier (`react-native-mmkv` encrypted store backed by Android Keystore) synced on terminal heartbeat so PIN switching works 100% offline.
- **Brute-Force Lockout:** `5` consecutive invalid PIN entries lock that staff member's PIN for `5 minutes` and surface a warning banner to `MANAGER`/`OWNER` without freezing active live ticket cooking screens for other chefs.
- **PII Masking on Floor Tablets:** Station & Expo displays show `customerDisplayMasked` (e.g., `"Arjun V."`), order number, contactless drop instructions, and rider mask (`"Karthik M."`)—never full customer phone numbers or full billing PII.

---

## 4. Functional Requirements & User Stories (`US-KDS-101` – `US-KDS-602`)

### Epic 1: Unified Multi-Channel Hub, Hold-and-Fire, Routing, Batching & Voice

#### `US-KDS-101` — Unified Multi-Channel Ticket Grid & Live SLA Timers [Phase 1]
- **Story:** As a Line Chef or Expo Lead, I want all incoming orders from D2C, Zomato, Swiggy, Uber Eats, DoorDash, ONDC, UrbanPiper, WhatsApp, and Phone POS on one unified high-contrast ticket grid with live SLA timers and dietary/allergen badges, so I never miss an order or juggle multiple tablets.
- **Acceptance Criteria:**
  - **Given** orders arrive from any of the 9 supported channels (`D2C`, `ZOMATO`, `SWIGGY`, `UBER_EATS`, `DOORDASH`, `ONDC`, `URBANPIPER`, `WHATSAPP_POS`, `PHONE_POS`), **When** the ticket renders on the KDS grid, **Then** each card displays channel source pill, brand accent bar, order `#`, item quantities, bold modifiers, FSSAI dietary mark, allergen warnings, and masked customer label (`Arjun V.`).
  - **Given** 50+ active tickets are visible on the landscape tablet grid, **When** live elapsed SLA timers count upward every second, **Then** Reanimated worklet clocks keep scrolling and timer updates at `60fps` (`<16.67ms` frame time) and transition card borders cleanly across `Green` -> `Amber` -> `Red` (flashing border + audible reminder chime on Red SLA breach).
  - **Given** an order contains a multi-brand split (`brand_biryani` + `brand_burgers`), **When** viewed on a specific station tab, **Then** that station highlights its own prep lines while showing a subtle `"Multi-Brand: +1 other station"` sync pill.

#### `US-KDS-102` — Scheduled Order Hold & Auto-Fire Engine [Phase 1]
- **Story:** As a Kitchen Operator, I want scheduled orders held out of the active cook queue until `fireAt = deliveryTime - (prep + riderBuffer)` and automatically fired when due, so food is cooked fresh rather than sitting cold.
- **Acceptance Criteria:**
  - **Given** an order is created with `status = 'SCHEDULED_HELD'` and `fireAt` in the future, **When** the KDS grid loads, **Then** it appears exclusively in the `"Held Scheduled"` rail with a live countdown (`"Fires in 24m"`) and does not trigger active prep SLA timers or print KOTs prematurely.
  - **Given** current time reaches `fireAt` (or an authorized `MANAGER` triggers manual early fire), **When** the server/local scheduler fires the order, **Then** `status` transitions to `ORDER_ACCEPTED`, `holdStatus = 'FIRED_TO_KDS'`, the ticket auto-moves into active station queues, triggers automatic 80mm KOT printing, and emits `KDS_SCHEDULED_FIRED`.
  - **Given** a scheduled order is cancelled before `fireAt`, **When** `INVENTORY` / `ORDER_CANCELLED` arrives, **Then** the held ticket is removed cleanly with a visual `"Cancelled Before Fire"` toast and zero KOT print.

#### `US-KDS-103` — 5-Station Ticket Routing, 1-Tap Optimistic Bump & Undo/Recall [Phase 1]
- **Story:** As a Line Chef, I want station-filtered tickets (`STATION_DUM_TANDOOR`, `STATION_GRILL_FRY`, `STATION_WOK`, `STATION_COLD_DESSERT`, `STATION_PACKING`) with a giant `64dp` Bump button and 1-tap Undo/Recall, so I can complete prep with wet/gloved hands and recover mis-taps immediately.
- **Acceptance Criteria:**
  - **Given** a chef selects station tab **Fryer / Smash Grill** (`STATION_GRILL_FRY`), **When** tickets render, **Then** only tickets containing `STATION_GRILL_FRY` segments appear, and tapping `"BUMP / READY"` updates local JSI SQLite state and clears the card in `< 150ms` while syncing `COOKING_AT_STATION` / segment ready state to `apps/api`.
  - **Given** a chef accidentally bumps a ticket, **When** the chef taps the persistent `"Recall Last"` button or opens the 5-minute Recall drawer within 5 minutes, **Then** the ticket immediately returns to active prep with a `"RECALLED"` badge and audit note.
  - **Given** a `LINE_CHEF` attempts to recall a ticket older than 5 minutes or already `PACKED_AND_SEALED`, **When** tapped, **Then** the system blocks direct recall and prompts for a `MANAGER` or `OWNER` PIN override.

#### `US-KDS-104` — Cross-Brand Smart Batching [Phase 1]
- **Story:** As a Station Chef, I want identical dishes and prep components across different virtual brands and active orders grouped into smart batch cards, so I can fire one consolidated fry or wok batch instead of cooking sequentially.
- **Acceptance Criteria:**
  - **Given** multiple active tickets across orders or virtual brands contain identical normalized `skuKey + modifierSignature` (e.g., `2x Classic Fries` in Order `#104` and `3x Classic Fries` in Order `#107`), **When** Batch Mode is active or the Batch Strip is viewed, **Then** a batch card displays `"5x Classic Fries (Across 2 Orders: #104, #107)"` grouped by station.
  - **Given** the chef taps `"Bump Batch (5x)"` on the batch card, **When** confirmed, **Then** every linked order line item across all contributing orders is marked station-ready atomically and synced individually to each order's `OrderBrandSegment`.
  - **Given** one order in a batch has a special modifier (`"No Salt"` or `"Extra Spicy"`), **When** grouping runs, **Then** customized variants remain separated or clearly split inside the batch card so allergen/custom prep mistakes never occur.

#### `US-KDS-105` — All-Day Prep Counter Sidebar [Phase 1]
- **Story:** As a Line Chef, I want a live collapsible All-Day Prep Counter sidebar showing total active un-bumped quantities per dish and key modifier, so I can see aggregate kitchen demand at a glance during peak rushes.
- **Acceptance Criteria:**
  - **Given** active `QUEUED` and `IN_PREP` tickets exist on the selected station, **When** the All-Day Prep sidebar is open, **Then** it lists exact live totals sorted by highest count (e.g., `Hyderabadi Chicken Dum Biryani: 9`, `Double Smash Cheeseburger: 7`, `Extra Garlic Dip: 12`).
  - **Given** a ticket is bumped, recalled, or newly fired via WebSocket, **When** the state reconciles, **Then** the All-Day Prep Counter updates instantaneously (`<150ms`) without flickering or full-list re-mount.

#### `US-KDS-106` — Hands-Free Kitchen Voice Commands [Phase 3 — Built Under Scope A1]
- **Story:** As a Line Chef with gloved or messy hands, I want to speak natural commands (*"Bump order 104"*, *"Recall last order"*, *"86 Chicken Tikka"*) using push-to-talk or continuous voice listening, so I can operate the KDS without touching the screen.
- **Acceptance Criteria:**
  - **Given** voice listening is active (via Android `SpeechRecognizer` TurboModule) and the chef says `"Bump order 104"`, **When** the transcript is parsed by `voiceParser.ts`, **Then** Order `#104` on the active station bumps immediately with an audible confirmation chime and a 5-second visual `"Voice Bumped #104 — Tap to Undo"` banner.
  - **Given** the chef says `"Recall last order"`, **When** parsed, **Then** the most recently bumped ticket within the 5-minute window is recalled to active prep.
  - **Given** a `LINE_CHEF` says `"86 Chicken Tikka"`, **When** RBAC policy is evaluated, **Then** the app prevents direct live channel shutdown without authorization and either opens the 1-tap `EXPO`/`MANAGER` 86-confirmation request or executes immediately if the active session PIN is `EXPO`/`MANAGER`/`OWNER`.

---

### Epic 2: Expo Consolidation, Geofenced Rider Alert, Photo Proof & QR/OTP Handover

#### `US-KDS-201` — Expo Assembly Checklist & Heated/Ambient Pickup Rack Assignment [Phase 2]
- **Story:** As an Expo Lead (`EXPO`), I want an item-by-item multi-brand assembly checklist and pickup rack slot assignment (`Rack H-2` heated / `Rack B-3` ambient), so every multi-brand bag leaves complete at the right holding temperature.
- **Acceptance Criteria:**
  - **Given** an order reaches `STATION_PACKING` (`Expo`), **When** the Expo card opens, **Then** it shows every brand segment (`Nizam's Dum House`, `Sweet Vault`), highlighting waiting segments in amber (`"Waiting on Grill/Tandoor"`) and ready segments in green with interactive `>= 56dp` checkboxes for each item, side, and cutlery/napkin pack.
  - **Given** all brand segments are ready and checked off, **When** Expo assigns a pickup rack slot (e.g., heated `H-1..H-8` or ambient `B-1..B-8`), **Then** the rack slot becomes occupied by that order `#`, displays on the Rider Pickup Queue board, and prevents double-assigning the same rack slot to another active order.

#### `US-KDS-202` — Geofenced Rider Arrival Trigger [Phase 2]
- **Story:** As a Line Chef or Expo Lead, I want an automatic arrival alert when a delivery rider enters the `<= 500m` / `2–3 min` ETA geofence, so final crisp items (fries, tandoori naan, thick shakes) are fired right on time.
- **Acceptance Criteria:**
  - **Given** an order contains items flagged `holdForRiderArrival = true` (e.g., loaded fries, shakes) or is awaiting rider pickup, **When** `RIDER_LOCATION_UPDATED` reports `etaMinutes <= 3` or `distanceRemainingMeters <= 500`, **Then** the ticket flashes a cyan `"RIDER 2 MIN AWAY — FIRE CRISP ITEMS"` banner and triggers a distinct short chime on `STATION_GRILL_FRY` / `STATION_COLD_DESSERT` / `STATION_PACKING`.
  - **Given** rider arrival updates occur repeatedly while inside the geofence, **When** subsequent location pings arrive, **Then** the alert fires strictly once per order (`riderArrivalAlertedAt` latch) to prevent chime fatigue.

#### `US-KDS-203` — 1-Tap Dispatch Bag Tamper-Seal Photo Proof (Chargeback Shield) [Phase 2]
- **Story:** As an Expo Lead (`EXPO`), I want to snap a tamper-proof bag seal photo in one tap and bind a unique `sealCode` to the order, so customers see verified hygiene proof in `@kitchenroof/customer-app` and missing-item disputes are blocked.
- **Acceptance Criteria:**
  - **Given** all items on an Expo checklist are verified, **When** Expo taps `"Capture Seal Photo"` (`>= 64dp` button), **Then** the native camera opens, captures the sealed bag + tamper tape, compresses the JPEG natively (`<= 300 KB`, max `1080px`, stripped EXIF), auto-populates/scans `sealCode`, uploads to signed media storage, and posts `POST /v1/kds/orders/:id/seal-photo`.
  - **Given** `sealPhotoUrl` is NOT yet attached to an order, **When** Expo attempts to mark the order `PACKED_AND_SEALED`, **Then** both KDS UI and `apps/api` reject the transition (`409 SEAL_PHOTO_REQUIRED`) and highlight the `"Capture Seal Photo"` step.
  - **Given** the seal photo succeeds and order moves to `PACKED_AND_SEALED`, **When** `ORDER_STATUS_UPDATED` emits, **Then** the D2C customer app displays the `"Tamper-Proof Seal Verified"` photo badge identically to Prompt 1.

#### `US-KDS-204` — QR / 4-Digit OTP Rider Handover Verification [Phase 2]
- **Story:** As an Expo Lead (`EXPO`), I want to verify every rider pickup by scanning the rider/bag QR or entering the 4-digit handover OTP before releasing the order from the pickup rack, so wrong-bag swaps never happen.
- **Acceptance Criteria:**
  - **Given** an order is `PACKED_AND_SEALED` on `Rack B-3`, **When** a rider arrives and Expo scans the rider QR code or enters the matching 4-digit OTP, **Then** the order transitions to `RIDER_PICKED_UP`, the assigned pickup rack (`Rack B-3`) automatically frees up, and `RIDER_PICKED_UP` propagates to D2C tracking.
  - **Given** an incorrect OTP or mismatched QR order ID is submitted, **When** verified, **Then** handover blocks with red error feedback (`"OTP / QR Mismatch — Check Bag #"`), keeping the rack occupied.
  - **Given** a contactless/aggregator fallback prevents QR/OTP entry, **When** override is requested, **Then** only `MANAGER` or `OWNER` PIN authorization with a mandatory reason code (`CONTACTLESS_DROP` / `AGGREGATOR_NO_OTP`) can complete the audited handover.

---

### Epic 3: Native Thermal Hardware, ESC/POS Printing & Foreground Alert Service

#### `US-KDS-301` — Raw TCP `9100` LAN ESC/POS 80mm KOT Printing [Phase 1]
- **Story:** As a Station Chef or Manager, I want automatic 80mm thermal KOT tickets printed over kitchen LAN TCP `9100` with real-time paper/offline error probing and zero duplicates across Wi-Fi hiccups, so physical paper backups always match the screen.
- **Acceptance Criteria:**
  - **Given** a printer IP & port `9100` is configured for a station (or Master Routing), **When** an order fires (`ORDER_ACCEPTED` or `KDS_SCHEDULED_FIRED`), **Then** `KitchenHardwareModule.kt` runs a `DLE EOT` status probe, sends formatted ESC/POS bytes (large order `#`, channel badge, brand header, bold item qty, modifiers, allergen box, `GS V` cut), and records `PRINTED` with its unique `printJobKey`.
  - **Given** Wi-Fi drops mid-print or the socket times out, **When** connectivity restores, **Then** the persistent local `print_job_queue` retries cleanly using the exact same `printJobKey`; already-printed jobs are never duplicated.
  - **Given** the printer responds with Paper-Out, Cover-Open, or Offline, **When** detected, **Then** a persistent high-contrast red banner (`"80mm Printer Paper Out / Offline — X KOTs Queued"`) appears with 1-tap `"Retry All"` and `"Reroute to Backup Printer"`.

#### `US-KDS-302` — Android Bluetooth Classic SPP & BLE 58mm Adhesive Brand Stickers [Phase 1]
- **Story:** As an Expo Lead (`EXPO`), I want to print 58mm thermal adhesive brand stickers over Bluetooth Classic SPP or BLE onto each container/bag, so multi-brand orders are clearly labeled for customers and riders.
- **Acceptance Criteria:**
  - **Given** Bluetooth permissions (`BLUETOOTH_CONNECT` and `BLUETOOTH_SCAN` with `neverForLocation` on Android 12+) are granted and a 58mm sticker printer is paired, **When** Expo prints stickers for an order (auto-on-pack or 1-tap `"Print Brand Stickers"`), **Then** one 58mm sticker prints per brand container showing Virtual Brand Name, Order `#`, Container `1 of N`, Item summary, Veg/Non-Veg mark, and Tamper Seal Code / QR.
  - **Given** Bluetooth permissions are denied or the paired sticker printer is powered off, **When** print is attempted, **Then** the app displays a clear non-crashing recovery prompt (`"Enable Bluetooth / Connect Sticker Printer"`) and queues the job locally without blocking Expo packing.

#### `US-KDS-303` — Persistent Foreground Service Chime, Wake-Lock & Android Lock Task Kiosk Mode [Phase 1]
- **Story:** As a Kitchen Pod Manager (`MANAGER`), I want tablets locked into the KDS app with `FLAG_KEEP_SCREEN_ON` and a loud Android Foreground Service alarm chime even if dimmed/backgrounded, so the kitchen never sleeps through an incoming order.
- **Acceptance Criteria:**
  - **Given** a tablet is running in Station or Expo KDS mode, **When** an order fires or an SLA timer crosses Red threshold, **Then** `KitchenAlertService.kt` plays the configured loud chime over `USAGE_ALARM` audio stream alongside a high-priority Notifee banner—audible even if screen brightness was dimmed or another overlay popped up.
  - **Given** Shift Mode is active, **When** `KitchenHardware.setKeepScreenOn(true)` is active, **Then** the Android tablet display never times out or sleeps.
  - **Given** Kiosk Mode (`startLockTask`) is enabled by a `MANAGER`/`OWNER`, **When** a line chef taps Android Home/Back/Recent buttons, **Then** the tablet remains pinned to `apps/kitchen-kds`; exiting Kiosk mode requires entering a valid `MANAGER` or `OWNER` Staff PIN.

---

### Epic 4: BOM Inventory, Cross-Channel Auto-86, Auto-Surge, Wastage & Barcode Receiving

#### `US-KDS-401` — Recipe-Level Raw Ingredient BOM Deduction Across Virtual Brands [Phase 2]
- **Story:** As a Kitchen Pod Manager (`MANAGER`), I want raw ingredient stock automatically deducted via recipe Bill of Materials (BOM) whenever an order fires—even across virtual brands sharing the same ingredient—so inventory counts reflect real kitchen consumption.
- **Acceptance Criteria:**
  - **Given** `raw_ingredients` tracks integer `milliUnits` (e.g., `ing_chicken_breast: 12,000,000 milliGrams = 12 kg`) shared by *Nizam's Dum House* (`Chicken Dum Biryani` -> `220g`) and *Smash & Stack* (`Crispy Chicken Tenders` -> `180g`), **When** an order with 1x Biryani and 2x Tenders is accepted/fired, **Then** server and local ledger deduct exactly `220g + 360g = 580g` (`580,000 milliGrams`) atomically in one transaction.
  - **Given** a scheduled order is cancelled before `fireAt` (before cooking begins), **When** cancelled, **Then** no raw deduction occurs (or reserved stock is cleanly released).

#### `US-KDS-402` — Automatic & Manual Cross-Channel Auto-86 (`<= 2s` Sync) [Phase 2]
- **Story:** As a Manager or Expo Lead, I want out-of-stock ingredients or menu items automatically or manually marked 86'd across `@kitchenroof/customer-app` and all connected aggregators within `<= 2 seconds`, so customers never pay for unavailable dishes.
- **Acceptance Criteria:**
  - **Given** a raw ingredient's `currentStockMilli` drops at or below `auto86ThresholdMilli` (via BOM deduction or Wastage) OR a `MANAGER`/`EXPO` toggles Auto-86 manually, **When** triggered, **Then** all linked `MenuItem`, `ModifierOption`, and `ComboUpgrade` entries across every affected virtual brand update `isAvailable = false`, emit `INVENTORY_86_UPDATED` over WebSocket/SSE (`<= 2s` end-to-end to `@kitchenroof/customer-app`), and dispatch outbound channel-86 webhooks to connected aggregators.
  - **Given** a `LINE_CHEF` taps `"Flag Low/Out"` on their station ticket, **When** submitted, **Then** Expo and Manager screens receive an immediate `"86 Requested: Chicken Tikka (by Vikram)"` banner for 1-tap confirmation instead of directly taking channels offline unverified.

#### `US-KDS-403` — Auto-Surge Capacity Throttling [Phase 2]
- **Story:** As a Kitchen Pod Manager (`MANAGER`), I want the system to automatically extend quoted prep ETAs (`+10m`) and optionally pause slow-cook dishes when active kitchen load breaches configured capacity thresholds, so kitchen quality doesn't collapse during peak rain/dinner spikes.
- **Acceptance Criteria:**
  - **Given** `activeTickets` on a station (or pod-wide) reaches `>= surgeThreshold` (e.g., `10` active tickets), **When** the auto-surge rule evaluates, **Then** station load switches to `HIGH_DEMAND`, adds `+10m` extra prep buffer, optionally pauses items flagged `pauseDuringSurge = true` (e.g., 25-minute specialty slow-cook dishes) via `INVENTORY_86_UPDATED`, emits `KITCHEN_ETA_UPDATED` (`<= 2s` to D2C storefront + aggregator ETA sync), and displays an active `"AUTO-SURGE +10m ACTIVE"` header pill on KDS.
  - **Given** active ticket depth drops below the hysteresis recovery threshold (`<= threshold - 3`) for 5 minutes, **When** evaluated, **Then** auto-surge automatically normalizes ETA and un-pauses surge-paused slow items unless a `MANAGER`/`OWNER` pinned a manual surge hold.

#### `US-KDS-404` — 1-Tap Wastage Logging & Reason Codes [Phase 2]
- **Story:** As a Kitchen Pod Manager (`MANAGER`), I want to log spoiled, dropped, burnt, or expired raw ingredients or prepped portions in 1 tap with a reason code, so Food Cost % and stock levels remain accurate.
- **Acceptance Criteria:**
  - **Given** a `MANAGER` or `OWNER` opens the Wastage tab (or quick-action on Inventory), **When** they select an ingredient/dish, quantity, and reason code (`BURNT`, `SPILLED`, `EXPIRED`, `PREP_ERROR`, `CUSTOMER_RETURN`), **Then** an immutable `wastage_logs` entry and negative `inventory_ledger_entries` entry record the `₹` cost impact in integer paise and check Auto-86 thresholds immediately.
  - **Given** a `LINE_CHEF` or `EXPO` views the Wastage screen, **When** attempting to commit a stock adjustment, **Then** the action requires `MANAGER`/`OWNER` PIN verification.

#### `US-KDS-405` — Camera Barcode / QR Raw Stock Receiving [Phase 2]
- **Story:** As a Kitchen Pod Manager (`MANAGER`), I want to scan supplier item barcodes (EAN-13 / Code-128 / QR) using the tablet or phone camera to receive raw stock and automatically un-86 recovered menu items, so restocking takes seconds at the back door.
- **Acceptance Criteria:**
  - **Given** the Manager scans a supplier carton barcode mapped to `ing_paneer_fresh`, **When** quantity (`5,000g`) and supplier batch/invoice ref are confirmed, **Then** `raw_ingredients` stock increases atomically, unit cost updates weighted-average cost in integer paise, and any Auto-86'd menu items previously blocked solely by `ing_paneer_fresh` automatically restore `isAvailable = true` across D2C & aggregators (unless manually pinned 86'd).
  - **Given** an unrecognized barcode is scanned, **When** decoded, **Then** the UI allows mapping that barcode to an existing `RawIngredient` in 2 taps without losing the scan value.

---

### Epic 5: Aggregator Ingestion, Manual POS, Manager Ops KPIs & Staff PIN RBAC

#### `US-KDS-501` — Signed Aggregator Webhook Normalization [Phase 2]
- **Story:** As a Cloud Kitchen Operator, I want incoming webhook payloads from Zomato, Swiggy, Uber Eats, DoorDash, ONDC, and UrbanPiper verified, deduplicated, and normalized into canonical KDS tickets, so third-party orders flow through the exact same station and inventory engine as D2C orders.
- **Acceptance Criteria:**
  - **Given** an aggregator posts a signed webhook to `/v1/kds/webhooks/:channel`, **When** HMAC/signature validation succeeds, **Then** external SKU IDs map to internal `menuItemId`/`brandId`/`prepStation`, `Order` + `KdsStationTicketDTO` persist atomically with `sourceChannel` and `externalOrderId`, BOM deducts, KOT prints, and `KDS_NEW_TICKET` broadcasts over WebSocket.
  - **Given** an aggregator replays the exact same `externalOrderId` webhook twice, **When** received, **Then** unique `(source_channel, external_order_id)` idempotency returns `200 OK` without duplicating KDS tickets, BOM deductions, or KOT prints.
  - **Given** a webhook carries an invalid HMAC signature, **When** received, **Then** it rejects immediately with `401 UNAUTHORIZED` and writes a security warning log.

#### `US-KDS-502` — Manual WhatsApp & Phone POS Order Entry [Phase 2]
- **Story:** As a Manager or Cashier, I want a fast tablet/phone POS intake form for WhatsApp and Phone orders across all 4 virtual brands, so direct neighborhood orders hit station KDS screens and BOM inventory cleanly.
- **Acceptance Criteria:**
  - **Given** an operator selects `WHATSAPP_POS` or `PHONE_POS` intake, picks items across any virtual brand, enters customer name, phone (or walk-in mask), delivery/pickup type, and payment status (`UPI_COLLECTED`, `CASH_AT_COUNTER`, `PAY_ON_DELIVERY`), **When** submitted, **Then** GST/totals compute server-side in integer paise, the ticket lands on stations within `<1s`, prints KOT, and tracks through the exact same Expo/seal/handover lifecycle.
  - **Given** an item selected in POS was just Auto-86'd, **When** checkout submits, **Then** the server rejects with `409 ITEM_UNAVAILABLE` and highlights the 86'd item cleanly.

#### `US-KDS-503` — Manager/Owner Phone Live KPIs, Virtual Brand P&L & Emergency Kitchen Pause [Phase 2]
- **Story:** As a Manager (`MANAGER`) or Owner (`OWNER`), I want a portrait phone dashboard showing live bottlenecks, KOT-to-Start, Cook Time, Ready-to-Pickup Wait, Food Cost %, Order Accuracy, Virtual Brand P&L, and a 1-tap `"Emergency Pause 20 mins"`, so I can protect margins and intervene from anywhere.
- **Acceptance Criteria:**
  - **Given** the app opens on an iOS or Android phone (`<600dp` width) authenticated as `MANAGER` or `OWNER`, **When** the Live KPIs screen loads, **Then** it displays real-time cards for **KOT-to-Start (avg/p95)**, **Cook Time by Station**, **Ready-to-Pickup Rider Wait**, **Food Cost %**, **Order Accuracy %**, and **Live Station Queue Bottlenecks**.
  - **Given** the user role is `OWNER`, **When** viewing the Brands tab, **Then** **Virtual Brand P&L** renders gross revenue, discounts, aggregator commissions, BOM COGS, wastage, and net contribution margin per brand in `₹`; if role is `MANAGER`, full payout/net-margin columns remain redacted per RBAC.
  - **Given** an equipment breakdown occurs and `MANAGER`/`OWNER` taps `"Emergency Pause Kitchen (20 mins)"` (with confirmation), **When** submitted, **Then** `kitchen_pause_windows` blocks new ASAP/slot checkouts in `@kitchenroof/customer-app`, emits `KITCHEN_PAUSE_UPDATED`, notifies aggregator pause hooks, and counts down `"PAUSED — RESUMES IN 19:58"` with a `"Resume Early"` action.

#### `US-KDS-504` — Staff PIN Switching, Terminal Enrollment & Immutable Audit Logs [Phase 1/2]
- **Story:** As a Kitchen Owner (`OWNER`), I want every sensitive KDS action tied to an individual Staff PIN on an enrolled terminal and logged immutably, so accountability is airtight across rotating shifts.
- **Acceptance Criteria:**
  - **Given** an operator taps the top-bar Staff Badge (`Vikram • LINE_CHEF`) and enters another staff member's 4–6 digit PIN, **When** verified (online or via cached offline salted hash), **Then** the active UI permissions update immediately without disconnecting WebSocket or losing in-flight tickets.
  - **Given** restricted actions execute (Manual 86, Wastage, BOM Adjust, Recall `>5m`, Handover Override, Emergency Pause, Kiosk Exit), **When** committed, **Then** an append-only `kds_audit_logs` record persists `(staffId, staffRole, deviceId, actionType, targetId, reason, occurredAt)` and is filterable in the `MANAGER`/`OWNER` Audit Log view.

---

### Epic 6: Offline-First Resilience & AI Demand Forecasting

#### `US-KDS-601` — Offline JSI SQLite Operation & WebSocket Gap Reconciliation [Phase 1]
- **Story:** As a Kitchen Team, I want bumps, recalls, Auto-86 flags, and thermal print queuing to keep working seamlessly during Wi-Fi dropouts and automatically reconcile in strict order upon reconnect, so service never halts.
- **Acceptance Criteria:**
  - **Given** the kitchen Wi-Fi router drops during lunch rush, **When** offline is detected, **Then** a subtle amber `"OFFLINE MODE — Local Queue Active (3 pending)"` pill displays, chefs continue bumping/recalling/printing locally over LAN/BT in `<150ms`, and mutations enqueue in JSI SQLite with UUID `mutationId` and monotonic timestamp.
  - **Given** Wi-Fi reconnects, **When** the app regains connectivity, **Then** it replays queued mutations sequentially (idempotent via `mutationId`), connects WebSocket sending `lastSequence`, fetches catch-up `GET /v1/kds/tickets` to close any missed sequence gaps, and clears the offline banner without duplicate KOT prints.

#### `US-KDS-602` — AI Prep Volume & Prep-Ahead Demand Forecasting Dashboard [Phase 3 — Built Under Scope A1]
- **Story:** As a Kitchen Manager or Owner, I want an AI Prep Volume & Prep-Ahead Demand Forecasting dashboard predicting hourly dish and raw ingredient demand by brand and day-part, so the prep team preps the exact right volume before rush starts.
- **Acceptance Criteria:**
  - **Given** the Manager/Owner opens the `"AI Prep Forecast"` screen, **When** historical order volume + day-of-week + weather/slot signals load (via `/v1/kds/forecasts` with deterministic local fallback), **Then** the dashboard displays predicted order counts per time block (`12–2 PM`, `7–10 PM`), recommended mise-en-place prep quantities per SKU & raw ingredient (e.g., `"Marinate 14.5 kg Chicken Tikka — +18% vs avg Friday"`), confidence band (`High/Med`), and a `"Generate Prep Checklist"` action.
  - **Given** external ML model endpoint credentials are not yet provisioned in dev/MVP, **When** forecast queries execute, **Then** a clean `ForecastProvider` adapter runs an explainable seasonal weighted-moving-average + scheduled-slot pipeline cleanly marked `"Heuristic Model (ML Ready)"` so swapping in an external Python/ML endpoint requires zero UI changes.

---

## 5. Data Entities & Deterministic Business Rules

### 5.1 New & Extended Domain Entities (`packages/shared-contracts` + `apps/api/002_kds_ops.sql`)
Building strictly additively onto Prompt 1's `001_init.sql` (`kitchen_pods`, `virtual_brands`, `menu_items`, `orders`, `order_brand_groups`, `order_items`, `outbox_events`, `kitchen_station_loads`):

| Entity Group | Entities / Tables | Key Attributes & Constraints |
| :--- | :--- | :--- |
| **Multi-Channel & POS** | `OrderChannel` enum (`D2C`, `ZOMATO`, `SWIGGY`, `UBER_EATS`, `DOORDASH`, `ONDC`, `URBANPIPER`, `WHATSAPP_POS`, `PHONE_POS`), `AggregatorWebhookEvent` | `orders` extended with nullable/defaulted `source_channel` (`'D2C'`), `external_order_id`, `aggregator_commission_paise`, `pickup_rack_code`. Unique index `(source_channel, external_order_id)` prevents duplicate ingestion. |
| **Staff PIN & Terminals** | `KdsTerminalDevice`, `KdsStaffMember`, `KdsAuditLog` | `kds_staff_members` stores `pin_hash` (`scrypt`), `role` (`LINE_CHEF` / `EXPO` / `MANAGER` / `OWNER`), `assigned_station`, `failed_attempts`, `locked_until`. `kds_audit_logs` is append-only. |
| **BOM & Inventory** | `RawIngredient`, `RecipeBomLine`, `InventoryLedgerEntry`, `WastageLog`, `SupplierStockReceipt` | `current_stock_milli` & `auto86_threshold_milli` strictly integer `milliUnits` (`BIGINT`). `unit_cost_paise_per_unit` in integer paise. `SupplierStockReceipt` maps `barcode_ean` -> `raw_ingredient_id`. |
| **Expo Rack & Dispatch** | `PickupRackSlot` | `slot_code` (`H-1`..`H-8` heated, `B-1`..`B-8` ambient), `zone_type` (`HEATED` / `AMBIENT`), `occupied_order_id`, `assigned_at`. |
| **Thermal Print Spooler** | `KitchenPrinterConfig`, `PrintJob` | `print_job_key` unique constraint (`orderId:station:printType:revision`), `transport` (`LAN_TCP_9100` / `BT_SPP` / `BT_BLE`), `paper_width_mm` (`80` / `58`), `status` (`QUEUED` / `PRINTING` / `PRINTED` / `FAILED`). |
| **Capacity, Pause & AI** | `AutoSurgePolicy`, `KitchenPauseWindow`, `AiPrepForecast` | `surge_threshold_tickets`, `extra_eta_minutes` (default `10`), `pause_until`, `pause_reason`, `forecast_items` + confidence bands. |

### 5.2 Deterministic Business Rules
1. **Hold-and-Fire Calculation:**
   `fireAt = promisedDeliveryAt - (maxSegmentPrepMinutes + dynamicQueueBufferMinutes + riderTravelBufferMinutes)`  
   - Default `riderTravelBufferMinutes`: `15` min (or live zone estimate).
   - Scheduled orders stay in `SCHEDULED_HELD` until `now >= fireAt` (or explicit `MANAGER` early fire).
2. **Integer BOM & Cost Arithmetic (Zero Floats):**
   - `deductMilli = recipeLine.quantityMilli * orderLine.quantity`
   - `wastageCostPaise = Math.round((wastageQtyMilli * rawIngredient.avgCostPaisePerUnit) / 1000)`
   - Auto-86 triggers atomically inside the same DB transaction whenever `newStockMilli <= auto86ThresholdMilli`.
3. **Zero-Duplicate Print Idempotency:**
   - Automatic initial KOT print uses `printJobKey = "${orderId}:${prepStation}:KOT:1"`.
   - Operator-initiated reprints explicitly increment `revision` (`KOT:2`, `KOT:3`) and record `actorStaffId` in `kds_audit_logs`.
   - Any retry after Wi-Fi disconnect or printer paper reload reuses the exact same `printJobKey`, ensuring the KOT never prints twice for a single logical job.
4. **Auto-Surge & Emergency Pause Interaction:**
   - `Emergency Pause` supersedes Auto-Surge (`isKitchenPaused = true`), immediately blocking new ASAP orders and new scheduled slots starting within the pause window while allowing already-accepted active orders to finish cooking and dispatch normally.
5. **Cross-App Zero Regression:**
   - All new fields on `Order`, `KdsStationTicketDTO`, and `RealtimeEventEnvelope` (`sourceChannel`, `pickupRackCode`, `KITCHEN_PAUSE_UPDATED`, etc.) are strictly **optional or defaulted** in Zod schemas (`packages/shared-contracts`) so Prompt 1's `@kitchenroof/customer-app` and existing API tests pass 100% unmodified.

---

## 6. Ergonomics, Hardware & Non-Functional Requirements (NFRs)

| Category | Requirement & Measurable Target | Verification Strategy |
| :--- | :--- | :--- |
| **Wet/Gloved Touch Ergonomics** | Minimum **`>= 56dp x 56dp`** interactive controls across all KDS screens; primary `"BUMP / DONE"`, `"FIRE"`, and `"CAPTURE SEAL PHOTO"` actions **`>= 64dp`** height (`>= 12dp` spacing between adjacent destructive/action targets). | Design token constants (`KDS_TOUCH_TARGET_MIN = 56`, `KDS_PRIMARY_ACTION_HEIGHT = 64`) enforced & verified via Jest component layout assertions. |
| **Industrial Dark Mode & Contrast** | Default **Industrial Dark Mode** (`#0B0F14` obsidian canvas, `#141B23` card surface, `#1C2530` elevated sheet) with **`>= 7:1` AAA contrast** for order `#`, item names, quantities, and modifier alerts; distinct icon + border-pattern cues alongside SLA colors (`Green` `#10B981`, `Amber` `#F59E0B`, `Red` `#EF4444`) for color-vision safety under bright kitchen hoods. | Automated contrast token table verification + UI visual audit. |
| **Frame Rate Under Heavy Load** | Sustained **`60 fps` (`< 16.67ms` frame budget)** while rendering **`50+` active tickets with live 1-second SLA countdown/count-up timers** using `@shopify/flash-list` and single-clock Reanimated 4 worklets. | Code-path inspection (zero per-card JS `setInterval`) + RN perf profiling on mid-range Android tablet. |
| **Optimistic Local Latency** | **`< 150 ms`** tap-to-UI-confirmation latency for local JSI SQLite ticket Bump, Recall, Expo Checklist check, and Rack assignment, independent of cloud network round-trip latency. | Unit & integration latency assertions against local SQLite queue driver. |
| **Realtime Cross-Channel Sync** | **`<= 2.0 seconds`** end-to-end propagation for `INVENTORY_86_UPDATED`, `KITCHEN_ETA_UPDATED`, `KDS_NEW_TICKET`, `KITCHEN_PAUSE_UPDATED`, and `ORDER_STATUS_UPDATED` between `apps/kitchen-kds`, `apps/api`, and `apps/customer-app`. | API + WebSocket integration tests measuring event delivery roundtrip. |
| **Print Reliability & Zero Duplicates** | **Zero duplicate KOT prints** across mid-print Wi-Fi drops, TCP timeouts, or app restarts via `printJobKey` uniqueness in local SQLite & server `print_jobs`. | Idempotency unit/integration tests simulating socket disconnect + retry replay. |
| **Thermal Printer Error Recovery** | Pre/post `DLE EOT` status probe detects Offline, Paper-Out, and Cover-Open within `2.5s`; displays persistent high-contrast alert banner with queued count, **1-tap Retry All**, and **1-tap Reroute to Backup Printer** without stalling other stations. | Kotlin TurboModule unit/mock socket error injection tests + UI alert banner tests. |
| **Security & PII Protection** | Salted `scrypt` Staff PIN hashing, `5-attempt / 5-min` PIN lockout, timing-safe HMAC verification on all aggregator webhooks, `HTTPS`-only media URLs, Android Keystore/MMKV encrypted terminal credentials, and strict customer PII masking on line-station displays. | Security audit checklist (`12-kds-security-audit.md`) with `0` Critical/High vulnerabilities. |
| **Cold Start & Crash-Free Uptime** | `< 2.5s` cold start on Snapdragon-class Android 12+ tablets; sticky Foreground Service + WakeLock sustains uninterrupted 16-hour shift operation without OS Doze suspension. | Android manifest/service audit + Jest startup & state-hydration checks. |

---

## 7. Working Assumptions, Open Questions & Business Risks

### 7.1 Working Assumptions (Enabling Autonomous Phase 2–6 Execution)
1. **Hardware Sandbox / Simulator Mode in Dev & CI:** When no physical ESC/POS thermal printer or Bluetooth device is connected in CI or local emulator, `KitchenHardwareModule.kt` and the TS `KitchenHardware` adapter support a deterministic **Hardware Simulator mode** (emitting formatted ESC/POS command buffers, status probes, and mock barcode/seal test frames) strictly disabled or clearly badged when real TCP/BT hardware endpoints are configured.
2. **Default Operational Thresholds:** Default station Auto-Surge threshold is `10` active tickets (`+10m` extra ETA buffer), default Emergency Kitchen Pause duration is `20 minutes`, and default Undo/Recall self-service window for `LINE_CHEF`/`EXPO` is `5 minutes`.
3. **Seed Data Alignment:** `002_kds_ops.sql` seeds realistic BOM recipes, raw ingredients (`ing_basmati_rice`, `ing_chicken_dum`, `ing_smash_patty`, `ing_brioche_bun`, `ing_fries`, `ing_paneer`, `ing_chocolate_ganache`, etc.), EAN-13 barcodes, heated/ambient pickup racks (`H-1..H-4`, `B-1..B-4`), LAN/BT printer profiles, sample Staff PINs (dev-only documented test PINs), and multi-channel sample tickets across `kitchen_blr_01`.
4. **Java/Gradle Environment Note:** Per Charter `07-kds-charter.md`, native Android APK Gradle compilation (`./gradlew assembleDebug` / `assembleRelease`) runs in CI Docker (`eclipse-temurin:17-jdk` + Android SDK 35) while local macOS verification validates TypeScript, Metro RN bundle export (`npx react-native bundle`), Jest unit/integration suites across all workspaces, and Kotlin/Gradle/Manifest static checks.

### 7.2 Open Questions Requiring Client Confirmation Before Physical Pod Go-Live
1. **Thermal Printer Hardware Models & LAN Static IPs:** Confirm exact station printer models (e.g., Epson TM-T82X / TVS RP-3200 Star / Rongta RP326 for 80mm LAN `9100`, and TSC Alpha-2R / Epson TM-P20II for 58mm Bluetooth adhesive stickers) and static DHCP IP reservations in the kitchen router.
2. **MDM / Device Owner Provisioning for Lock Task:** Confirm whether production tablets will be enrolled via Android Enterprise / ADB `dpm set-device-owner` (enabling zero-prompt full Kiosk `startLockTask()`) vs. standard Android screen pinning.
3. **Aggregator Production Middleware Credentials:** Confirm whether live Zomato/Swiggy/ONDC feeds route through an UrbanPiper/Petpooja hub key or direct partner HMAC secrets, plus exact aggregator menu SKU mapping IDs.
4. **Pickup Rack Topology & Sticker Density:** Confirm physical heated vs. ambient rack count (defaulted to `4` Heated + `4` Ambient slots) and whether 58mm stickers print 1 per brand bag or 1 per individual dish container.

### 7.3 Key Operational & Technical Risks

| Risk | Severity | Impact | Mitigation Built into PRD & Architecture |
| :--- | :---: | :--- | :--- |
| **Duplicate KOT Printing During Flaky Kitchen Wi-Fi** | **High** | Chefs cook the same order twice, wasting food & delaying subsequent orders. | Persistent local SQLite `print_job_queue` keyed by unique `printJobKey` (`orderId:station:type:revision`); TCP retry uses exact same key and checks `PRINTED` state locally + server-side. |
| **Android 12+ Doze / Background Restrictions Killing Audio Alerts** | **High** | Dimmed or temporarily obscured tablets miss incoming order chimes during quiet prep windows. | Dedicated `KitchenAlertService.kt` Foreground Service (`MEDIA_PLAYBACK` + `USAGE_ALARM`) combined with `FLAG_KEEP_SCREEN_ON` and Notifee high-priority alerts. |
| **BOM Stock Drift from Unlogged Kitchen Portioning** | **Med** | Virtual brands show false stock or premature Auto-86 due to slight over-portioning. | Quick 1-tap `Wastage / Stock Count Adjust` workflow + Camera EAN-13 Stock Receiving auto-reconciles integer `milliUnits` and auto-restores 86'd items on restock. |
| **Noisy Kitchen Exhaust Degrading Continuous Voice Accuracy** | **Med** | Accidental background chatter triggers unintended ticket bumps. | Strict deterministic command grammar (`voiceParser.ts` requiring explicit order `#` or `"last order"` keyword), mandatory Push-to-Talk (`>= 64dp`) default alongside optional Continuous mode, and 5-second visual `"Tap to Undo"` toast on every voice action. |
| **Accidental Breaking Changes to Prompt 1 D2C App** | **High** | `@kitchenroof/customer-app` checkout or live tracking breaks when KDS contracts expand. | Zero changes to existing `PrepStation` enums (`STATION_DUM_TANDOOR`, etc.), purely additive optional/defaulted contract fields, and full 4-workspace automated test gate (`contracts`, `api`, `customer-app`, `kitchen-kds`). |
