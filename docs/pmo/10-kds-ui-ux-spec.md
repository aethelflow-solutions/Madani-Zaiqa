# UI/UX Design & Industrial Ergonomics Specification — Kitchen KDS & Ops App (`UI-03-KDS`)

**Document ID:** `UI-03-KDS`  
**Version:** `1.0`  
**Scope:** Prompt 2 Phase 2 UX Deliverable — `apps/kitchen-kds` (Bare React Native `0.88.2`, React `19.3.0`, New Architecture Fabric + TurboModules + JSI)  
**Primary Hardware Target:** **10–14" Android Kitchen Tablets** (Landscape Station KDS & Expo Dispatch Mode)  
**Secondary Hardware Target:** **Android & iOS Manager/Owner Phones** (Portrait Responsive Ops Control Mode)  
**Source References:** `docs/pmo/03-ui-ux-design-spec.md`, `docs/pmo/07-kds-charter.md`, `docs/pmo/08-kds-prd-and-hardware-assessment.md`, `packages/shared-contracts/src/`  
**Accessibility & Precision Standard:** **WCAG 2.1 AAA (`>= 7:1` contrast focus)** on primary dark/sun-glare ticket surfaces, WCAG 2.1 AA floor minimum across all secondary controls, India (`en-IN`) INR integer paise (`MoneyPaise`) formatted as `₹`, raw inventory in integer `milliUnits`.

---

## 1. Information Architecture, Navigation & Multi-Form-Factor Adaptation

### 1.1 Adaptive Form-Factor Architecture & Breakpoints

`apps/kitchen-kds` runs one shared codebase across two distinct physical operating environments—**greasy/noisy hot-line kitchen stations (`>= 768dp` Android landscape tablets)** and **remote manager/owner pockets (`< 600dp` Android/iOS portrait phones)**—detected dynamically via `useWindowDimensions()` + `Platform.OS` + explicit operator **Device Mode Switcher** override (for testing or tablet portrait docking).

| Form Factor Class | Viewport Rule (`dp`/`pt`) | Platform Target | Navigation & Layout Topology | Hardware Capability Adaptation |
| :--- | :--- | :--- | :--- | :--- |
| **`tablet-wide`** *(Primary Line & Expo)* | `width >= 1024` & landscape | 12–14" Android Kitchen Tablet | Persistent `64dp` Top Header + `56dp` Station Filter Tabs + **4-Column Ticket FlashList Grid** + **Pinned `296dp` All-Day Prep Sidebar** + `72dp` Bottom Voice/Recall HUD | Direct TCP `9100` LAN ESC/POS, BT SPP/BLE `58mm` sticker print, `KitchenAlertService.kt` Foreground `USAGE_ALARM`, `FLAG_KEEP_SCREEN_ON`, `startLockTask()` Kiosk, `SpeechRecognizer` Voice |
| **`tablet-standard`** *(Compact Station)* | `768 <= width < 1024` & landscape | 10" Android Kitchen Tablet | Persistent `64dp` Top Header + `56dp` Station Filter Tabs + **3-Column Ticket FlashList Grid** + **Collapsible `280dp` All-Day Prep Sidebar** *(drawer/toggle)* + `72dp` Bottom Voice/Recall HUD | Identical Android Kotlin hardware suite (`KitchenHardwareModule.kt`) |
| **`tablet-portrait`** *(Dock / Receiving)* | `600 <= width < 768` (or portrait `>= 600`) | Foldable / Unmounted Tablet | `60dp` Top Header + Station Dropdown + **2-Column Ticket Grid** + Bottom Sheet All-Day Prep + Bottom Tab Strip | Camera Barcode Stock Receiving (`VisionCamera` + ML Kit) optimized for portrait walk-around |
| **`phone-ops`** *(Manager / Owner Mode)* | `width < 600` (portrait primary) | Android & iOS Manager / Owner Phones | Compact `56dp` Top Pod Header + **Single-Column Portrait Feed** + **4-Tab Bottom Navigation** (`Live KPIs`, `KDS Pulse`, `BOM / 86`, `Controls & Audit`) | **iOS Graceful Degradation:** Direct TCP/BT print, Kiosk Lock, WakeLock & Android Foreground Service disabled cleanly; printing dispatches remotely via `POST /v1/kds/print-jobs` to enrolled pod Master Tablet |

---

### 1.2 End-to-End Navigation & Operational Flow Graph

```mermaid
flowchart TD
    Boot["Cold Start (<2.5s)\nHydrate JSI SQLite + MMKV Terminal Token"] --> AuthCheck{"Enrolled KDS\nTerminal Token?"}
    AuthCheck -- "No" --> Enroll["Terminal Enrollment Screen\n(Kitchen Pod ID + Terminal Secret + Printer Pair)"]
    AuthCheck -- "Yes" --> PinGate["Initial Staff PIN Keypad Overlay\n(4-6 Digit PIN • Live SLA Background Active)"]
    Enroll --> PinGate

    PinGate --> FormCheck{"Viewport & Mode Check\n(width >= 768dp vs < 600dp)"}

    FormCheck -- "Tablet Landscape (>=768dp)" --> TabletRoot["Tablet KDS Workspace\n(Top Operational Bar + Station Tabs + Voice HUD)"]
    FormCheck -- "Phone Portrait (<600dp)" --> PhoneRoot["Manager/Owner Phone Mode\n(4 Bottom Tabs: Live KPIs | KDS Pulse | BOM/86 | Controls)"]

    subgraph TabletKDS["10-14in Android Kitchen Tablet Mode"]
        TabletRoot --> StationGrid["Master KDS Ticket Board\n(ALL | STATION_DUM_TANDOOR | STATION_GRILL_FRY |\nSTATION_WOK | STATION_COLD_DESSERT | Held)"]
        StationGrid --- AllDayRail["Collapsible All-Day Prep Counter Sidebar\n(Sorted Highest Active Qty Across Brands)"]
        StationGrid -- "Tap Batch Card" --> BatchAction["Cross-Brand Smart Batch Bump\n(Atomic Segment Update)"]
        StationGrid -- "Select Expo Tab\n(STATION_PACKING)" --> ExpoBoard["Expo Consolidation Grid"]
        ExpoBoard -- "Tap Order Card" --> ExpoModal["Expo Assembly, Seal & Handover Modal\n(Brand Checklist + Rack H-1..B-4 + 58mm Print +\n1-Tap Seal Photo + QR/4-Digit OTP Keypad)"]
        StationGrid -- "Tap + Ops Drawer" --> OpsSheet["Tablet Ops Suite\n(BOM & Barcode Receiving | Wastage |\nWhatsApp/Phone POS | Printers | AI Forecast | Audit)"]
        TabletRoot -- "Tap Voice PTT / Speak" --> VoiceHUD["Hands-Free Voice Command Bar\n(Bump # | Recall Last | 86 Item + 5s Undo)"]
    end

    subgraph PhoneOps["Android & iOS Manager/Owner Phone Mode"]
        PhoneRoot --> TabKpis["Tab 1: Live KPIs\n(KOT-to-Start, Cook Time, Pickup Wait,\nFood Cost %, Brand P&L, AI Forecast, 20m Pause)"]
        PhoneRoot --> TabPulse["Tab 2: KDS Pulse\n(Station Bottlenecks, Ticket Inspector,\nWhatsApp/Phone POS Sheet, Remote Print)"]
        PhoneRoot --> TabBom["Tab 3: BOM / 86\n(MilliUnit Stock Bars, Cross-Channel Auto-86,\n1-Tap Wastage, Camera Barcode Receiving)"]
        PhoneRoot --> TabControls["Tab 4: Controls & Audit\n(Auto-Surge Policy, Printer Spooler Health,\nStaff PIN RBAC, Immutable kds_audit_logs)"]
    end

    TabletRoot -- "Tap Staff Pill\n(Non-Blocking)" --> PinSwitch["Staff PIN Switch / Lock Overlay\n(LINE_CHEF | EXPO | MANAGER | OWNER)"]
    PhoneRoot -- "Tap Staff Pill" --> PinSwitch
    TabletRoot -- "Printer Error Probe" --> PrinterSheet["Printer Recovery Sheet\n(Paper-Out / Offline -> Retry All / Reroute)"]
    TabletRoot -- "Tap Recall / 5s Toast" --> RecallDrawer["Recall Drawer (<=5m Self-Service\nor >5m Manager PIN Override)"]
```

---

### 1.3 Complete Screen, Modal & Route Inventory

| Screen / Modal ID | Navigation Route / Component | Form Factor | Minimum RBAC Role | Primary Entry Points | Offline Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `KDS-00` | `TerminalEnrollScreen` | Tablet / Phone | `MANAGER` / `OWNER` | First boot or wiped MMKV storage | Online required once to bind terminal JWT |
| `KDS-01` | `StaffPinLockOverlay` | Tablet / Phone | Any (Switches active session) | Top bar Staff pill, restricted action gate, Kiosk exit | **100% Offline** via encrypted local salted verifier |
| `KDS-02` | `MasterKdsBoardScreen` | Tablet Landscape (`ALL`, `STATION_*`) | `LINE_CHEF`+ | Default tablet landing screen | **100% Offline** (JSI SQLite read/bump + queued sync) |
| `KDS-03` | `ExpoDispatchModal` | Tablet (`STATION_PACKING`) | `EXPO`+ (`LINE_CHEF` read-only) | Expo tab card tap or `"Pack & Seal"` CTA | Checklist, rack assign, photo capture & print queue offline; S3 upload retries on reconnect |
| `KDS-04` | `RiderHandoverOtpModal` | Tablet (`STATION_PACKING`) | `EXPO`+ (`MANAGER`+ for override) | Expo `"Verify Handover"` CTA or QR scan | Queues handover verification locally if offline with warning indicator |
| `KDS-05` | `RecallHistoryDrawer` | Tablet | `LINE_CHEF` (`<=5m`), `MANAGER`+ (`>5m`) | Bottom `"Recall Last"` button | **100% Offline** from local JSI SQLite ticket cache |
| `KDS-06` | `PrinterRecoverySheet` | Tablet / Phone | `LINE_CHEF` (Retry), `MANAGER`+ (Reroute) | Top bar Printer Health red pill / DLE EOT failure | Direct LAN/BT retry **100% Offline** |
| `KDS-07` | `BomInventoryAndWastageScreen` | Tablet Ops / Phone `BOM / 86` tab | `LINE_CHEF` (View/Flag 86), `MANAGER`+ (Adjust/Receive/Wastage) | Tablet Ops Drawer / Phone Tab 3 | Cached snapshot readable; mutations queued with conflict check |
| `KDS-08` | `BarcodeStockReceivingModal` | Tablet / Phone | `MANAGER` / `OWNER` | `"Scan Supplier Barcode"` CTA in BOM screen | Barcode scan cached locally; commits on reconnect |
| `KDS-09` | `ManualPosOrderSheet` | Tablet Ops / Phone `KDS Pulse` | `EXPO` / `MANAGER` / `OWNER` | `"+ New POS Order (WA/Phone)"` CTA | Requires API authority for GST/totals & Auto-86 guard (`409`) |
| `KDS-10` | `ManagerLiveKpisScreen` | Phone `Live KPIs` / Tablet Ops | `MANAGER` (Redacted P&L), `OWNER` (Full P&L) | Phone Tab 1 / Tablet Ops | Shows last synced KPIs + `"Cached Snapshot"` timestamp badge |
| `KDS-11` | `AiPrepForecastPanel` | Phone `Live KPIs` / Tablet Ops | `MANAGER` / `OWNER` | KPI screen card / Tablet Ops `"AI Forecast"` | Local heuristic `ForecastProvider` fallback works offline |
| `KDS-12` | `ControlsAndAuditScreen` | Phone `Controls & Audit` / Tablet Ops | `MANAGER` (Pod), `OWNER` (Full Export) | Phone Tab 4 / Tablet Ops | Displays local cached audit logs + sync status |

---

### 1.4 10–14" Android Kitchen Tablet Mode (Landscape Primary Chrome)

All four spatial zones remain anchored without scroll-clipping so chefs never lose situational awareness during peak rushes:

1. **Persistent Top Operational Header (`height: 64dp`, full width):**
   - **Left Cluster:** Pod & Kitchen Status badge (`kitchen_blr_01 • OPEN` / `AUTO-SURGE +10m` / `PAUSED 19:58`), **Offline SQLite Sync Queue badge** (`ONLINE • 0ms` green dot OR `OFFLINE • 3 QUEUED` amber pill), **Auto-Surge / Pause indicator**.
   - **Right Cluster:** **Printer Health pill** (`80mm LAN OK | 58mm BT OK` or flashing red `PAPER OUT • 2 QUEUED`), **Light Sun-Glare High-Contrast Toggle** (`☾ DARK` / `☀ GLARE`), **Kiosk Pin indicator**, **Device Mode Switcher** (`Tablet` / `Phone Preview`), and **Staff Role & PIN pill** (`Vikram • LINE_CHEF ▾` — `56dp` tap target).
2. **Station Filter Tabs Strip (`height: 56dp`, `8dp` horizontal gaps):**
   - Scroll-safe pill tabs pinned directly under the Top Header:
     - `ALL` *(Total active count badge)*
     - `Grill/Tandoor` (`STATION_DUM_TANDOOR`)
     - `Fryer` (`STATION_GRILL_FRY`)
     - `Curry/Wok` (`STATION_WOK`)
     - `Cold/Dessert` (`STATION_COLD_DESSERT`)
     - `Expo` (`STATION_PACKING`)
     - `Held Sched` *(Scheduled Hold-and-Fire queue)*
     - Right-anchored `+ Ops & POS` quick drawer button (`BOM / 86`, `Manual POS`, `AI Forecast`, `Audit`).
3. **Split Workspace (`flex: 1`):**
   - **Left/Center Main Stage:** Optional **Cross-Brand Smart Batch Bar** (`76dp` height, collapses cleanly when 0 batches qualify) directly above the **3-to-4 Column `@shopify/flash-list` Ticket Grid** (`12dp` column gap, `12dp` vertical gap).
   - **Right Rail (`296dp` width on `>=1024dp`, `280dp` collapsible on `768–1023dp`):** **All-Day Prep Counter Sidebar** sorted descending by active un-bumped quantity across stations, collapsible to a `48dp` slim vertical tab (`◀ ALL-DAY (38)`).
4. **Bottom Hands-Free Voice Command Bar & Undo Recall Snackbar (`height: 72dp`):**
   - Left: `64dp` Push-to-Talk / Continuous Mic toggle (`TAP TO SPEAK` / `LISTENING...`), live speech waveform, and clickable recognized intent chips (`"Bump #KR-4812"`, `"Recall last"`, `"86 Chicken Tikka"`).
   - Center/Right: **Floating 5-Second Undo Recall Snackbar** (`"✓ Bumped #KR-4812 — [UNDO 4s]"`) + persistent `56dp` **`[RECALL LAST (4m 12s)]`** button + `[RECALL HISTORY]` badge.

---

### 1.5 Android & iOS Manager/Owner Phone Mode (Portrait Responsive)

When viewport width `< 600dp` (or when `Device Mode Switcher` selects `Phone Ops Mode`):
- **Top Compact Header (`56dp`):** Kitchen Pod badge (`kitchen_blr_01`), Live Kitchen Status pill (`OPEN` / `AUTO-SURGE` / `PAUSED`), Sync indicator, Staff PIN badge (`Kavita • OWNER`), Sun-Glare toggle.
- **4-Tab Bottom Navigation (`64dp` + bottom safe-area inset, each tab `>= 56dp` touch target):**
  1. **`Live KPIs`:** 1-Tap Emergency Kitchen Pause (`"Pause 20 mins"` / active countdown + `"Resume Early"`), 2x2+1 KPI cards (**Avg KOT-to-Start**, **Avg Cook Time**, **Ready-to-Pickup Wait**, **Food Cost %**, **Order Accuracy %**), Station Bottleneck horizontal bars, **Virtual Brand P&L Table** (`OWNER` full vs `MANAGER` redacted), and **Phase 3 AI Demand Forecast** summary card.
  2. **`KDS Pulse`:** Single-column live order stream filtered by Station or Channel (`D2C`, `ZOMATO`, `SWIGGY`, `ONDC`, `WHATSAPP_POS`, `PHONE_POS`), Held Scheduled countdowns, `"+ New WhatsApp / Phone POS"` FAB (`56x56dp`), and Remote Print dispatch (`POST /v1/kds/print-jobs` with iOS badge `"Prints via Pod Tablet"`).
  3. **`BOM / 86`:** Searchable raw ingredient stock gauges in integer `g`/`kg`/`ml`/`pcs`, instant cross-channel Auto-86 toggle switches (`<= 2s` sync across D2C + aggregators), `1-Tap Wastage` sheet trigger, and `Camera Barcode Stock Receiving` (`VisionCamera`).
  4. **`Controls & Audit`:** Auto-Surge threshold sliders (`activeTickets >= 10`, `+10m` ETA), Thermal Printer Spooler queue & remote test print, Staff PIN RBAC roster & lockout reset, and immutable **`kds_audit_logs`** viewer with CSV/JSON export (`OWNER`).

---

### 1.6 Device Mode Switcher & Non-Blocking Staff PIN Lock Overlay

```text
+------------------------------------------------------------------------------------+
| [BACKGROUND KDS RUNNING LIVE — WebSocket Connected • SLA Timers Tick at 60fps]     |
|                                                                                    |
|         +----------------------------------------------------------------+         |
|         |  SWITCH STAFF OPERATOR / LOCK SENSITIVE CONTROLS    [X CANCEL] |         |
|         |  Pod: kitchen_blr_01 • Terminal: TAB-FRY-01 (Enrolled)         |         |
|         |----------------------------------------------------------------|         |
|         |  QUICK OPERATOR SELECT (Tap Name -> Enter 4-6 Digit PIN):      |         |
|         |  [Vikram • LINE_CHEF]  [Sneha • EXPO]  [Arjun • MGR]  [Kavita] |         |
|         |----------------------------------------------------------------|         |
|         |  ACTIVE TARGET: Sneha (EXPO)  |  PIN:  [ ● ] [ ● ] [ _ ] [ _ ] |         |
|         |  Status: Offline Verifier Ready • Attempt 1 of 5               |         |
|         |----------------------------------------------------------------|         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     |   1   |    |   2   |    |   3   |     |  BACKSPACE  |    |         |
|         |     | 64x64 |    | 64x64 |    | 64x64 |     |   120x64    |    |         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     |   4   |    |   5   |    |   6   |     |    CLEAR    |    |         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     |   7   |    |   8   |    |   9   |     | DEVICE MODE |    |         |
|         |     +-------+    +-------+    +-------+     | [TAB | PHN] |    |         |
|         |     +-------+    +-------+    +-------+     +-------------+    |         |
|         |     | KIOSK |    |   0   |    |  ✓ OK |     [5m LOCKOUT   |    |         |
|         |     | EXIT* |    | 64x64 |    | 64x64 |      RESET (MGR)]  |    |         |
|         +----------------------------------------------------------------+         |
|  * Lock Task Kiosk Exit requires MANAGER or OWNER PIN.                             |
|  Note: Live SLA timers & audio chimes continue uninterrupted behind modal scrim.    |
+------------------------------------------------------------------------------------+
```

**Critical Ergonomic & Security Invariants:**
- **Zero SLA Freeze:** Opening the Staff PIN overlay uses a translucent modal scrim (`rgba(11, 15, 20, 0.78)`) over the live mounted KDS screen. Reanimated 4 SLA worklets, WebSocket sequence ingestion, and `KitchenAlertService.kt` incoming chimes continue uninterrupted.
- **Role-Scoped Gating vs. Full Shift Lock:** By default, a tablet remains unlocked for its bound station's `LINE_CHEF` bump actions while tapping restricted actions (`Manual 86`, `Recall > 5m`, `Handover Override`, `BOM Adjust`, `Emergency Pause`, `Kiosk Exit`) triggers this PIN modal inline, executes the privileged action under the authorizing `staffId`, and optionally reverts or retains the new operator session.
- **5-Attempt / 5-Minute Brute-Force Lockout:** Entering 5 wrong PINs locks **only that specific staff profile** for `05:00` (`"PIN locked for 4m 52s — Tap another operator or ask Manager"`), preventing a fat-finger mistake from blocking other chefs on the shared tablet.

---

## 2. Detailed ASCII Wireframes & Ergonomic Layout Specifications

### 2.1 Wireframe 1: Master KDS Ticket Board & Collapsible All-Day Sidebar (10–14" Tablet Landscape)

Target Canvas: `1280 x 800 dp` (or `1920 x 1200 px` @ `1.5x` density, Industrial Dark `#0B0F14`). Every button adheres to `>= 56dp` (`64dp` for `START`/`BUMP`, `FIRE BATCH`, and `Voice PTT`) with `>= 8dp`–`12dp` separation gaps.

```text
+==================================================================================================================================+
| [TOP BAR • 64dp]  [kitchen_blr_01 • OPEN]  [● ONLINE • 0ms | SQLite: 0]  [⚡ AUTO-SURGE +10m (14 Active)]                        |
|                   [🖨 80mm LAN OK | 58mm BT OK]  [☀ GLARE]  [🔒 KIOSK]  [MODE: TABLET]  [👤 Vikram • LINE_CHEF ▾]                |
+----------------------------------------------------------------------------------------------------------------------------------+
| [STATION TABS • 56dp, gap 8dp]                                                                                                   |
| [ ALL (14) ] [★ Grill/Tandoor (5)] [ Fryer (4) ] [ Curry/Wok (3) ] [ Cold/Dessert (2) ] [ Expo (3) ] [ ◷ Held (4) ] [ ⚙ OPS ]    |
+----------------------------------------------------------------------------------------------------------------------------------+
| [SMART BATCH BAR • 72dp]  🔥 BATCH NOW: 5x Peri-Peri Crinkle Fries across 3 orders [#KR-4812, #ZOM-902, #SWG-114]                 |
|  (Split Guard: 1x No Salt on #ZOM-902 separated)                                         [   FIRE / BUMP BATCH (5x)  • 64dp   ]  |
+======================================================================================+===========================================+
| [FLASHLIST TICKET GRID • 3-4 COLS • 12dp GUTTER]                                     | [ALL-DAY PREP COUNTER SIDEBAR • 296dp]    |
|                                                                                      |  ACTIVE DEMAND (ALL STATIONS)   [>> HIDE] |
| +--------------------------+ +--------------------------+ +------------------------+ | ----------------------------------------- |
| |┃ D2C • #KR-4812   ● 04:12| |┃ ZOMATO • #ZOM-902 ▲08:45| |┃ SWIGGY • #SWG-114 ⯃13:08| |  9x  Hyderabadi Chicken Dum Biryani     |
| |┃ NIZAM'S DUM  +1 FRYER   | |┃ SMASH & STACK   FIRED   | |┃ WOK & FLAME + SWEET   | |      [Tandoor: 6 Single, 3 Jumbo]       |
| |┃ Arjun V. (Contactless)  | |┃ Meera K.  (Fired 19:15) | |┃ Rohan D.   !! OVERDUE | |  7x  Peri-Peri Crinkle Fries            |
| |+------------------------+| |+------------------------+| |+----------------------+| |      [Fryer: 6 Standard, 1 No Salt]     |
| |┃ [▲] 2x Chicken Dum      | |┃ [●] 2x Truffle Double   | |┃ [●] 1x Sichuan Hakka  | |  5x  Truffle Double Smash Burger        |
| |┃     Biryani             | |┃     Smash Burger        | |┃     Noodles [FIERY]  | |      [Fryer: 4 Brioche, 1 Lettuce Wrap] |
| |┃   + Jumbo Handi (700g)  | |┃   + Double Cheddar      | |┃   + Extra Burnt Garlic| |  4x  Sichuan Chili Garlic Noodles       |
| |┃   + Extra Mirchi Salan  | |┃   * NO ONION            | |┃ [⬒] 2x Molten Brownie | |      [Wok: 3 Fiery, 1 Mild]             |
| |┃ [●] 1x Burhani Raita    | |┃ [●] 2x Peri-Peri Fries  | |┃     Jar [SWEET VAULT] | |  3x  Molten Belgian Brownie Jar         |
| |┃                         | |┃   ★ [COMBO] Meal Bundle | |┃   + Hazelnut Drizzle | |      [Cold/Dessert: 2 Hazelnut, 1 Plain]|
| |┃ +----------------------+ | |┃   * 1x NO SALT         | |┃                      | | 12x  Extra Garlic / Mint Dip Cups       |
| |┃ |⚠ ALLERGY: NUTS, DAIRY| | |┃ ◈ RIDER 2m: HOLD FRIES | |┃ +------------------+ | |      [Cold/Expo: 8 Garlic, 4 Mint]      |
| |┃ +----------------------+ | |┃                        | |┃ |⚠ ALLERGY: GLUTEN | | | ----------------------------------------- |
| |+------------------------+| |+------------------------+| |+----------------------+| |  STATION QUEUE LOAD:                    |
| | [PRINT 56dp] [FLAG 86?]  | | [PRINT 56dp] [FLAG 86?]  | | [PRINT 56dp] [HOLD]    | |  • Tandoor: 5 tkt  [HIGH_DEMAND +10m]   |
| |   gap 8dp      gap 8dp   | |   gap 8dp      gap 8dp   | |   gap 8dp     gap 8dp  | |  • Fryer:   4 tkt  [BUSY]               |
| |+------------------------+| |+------------------------+| |+----------------------+| |  • Wok:     3 tkt  [NORMAL]             |
| ||     START / BUMP       || ||      BUMP READY        || ||  BUMP OVERDUE NOW!   || |  • Cold:    2 tkt  [NORMAL]             |
| ||    (64dp FULL WIDTH)   || ||    (64dp FULL WIDTH)   || ||    (64dp FLASHING)   || |  • Expo:    3 tkt  [RACK H-2 / B-3]     |
| |+------------------------+| |+------------------------+| |+----------------------+| |                                         |
| +--------------------------+ +--------------------------+ +------------------------+ |  HELD SCHEDULED QUEUE (4):              |
|  Border: Green #10B981 2dp    Border: Amber #F59E0B 3dp    Border: Red #EF4444 3dp  |  • #KR-4821 Fires in 18:22 (Nizam's)    |
|  Left Stripe: D2C #FB923C     Left Stripe: ZOM #F43F5E     Left Stripe: SWG #F97316  |  • #WA-209  Fires in 24:10 (Smash)      |
|                                                                                      |  [VIEW HELD DRAWER (56dp)]               |
| +--------------------------+ +--------------------------+ +------------------------+ | ----------------------------------------- |
| |┃ UBER_EATS • #UE-518 ●01:10| |┃ ONDC • #OND-331  ●03:05| |┃ WHATSAPP • #WA-209 ◷ | |  (3 cols @ 768-1023dp; expands cleanly  |
| |┃ SMASH & STACK   QUEUED  | |┃ NIZAM'S DUM     IN_PREP| |┃ SCHEDULED HOLD  18:22 | |   to 4 cols @ >=1024dp 12-14" tablets)   |
| |┃ Priya N.    (1x Burger) | |┃ Kabir M.    (1x Kebab) | |┃ Arjun R.  (Fires 19:33| |                                         |
| | [PRINT 56dp] [HOLD 56dp] | | [PRINT 56dp] [FLAG 86?] | | [FIRE NOW (MGR PIN)56dp| |                                         |
| |+------------------------+| |+------------------------+| |+----------------------+| |                                         |
| ||      START PREP        || ||      BUMP READY        || ||  HELD UNTIL 19:33    || |                                         |
| ||    (64dp FULL WIDTH)   || ||    (64dp FULL WIDTH)   || ||   (BLUE DASHED #38B) || |                                         |
| |+------------------------+| |+------------------------+| |+----------------------+| |                                         |
| +--------------------------+ +--------------------------+ +------------------------+ |                                         |
|  Stripe: UBER #4ADE80         Stripe: ONDC #38BDF8         Stripe: WA #25D366         |                                         |
+======================================================================================+===========================================+
| [VOICE HUD & UNDO RECALL RAIL • 72dp]                                                                                            |
| [ 🎙 TAP TO SPEAK (64dp) ]  Recognized: ("Bump #KR-4812")  ("Recall last")  ("86 Chicken Tikka")                                |
| [ ✓ Bumped #KR-4809 • 4s left  |  UNDO (56dp) ]                                           [ ↺ RECALL LAST (4m 12s) • 56dp ]      |
+==================================================================================================================================+
```

#### Wireframe 1 — Ticket Card Anatomy & Ergonomic Spacing Rules
- **Channel Border + Stripe:** Every card renders a `6dp` left vertical accent bar in the **Source Channel Color** (`D2C`, `ZOMATO`, `SWIGGY`, `UBER_EATS`, `DOORDASH`, `ONDC`, `URBANPIPER`, `WHATSAPP_POS`, `PHONE_POS`) plus a `2dp–3dp` perimeter outline reflecting **SLA Status** (`Green <=60%`, `Amber 61–99%`, `Red >=100% Overdue`).
- **Virtual Brand Badges:** Inside multi-brand or single-brand cards, each brand segment is grouped beneath a distinct colored pill (`Nizam's Dum House` `#C26A1B`, `Smash & Stack` `#C83E2B`, `Wok & Flame` `#0D9488`, `Sweet Vault` `#B45309`). On a specific station tab (e.g., `STATION_DUM_TANDOOR`), sibling segments on other stations condense into a muted `+1 FRYER` sync badge so the chef knows whether Expo is still waiting on another station.
- **Wet/Gloved Touch Zone Separation:**
  - Secondary buttons (`[PRINT]`, `[FLAG 86?]`, `[HOLD]`) sit in a `56dp` row separated from the giant `64dp` full-width **`[START]` / `[BUMP READY]`** button by a strict **`10dp` vertical gap** (`>= 8dp` minimum) and `8dp` horizontal spacing.
  - Card tapping anywhere *outside* buttons opens an expanded Read-Only Ticket Detail Sheet (never accidentally triggers a Bump).
- **Scheduled Hold vs. Fired Countdown:** Held orders live inside the `Held Sched` tab and sidebar preview (`"Fires in 18:22"`). When `now >= fireAt` (or `MANAGER` taps `[FIRE NOW]`), the card transitions to active queue with a cyan `"FIRED @ 19:15"` tag and triggers auto-print (`KOT:1`).

---

### 2.2 Wireframe 2: Expo Assembly, Dispatch Shield & Rider Handover Modal (`STATION_PACKING`)

Opens full-width modal overlay (`92%` viewport width x `90%` height) when `EXPO` taps an order on the `STATION_PACKING` tab.

```text
+==================================================================================================================================+
| [EXPO CONSOLIDATION & DISPATCH SHIELD]  Order #KR-4812  |  D2C  |  Customer: Arjun V.  |  SLA: 09:42 [●]        [ ✕ CLOSE 56dp ] |
+==================================================================================================================================+
| [GEOFENCED RIDER ARRIVAL BANNER • HIGH-VISIBILITY CYAN #083344 / #22D3EE]                                                        |
|  ◈ RIDER 2 MIN AWAY (380m) — Karthik M. • KA-01-XX-4821 — Crisp fries/naan due NOW!      [ 🔥 FIRE CRISPY ITEMS NOW • 64dp ]    |
+==================================================================================================================================+
| [STATION COMPLETION PROGRESS PILLS — PER VIRTUAL BRAND SEGMENT]                                                                  |
|  [✓ Nizam's Dum House (STATION_DUM_TANDOOR) • DONE 09:12]   [◔ Smash & Stack (STATION_GRILL_FRY) • IN PREP 03:40]               |
|  [✓ Sweet Vault (STATION_COLD_DESSERT) • DONE 02:15]                                                                             |
+------------------------------------------------------------------+---------------------------------------------------------------+
| [LEFT COLUMN: VIRTUAL BRAND PACKAGING CHECKLIST (rows >= 56dp)]  | [RIGHT COLUMN: RACK MATRIX, PRINT, SEAL PHOTO & HANDOVER]     |
|                                                                  |                                                               |
|  NIZAM'S DUM HOUSE (#C26A1B) — Foil Handi + Branded Sleeve       |  1. PICKUP RACK SLOT MATRIX (Tap Free Slot to Assign)         |
|  [✓] 2x Hyderabadi Chicken Dum Biryani (Jumbo 700g)              |     HEATED ZONE:  [H-1: #KR-4809]  [★ H-2: ASSIGNED #KR-4812] |
|      + Extra Mirchi Salan (2x Sealed Cup)                        |                   [H-3: #ZOM-898]  [H-4: FREE]                |
|  [✓] 1x Burhani Garlic Raita (Chilled Cup)                       |     AMBIENT ZONE: [B-1: FREE]      [B-2: #SWG-109]            |
|                                                                  |                   [B-3: FREE]      [B-4: FREE]                |
|  SMASH & STACK (#C83E2B) — Vented Fry Box + Paper Bag            |     (Double-booking blocked automatically)                    |
|  [ ] 2x Peri-Peri Crinkle Fries  [WAITING FRYER BUMP]            |                                                               |
|  [✓] 1x Roasted Garlic Herb Dip                                  |  2. 1-TAP THERMAL PRINT STRIP (56dp buttons, 8dp gap)         |
|                                                                  |     [🖨 PRINT 80mm KOT]    [🏷 PRINT 58mm BRAND SEAL (x3)]    |
|  SWEET VAULT (#B45309) — Insulated Cold Pouch                    |     Status: 80mm LAN Ready • 58mm BT Connected                |
|  [✓] 1x Molten Belgian Brownie Jar (Sealed Glass + Bubble Wrap)  |                                                               |
|                                                                  |  3. DISPATCH BAG PHOTO PROOF (CHARGEBACK SHIELD)              |
|  UNIFIED PACKAGING & SAFETY CHECKS (All Required):               |     +-----------------+  SEAL CODE: [ SEAL-8492 ] [SCAN/GEN]  |
|  [✓] Cutlery Kit: 3x Wooden Spoons, 6x Napkins, 2x Wet Wipes     |     | [BAG PHOTO THUMB] |  Status: ✓ VERIFIED (214 KB JPEG)   |
|  [✓] Allergen Note Checked: NUTS & DAIRY Sealed Separately       |     |   EXIF Stripped   |  [ 📷 RETAKE SEAL PHOTO • 64dp ]    |
|  [✓] Tamper-Evident Branded Tape Applied Across Bag Top          |     +-----------------+  Gate: Required for PACKED_AND_SEALED |
|                                                                  |                                                               |
|                                                                  |  4. RIDER HANDOVER VERIFICATION (QR OR 4-DIGIT OTP)           |
|  Note: Contactless drop requested at door ("Ring bell once").    |     [ 📷 SCAN RIDER / BAG QR CODE • 56dp ]   -- OR OTP --     |
|                                                                  |     OTP: [ 4 ] [ 8 ] [ _ ] [ _ ]    [1][2][3][4][5]           |
|  +------------------------------------------------------------+  |     (64dp Keypad Keys)              [6][7][8][9][0][⌫]        |
|  |         MARK PACKED & SEALED (Requires Seal Photo)         |  |     [ ✓ VERIFY HANDOVER & FREE RACK H-2 • 64dp ]              |
|  |                        (64dp CTA)                          |  |     [Manager/Owner PIN Override (Contactless/No-OTP)]         |
|  +------------------------------------------------------------+  |                                                               |
+------------------------------------------------------------------+---------------------------------------------------------------+
```

**Expo Modal Gate Rules (`US-KDS-201` through `US-KDS-204`):**
- **409 Seal Photo Gate:** Tapping `MARK PACKED & SEALED` while `sealPhotoUrl === null` triggers inline high-contrast alert banner (`"Tamper-Seal Photo required before sealing — Tap Capture Seal Photo"`), pulses the camera CTA, and blocks status transition locally and on `apps/api`.
- **Single-Latch Geofence Alert:** When `RIDER_LOCATION_UPDATED` reports `etaMinutes <= 3` or `distanceRemainingMeters <= 500`, the cyan banner activates **once per order** (`riderArrivalAlertedAt`) and `[FIRE CRISPY ITEMS NOW]` emits an instant priority chime to `STATION_GRILL_FRY` / `STATION_COLD_DESSERT`.
- **Rack Slot Integrity:** Tapping an occupied slot shows `"Occupied by #KR-4809 — Release or choose free slot"`; completing Handover automatically frees `H-2` back to `FREE`.

---

### 2.3 Wireframe 3: Thermal Output Blueprints (`80mm KOT` & `58mm Brand Seal Sticker`)

#### 3A. 80mm LAN TCP `9100` Thermal KOT Ticket (`576 dots` / `48 monospace chars`)

```text
================================================
************   D2C • KITCHENROOF   *************
================================================
           +------------------------+
           |    ORDER  #KR-4812     |   <-- ESC/POS Double W+H Inverse
           +------------------------+
STATION : GRILL / TANDOOR (STATION_DUM_TANDOOR)
FIRED   : 18 Dec 2026 19:15 IST  [FROM HOLD]
DUE AT  : 19:33 IST (Target Prep: 12 min)
CUSTOMER: Arjun V.  |  TYPE: Contactless Drop
------------------------------------------------
========= NIZAM'S DUM HOUSE [TANDOOR] ==========
 2x  HYDERABADI CHICKEN DUM BIRYANI      [NON-V]
     + Jumbo Handi (700g)
     + Extra Mirchi Salan (2x)
     * NOTE: Less oil, pack salan separately
 1x  BURHANI GARLIC RAITA                  [VEG]
     [COMBO] Make it a Royal Meal
------------------------------------------------
======== SMASH & STACK [OTHER: FRYER] ==========
 (2x Peri-Peri Crinkle Fries -> Printed on FRY)
------------------------------------------------
################################################
##  !! ALLERGY ALERT: CONTAINS NUTS & DAIRY !!  ##
################################################
------------------------------------------------
TOTAL ITEMS THIS STATION : 3   |  ALL BAG ITEMS: 5
KOT REVISION : #1   |   JOB: ord8842:TANDOOR:1
         ||||||||||||||||||||||||||||||
              *KR-4812-TANDOOR-R1*
================================================
                    [CUT]
```

#### 3B. 58mm Bluetooth SPP/BLE Adhesive Tamper-Seal Brand Sticker (`384 dots` / `32 monospace chars`)

```text
+------------------------------+
|  ★ NIZAM'S DUM HOUSE ★       |
|  1 Kitchen Roof • kitchen_blr|
|------------------------------|
| ORDER: #KR-4812    BAG 1 OF 2|
| SEAL : SEAL-8492   +-------+ |
|                    |███████| |
| +--------------+   |██ QR █| |
| | [▲] NON-VEG  |   |███████| |
| +--------------+   +-------+ |
|------------------------------|
| 2x Chicken Dum Biryani (700g)|
| 1x Burhani Garlic Raita      |
| [!!] ALLERGY: NUTS, DAIRY    |
|------------------------------|
| PACKED: 18 Dec 19:24 IST     |
| BY: Sneha (EXPO) • RACK H-2  |
| DO NOT ACCEPT IF SEAL BROKEN |
+------------------------------+
```

**Thermal Formatting Rules:**
- **Zero Duplicate Prints (`printJobKey`):** `KitchenHardwareModule.kt` computes `printJobKey = "${orderId}:${prepStation}:KOT:${revision}"` and persists `PRINTED` state in SQLite; TCP retries never re-send already printed jobs.
- **58mm Sticker Multi-Brand Loop:** For a 2-brand order (`Nizam's` + `Smash & Stack`), Expo prints **1 sticker per brand container** (`BAG 1 OF 2`, `BAG 2 OF 2`) sharing the unified `SEAL-XXXX` master bag reference or container suffix.

---

### 2.4 Wireframe 4: Operations, POS Intake & Manager/Owner Phone Dashboards

#### 4A. Recipe BOM Inventory, 1-Tap Wastage & Camera Barcode Receiving (Tablet Split / Phone Sheet)

```text
+==================================================================================================================================+
| [BOM INVENTORY, WASTAGE & BARCODE RECEIVING]  Pod: kitchen_blr_01 • Role: Arjun S. (MANAGER)           [ ✕ BACK TO KDS • 56dp ]  |
+==================================================================================================================================+
| [🔍 Search ingredient / SKU...]   Filter: [ ALL (28) ] [ LOW STOCK (4) ] [ AUTO-86 ACTIVE (2) ]   [ 📷 SCAN SUPPLIER BARCODE 64dp]|
+-----------------------------------------------------------------------+----------------------------------------------------------+
| [RAW INGREDIENT LEDGER (INTEGER MILLI-UNITS -> g / kg / ml / pcs)]    | [ACTIVE ACTION SHEET: BARCODE RECEIVE / 1-TAP WASTAGE]   |
|                                                                       |                                                          |
| +-------------------------------------------------------------------+ | Mode: [ 📥 RECEIVE STOCK ]  [ 🗑 LOG 1-TAP WASTAGE ]    |
| | ing_chicken_dum • Marinated Dum Chicken                           | | -------------------------------------------------------- |
| | Stock: 11,420 g (11.42 kg)  |  Auto-86 Threshold: <= 1,500 g      | | SUPPLIER BARCODE SCANNED: EAN-13 `8901425009124`         |
| | Brands Affected: Nizam's Dum House • Smash & Stack                | | Mapped Ingredient: `ing_paneer_fresh` (Fresh Malai)      |
| | Status: [● HEALTHY]           [+ RECEIVE]   [LOG WASTAGE 56dp]    | | Previous Stock: 420 g  (AUTO-86 ACTIVE across 2 brands!) |
| +-------------------------------------------------------------------+ |                                                          |
| +-------------------------------------------------------------------+ | Receive Qty:  [ - 500g ]  [  5,000 g  ]  [ + 500g ]      |
| | ing_paneer_fresh • Fresh Malai Paneer Blocks                      | | Unit Cost (₹): ₹ 380 / kg  (Invoice: INV-BLR-9941)     |
| | Stock: 420 g                |  Auto-86 Threshold: <= 500 g        | |                                                          |
| | Brands Affected: Nizam's (Paneer Biryani) • Wok & Flame (Chili)   | | Preview: New Stock = 5,420 g (> 500 g threshold)         |
| | Status: [⯃ AUTO-86 ACTIVE • SYNCED D2C + ZOM + SWG]               | | ⚡ AUTO-RESTORE: Will un-86 3 Menu Items in <=2s!      |
| | [ 📥 RESTOCK NOW (56dp) ]     [OVERRIDE PIN]                      | |                                                          |
| +-------------------------------------------------------------------+ | [ ✓ CONFIRM RECEIPT & RESTORE 86 ITEMS • 64dp ]          |
| +-------------------------------------------------------------------+ | -------------------------------------------------------- |
| | ing_fries • Crinkle Cut Frozen Fries                              | | [WASTAGE QUICK-REASON PILLS (when Wastage tab active)]   |
| | Stock: 2,100 g              |  Auto-86 Threshold: <= 1,200 g      | | [BURNT] [SPILLED] [EXPIRED] [PREP_ERROR] [CUST_RETURN] |
| | Status: [▲ LOW WARNING]       [+ RECEIVE]   [LOG WASTAGE 56dp]    | | Est. Cost Impact: ₹ 190.00 (19000 paise)               |
| +-------------------------------------------------------------------+ |                                                          |
+-----------------------------------------------------------------------+----------------------------------------------------------+
```

#### 4B. Manual WhatsApp & Phone POS Entry Sheet

```text
+==================================================================================================================================+
| [MANUAL WHATSAPP / PHONE POS INTAKE]  Channel: (●) WHATSAPP_POS   ( ) PHONE_POS   Operator: Arjun S.             [ ✕ CLOSE 56dp ] |
+==================================================================================================================================+
| Brand Tabs: [ Nizam's Dum House (#C26A1B) ] [ Smash & Stack (#C83E2B) ] [ Wok & Flame (#0D9488) ] [ Sweet Vault (#B45309) ]      |
+--------------------------------------------------------------------+-------------------------------------------------------------+
|  MENU ITEMS (Tap + to Add • Auto-86 Guarded)                       |  CUSTOMER & PAYMENT SUMMARY                                 |
|  +--------------------------------------------------------------+  |  Customer Name : [ Rajesh Sharma                ]           |
|  | [▲] Hyderabadi Chicken Dum Biryani                  ₹ 349.00 |  |  Phone (+91)   : [ 98450 11223  ]  [Walk-in Mask]          |
|  |     Single (450g) / Jumbo (+₹160)        [  + ADD (56dp)  ]  |  |  Fulfillment   : (●) Local Delivery  ( ) Counter Pickup   |
|  +--------------------------------------------------------------+  |  Drop Address  : [ 12th Main Indiranagar, Apt 4B  ]       |
|  | [●] Paneer Tikka Dum Biryani                     [86'd LOCK] |  |  Payment Status: [UPI_COLLECTED] [CASH_COUNTER] [PAY_DELIV] |
|  |     Unavailable: Fresh Paneer out of stock   (409 Guarded)   |  |  ---------------------------------------------------------  |
|  +--------------------------------------------------------------+  |  CART LINES:                                                |
|  | [●] Truffle Double Smash Burger                     ₹ 299.00 |  |   1x Hyderabadi Chicken Dum Biryani (Jumbo)       ₹ 509.00  |
|  |     Brioche • Double Cheddar             [  + ADD (56dp)  ]  |  |   1x Truffle Double Smash Burger                  ₹ 299.00  |
|  +--------------------------------------------------------------+  |   Food Subtotal: ₹ 808.00  | Packaging: ₹ 30.00           |
|                                                                    |   CGST+SGST (5% Food / 18% Pkg): ₹ 45.80                    |
|                                                                    |   GRAND TOTAL (Server Computed):         ₹ 883.80           |
|                                                                    |  [ ✓ SUBMIT ORDER, DEDUCT BOM & PRINT KOT • 64dp ]          |
+--------------------------------------------------------------------+-------------------------------------------------------------+
```

#### 4C. Manager/Owner Phone Portrait Mode (`390dp` Width — Tabs 1 & 4 Shown)

```text
+------------------------------------------+   +------------------------------------------+
| [POD: kitchen_blr_01] [● OPEN] [👤 OWNER] |   | [POD: kitchen_blr_01] [● OPEN] [👤 OWNER] |
|------------------------------------------|   |------------------------------------------|
| TAB 1: LIVE KPIs & EMERGENCY CONTROLS    |   | TAB 4: CONTROLS, RBAC & AUDIT LOGS       |
|                                          |   |                                          |
| +--------------------------------------+ |   | AUTO-SURGE CAPACITY THROTTLE             |
| | ⏸ EMERGENCY PAUSE KITCHEN (20 MINS)  | |   | Trigger >= [10] active tickets -> +10m   |
| | Blocks new D2C & Aggregator orders   | |   | Status: ACTIVE (14 tkts) [OVERRIDE PIN]  |
| +--------------------------------------+ |   |                                          |
|   (When Paused -> "PAUSED: 19:58 LEFT    |   | PRINTER SPOOLER HEALTH (Remote Trigger)  |
|    [RESUME EARLY]")                      |   | • 80mm LAN (192.168.1.40) [OK] [TEST]    |
|                                          |   | • 58mm BT  (Expo-Labeler) [OK] [TEST]    |
| REAL-TIME OPS KPIs (Tabular Numbers)     |   | • Queued Jobs: 0  [View Spooler]         |
| +------------------+ +-----------------+ |   |                                          |
| | Avg KOT-to-Start | | Avg Cook Time   | |   | STAFF PIN RBAC & LOCKOUTS                |
| |     01m 42s      | |     11m 18s     | |   | • Vikram (LINE_CHEF)  [Active]  [Reset]  |
| | p95: 02m 30s  [●]| | Target: 12m  [●]| |   | • Sneha  (EXPO)       [Active]  [Reset]  |
| +------------------+ +-----------------+ |   | • Ravi   (LINE_CHEF)  [LOCKED 3m] [UNLK] |
| +------------------+ +-----------------+ |   |                                          |
| | Ready-to-Pickup  | | Food Cost %     | |   | IMMUTABLE AUDIT LOGS (kds_audit_logs)    |
| |     03m 05s      | |     31.4%       | |   | [Filter: ALL ▾]         [⬇ EXPORT CSV]   |
| | Rider Wait    [▲]| | Target <=33% [●]| |   | ---------------------------------------- |
| +------------------+ +-----------------+ |   | 19:24 • Sneha (EXPO) • TAB-EXP-01        |
| | Order Accuracy: 98.8% (162/164 Sealed) |   |   SEAL_PHOTO_UPLOADED -> #KR-4812        |
| +--------------------------------------+ |   |   Seal: SEAL-8492 (214 KB JPEG)            |
|                                          |   | 19:18 • Arjun (MANAGER) • PHN-MGR-02     |
| STATION BOTTLENECKS (Tap -> KDS Pulse)   |   |   AUTO_86_ENABLED -> ing_paneer_fresh    |
| Tandoor [█████████░] 5 tkts (+10m SURGE) |   |   Synced D2C + Zomato + Swiggy (1.4s)    |
| Fryer   [██████░░░░] 4 tkts (BUSY)       |   | 19:10 • Vikram (LINE_CHEF) • TAB-TAN-01  |
| Wok     [████░░░░░░] 3 tkts (NORMAL)     |   |   TICKET_RECALLED -> #ZOM-894 (Window 2m)|
|                                          |   |                                          |
| VIRTUAL BRAND P&L (TODAY • OWNER ONLY)   |   |                                          |
| Brand       | Rev     | COGS  | Net %    |   |                                          |
| Nizam's     | ₹48,200 | 30.2% | +24.8%   |   |                                          |
| Smash&Stack | ₹34,900 | 32.8% | +21.1%   |   |                                          |
| Wok & Flame | ₹22,400 | 29.5% | +25.4%   |   |                                          |
| Sweet Vault | ₹18,100 | 27.1% | +31.0%   |   |                                          |
| (MANAGER view hides Net % & Payouts)     |   |                                          |
|                                          |   |                                          |
| PHASE 3 AI DEMAND FORECAST               |   |                                          |
| Badge: [Heuristic Model (ML Ready)]      |   |                                          |
| Peak 7–10 PM: 94 est. orders (+18% Fri)  |   |                                          |
| • Marinate 14.5 kg Chicken Tikka (HIGH)  |   |                                          |
| • Prep 120 Smash Patties (HIGH)          |   |                                          |
| [ 📋 GENERATE MISE-EN-PLACE CHECKLIST ]  |   |                                          |
+------------------------------------------+   +------------------------------------------+
| [Live KPIs] [KDS Pulse] [BOM/86] [Audit] |   | [Live KPIs] [KDS Pulse] [BOM/86] [Audit] |
+------------------------------------------+   +------------------------------------------+
```

---

## 3. Industrial Dark-First Color & Typography System (WCAG AAA `>= 7:1` Focus)

Kitchen stations operate under stainless-steel exhaust hoods, steam glare, and rapid peripheral glances from 1.5–2.5 meters away. All primary surfaces default to **Industrial Obsidian Dark** (`#0B0F14`) paired with **`>= 7:1` WCAG AAA** text luminance, while a 1-tap **Light Kitchen Sun-Glare High-Contrast Toggle** flips to pure `#FFFFFF` / `#020617` (`20.17:1`) for brightly lit daylight commissary windows.

### 3.1 Core Neutral Surface, Text & Action Contrast Matrix (Verified)

| Token Path | Dark Mode Hex *(Default)* | Light Sun-Glare Hex *(Toggle)* | Verified Contrast Ratio (Dark / Light) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `bg.canvas` | `#0B0F14` | `#FFFFFF` | Base screen background | Tablet KDS & Phone root background |
| `bg.surface` | `#131A22` | `#F1F5F9` | Ticket & KPI card fill | KDS Ticket Card, Sidebar, KPI tiles |
| `bg.surfaceElevated` | `#1B2430` | `#E2E8F0` | Modal & Top Header surface | Top Operational Header, Modals, Batch Bar |
| `bg.surfaceSubtle` | `#232E3D` | `#CBD5E1` | Nested slots & chips | Rack slot free tiles, inputs, skeleton shimmer |
| `text.primary` | `#F8FAFC` | `#020617` | **`18.37:1`** on canvas / **`16.75:1`** on card (`Dark`) • **`20.17:1`** / **`18.41:1`** (`Light`) | Order `#`, item titles, quantities, SLA timers |
| `text.secondary` | `#CBD5E1` | `#1E293B` | **`11.80:1`** on card (`Dark`) • **`13.35:1`** on card (`Light`) | Modifiers, customer masked names, timestamps |
| `text.tertiary` | `#A8B5C8` | `#475569` | **`8.43:1`** on card (`Dark`) • **`7.58:1`** on `#FFFFFF` (`Light`) | Secondary metadata, print job keys, hints |
| `border.subtle` | `#2D3A4B` | `#94A3B8` | Structural card separation | `1dp` card dividers, rack grid lines |
| `border.highContrast` | `#64748B` | `#0F172A` | Explicit control edges | Input boxes, button frames, focus-adjacent borders |
| `focus.ring` | `#38BDF8` | `#0284C7` | **`8.97:1`** w/ `#0B0F14` (`Dark`) | `3dp` keyboard / Bluetooth keypad focus outline |
| `cta.bumpBg` / `cta.bumpText` | `#34D399` / `#052E16` | `#065F46` / `#FFFFFF` | **`7.75:1`** (`Dark AAA`) / **`7.68:1`** (`Light AAA`) | Giant `64dp` **`BUMP READY` / `MARK PACKED`** button |
| `cta.startBg` / `cta.startText` | `#FBBF24` / `#0B0F14` | `#B45309` / `#FFFFFF` | **`11.51:1`** (`Dark AAA`) / **`5.02:1`** (`Light AA`) | Giant `64dp` **`START PREP`** state button |
| `cta.dangerBg` / `cta.dangerText` | `#991B1B` / `#FFFFFF` | `#991B1B` / `#FFFFFF` | **`8.31:1`** (`Dark & Light AAA`) | **`EMERGENCY PAUSE 20m`**, **`OVERDUE`**, Destructive confirms |

---

### 3.2 Multi-Channel Source Accent Colors (All 9 Channels)

Each ticket renders a **`6dp` solid left border stripe** + high-contrast channel badge pill + distinct geometric/letter icon (`[KR]`, `[Z]`, `[S]`, `[UE]`, `[DD]`, `[ON]`, `[UP]`, `[WA]`, `[PH]`) so channels remain distinguishable under colorblindness.

| `OrderChannel` Enum | Display Label | `6dp` Stripe Hex | Pill Background | Pill Foreground Text | Verified Pill Contrast | Icon Tag |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `D2C` | `D2C • KitchenRoof` | `#FB923C` | `#3B1506` | `#FED7AA` | **`11.97:1`** (AAA) | `[KR]` Roof |
| `ZOMATO` | `ZOMATO` | `#F43F5E` | `#4C0519` | `#FDA4AF` | **`8.27:1`** (AAA) | `[Z]` |
| `SWIGGY` | `SWIGGY` | `#F97316` | `#3D1C02` | `#FDBA74` | **`9.12:1`** (AAA) | `[S]` |
| `UBER_EATS` | `UBER EATS` | `#4ADE80` | `#052E16` | `#86EFAC` | **`10.62:1`** (AAA) | `[UE]` |
| `DOORDASH` | `DOORDASH` | `#EF4444` | `#450A0A` | `#FCA5A5` | **`8.51:1`** (AAA) | `[DD]` |
| `ONDC` | `ONDC` | `#38BDF8` | `#082F49` | `#7DD3FC` | **`8.32:1`** (AAA) | `[ON]` Network |
| `URBANPIPER` | `URBANPIPER` | `#A78BFA` | `#2E1065` | `#DDD6FE` | **`10.97:1`** (AAA) | `[UP]` Hub |
| `WHATSAPP_POS` | `WHATSAPP POS` | `#25D366` | `#042F1E` | `#BBF7D0` | **`12.11:1`** (AAA) | `[WA]` Chat |
| `PHONE_POS` | `PHONE POS` | `#EAB308` | `#422006` | `#FEF08A` | **`12.52:1`** (AAA) | `[PH]` Call |

---

### 3.3 Virtual Brand Badge Tokens (Prompt 1 Brand IDs + KDS High-Contrast Badges)

To prevent text legibility failure when virtual brand signatures render on dark `#131A22` KDS cards, each brand pairs its **Signature Badge Accent (`#C26A1B`, `#C83E2B`, `#0D9488`, `#B45309`)** for dividers/stripes with a **WCAG AAA Pill Surface & Foreground (`>= 9.4:1`)** for brand headers and Expo segment checklists:

| Prompt 1 Brand ID & Slug | Brand Name | Signature Accent / Divider Hex | KDS Pill Surface (`badgeBg`) | KDS Pill Text (`badgeText`) | Verified Pill Contrast | Primary Prep Station |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `brand_biryani` / `nizam-dum-house` | **Nizam's Dum House** | **`#C26A1B`** *(Burnt Saffron)* | `#2E1906` | `#FDBA74` | **`9.90:1`** (AAA) | `STATION_DUM_TANDOOR` |
| `brand_burgers` / `smash-and-stack` | **Smash & Stack** | **`#C83E2B`** *(Ember Crimson)* | `#2D0C0C` | `#FCA5A5` | **`9.46:1`** (AAA) | `STATION_GRILL_FRY` |
| `brand_asian` / `wok-and-flame` | **Wok & Flame** | **`#0D9488`** *(Jade Teal)* | `#042F2E` | `#5EEAD4` | **`9.78:1`** (AAA) | `STATION_WOK` |
| `brand_desserts` / `sweet-vault` | **Sweet Vault** | **`#B45309`** *(Caramel Amber / Gold)* | `#291502` | `#FDE68A` | **`14.02:1`** (AAA) | `STATION_COLD_DESSERT` |

---

### 3.4 SLA State Tokens & Colorblind Dual-Encoding Matrix

No chef ever has to rely on hue alone to read ticket urgency. Every SLA band combines **color + distinct geometric icon + border weight/pattern + explicit state label**:

| SLA Band / State | Elapsed % of Station SLA | Dark Surface / Border | Dark Badge Bg / Text (`AAA`) | Light Sun-Glare Badge Bg / Text (`AAA`) | Geometric Status Icon | Border & Motion Treatment |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Green (`ON_TIME`)** | `<= 60%` of target prep | Border `#10B981` (`2dp` solid) | `#052E16` / `#6EE7B7` (**`9.78:1`**) | `#DCFCE7` / `#065F46` (**`7.00:1`**) | **`●` Filled Circle / `✓`** | Calm `2dp` solid border |
| **Amber (`WARNING`)** | `61% – 99%` of target prep | Border `#F59E0B` (`3dp` solid) | `#451A03` / `#FDE68A` (**`12.03:1`**) | `#FEF3C7` / `#78350F` (**`8.15:1`**) | **`▲` Warning Triangle / `◔`** | Thick `3dp` solid border + `"DUE SOON"` pill |
| **Red (`OVERDUE`)** | `>= 100%` of target prep | Border `#EF4444` (`3dp` flashing) | `#450A0A` / `#FECACA` (**`11.16:1`**) | `#FEE2E2` / `#7F1D1D` (**`8.20:1`**) | **`⯃` Octagon / `!!`** | **Reanimated 1Hz pulse** (`3dp` border `#EF4444` <-> `#FCA5A5`) + `!! OVERDUE` text; switches to `4dp` static double-border if `Reduce Motion` is enabled |
| **Cyan (`RIDER_NEAR`)** | `etaMinutes <= 3` / `<= 500m` | Border `#22D3EE` (`3dp` solid) | `#083344` / `#A5F3FC` (**`10.74:1`**) | `#CFFAFE` / `#164E63` (**`8.14:1`**) | **`◈` Diamond / Rider Pin** | Distinct cyan top banner + 1-shot short chime |
| **Blue (`SCHEDULED_HELD`)** | `now < fireAt` | Border `#38BDF8` (`2dp` dashed) | `#082F49` / `#7DD3FC` (**`8.32:1`**) | `#E0F2FE` / `#075985` (**`7.52:1`**) | **`◷` Clock Hold Icon** | Dashed outline; counts down `"Fires in MM:SS"` |

---

### 3.5 Typography Scale (Arm's-Length Legibility & Tabular Numeric Timers)

- **Tabular Numeric Precision:** All elapsed SLA clocks, order `#` identifiers, All-Day Prep counts, BOM integer weights (`11,420 g`), and ₹ financials enforce **`JetBrainsMono`** (Android fallback `monospace`) with `fontVariant: ['tabular-nums']` so second-by-second countdowns never jitter column widths.
- **Display & UI Body:** **`PlusJakartaSans`** for headers/order `#` and **`Inter`** (Android fallback `Roboto`) for crisp, wide-aperture item & modifier readability under kitchen steam.

| Token | Font Family | Size (`sp`) | Line Height (`sp`) | Weight | Letter Spacing | Primary KDS / Ops Use |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `type.slaTimerLg` | `JetBrainsMono` | **`28`** | `32` | `800` | `-0.5` | Expanded ticket modal / Expo header live SLA clock |
| `type.slaTimerCard` | `JetBrainsMono` | **`22`** | `26` | `800` | `-0.3` | Standard 3–4 column KDS Ticket Card live SLA timer (`20–28sp` band) |
| `type.orderNumber` | `JetBrainsMono` | **`24`** | `28` | `800` | `+0.2` | Ticket `#KR-4812`, `#ZOM-902`, `SEAL-8492` |
| `type.batchCount` | `JetBrainsMono` | **`20`** | `24` | `800` | `0` | Smart Batch Bar (`5x`) & All-Day Sidebar counts (`9x`, `7x`) |
| `type.kpiValue` | `JetBrainsMono` | **`24`** | `28` | `700` | `-0.4` | Manager/Owner Phone KPI cards (`01m 42s`, `31.4%`, `₹48,200`) |
| `type.dishLine` | `PlusJakartaSans` | **`17`** | `22` | `700` | `-0.1` | Ticket item quantity & dish title (`2x Hyderabadi Chicken Dum Biryani`) |
| `type.modifierLine` | `Inter` | **`15`** | `20` | `600` | `0` | Indented modifiers, `+ Jumbo Handi`, `* NO ONION`, `[COMBO]` |
| `type.ctaPrimary` | `PlusJakartaSans` | **`17`** | `22` | `800` | `+0.4` | `64dp` `START` / `BUMP READY` / `CAPTURE SEAL PHOTO` labels |
| `type.body` | `Inter` | **`14`** | `20` | `500` | `0` | Expo checklist items, Audit log rows, POS summary |
| `type.badge` | `Inter` | **`12`** | `16` | `700` | `+0.4` | Channel pills, Brand badges, SLA label (`ON TIME`, `OVERDUE`) |

---

### 3.6 Ergonomic Spacing, Touch Geometry & TypeScript Token Snippet (`src/theme/kdsTokens.ts`)

```typescript
// apps/kitchen-kds/src/theme/kdsTokens.ts
export type KdsThemeMode = 'dark' | 'sunGlareLight';

export const KDS_ERGONOMICS = {
  touchTargetMinDp: 56,          // Wet/gloved minimum for all buttons, tabs, checkboxes
  primaryActionHeightDp: 64,     // START, BUMP READY, FIRE BATCH, CAPTURE SEAL PHOTO, PTT MIC
  adjacentTargetGapDp: 8,        // Minimum gap between secondary actions
  destructiveSeparatorDp: 10,    // Gap separating PRINT/HOLD/86 from primary BUMP CTA
  gridColumnGapDp: 12,
  cardPaddingDp: 12,
  channelStripeWidthDp: 6,
  slaBorderNormalDp: 2,
  slaBorderAlertDp: 3,
  slaBorderReducedMotionDp: 4,
  focusRingWidthDp: 3,
  sidebarExpandedWidthDp: 296,
  sidebarCollapsedWidthDp: 48,
} as const;

export const KDS_TYPOGRAPHY = {
  slaTimerLg: { fontFamily: 'JetBrainsMono-ExtraBold', fontSize: 28, lineHeight: 32, tabularNums: true },
  slaTimerCard: { fontFamily: 'JetBrainsMono-ExtraBold', fontSize: 22, lineHeight: 26, tabularNums: true },
  orderNumber: { fontFamily: 'JetBrainsMono-ExtraBold', fontSize: 24, lineHeight: 28, tabularNums: true },
  batchCount: { fontFamily: 'JetBrainsMono-ExtraBold', fontSize: 20, lineHeight: 24, tabularNums: true },
  kpiValue: { fontFamily: 'JetBrainsMono-Bold', fontSize: 24, lineHeight: 28, tabularNums: true },
  dishLine: { fontFamily: 'PlusJakartaSans-Bold', fontSize: 17, lineHeight: 22 },
  modifierLine: { fontFamily: 'Inter-SemiBold', fontSize: 15, lineHeight: 20 },
  ctaPrimary: { fontFamily: 'PlusJakartaSans-ExtraBold', fontSize: 17, lineHeight: 22 },
  body: { fontFamily: 'Inter-Medium', fontSize: 14, lineHeight: 20 },
  badge: { fontFamily: 'Inter-Bold', fontSize: 12, lineHeight: 16 },
} as const;

export const KDS_PALETTES = {
  dark: {
    mode: 'dark' as const,
    bg: {
      canvas: '#0B0F14',
      surface: '#131A22',
      surfaceElevated: '#1B2430',
      surfaceSubtle: '#232E3D',
      scrim: 'rgba(11, 15, 20, 0.78)',
    },
    text: {
      primary: '#F8FAFC',    // 18.37:1 on canvas, 16.75:1 on surface
      secondary: '#CBD5E1',  // 11.80:1 on surface
      tertiary: '#A8B5C8',   // 8.43:1 on surface
    },
    border: {
      subtle: '#2D3A4B',
      highContrast: '#64748B',
      focusRing: '#38BDF8',
    },
    cta: {
      bumpBg: '#34D399',
      bumpText: '#052E16',   // 7.75:1 AAA
      startBg: '#FBBF24',
      startText: '#0B0F14',  // 11.51:1 AAA
      dangerBg: '#991B1B',
      dangerText: '#FFFFFF', // 8.31:1 AAA
    },
    sla: {
      green: { border: '#10B981', badgeBg: '#052E16', badgeText: '#6EE7B7', icon: 'circle-check' },
      amber: { border: '#F59E0B', badgeBg: '#451A03', badgeText: '#FDE68A', icon: 'triangle-alert' },
      red: { border: '#EF4444', pulseAlt: '#FCA5A5', badgeBg: '#450A0A', badgeText: '#FECACA', icon: 'octagon-alert' },
      cyan: { border: '#22D3EE', badgeBg: '#083344', badgeText: '#A5F3FC', icon: 'radar' },
      blueHold: { border: '#38BDF8', badgeBg: '#082F49', badgeText: '#7DD3FC', icon: 'clock-pause' },
    },
  },
  sunGlareLight: {
    mode: 'sunGlareLight' as const,
    bg: {
      canvas: '#FFFFFF',
      surface: '#F1F5F9',
      surfaceElevated: '#E2E8F0',
      surfaceSubtle: '#CBD5E1',
      scrim: 'rgba(2, 6, 23, 0.72)',
    },
    text: {
      primary: '#020617',    // 20.17:1 on canvas, 18.41:1 on surface
      secondary: '#1E293B',  // 13.35:1 on surface
      tertiary: '#475569',   // 7.58:1 on canvas
    },
    border: {
      subtle: '#94A3B8',
      highContrast: '#0F172A',
      focusRing: '#0284C7',
    },
    cta: {
      bumpBg: '#065F46',
      bumpText: '#FFFFFF',   // 7.68:1 AAA
      startBg: '#B45309',
      startText: '#FFFFFF',
      dangerBg: '#991B1B',
      dangerText: '#FFFFFF',
    },
    sla: {
      green: { border: '#065F46', badgeBg: '#DCFCE7', badgeText: '#065F46', icon: 'circle-check' },
      amber: { border: '#B45309', badgeBg: '#FEF3C7', badgeText: '#78350F', icon: 'triangle-alert' },
      red: { border: '#991B1B', pulseAlt: '#DC2626', badgeBg: '#FEE2E2', badgeText: '#7F1D1D', icon: 'octagon-alert' },
      cyan: { border: '#0E7490', badgeBg: '#CFFAFE', badgeText: '#164E63', icon: 'radar' },
      blueHold: { border: '#0369A1', badgeBg: '#E0F2FE', badgeText: '#075985', icon: 'clock-pause' },
    },
  },
} as const;

export const KDS_CHANNEL_TOKENS = {
  D2C:          { label: 'D2C',       stripe: '#FB923C', badgeBg: '#3B1506', badgeText: '#FED7AA', code: 'KR' },
  ZOMATO:       { label: 'ZOMATO',    stripe: '#F43F5E', badgeBg: '#4C0519', badgeText: '#FDA4AF', code: 'Z'  },
  SWIGGY:       { label: 'SWIGGY',    stripe: '#F97316', badgeBg: '#3D1C02', badgeText: '#FDBA74', code: 'S'  },
  UBER_EATS:    { label: 'UBER EATS', stripe: '#4ADE80', badgeBg: '#052E16', badgeText: '#86EFAC', code: 'UE' },
  DOORDASH:     { label: 'DOORDASH',  stripe: '#EF4444', badgeBg: '#450A0A', badgeText: '#FCA5A5', code: 'DD' },
  ONDC:         { label: 'ONDC',      stripe: '#38BDF8', badgeBg: '#082F49', badgeText: '#7DD3FC', code: 'ON' },
  URBANPIPER:   { label: 'URBANPIPER',stripe: '#A78BFA', badgeBg: '#2E1065', badgeText: '#DDD6FE', code: 'UP' },
  WHATSAPP_POS: { label: 'WHATSAPP',  stripe: '#25D366', badgeBg: '#042F1E', badgeText: '#BBF7D0', code: 'WA' },
  PHONE_POS:    { label: 'PHONE POS', stripe: '#EAB308', badgeBg: '#422006', badgeText: '#FEF08A', code: 'PH' },
} as const;

export const KDS_VIRTUAL_BRAND_TOKENS = {
  brand_biryani:  { slug: 'nizam-dum-house', name: "Nizam's Dum House", accentHex: '#C26A1B', badgeBg: '#2E1906', badgeText: '#FDBA74', station: 'STATION_DUM_TANDOOR' },
  brand_burgers:  { slug: 'smash-and-stack', name: 'Smash & Stack',     accentHex: '#C83E2B', badgeBg: '#2D0C0C', badgeText: '#FCA5A5', station: 'STATION_GRILL_FRY'   },
  brand_asian:    { slug: 'wok-and-flame',   name: 'Wok & Flame',       accentHex: '#0D9488', badgeBg: '#042F2E', badgeText: '#5EEAD4', station: 'STATION_WOK'         },
  brand_desserts: { slug: 'sweet-vault',     name: 'Sweet Vault',       accentHex: '#B45309', badgeBg: '#291502', badgeText: '#FDE68A', station: 'STATION_COLD_DESSERT'},
} as const;
```

---

## 4. Ergonomics, Interaction State Matrix & Offline Resilience

### 4.1 Complete 8-State Matrix Across Core Interactive Components

Every interactive surface implements all 8 states explicitly so operators never hit frozen buttons, silent failures, or ambiguous progress:

| Component | `Default` | `Hover / Pressed` | `Focus-Visible` | `Active / Selected` | `Loading / Skeleton` | `Empty State` | `Validation Error` | `Server / Network Error` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **KDS Ticket Card & `64dp` `START`/`BUMP`** | `QUEUED` shows amber `START PREP`; `IN_PREP` shows emerald `BUMP READY` | Instant `0.97` scale feedback + high-contrast darkened fill (`100ms`) | `3dp` `#38BDF8` ring outside `2dp` gap | Optimistic fade-out (`<150ms` JSI SQLite write) -> opens `5s` Undo Snackbar | 4-card shimmer skeleton placeholders matching card aspect ratio on cold boot | `"All clear on [Station]! 0 active tickets"` + Next Held order ETA preview | Blocked if `LINE_CHEF` taps another station's ticket (`"Switch to [Station] or Manager PIN"`) | Ticket moves off active grid locally; queues `mutationId` in JSI SQLite with `"Pending Sync"` dot |
| **Smart Batch Bar** | Shows top aggregated SKU batch (`5x Fries across 3 orders`) + `FIRE / BUMP BATCH` | Highlighted `#FBBF24` accent fill + expanded linked order `#` pills | `3dp` `#38BDF8` outline around batch CTA | Atomically marks all linked order segments ready & lists all `#` in Undo toast | Collapses smoothly (`0dp`) when `< 2` matching un-customised items exist | Hidden cleanly (zero wasted vertical space) | `"1x No Salt separated"` guard badge prevents custom modifier contamination | Batched segment mutations queue atomically per `orderId` in SQLite |
| **Expo Seal Camera (`64dp`)** | Dashed emerald frame + `[1-TAP CAPTURE SEAL PHOTO]` | Camera shutter haptic + instant viewfinder launch | `3dp` `#38BDF8` outline | Displays compressed JPEG thumbnail (`<=300 KB`), `SEAL-XXXX`, & green `✓ VERIFIED` pill | Native compression spinner (`"Compressing & stripping EXIF..."`, `<600ms`) | Dashed placeholder `"Photo required before sealing"` | `409 SEAL_PHOTO_REQUIRED` banner pulses red if Seal pressed without photo | Saves compressed JPEG path locally in SQLite & displays `"Photo queued for S3 upload"` |
| **Rider Handover Keypad & QR** | 4 empty `56x64dp` OTP digit boxes + `[SCAN QR]` + disabled verify CTA | Keypad buttons invert luminance cleanly on touch | Focus advances automatically across OTP boxes | Verifies OTP/QR -> marks `RIDER_PICKED_UP` -> frees Rack `H-2` | Spinner inside `VERIFY HANDOVER` button (`"Verifying OTP..."`) | `"Assign Rack Slot first to unlock Handover"` | Red shake + `"OTP / QR Mismatch — Check Bag #"` (keeps rack locked) | Queues verified OTP locally if offline (`"Handover Saved Offline — Syncing"`) or offers Manager PIN override |
| **BOM Stock & Wastage Sheet** | Raw stock bars in integer `g`/`ml`/`pcs` + `[SCAN BARCODE]` + `[LOG WASTAGE]` | Row elevation bump + subtle border highlight | `3dp` `#38BDF8` focus box | Updates integer `milliUnits` immediately; triggers `<=2s` Auto-86 / Auto-Restore | Skeleton table rows (`6` lines) | `"No ingredients match filter"` + `"Clear Filters"` `56dp` button | `"Qty must be > 0"` or `"Select wastage reason code"` inline red message | Queues adjustment? **No** for unverified stock—shows `"Reconnect or Manager PIN override required"` for BOM conflict |
| **Manual WhatsApp / Phone POS** | Channel toggle + Brand tabs + Server GST preview (`₹0.00`) | Brand tab active underline + `+ ADD` pulse | `3dp` `#38BDF8` ring around active form field | Submits -> clears sheet -> announces `"Order #WA-214 sent to KDS & Printer"` | Disables `SUBMIT` + spinner `"Computing GST & Printing..."` | `"Tap items on left to build order"` | Highlights missing customer name/phone or `409 ITEM_UNAVAILABLE` (Auto-86'd mid-entry) | Preserves draft inputs in Zustand/MMKV + `"Network unreachable — Retry Submit"` banner |
| **Manager Phone Emergency Pause** | Outlined crimson card `[PAUSE KITCHEN 20 MINS]` | Confirmation sheet opens (`"Confirm 20-Min Pause?"`) | `3dp` `#38BDF8` border | Solid `#991B1B` countdown banner `"PAUSED — RESUMES IN 19:58 [RESUME EARLY]"` | Button spinner `"Broadcasting Pause to D2C & Aggregators..."` | N/A | `"Reason required to pause"` if blank | `"Pause failed — Retry now (Do not close)"` high-alert banner |

---

### 4.2 Ergonomics & Hardware Failure State Matrix

1. **Wet/Gloved Touch Geometry Rules (`KDS_ERGONOMICS`):**
   - **Minimum Target:** **`56dp x 56dp`** on all buttons, station tabs, rack cells, checklist rows, and keypad keys.
   - **Primary Actions:** **`64dp` height** (`START`, `BUMP READY`, `FIRE / BUMP BATCH`, `CAPTURE SEAL PHOTO`, `VERIFY HANDOVER`, `PAUSE KITCHEN`, `VOICE PTT`).
   - **Separation Gaps:** Minimum **`8dp`** horizontal spacing between adjacent controls; **`10–12dp`** vertical cushion separating destructive/reprint/86 buttons from the primary `64dp` Bump button.
   - **Zero Destructive Gestures:** Ticket bumping, 86'ing, and wastage logging NEVER use swipe-to-dismiss gestures (which trigger falsely from wet wipes on glass); explicit `Tap` + `Undo` / `Confirm` is mandatory.

2. **Offline SQLite Sync State Matrix (`US-KDS-601`):**
   - **Online (`connected`):** Green dot `[● ONLINE • 0ms | SQLite: 0]` in Top Bar.
   - **Offline (`disconnected`):** Persistent non-blocking amber bar directly under Top Bar: **`"⚠ OFFLINE MODE — Local JSI SQLite Queue Active (3 pending) • LAN/BT Print Still Works"`** (`#451A03` bg, `#FDE68A` text, `12.03:1`). Bumps, recalls, rack assignments, and LAN/BT prints keep working at **`<150ms`**.
   - **Reconnecting (`replaying`):** Cyan progress bar: **`"↻ RECONNECTING — Replaying 3 queued mutations & catching up missed tickets..."`** using idempotent `mutationId` + WebSocket `lastSequence`.

3. **Thermal Printer Jam / Paper-Out / Offline Recovery Sheet (`US-KDS-301` & `US-KDS-302`):**
   - Triggered automatically within **`2.5s`** when `DLE EOT 1..4` probe returns `PAPER_OUT`, `COVER_OPEN`, `CUTTER_JAM`, or TCP `9100` / BT SPP timeout.
   - **Persistent Top Alert Strip:** Red banner (`#991B1B` / `#FFFFFF`): **`"🖨 80mm TANDOOR PRINTER PAPER OUT — 2 KOTs Queued [VIEW / RETRY]"`**.
   - **Recovery Sheet Actions (`56dp` buttons, `8dp` gap):**
     - `[ ↻ RETRY ALL QUEUED (2) ]` — Replays exact same `printJobKey` values without creating duplicate prints.
     - `[ ⇄ REROUTE TO BACKUP PRINTER ]` — Routes pending queue to `Expo Master 80mm (192.168.1.40)` *(Requires `MANAGER`/`OWNER` PIN or `EXPO`)*.
     - `[ 🧪 RUN SIMULATOR MODE (DEV ONLY) ]` — Shown **only** when dev hardware simulator is explicitly active, badged `"SIMULATOR BUFFER"`.

4. **Accidental Bump `5s` 1-Tap Undo Recall Banner & Permanent Audit Recall Drawer (`US-KDS-103`):**
   - **Immediate `0–5s` Recovery:** Every tap bump or Voice bump renders a high-contrast floating bottom snackbar for **`5 seconds`**: **`"✓ Bumped #KR-4812 • [ UNDO (4s) ]"`** (`56dp` tap target, `#1B2430` bg, `#38BDF8` CTA).
   - **`<= 5 min` Self-Service Recall Drawer:** Tapping `[↺ RECALL LAST]` opens the sliding Recall Drawer showing the last 20 bumped tickets on that station with elapsed timer since bump; 1 tap restores the card to `IN_PREP` with a bright `"RECALLED"` badge.
   - **`> 5 min` / Post-Seal Audit Gate:** Tickets bumped `> 5 minutes` ago or already `PACKED_AND_SEALED` show a lock icon `[🔒 MANAGER PIN REQUIRED]` and prompt `StaffPinLockOverlay` + mandatory reason (`"Missed Item"`, `"Remake Required"`, `"Wrong Station Bump"`), writing an immutable `kds_audit_logs` entry.

---

### 4.3 UI Microcopy Catalog

| Context / Trigger | Exact UI Microcopy |
| :--- | :--- |
| **Primary Station Flow** | `"START PREP"` (`QUEUED`) -> `"BUMP READY"` (`IN_PREP`) -> `"FIRE CRISPY ITEMS"` (Rider near) -> `"MARK PACKED & SEALED"` (Expo) |
| **Empty Station Grid** | `"All caught up on Grill / Tandoor! 0 active tickets."` • Subtext: `"Next scheduled order #KR-4821 fires in 18:22."` |
| **Empty Held Drawer** | `"No scheduled orders waiting to fire."` |
| **Voice Bump Confirmation** | `"✓ Voice Bumped #KR-4812 — Tap UNDO within 5s"` |
| **Voice Unrecognized** | `"Didn't catch an order #. Try: 'Bump #4812' or 'Recall last'"` |
| **Line Chef 86 Request** | `"Flag Out of Stock?"` -> `"Send 1-tap 86 alert for Chicken Tikka to Expo & Manager?"` -> Confirmation: `"86 Alert Sent to Expo"` |
| **Manager 86 Confirm Dialog** | `"Mark Paneer Tikka 86'd Across All Channels?"` • Body: `"Disables 2 dishes across D2C, Zomato, Swiggy & ONDC within 2 seconds."` • `[CANCEL]` / `[CONFIRM AUTO-86]` |
| **Emergency Pause Dialog** | `"Pause Kitchen for 20 Minutes?"` • Body: `"New D2C & aggregator orders will be paused immediately. Active tickets stay on line."` • `[KEEP OPEN]` / `[PAUSE 20 MINS]` |
| **Seal Photo Required Error** | `"Tamper-Seal Photo Required (409): Capture bag photo before marking Packed & Sealed."` |
| **Handover OTP Error** | `"OTP / QR Mismatch — Verify bag #KR-4812 before releasing Rack H-2."` |
| **Offline Sync Banner** | `"OFFLINE MODE — Local Queue Active (3 pending) • Bumps & LAN prints continue normally"` |

---

## 5. Accessibility (WCAG 2.1 AA / AAA), Hardware Input & Motion/Audio Safety

1. **Colorblind Redundancy (Zero Color-Only Meaning):**
   - SLA status pairs colors with distinct shapes (`●` Green, `▲` Amber, `⯃` Red Overdue, `◈` Cyan Geofence, `◷` Blue Hold).
   - FSSAI Dietary Marks follow Prompt 1's strict geometry (`14x14dp` square + `●` Veg, `▲` Non-Veg, `●` Egg) with screen-reader text labels.
   - Channel sources always show both the `6dp` colored edge AND explicit channel text badge (`D2C`, `ZOMATO`, `SWIGGY`, etc.).
2. **External Keyboard, D-Pad & Bluetooth Barcode-Wedge Navigation:**
   - Every tablet control supports standard Android hardware focus traversal (`nextFocusForward` / `tabIndex`), highlighted by a **`3dp` `#38BDF8` focus ring** (`8.97:1` contrast on `#0B0F14`).
   - Physical USB/Bluetooth bump bars or keypads bind cleanly: `Enter`/`Space` activates focused `START`/`BUMP`, `1–6` switches Station tabs (`ALL`..`Expo`), `Ctrl+Z` / `Backspace` triggers `Recall Last`, and EAN-13 USB barcode scanners stream directly into `BarcodeStockReceivingModal` without tapping a text field.
3. **TalkBack / VoiceOver & `accessibilityLiveRegion` Semantics:**
   - New ticket arrivals & Geofenced Rider alerts announce via `accessibilityLiveRegion="assertive"` (`"New Zomato order #ZOM-902 for Smash and Stack"` / `"Rider 2 minutes away for order #KR-4812"`).
   - Live SLA clocks expose a throttled `accessibilityValue` every `30s` (never firing screen-reader chatter every `1s`).
   - Every Expo packaging row uses `accessibilityRole="checkbox"` and `accessibilityState={{ checked }}`.
4. **Reduced Motion (`AccessibilityInfo.isReduceMotionEnabled()`):**
   - When Reduced Motion is active on Android/iOS, the `1Hz` flashing border pulse on Red `OVERDUE` cards automatically degrades to a **static `4dp` high-contrast double border + solid `#991B1B` `!! OVERDUE` banner**, and modal transitions switch from spring slides to instant `150ms` cross-fades.
5. **Noisy Kitchen Exhaust Audio + Visual Redundancy:**
   - Audio chimes play via Android `KitchenAlertService.kt` (`AudioAttributes.USAGE_ALARM`) so Bluetooth headphones or lowered media volume never silence new KOT alerts, while simultaneous high-contrast visual flash/border badges ensure deaf or hearing-protected staff never miss an incoming or overdue ticket.

---

## 6. API & Data Dependencies Discovered During UX Mapping

Cross-checked against Prompt 1 (`packages/shared-contracts`) and `docs/pmo/08-kds-prd-and-hardware-assessment.md` (`US-KDS-101`–`602`):

1. **Ticket & Card Payload Fields Required on `KdsStationTicketDTO` Extensions (Strictly Additive/Optional):**
   - `sourceChannel` (`OrderChannel` enum across all 9 sources), `externalOrderId`, `pickupRackCode` (`H-1..H-4`, `B-1..B-4`), `allergens[]` summary per line item, `holdForRiderArrival: boolean`, `riderArrivalAlertedAt: string | null`, and `recalledAt` / `recallReason` badge flags.
2. **Smart Batching Key Integrity (`batching.ts`):**
   - Requires normalized `skuKey + modifierSignature` so custom exclusions (`* NO SALT`, `* NO ONION`) split cleanly into separate sub-rows instead of merging silently into standard batches.
3. **Thermal Print & Retry Spooler Contract (`POST /v1/kds/print-jobs`):**
   - Supports both direct Android tablet local spooling AND remote Manager Phone dispatch (`targetTerminalId`) keyed by idempotent `printJobKey` (`orderId:station:type:revision`).
4. **Expo Photo & Handover Gates:**
   - `POST /v1/kds/orders/:id/seal-photo` must persist `sealCode` (`SEAL-XXXX`) and `sealPhotoUrl` prior to `PACKED_AND_SEALED` (`409 SEAL_PHOTO_REQUIRED` guard).
   - Handover endpoint must free `pickup_rack_slots` atomically when `RIDER_PICKED_UP` commits and support `MANAGER`/`OWNER` PIN override reason codes (`CONTACTLESS_DROP`, `AGGREGATOR_NO_OTP`).
5. **Manager/Owner RBAC Redaction & AI Forecast Endpoint:**
   - `GET /v1/kds/analytics/kpis` must redact full Virtual Brand net profit/payout columns when `actorRole === 'MANAGER'` while exposing full P&L to `OWNER`.
   - `GET /v1/kds/forecasts` returns `modelMode: 'HEURISTIC_ML_READY' | 'ML_EXTERNAL'` alongside hourly predicted counts, recommended raw prep quantities, and confidence bands (`HIGH` / `MEDIUM`).
