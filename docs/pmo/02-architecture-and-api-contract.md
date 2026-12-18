# System Architecture & Locked Shared API / Real-Time Contract

**Document ID:** `ARCH-02`  
**Version:** `1.0`  
**Status:** Locked for Phase 3 Scaffolding & Phase 4 Parallel Implementation  
**Applies To:** Prompt 1 (`packages/shared-contracts`, `apps/api`, `apps/customer-app`) & Prompt 2 Readiness (`apps/kitchen-kds`)  
**Source Inputs:** [00-project-charter.md](./00-project-charter.md), [01-discovery-prd.md](./01-discovery-prd.md)

---

## 1. Monorepo & System Architecture

### 1.1 Workspace Layout (npm Workspaces)

```text
/
├── package.json                        # npm workspaces root ("packages/*", "apps/*"), shared scripts
├── tsconfig.base.json                  # Strict TS baseline (strict: true, noUncheckedIndexedAccess: true)
├── eslint.config.mjs                   # Flat ESLint config across TS, React Native, Fastify
├── docker-compose.yml                  # Optional prod-parity stack (API + Postgres 16 + Redis 7)
├── .github/
│   └── workflows/
│       └── ci.yml                      # Contract typecheck, unit/integration tests, lint, Expo config check
├── docs/
│   └── pmo/
│       ├── 00-project-charter.md
│       ├── 01-discovery-prd.md
│       ├── 02-architecture-and-api-contract.md   # THIS DOCUMENT (Deliverable 2)
│       ├── 03-ui-ux-design-spec.md
│       ├── 04-test-plan-and-qa-report.md
│       ├── 05-security-audit.md
│       └── 06-deployment-runbook.md
├── packages/
│   └── shared-contracts/               # Pure TS + Zod DTOs, WS/SSE events, money/GST/phone helpers
│       ├── package.json                # Exports ESM + CJS/TS types consumable by Node 24 & Metro
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── common.ts               # MoneyPaise, GstBreakdown, DietaryTag, SpiceLevel, Allergen, AddressTag
│           ├── auth.ts                 # AuthUser, AuthTokens, OTP request/verify schemas
│           ├── catalog.ts              # VirtualBrand, Menu, MenuCategory, MenuItem, Modifier*, ComboUpgrade
│           ├── cart.ts                 # Cart, CartLineItem, CartQuoteRequest/Response, LowTicketAddon
│           ├── order.ts                # Order, OrderBrandSegment, ScheduleSlot, TamperSealProof, RiderLiveSnapshot
│           ├── kds.ts                  # KdsStationTicketDTO, Auto86, KitchenLoad, HoldAndFire payloads
│           ├── wallet-support.ts       # WalletLedgerEntry, WalletSummary, SupportTicket
│           ├── address.ts              # SavedAddress, Create/Update schemas
│           ├── realtime.ts             # OrderStatusEvent & WS/SSE discriminated envelope union
│           ├── errors.ts               # Canonical ApiErrorEnvelope & error code registry
│           └── helpers/
│               ├── money.ts            # Integer paise formatting (en-IN), GST rounding math
│               └── phone.ts            # +91 E.164 normalization & validation
├── apps/
│   ├── api/                            # Shared Fastify REST + ws/SSE Hub + Outbox Worker + Adapters
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── server.ts               # Entrypoint (Fastify + ws upgrade + graceful shutdown)
│   │   │   ├── app.ts                  # App factory (injectable for Fastify.inject integration tests)
│   │   │   ├── config/env.ts           # Zod-validated runtime environment & adapter mode flags
│   │   │   ├── db/
│   │   │   │   ├── client.ts           # Repository DbClient interface
│   │   │   │   ├── sqlite-client.ts    # Zero-daemon Node 24 built-in `node:sqlite` implementation
│   │   │   │   ├── postgres-client.ts  # Production pg/Drizzle adapter stub & migration parity
│   │   │   │   ├── migrations/         # Deterministic SQL migrations (001_init.sql, ...)
│   │   │   │   └── seed.ts             # Flagship pod + 4 virtual brands + menus + coupons + KDS operator
│   │   │   ├── modules/
│   │   │   │   ├── auth/               # +91 OTP challenges, lockout, rotating JWT refresh sessions
│   │   │   │   ├── catalog/            # Home feed, brand menus, unified cross-brand search
│   │   │   │   ├── pricing/            # Authoritative CartQuote, GST, best-coupon, wallet cap engine
│   │   │   │   ├── orders/             # Checkout idempotency, state machine, reorder, scheduled slots
│   │   │   │   ├── payments/           # Razorpay order/confirm/HMAC webhook + sandbox confirm
│   │   │   │   ├── kds/                # Station tickets, Auto-86, load ETA, seal photo, rider pings, hold-fire
│   │   │   │   ├── addresses/          # Serviceability Haversine validation & CRUD
│   │   │   │   ├── wallet/             # Atomic two-bucket ledger (REFUND_CREDIT + LOYALTY_COIN)
│   │   │   │   ├── support/            # Self-service claim evaluator & auto-credit cap enforcer
│   │   │   │   ├── media/              # Seal/support image validation & local/S3 object adapter
│   │   │   │   └── realtime/           # Outbox dispatcher, ws Hub, SSE fallback, channel RBAC
│   │   │   └── adapters/               # Razorpay, SMS OTP, WhatsApp Cloud API, FCM/APNs, Maps/ETA
│   │   └── test/
│   ├── customer-app/                   # Expo Prebuild (CNG) + Expo Router + RN New Architecture
│   │   ├── package.json
│   │   ├── app.config.ts               # Expo CNG config (newArchEnabled: true, permissions, plugins)
│   │   ├── tsconfig.json
│   │   ├── app/                        # Expo Router file-based navigation
│   │   │   ├── _layout.tsx             # Root providers (QueryClient, Theme, WS client, SafeArea, GestureHandler)
│   │   │   ├── (auth)/                 # +91 phone & 6-digit OTP verification modal/stack
│   │   │   ├── (tabs)/                 # Home, Search, Orders, Wallet/Profile
│   │   │   ├── brand/[slug].tsx        # Dynamic themed Virtual Brand Storefront
│   │   │   ├── cart.tsx                # Multi-brand grouped cart + best-coupon + add-ons + slots
│   │   │   ├── checkout.tsx            # India multi-rail payment + itemized GST split
│   │   │   ├── tracking/[orderId].tsx  # Live 6-stage KDS tracker, Seal badge, Rider map, 4-digit OTP, Invoice
│   │   │   ├── addresses/              # Map pinning + Home/Work/Hostel tag editor
│   │   │   └── support/[orderId].tsx   # Self-service issue & instant credit flow
│   │   └── src/
│   │       ├── api/                    # Typed Fetch client + TanStack Query hooks + SecureStore token refresh
│   │       ├── state/                  # Zustand stores + MMKV synchronous persistence
│   │       ├── realtime/               # WS client (with SSE/polling fallback & reconnect catch-up)
│   │       ├── theme/                  # Light/Dark tokens + dynamic brand accent overrides
│   │       └── components/             # FlashList cards, DishCustomizerSheet, FSSAI badges, SealModal
│   └── kitchen-kds/                    # RESERVED FOR PROMPT 2 (empty placeholder README only in Prompt 1)
└── scripts/                            # Workspace verification & dev helpers
```

> **Prompt 2 Boundary Enforcement:** In Prompt 1, `apps/kitchen-kds` contains only a placeholder `README.md` (not an executable app or workspace package). All KDS DTOs (`packages/shared-contracts`) and KDS API/WebSocket routes (`apps/api/src/modules/kds`) are built, tested, and simulated in Prompt 1 so `apps/kitchen-kds` attaches directly in Prompt 2 with zero contract changes.

---

### 1.2 Technology Stack & React Native New Architecture Alignment

| Layer | Chosen Technology | Architectural Role & Alignment Rationale |
| :--- | :--- | :--- |
| **Mobile Runtime** | **Expo Prebuild (CNG) + Development Builds + Expo Router v4+** | Continuous Native Generation (`app.config.ts` -> generated `ios/` & `android/`) avoids brittle manual Xcode/Gradle drift while enabling native modules (`react-native-mmkv`, `react-native-maps`, UPI intent linking). |
| **RN Architecture** | **React Native New Architecture (`newArchEnabled: true`) + Hermes** | **Fabric** synchronous layout eliminates blank FlashList cells during fast multi-brand scrolling; **TurboModules + JSI** enable zero-bridge overhead for `MMKV`, `Reanimated 3`, and `Gesture Handler`; **Hermes** bytecode precompilation meets the `< 2.0s` cold-start target on mid-range Android. |
| **List & Media Perf** | **`@shopify/flash-list` + `expo-image`** | View-cell recycling + disk/memory image caching sustains `60 fps` across 100+ dishes with FSSAI badges and brand headers. |
| **Client State & Cache** | **TanStack Query v5 + Zustand v5 + `react-native-mmkv` + `expo-secure-store`** | **TanStack Query** manages server catalog, quotes, and orders (refetch on reconnect/focus). **Zustand + MMKV (JSI)** persists the local multi-brand cart synchronously across offline drops/force-kills. **`expo-secure-store`** (Keychain / Android Keystore) isolates JWT access/refresh tokens exclusively from plaintext MMKV. |
| **Shared Contracts** | **TypeScript 5.x (`strict: true`) + Zod** | Single canonical runtime validator & static type package (`packages/shared-contracts`) imported by `apps/api`, `apps/customer-app`, and future `apps/kitchen-kds`. |
| **Backend Server** | **Node.js 24 LTS + Fastify + `ws` + Pino** | Fastify provides low-overhead schema-driven routing, built-in structured Pino JSON logs with correlation IDs, and clean `.inject()` testability. `ws` attaches directly to Fastify's HTTP server with an SSE (`/v1/realtime/sse`) fallback for restrictive mobile carrier proxies. |
| **Persistence** | **Repository Pattern: Node 24 `node:sqlite` (Local/CI) -> PostgreSQL + Redis (Prod)** | Node 24's built-in `node:sqlite` (`DatabaseSync`) provides ACID transactions (`BEGIN IMMEDIATE`), zero native compilation (`node-gyp`), and zero external daemon friction in local dev/CI. Production swaps in `PostgresClient` (`pg`) + `RedisPubSub` behind identical repository and event-bus interfaces. |

---

### 1.3 System Architecture & Data-Flow Diagram

```mermaid
flowchart LR
    subgraph Mobile["Customer Mobile App (apps/customer-app)"]
        UI["Expo Router UI + Fabric + FlashList"]
        MMKV["Zustand + MMKV Cart (Offline JSI)"]
        SEC["Expo SecureStore (Keychain / Keystore JWT)"]
        TQ["TanStack Query + WS/SSE Client"]
        UI <--> MMKV
        UI <--> TQ
        TQ <--> SEC
    end

    subgraph KDS["Kitchen Ops Layer"]
        SIM["Prompt 1 QA & KDS/Rider Simulators"]
        KDSAPP["Prompt 2: Kitchen KDS App (apps/kitchen-kds - Reserved)"]
    end

    subgraph Backend["Shared Backend (apps/api - Fastify + ws)"]
        REST["REST API (/v1/*) + RBAC + Idempotency"]
        PRICING["Authoritative Pricing / GST / Coupon / Wallet Engine"]
        SCHED["Hold-and-Fire Scheduler"]
        HUB["Real-Time WS & SSE Hub (Channel AuthZ)"]
        OUTBOX["Transactional Outbox Worker"]
        REST --> PRICING
        REST --> SCHED
        OUTBOX --> HUB
    end

    subgraph Persistence["Persistence & Event Backbone"]
        DB[("SQLite node:sqlite (Dev/CI) / PostgreSQL 16 (Prod)")]
        REDIS[("In-Memory Bus (Dev) / Redis PubSub (Prod Multi-Node)")]
        OUTBOX <--> REDIS
        REDIS <--> HUB
        REST <--> DB
        PRICING <--> DB
        SCHED <--> DB
        OUTBOX <--> DB
    end

    subgraph External["External Service Adapters (Live / Sandbox)"]
        RZP["Razorpay + UPI Intent + HMAC Webhooks"]
        SMS["SMS OTP Gateway (MSG91 / Twilio +91)"]
        WA["Meta WhatsApp Cloud API"]
        PUSH["Expo Push (FCM / APNs)"]
        MAPS["Maps / Haversine / Distance Matrix"]
        MEDIA["Object Storage (Local Disk / S3 CDN)"]
    end

    TQ -- "HTTPS REST + Bearer JWT" --> REST
    TQ <-- "WSS / SSE Real-Time Events" --> HUB
    SIM -- "KDS_OPERATOR JWT" --> REST
    KDSAPP -. "Prompt 2 Plug-in" .-> REST
    KDSAPP <-. "WSS KDS Station Feed" .-> HUB

    REST --> RZP
    RZP -- "Signed Webhook POST" --> REST
    REST --> SMS
    REST --> MAPS
    REST --> MEDIA
    OUTBOX --> WA
    OUTBOX --> PUSH
```

#### Real-Time Checkout & Kitchen Sync Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer App
    participant API as Fastify API
    participant DB as SQLite / Postgres + Outbox
    participant RZP as Razorpay / UPI
    participant KDS as KDS / Simulator
    participant Hub as WS/SSE Hub

    Customer->>API: POST /v1/cart/quote (items, coupon, applyWallet, addressId)
    API->>DB: Read live prices, Auto-86 flags, coupons, wallet balances
    API-->>Customer: 200 CartQuoteResponse (authoritative paise & GST breakdown)

    Customer->>API: POST /v1/orders (Idempotency-Key, quoteHash, paymentMethod)
    API->>DB: BEGIN TX -> Lock slot, verify in-stock, reserve wallet, insert Order + Outbox
    API->>RZP: Create Razorpay Order / UPI Intent (or Sandbox)
    API-->>Customer: 201 Order (PENDING_PAYMENT) + paymentSession

    RZP->>API: POST /v1/payments/razorpay/webhook (X-Razorpay-Signature)
    API->>API: timingSafeEqual(HMAC-SHA256(rawBody))
    API->>DB: BEGIN TX -> Re-check Auto-86; set ORDER_ACCEPTED (or SCHEDULED_HELD) + Outbox(KDS_NEW_TICKET, ORDER_STATUS_UPDATED)
    DB-->>Hub: Outbox triggers broadcast
    Hub-->>KDS: KDS_NEW_TICKET (station queue updated)
    Hub-->>Customer: ORDER_STATUS_UPDATED (ORDER_ACCEPTED)

    KDS->>API: POST /v1/kds/orders/:id/seal-photo + milestone (PACKED_AND_SEALED)
    API->>DB: BEGIN TX -> Persist sealPhotoUrl + Outbox(ORDER_STATUS_UPDATED)
    Hub-->>Customer: ORDER_STATUS_UPDATED (Tamper Seal Verified Badge)
```

---

## 2. Database Schema & ERD

### 2.1 Dual-Engine Persistence Strategy (`node:sqlite` -> PostgreSQL)

1. **Local Development & CI (`DB_DRIVER=sqlite`, default):** Uses Node 24 built-in `node:sqlite` (`DatabaseSync`) in WAL mode (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`). Zero external DB process and zero C++ native addon compilation are required to boot `apps/api` or run the full integration suite.
2. **Production Multi-Instance (`DB_DRIVER=postgres`):** Identical repository interfaces execute parameterized PostgreSQL 16 SQL (`$1, $2...`) inside `BEGIN ISOLATION LEVEL READ COMMITTED` with `SELECT ... FOR UPDATE` row locks on `orders`, `wallet_ledger`, and `idempotency_keys`, paired with `RedisPubSub` for cross-pod WebSocket fanout.
3. **Type Conventions Across Engines:**
   - **IDs:** TEXT / UUIDv4 or ULID strings (`id TEXT PRIMARY KEY`).
   - **Money:** `INTEGER` (64-bit signed integer paise; PostgreSQL uses `BIGINT` / `INTEGER`). Never `REAL`/`FLOAT`.
   - **Timestamps:** ISO-8601 UTC `TEXT` in SQLite (`2026-12-17T14:30:00.000Z`), `TIMESTAMPTZ` in PostgreSQL.
   - **Booleans:** `INTEGER` (`0`/`1`) in SQLite, `BOOLEAN` in PostgreSQL, mapped cleanly to TypeScript `boolean` in repositories.
   - **Structured Metadata:** `TEXT` (valid JSON) in SQLite, `JSONB` in PostgreSQL.

### 2.2 Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    KITCHEN_PODS ||--o{ VIRTUAL_BRANDS : hosts
    KITCHEN_PODS ||--o{ MENU_ITEMS : stocks
    KITCHEN_PODS ||--o{ ORDERS : fulfills

    VIRTUAL_BRANDS ||--o{ MENU_CATEGORIES : organizes
    VIRTUAL_BRANDS ||--o{ MENU_ITEMS : serves
    MENU_CATEGORIES ||--o{ MENU_ITEMS : groups
    MENU_ITEMS ||--o{ MODIFIER_GROUPS : customizes
    MODIFIER_GROUPS ||--o{ MODIFIER_OPTIONS : offers
    MENU_ITEMS ||--o| COMBO_OFFERS : upgrades_to

    USERS ||--o{ SESSIONS : holds
    USERS ||--o{ ADDRESSES : saves
    USERS ||--o{ ORDERS : places
    USERS ||--o{ WALLET_LEDGER : owns
    USERS ||--o{ SUPPORT_TICKETS : raises

    ORDERS ||--o{ ORDER_BRAND_GROUPS : splits_into
    ORDER_BRAND_GROUPS ||--o{ ORDER_ITEMS : contains
    ORDERS ||--o{ ORDER_ITEMS : contains
    ORDERS ||--o{ ORDER_STATUS_HISTORY : logs
    ORDERS ||--o{ WALLET_LEDGER : settles
    ORDERS ||--o{ SUPPORT_TICKETS : references

    IDEMPOTENCY_KEYS }o..|| USERS : scopes_to
    OUTBOX_EVENTS }o..o| ORDERS : emits_for
```

### 2.3 Canonical Table Definitions (All 20 Core Tables + Supporting Tables)

| # | Table | Primary Key & Foreign Keys | Columns & Types | Constraints & Indexes |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `users` | `PK (id)`<br>`FK (assigned_kitchen_id) -> kitchen_pods(id)` | `id TEXT`, `phone_e164 TEXT NOT NULL`, `name TEXT`, `email TEXT`, `role TEXT NOT NULL`, `assigned_kitchen_id TEXT`, `assigned_prep_station TEXT`, `whatsapp_opt_in INTEGER NOT NULL DEFAULT 0`, `push_opt_in INTEGER NOT NULL DEFAULT 1`, `is_active INTEGER NOT NULL DEFAULT 1`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` | `UNIQUE(phone_e164)`<br>`CHECK(role IN ('CUSTOMER','KDS_OPERATOR','SUPPORT_ADMIN'))`<br>`INDEX idx_users_role (role)` |
| **2** | `otp_challenges` | `PK (id)` | `id TEXT`, `phone_e164 TEXT NOT NULL`, `otp_hash TEXT NOT NULL`, `otp_salt TEXT NOT NULL`, `attempt_count INTEGER NOT NULL DEFAULT 0`, `locked_until TEXT`, `expires_at TEXT NOT NULL`, `consumed_at TEXT`, `ip_address TEXT`, `created_at TEXT NOT NULL` | `INDEX idx_otp_phone_created (phone_e164, created_at DESC)`<br>`INDEX idx_otp_expires (expires_at)` |
| **3** | `sessions` | `PK (id)`<br>`FK (user_id) -> users(id)` | `id TEXT`, `user_id TEXT NOT NULL`, `token_family_id TEXT NOT NULL`, `refresh_token_hash TEXT NOT NULL`, `device_info TEXT`, `expires_at TEXT NOT NULL`, `revoked_at TEXT`, `replaced_by_session_id TEXT`, `created_at TEXT NOT NULL` | `UNIQUE(refresh_token_hash)`<br>`INDEX idx_sessions_user (user_id)`<br>`INDEX idx_sessions_family (token_family_id)` |
| **4** | `addresses` | `PK (id)`<br>`FK (user_id) -> users(id)` | `id TEXT`, `user_id TEXT NOT NULL`, `tag TEXT NOT NULL`, `label TEXT NOT NULL`, `flat_room_floor TEXT NOT NULL`, `building_hostel_name TEXT NOT NULL`, `street_landmark TEXT NOT NULL`, `pin_code TEXT NOT NULL`, `city TEXT NOT NULL`, `lat REAL NOT NULL`, `lng REAL NOT NULL`, `contactless_instruction TEXT`, `distance_km REAL NOT NULL`, `is_serviceable INTEGER NOT NULL`, `is_default INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` | `CHECK(tag IN ('HOME','WORK','HOSTEL','OTHER'))`<br>`INDEX idx_addresses_user (user_id, is_default DESC)` |
| **5** | `kitchen_pods` | `PK (id)` | `id TEXT`, `name TEXT NOT NULL`, `legal_entity_name TEXT NOT NULL`, `gstin TEXT NOT NULL`, `fssai_license_number TEXT NOT NULL`, `address_line TEXT NOT NULL`, `city TEXT NOT NULL`, `lat REAL NOT NULL`, `lng REAL NOT NULL`, `service_radius_km REAL NOT NULL`, `base_prep_minutes INTEGER NOT NULL`, `high_load_ticket_threshold INTEGER NOT NULL`, `high_load_extra_minutes INTEGER NOT NULL`, `max_orders_per_slot INTEGER NOT NULL`, `is_active INTEGER NOT NULL DEFAULT 1`, `created_at TEXT NOT NULL` | `CHECK(service_radius_km > 0)` |
| **6** | `virtual_brands` | `PK (id)`<br>`FK (kitchen_id) -> kitchen_pods(id)` | `id TEXT`, `kitchen_id TEXT NOT NULL`, `slug TEXT NOT NULL`, `name TEXT NOT NULL`, `tagline TEXT NOT NULL`, `cuisine_summary TEXT NOT NULL`, `theme_tokens_json TEXT NOT NULL`, `prep_station TEXT NOT NULL`, `logo_url TEXT NOT NULL`, `banner_url TEXT NOT NULL`, `is_open INTEGER NOT NULL DEFAULT 1`, `opens_at TEXT`, `rating_avg REAL NOT NULL`, `rating_count INTEGER NOT NULL`, `manual_load_delay_minutes INTEGER NOT NULL DEFAULT 0`, `sort_order INTEGER NOT NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` | `UNIQUE(slug)`<br>`INDEX idx_brands_kitchen (kitchen_id, sort_order)` |
| **7** | `menu_categories` | `PK (id)`<br>`FK (brand_id) -> virtual_brands(id)` | `id TEXT`, `brand_id TEXT NOT NULL`, `name TEXT NOT NULL`, `description TEXT`, `sort_order INTEGER NOT NULL`, `is_active INTEGER NOT NULL DEFAULT 1` | `INDEX idx_categories_brand (brand_id, sort_order)` |
| **8** | `menu_items` | `PK (id)`<br>`FK (kitchen_id) -> kitchen_pods(id)`<br>`FK (brand_id) -> virtual_brands(id)`<br>`FK (category_id) -> menu_categories(id)` | `id TEXT`, `kitchen_id TEXT NOT NULL`, `brand_id TEXT NOT NULL`, `category_id TEXT NOT NULL`, `slug TEXT NOT NULL`, `name TEXT NOT NULL`, `description TEXT NOT NULL`, `image_url TEXT NOT NULL`, `base_price_paise INTEGER NOT NULL`, `fssai_mark TEXT NOT NULL`, `dietary_tags_json TEXT NOT NULL`, `spice_level TEXT NOT NULL`, `allergens_json TEXT NOT NULL`, `macros_json TEXT NOT NULL`, `prep_minutes INTEGER NOT NULL`, `ingredient_key TEXT`, `is_bestseller INTEGER NOT NULL DEFAULT 0`, `is_low_ticket_addon INTEGER NOT NULL DEFAULT 0`, `is_available INTEGER NOT NULL DEFAULT 1`, `auto86_reason TEXT`, `auto86_updated_at TEXT`, `sort_order INTEGER NOT NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` | `UNIQUE(brand_id, slug)`<br>`CHECK(base_price_paise >= 0)`<br>`CHECK(fssai_mark IN ('VEG','NON_VEG','EGG'))`<br>`INDEX idx_items_brand_cat (brand_id, category_id, sort_order)`<br>`INDEX idx_items_ingredient (kitchen_id, ingredient_key)`<br>`INDEX idx_items_addons (kitchen_id, is_low_ticket_addon, is_available)` |
| **9** | `modifier_groups` | `PK (id)`<br>`FK (menu_item_id) -> menu_items(id)` | `id TEXT`, `menu_item_id TEXT NOT NULL`, `title TEXT NOT NULL`, `selection_type TEXT NOT NULL`, `min_select INTEGER NOT NULL`, `max_select INTEGER NOT NULL`, `sort_order INTEGER NOT NULL` | `CHECK(selection_type IN ('SINGLE','MULTI'))`<br>`CHECK(min_select >= 0 AND max_select >= min_select)`<br>`INDEX idx_mod_groups_item (menu_item_id, sort_order)` |
| **10** | `modifier_options` | `PK (id)`<br>`FK (group_id) -> modifier_groups(id)` | `id TEXT`, `group_id TEXT NOT NULL`, `name TEXT NOT NULL`, `price_delta_paise INTEGER NOT NULL`, `fssai_mark TEXT NOT NULL`, `ingredient_key TEXT`, `is_default INTEGER NOT NULL DEFAULT 0`, `is_available INTEGER NOT NULL DEFAULT 1`, `auto86_reason TEXT`, `auto86_updated_at TEXT`, `sort_order INTEGER NOT NULL` | `CHECK(price_delta_paise >= 0)`<br>`INDEX idx_mod_opts_group (group_id, sort_order)`<br>`INDEX idx_mod_opts_ingredient (ingredient_key)` |
| **11** | `combo_offers` | `PK (id)`<br>`FK (menu_item_id) -> menu_items(id)` | `id TEXT`, `menu_item_id TEXT NOT NULL`, `title TEXT NOT NULL`, `subtitle TEXT NOT NULL`, `included_side_name TEXT NOT NULL`, `included_drink_name TEXT NOT NULL`, `bundle_price_delta_paise INTEGER NOT NULL`, `standalone_total_paise INTEGER NOT NULL`, `ingredient_key TEXT`, `is_available INTEGER NOT NULL DEFAULT 1`, `auto86_reason TEXT`, `auto86_updated_at TEXT` | `UNIQUE(menu_item_id)`<br>`CHECK(bundle_price_delta_paise >= 0 AND standalone_total_paise >= bundle_price_delta_paise)` |
| **12** | `coupons` | `PK (id)` | `id TEXT`, `code TEXT NOT NULL`, `title TEXT NOT NULL`, `description TEXT NOT NULL`, `discount_type TEXT NOT NULL`, `discount_value INTEGER NOT NULL`, `max_discount_paise INTEGER NOT NULL`, `min_order_paise INTEGER NOT NULL`, `min_distinct_brands INTEGER NOT NULL DEFAULT 1`, `valid_from TEXT NOT NULL`, `valid_until TEXT NOT NULL`, `max_uses_per_user INTEGER NOT NULL`, `is_active INTEGER NOT NULL DEFAULT 1` | `UNIQUE(code)`<br>`CHECK(discount_type IN ('FLAT_PAISE','PERCENT'))`<br>`INDEX idx_coupons_active (is_active, valid_from, valid_until)` |
| **13** | `orders` | `PK (id)`<br>`FK (kitchen_id) -> kitchen_pods(id)`<br>`FK (user_id) -> users(id)` | `id TEXT`, `order_number TEXT NOT NULL`, `kitchen_id TEXT NOT NULL`, `user_id TEXT NOT NULL`, `group_session_id TEXT`, `status TEXT NOT NULL`, `payment_method TEXT NOT NULL`, `payment_status TEXT NOT NULL`, `gateway_order_id TEXT`, `gateway_payment_id TEXT`, `delivery_timing TEXT NOT NULL`, `slot_id TEXT`, `slot_window_label TEXT`, `slot_start_at TEXT`, `slot_end_at TEXT`, `fire_at TEXT`, `hold_status TEXT NOT NULL`, `kds_ticket_state TEXT NOT NULL`, `food_subtotal_paise INTEGER NOT NULL`, `coupon_code TEXT`, `coupon_discount_paise INTEGER NOT NULL`, `taxable_food_paise INTEGER NOT NULL`, `cgst_food_paise INTEGER NOT NULL`, `sgst_food_paise INTEGER NOT NULL`, `food_gst_paise INTEGER NOT NULL`, `packaging_fee_paise INTEGER NOT NULL`, `cgst_packaging_paise INTEGER NOT NULL`, `sgst_packaging_paise INTEGER NOT NULL`, `packaging_gst_paise INTEGER NOT NULL`, `delivery_fee_paise INTEGER NOT NULL`, `cgst_delivery_paise INTEGER NOT NULL`, `sgst_delivery_paise INTEGER NOT NULL`, `delivery_gst_paise INTEGER NOT NULL`, `wallet_refund_used_paise INTEGER NOT NULL`, `wallet_loyalty_used_paise INTEGER NOT NULL`, `grand_total_paise INTEGER NOT NULL`, `address_snapshot_json TEXT NOT NULL`, `contactless_instruction TEXT`, `delivery_otp TEXT NOT NULL`, `delivery_otp_verified_at TEXT`, `seal_code TEXT`, `seal_photo_url TEXT`, `sealed_at TEXT`, `sealed_by_operator_id TEXT`, `rider_snapshot_json TEXT`, `loyalty_settled_at TEXT`, `estimated_delivery_at TEXT`, `delivered_at TEXT`, `cancelled_at TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` | `UNIQUE(order_number)`<br>`UNIQUE(gateway_payment_id)` (partial where non-null)<br>`INDEX idx_orders_user_created (user_id, created_at DESC)`<br>`INDEX idx_orders_kds_queue (kitchen_id, status, kds_ticket_state, fire_at)`<br>`INDEX idx_orders_slot_capacity (kitchen_id, slot_id, status)`<br>`INDEX idx_orders_gateway_order (gateway_order_id)` |
| **14** | `order_brand_groups` | `PK (id)`<br>`FK (order_id) -> orders(id)`<br>`FK (brand_id) -> virtual_brands(id)` | `id TEXT`, `order_id TEXT NOT NULL`, `brand_id TEXT NOT NULL`, `brand_slug TEXT NOT NULL`, `brand_name TEXT NOT NULL`, `brand_accent_hex TEXT NOT NULL`, `prep_station TEXT NOT NULL`, `kds_ticket_state TEXT NOT NULL`, `brand_subtotal_paise INTEGER NOT NULL`, `station_eta_minutes INTEGER NOT NULL`, `started_at TEXT`, `ready_at TEXT` | `UNIQUE(order_id, brand_id)`<br>`INDEX idx_obg_station (prep_station, kds_ticket_state)` |
| **15** | `order_items` | `PK (id)`<br>`FK (order_id) -> orders(id)`<br>`FK (order_brand_group_id) -> order_brand_groups(id)`<br>`FK (menu_item_id) -> menu_items(id)` | `id TEXT`, `order_id TEXT NOT NULL`, `order_brand_group_id TEXT NOT NULL`, `menu_item_id TEXT NOT NULL`, `item_name_snapshot TEXT NOT NULL`, `fssai_mark TEXT NOT NULL`, `quantity INTEGER NOT NULL`, `selected_modifiers_json TEXT NOT NULL`, `combo_offer_id TEXT`, `combo_title_snapshot TEXT`, `unit_price_paise INTEGER NOT NULL`, `line_total_paise INTEGER NOT NULL`, `special_instructions TEXT` | `CHECK(quantity > 0 AND unit_price_paise >= 0)`<br>`INDEX idx_order_items_order (order_id)` |
| **16** | `order_status_history` | `PK (id)`<br>`FK (order_id) -> orders(id)` | `id TEXT`, `order_id TEXT NOT NULL`, `from_status TEXT`, `to_status TEXT NOT NULL`, `actor_user_id TEXT`, `actor_role TEXT NOT NULL`, `note TEXT`, `metadata_json TEXT`, `occurred_at TEXT NOT NULL` | `INDEX idx_osh_order (order_id, occurred_at ASC)` |
| **17** | `wallet_ledger` | `PK (id)`<br>`FK (user_id) -> users(id)`<br>`FK (order_id) -> orders(id)`<br>`FK (support_ticket_id) -> support_tickets(id)` | `id TEXT`, `user_id TEXT NOT NULL`, `order_id TEXT`, `support_ticket_id TEXT`, `bucket TEXT NOT NULL`, `entry_type TEXT NOT NULL`, `delta_paise INTEGER NOT NULL`, `balance_after_bucket_paise INTEGER NOT NULL`, `idempotency_ref TEXT`, `description TEXT NOT NULL`, `expires_at TEXT`, `created_at TEXT NOT NULL` | `UNIQUE(idempotency_ref)` (partial where non-null)<br>`CHECK(bucket IN ('REFUND_CREDIT','LOYALTY_COIN'))`<br>`CHECK(entry_type IN ('EARN','REDEEM','SUPPORT_CREDIT','EXPIRED','REVERSAL'))`<br>`CHECK(balance_after_bucket_paise >= 0)`<br>`INDEX idx_wallet_user_created (user_id, created_at DESC)`<br>`INDEX idx_wallet_user_bucket (user_id, bucket, created_at DESC)` |
| **18** | `support_tickets` | `PK (id)`<br>`FK (user_id) -> users(id)`<br>`FK (order_id) -> orders(id)` | `id TEXT`, `user_id TEXT NOT NULL`, `order_id TEXT NOT NULL`, `category TEXT NOT NULL`, `affected_item_ids_json TEXT NOT NULL`, `description TEXT NOT NULL`, `photo_url TEXT`, `claimed_amount_paise INTEGER NOT NULL`, `approved_credit_paise INTEGER NOT NULL DEFAULT 0`, `status TEXT NOT NULL`, `resolution_note TEXT`, `created_at TEXT NOT NULL`, `resolved_at TEXT` | `UNIQUE(order_id, category)`<br>`CHECK(status IN ('AUTO_CREDITED','ESCALATED_FOR_REVIEW','RESOLVED','REJECTED'))`<br>`INDEX idx_support_user_30d (user_id, status, created_at DESC)` |
| **19** | `idempotency_keys` | `PK (id)` | `id TEXT`, `scope TEXT NOT NULL`, `endpoint TEXT NOT NULL`, `idempotency_key TEXT NOT NULL`, `request_hash TEXT NOT NULL`, `status TEXT NOT NULL`, `response_status_code INTEGER`, `response_body_json TEXT`, `created_at TEXT NOT NULL`, `expires_at TEXT NOT NULL` | `UNIQUE(scope, endpoint, idempotency_key)`<br>`INDEX idx_idem_expires (expires_at)` |
| **20** | `outbox_events` | `PK (id)` | `id TEXT`, `sequence_no INTEGER NOT NULL`, `event_type TEXT NOT NULL`, `aggregate_type TEXT NOT NULL`, `aggregate_id TEXT NOT NULL`, `kitchen_id TEXT NOT NULL`, `order_id TEXT`, `user_id TEXT`, `prep_station TEXT`, `correlation_id TEXT NOT NULL`, `payload_json TEXT NOT NULL`, `status TEXT NOT NULL DEFAULT 'PENDING'`, `attempts INTEGER NOT NULL DEFAULT 0`, `published_at TEXT`, `created_at TEXT NOT NULL` | `UNIQUE(sequence_no)`<br>`INDEX idx_outbox_pending (status, sequence_no ASC)`<br>`INDEX idx_outbox_kitchen_seq (kitchen_id, sequence_no DESC)` |

> **Supporting Operational Tables (Recommended in `001_init.sql`):**
> - `push_devices` (`id`, `user_id` FK, `expo_push_token` UNIQUE, `platform`, `is_active`, `updated_at`) for FCM/APNs dispatch (`US-402`).
> - `notification_dispatch_logs` (`id`, `outbox_event_id`, `channel` (`PUSH | WHATSAPP`), `recipient_user_id`, `status`, `provider_message_id`, `created_at`) for idempotent push/WhatsApp observability (`US-402`).
> - `kitchen_station_loads` (`kitchen_id`, `prep_station` PK, `manual_extra_minutes`, `updated_by_user_id`, `updated_at`) for persisting station load overrides (`POST /v1/kds/kitchen-load`).

---

## 3. Deliverable 2 — Locked TypeScript & Zod Shared Contracts (`packages/shared-contracts`)

All DTOs, enums, and real-time payloads live in `packages/shared-contracts`. Every TypeScript type is inferred from or structurally locked to a Zod schema so runtime validation and static types never diverge.

### 3.1 Common Primitives, Money, GST & Metadata (`common.ts`)

```typescript
import { z } from 'zod';

/** Non-negative integer INR minor units (100 paise = ₹1). Never use floats for money. */
export const MoneyPaiseSchema = z.number().int().min(0).max(100_000_000);
export type MoneyPaise = z.infer<typeof MoneyPaiseSchema>;

/** Signed integer INR paise used exclusively for immutable ledger deltas. */
export const SignedMoneyPaiseSchema = z.number().int().min(-100_000_000).max(100_000_000);
export type SignedMoneyPaise = z.infer<typeof SignedMoneyPaiseSchema>;

export const FssaiMarkSchema = z.enum(['VEG', 'NON_VEG', 'EGG']);
export type FssaiMark = z.infer<typeof FssaiMarkSchema>;

export const DietaryTagSchema = z.enum([
  'VEG',
  'NON_VEG',
  'EGG',
  'VEGAN',
  'HALAL',
  'HIGH_PROTEIN',
]);
export type DietaryTag = z.infer<typeof DietaryTagSchema>;

export const SpiceLevelSchema = z.enum(['NONE', 'MILD', 'MEDIUM', 'FIERY']);
export type SpiceLevel = z.infer<typeof SpiceLevelSchema>;

export const AllergenSchema = z.enum([
  'NUTS',
  'DAIRY',
  'GLUTEN',
  'SOY',
  'SHELLFISH',
  'EGG',
  'SESAME',
]);
export type Allergen = z.infer<typeof AllergenSchema>;

export const AddressTagSchema = z.enum(['HOME', 'WORK', 'HOSTEL', 'OTHER']);
export type AddressTag = z.infer<typeof AddressTagSchema>;

export const PrepStationSchema = z.enum([
  'STATION_DUM_TANDOOR',
  'STATION_GRILL_FRY',
  'STATION_WOK',
  'STATION_COLD_DESSERT',
  'STATION_PACKING',
]);
export type PrepStation = z.infer<typeof PrepStationSchema>;

export const MacroInfoSchema = z.object({
  caloriesKcal: z.number().int().min(0),
  proteinGrams: z.number().min(0),
  carbsGrams: z.number().min(0),
  fatGrams: z.number().min(0),
  fiberGrams: z.number().min(0).optional(),
  servingSizeLabel: z.string().min(1).max(64),
});
export type MacroInfo = z.infer<typeof MacroInfoSchema>;

export const GstBreakdownSchema = z.object({
  foodSubtotalPaise: MoneyPaiseSchema,
  couponDiscountPaise: MoneyPaiseSchema,
  taxableFoodPaise: MoneyPaiseSchema,
  cgstFoodPaise: MoneyPaiseSchema,
  sgstFoodPaise: MoneyPaiseSchema,
  foodGstPaise: MoneyPaiseSchema,
  packagingFeePaise: MoneyPaiseSchema,
  cgstPackagingPaise: MoneyPaiseSchema,
  sgstPackagingPaise: MoneyPaiseSchema,
  packagingGstPaise: MoneyPaiseSchema,
  deliveryFeePaise: MoneyPaiseSchema,
  cgstDeliveryPaise: MoneyPaiseSchema,
  sgstDeliveryPaise: MoneyPaiseSchema,
  deliveryGstPaise: MoneyPaiseSchema,
  totalTaxPaise: MoneyPaiseSchema,
  grandTotalBeforeWalletPaise: MoneyPaiseSchema,
  walletRefundCreditUsedPaise: MoneyPaiseSchema,
  walletLoyaltyCoinUsedPaise: MoneyPaiseSchema,
  walletAppliedPaise: MoneyPaiseSchema,
  grandTotalPaise: MoneyPaiseSchema,
});
export type GstBreakdown = z.infer<typeof GstBreakdownSchema>;
```

### 3.2 Auth, User & Addresses (`auth.ts`, `address.ts`)

```typescript
import { z } from 'zod';
import { AddressTagSchema, PrepStationSchema } from './common';

export const UserRoleSchema = z.enum(['CUSTOMER', 'KDS_OPERATOR', 'SUPPORT_ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const IndianPhoneSchema = z
  .string()
  .regex(/^\+91[6-9]\d{9}$/, 'Must be normalized Indian mobile (+91XXXXXXXXXX)');

export const OtpRequestBodySchema = z.object({
  phone: z.string().min(10).max(15), // Normalized server-side to +91[6-9]\d{9}
});
export type OtpRequestBody = z.infer<typeof OtpRequestBodySchema>;

export const OtpRequestResponseSchema = z.object({
  challengeId: z.string().min(1),
  phoneE164: IndianPhoneSchema,
  expiresInSeconds: z.number().int().positive(),
  resendAfterSeconds: z.number().int().nonnegative(),
  devOtpPreview: z.string().length(6).optional(), // Strictly omitted when NODE_ENV=production
});
export type OtpRequestResponse = z.infer<typeof OtpRequestResponseSchema>;

export const OtpVerifyBodySchema = z.object({
  challengeId: z.string().min(1),
  phone: z.string().min(10).max(15),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  deviceInfo: z.string().max(120).optional(),
});
export type OtpVerifyBody = z.infer<typeof OtpVerifyBodySchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  phoneE164: IndianPhoneSchema,
  name: z.string().nullable(),
  email: z.string().email().nullable(),
  role: UserRoleSchema,
  assignedKitchenId: z.string().nullable(),
  assignedPrepStation: PrepStationSchema.nullable(),
  whatsappOptIn: z.boolean(),
  pushOptIn: z.boolean(),
  createdAt: z.string().datetime(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresInSeconds: z.number().int().positive(),
  refreshExpiresInSeconds: z.number().int().positive(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const AuthSessionResponseSchema = z.object({
  user: AuthUserSchema,
  tokens: AuthTokensSchema,
  isNewUser: z.boolean(),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const RefreshTokenBodySchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenBody = z.infer<typeof RefreshTokenBodySchema>;

export const SavedAddressSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  tag: AddressTagSchema,
  label: z.string().min(1).max(60),
  flatRoomFloor: z.string().min(1).max(120),
  buildingHostelName: z.string().min(1).max(120),
  streetLandmark: z.string().min(1).max(160),
  pinCode: z.string().regex(/^\d{6}$/, 'Indian PIN code must be 6 digits'),
  city: z.string().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  contactlessInstruction: z.string().max(180).nullable(),
  distanceKm: z.number().nonnegative(),
  isServiceable: z.boolean(),
  isDefault: z.boolean(),
  createdAt: z.string().datetime(),
});
export type SavedAddress = z.infer<typeof SavedAddressSchema>;

export const CreateAddressBodySchema = SavedAddressSchema.omit({
  id: true,
  userId: true,
  distanceKm: true,
  isServiceable: true,
  createdAt: true,
});
export type CreateAddressBody = z.infer<typeof CreateAddressBodySchema>;

export const UpdateAddressBodySchema = CreateAddressBodySchema.partial();
export type UpdateAddressBody = z.infer<typeof UpdateAddressBodySchema>;
```

### 3.3 Virtual Brands, Menu, Modifiers & Combos (`catalog.ts`)

```typescript
import { z } from 'zod';
import {
  AllergenSchema,
  DietaryTagSchema,
  FssaiMarkSchema,
  MacroInfoSchema,
  MoneyPaiseSchema,
  PrepStationSchema,
  SpiceLevelSchema,
} from './common';

export const BrandThemeTokensSchema = z.object({
  primaryHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  secondaryHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  surfaceTintLightHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  surfaceTintDarkHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  badgeTextHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});
export type BrandThemeTokens = z.infer<typeof BrandThemeTokensSchema>;

export const VirtualBrandSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  tagline: z.string().min(1),
  cuisineSummary: z.string().min(1),
  themeTokens: BrandThemeTokensSchema,
  prepStation: PrepStationSchema,
  logoUrl: z.string().url(),
  bannerUrl: z.string().url(),
  isOpen: z.boolean(),
  opensAt: z.string().nullable(), // e.g. "11:00 IST" when closed, else null
  dynamicEtaMinutes: z.number().int().positive(),
  etaRangeMinutes: z.object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  }),
  isHighLoad: z.boolean(),
  highLoadExtraMinutes: z.number().int().nonnegative(),
  rating: z.number().min(1).max(5),
  ratingCount: z.number().int().nonnegative(),
  sortOrder: z.number().int().nonnegative(),
});
export type VirtualBrand = z.infer<typeof VirtualBrandSchema>;

export const ModifierOptionSchema = z.object({
  id: z.string().min(1),
  groupId: z.string().min(1),
  name: z.string().min(1),
  priceDeltaPaise: MoneyPaiseSchema,
  fssaiMark: FssaiMarkSchema,
  ingredientKey: z.string().nullable(),
  isDefault: z.boolean(),
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
  sortOrder: z.number().int().nonnegative(),
});
export type ModifierOption = z.infer<typeof ModifierOptionSchema>;

export const ModifierGroupSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  title: z.string().min(1),
  selectionType: z.enum(['SINGLE', 'MULTI']),
  minSelect: z.number().int().min(0),
  maxSelect: z.number().int().min(1),
  sortOrder: z.number().int().nonnegative(),
  options: z.array(ModifierOptionSchema),
});
export type ModifierGroup = z.infer<typeof ModifierGroupSchema>;

export const ComboUpgradeSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  includedSideName: z.string().min(1),
  includedDrinkName: z.string().min(1),
  bundlePriceDeltaPaise: MoneyPaiseSchema,
  standaloneTotalPaise: MoneyPaiseSchema,
  savingsPaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
});
export type ComboUpgrade = z.infer<typeof ComboUpgradeSchema>;

export const MenuItemSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  categoryId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  imageUrl: z.string().url(),
  basePricePaise: MoneyPaiseSchema,
  fssaiMark: FssaiMarkSchema,
  dietaryTags: z.array(DietaryTagSchema),
  spiceLevel: SpiceLevelSchema,
  allergens: z.array(AllergenSchema),
  macros: MacroInfoSchema,
  prepMinutes: z.number().int().positive(),
  ingredientKey: z.string().nullable(),
  isBestseller: z.boolean(),
  isLowTicketAddon: z.boolean(),
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
  modifierGroups: z.array(ModifierGroupSchema),
  comboOffer: ComboUpgradeSchema.nullable(),
});
export type MenuItem = z.infer<typeof MenuItemSchema>;

export const MenuCategorySchema = z.object({
  id: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  sortOrder: z.number().int().nonnegative(),
  items: z.array(MenuItemSchema),
});
export type MenuCategory = z.infer<typeof MenuCategorySchema>;

export const MenuSchema = z.object({
  brand: VirtualBrandSchema,
  categories: z.array(MenuCategorySchema),
  lastSyncedAt: z.string().datetime(),
});
export type Menu = z.infer<typeof MenuSchema>;
```

### 3.4 Cart, Quote Engine & Checkout Add-Ons (`cart.ts`)

```typescript
import { z } from 'zod';
import {
  FssaiMarkSchema,
  GstBreakdownSchema,
  MoneyPaiseSchema,
  PrepStationSchema,
} from './common';

export const DeliveryTimingSchema = z.enum(['ASAP', 'SCHEDULED']);
export type DeliveryTiming = z.infer<typeof DeliveryTimingSchema>;

export const CartItemInputSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(25),
  selectedModifierOptionIds: z.array(z.string().min(1)).default([]),
  comboUpgradeId: z.string().min(1).nullable().default(null),
  specialInstructions: z.string().max(160).nullable().optional(),
});
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

/** Local MMKV + synced Cart state. Holds NO authoritative totals. */
export const CartSchema = z.object({
  kitchenId: z.string().min(1),
  items: z.array(CartItemInputSchema),
  selectedCouponCode: z.string().min(1).max(32).nullable(),
  autoApplyBestCoupon: z.boolean(),
  applyWallet: z.boolean(),
  addressId: z.string().min(1).nullable(),
  deliveryTiming: DeliveryTimingSchema,
  scheduledSlotId: z.string().min(1).nullable(),
  groupSessionId: z.string().min(1).nullable(), // Reserved Phase 2 Group Ordering hook
  updatedAt: z.string().datetime(),
});
export type Cart = z.infer<typeof CartSchema>;

export const CartLineItemSchema = z.object({
  lineKey: z.string().min(1),
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().url(),
  fssaiMark: FssaiMarkSchema,
  quantity: z.number().int().min(1),
  selectedModifiers: z.array(
    z.object({
      optionId: z.string().min(1),
      name: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
      isAvailable: z.boolean(),
    }),
  ),
  comboUpgrade: z
    .object({
      id: z.string().min(1),
      title: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
      savingsPaise: MoneyPaiseSchema,
      isAvailable: z.boolean(),
    })
    .nullable(),
  unitPricePaise: MoneyPaiseSchema,
  lineTotalPaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
  unavailableReasons: z.array(z.string()),
  specialInstructions: z.string().nullable(),
});
export type CartLineItem = z.infer<typeof CartLineItemSchema>;

export const CartBrandGroupSchema = z.object({
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  brandAccentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  prepStation: PrepStationSchema,
  isOpen: z.boolean(),
  brandSubtotalPaise: MoneyPaiseSchema,
  items: z.array(CartLineItemSchema),
});
export type CartBrandGroup = z.infer<typeof CartBrandGroupSchema>;

export const CouponEvaluationSchema = z.object({
  code: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  isEligible: z.boolean(),
  savingsPaise: MoneyPaiseSchema,
  ineligibleReason: z.string().nullable(),
  shortfallPaise: MoneyPaiseSchema.nullable(),
});
export type CouponEvaluation = z.infer<typeof CouponEvaluationSchema>;

export const LowTicketAddonSchema = z.object({
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  brandName: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().url(),
  fssaiMark: FssaiMarkSchema,
  pricePaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
});
export type LowTicketAddon = z.infer<typeof LowTicketAddonSchema>;

/** Zero-trust request: NEVER accepts client prices, discounts, tax, or totals. */
export const CartQuoteRequestSchema = z.object({
  kitchenId: z.string().min(1),
  items: z.array(CartItemInputSchema).max(50),
  couponCode: z.string().trim().min(1).max(32).nullable().optional(),
  autoApplyBestCoupon: z.boolean().default(true),
  applyWallet: z.boolean().default(false),
  addressId: z.string().min(1).nullable().optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  deliveryTiming: DeliveryTimingSchema.default('ASAP'),
  scheduledSlotId: z.string().min(1).nullable().optional(),
  groupSessionId: z.string().min(1).nullable().optional(),
});
export type CartQuoteRequest = z.infer<typeof CartQuoteRequestSchema>;

export const CartQuoteResponseSchema = z.object({
  kitchenId: z.string().min(1),
  currency: z.literal('INR'),
  brandGroups: z.array(CartBrandGroupSchema),
  hasUnavailableItems: z.boolean(),
  unavailableItemIds: z.array(z.string()),
  bestCouponApplied: CouponEvaluationSchema.nullable(),
  couponAutoSwappedNotice: z.string().nullable(),
  couponEvaluations: z.array(CouponEvaluationSchema),
  walletCoinsUsed: z.object({
    refundCreditUsedPaise: MoneyPaiseSchema,
    loyaltyCoinUsedPaise: MoneyPaiseSchema,
    totalWalletUsedPaise: MoneyPaiseSchema,
    availableRefundCreditPaise: MoneyPaiseSchema,
    availableLoyaltyCoinPaise: MoneyPaiseSchema,
  }),
  gstBreakdown: GstBreakdownSchema,
  singleDeliveryFeePaise: MoneyPaiseSchema,
  freeDeliveryThresholdPaise: MoneyPaiseSchema,
  amountToFreeDeliveryPaise: MoneyPaiseSchema,
  lowTicketAddons: z.array(LowTicketAddonSchema),
  etaSnapshot: z.object({
    minMinutes: z.number().int().positive(),
    maxMinutes: z.number().int().positive(),
    isHighLoad: z.boolean(),
    highLoadMessage: z.string().nullable(),
  }),
  serviceability: z.object({
    isServiceable: z.boolean(),
    distanceKm: z.number().nonnegative().nullable(),
    reason: z.string().nullable(),
  }),
  quoteHash: z.string().min(1),
  quotedAt: z.string().datetime(),
});
export type CartQuoteResponse = z.infer<typeof CartQuoteResponseSchema>;
```

### 3.5 Orders, KDS Station Alignment, Slots, Tamper Seal & Rider (`order.ts`, `kds.ts`)

```typescript
import { z } from 'zod';
import {
  FssaiMarkSchema,
  GstBreakdownSchema,
  MoneyPaiseSchema,
  PrepStationSchema,
} from './common';
import { CartItemInputSchema, DeliveryTimingSchema } from './cart';
import { SavedAddressSchema } from './address';

export const PaymentMethodSchema = z.enum([
  'UPI_INTENT',
  'RAZORPAY_CARD',
  'GPAY',
  'APPLE_PAY',
  'WALLET_ONLY',
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum(['PENDING', 'CAPTURED', 'FAILED', 'REFUNDED']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const OrderStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'SCHEDULED_HELD',
  'ORDER_ACCEPTED',
  'COOKING_AT_STATION',
  'PACKED_AND_SEALED',
  'RIDER_PICKED_UP',
  'ARRIVING',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const HoldStatusSchema = z.enum([
  'NONE',
  'HELD_UNTIL_FIRE_AT',
  'FIRED_TO_KDS',
  'CANCELLED_BEFORE_FIRE',
]);
export type HoldStatus = z.infer<typeof HoldStatusSchema>;

export const KdsTicketStateSchema = z.enum([
  'HELD_SCHEDULED',
  'QUEUED',
  'IN_PREP',
  'STATION_READY',
  'PACKED',
]);
export type KdsTicketState = z.infer<typeof KdsTicketStateSchema>;

export const ScheduleSlotSchema = z.object({
  slotId: z.string().min(1),
  dateLabel: z.string().min(1),       // "Today" | "Tomorrow"
  windowLabel: z.string().min(1),     // "1:00 PM – 1:30 PM"
  slotStartAt: z.string().datetime(),
  slotEndAt: z.string().datetime(),
  cutoffAt: z.string().datetime(),
  fireAtPreview: z.string().datetime(),
  remainingCapacity: z.number().int().nonnegative(),
  maxCapacity: z.number().int().positive(),
  isAvailable: z.boolean(),
  unavailableReason: z.string().nullable(),
});
export type ScheduleSlot = z.infer<typeof ScheduleSlotSchema>;

export const TamperSealProofSchema = z.object({
  sealCode: z.string().min(4).max(32),
  sealPhotoUrl: z.string().url(),
  packedByOperatorId: z.string().min(1),
  sealedAt: z.string().datetime(),
  notes: z.string().max(160).nullable(),
});
export type TamperSealProof = z.infer<typeof TamperSealProofSchema>;

export const RiderLiveSnapshotSchema = z.object({
  riderId: z.string().min(1),
  riderNameMasked: z.string().min(1),
  riderPhoneMasked: z.string().min(1),
  vehicleNumberMasked: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  headingDeg: z.number().min(0).max(360),
  etaMinutes: z.number().int().nonnegative(),
  distanceRemainingMeters: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
});
export type RiderLiveSnapshot = z.infer<typeof RiderLiveSnapshotSchema>;

export const OrderLineItemSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  fssaiMark: FssaiMarkSchema,
  quantity: z.number().int().positive(),
  selectedModifiers: z.array(
    z.object({
      optionId: z.string().min(1),
      name: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
    }),
  ),
  comboTitle: z.string().nullable(),
  unitPricePaise: MoneyPaiseSchema,
  lineTotalPaise: MoneyPaiseSchema,
  specialInstructions: z.string().nullable(),
});
export type OrderLineItem = z.infer<typeof OrderLineItemSchema>;

export const OrderBrandSegmentSchema = z.object({
  id: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  brandAccentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  prepStation: PrepStationSchema,
  kdsTicketState: KdsTicketStateSchema,
  brandSubtotalPaise: MoneyPaiseSchema,
  stationEtaMinutes: z.number().int().nonnegative(),
  startedAt: z.string().datetime().nullable(),
  readyAt: z.string().datetime().nullable(),
  items: z.array(OrderLineItemSchema),
});
export type OrderBrandSegment = z.infer<typeof OrderBrandSegmentSchema>;

export const OrderMilestoneSchema = z.object({
  status: OrderStatusSchema,
  label: z.string().min(1),
  completedAt: z.string().datetime().nullable(),
  isCurrent: z.boolean(),
  actorRole: z.enum(['SYSTEM', 'CUSTOMER', 'KDS_OPERATOR', 'GATEWAY_WEBHOOK']),
  note: z.string().nullable(),
});
export type OrderMilestone = z.infer<typeof OrderMilestoneSchema>;

export const OrderSchema = z.object({
  id: z.string().min(1),
  orderNumber: z.string().min(1),
  kitchenId: z.string().min(1),
  userId: z.string().min(1),
  groupSessionId: z.string().nullable(),
  status: OrderStatusSchema,
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema,
  deliveryTiming: DeliveryTimingSchema,
  scheduledSlot: ScheduleSlotSchema.nullable(),
  // KDS Hold-and-Fire & Station Ticket Fields (shared with Prompt 2 KDS)
  fireAt: z.string().datetime().nullable(),
  holdStatus: HoldStatusSchema,
  kdsTicketState: KdsTicketStateSchema,
  // Hygiene & Handoff Proof
  tamperSeal: TamperSealProofSchema.nullable(),
  sealPhotoUrl: z.string().url().nullable(),
  deliveryOtp: z.string().length(4).nullable(),
  contactlessInstruction: z.string().nullable(),
  deliveryAddressSnapshot: SavedAddressSchema.omit({ isDefault: true, createdAt: true }),
  brandSegments: z.array(OrderBrandSegmentSchema),
  gstBreakdown: GstBreakdownSchema,
  appliedCouponCode: z.string().nullable(),
  milestones: z.array(OrderMilestoneSchema),
  riderSnapshot: RiderLiveSnapshotSchema.nullable(),
  taxInvoice: z.object({
    invoiceNumber: z.string().min(1),
    legalEntityName: z.string().min(1),
    gstin: z.string().min(15),
    fssaiLicenseNumber: z.string().min(14),
    issuedAt: z.string().datetime(),
    paymentReferenceId: z.string().nullable(),
  }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
  deliveredAt: z.string().datetime().nullable(),
  cancelledAt: z.string().datetime().nullable(),
});
export type Order = z.infer<typeof OrderSchema>;

export const CreateOrderRequestSchema = z.object({
  kitchenId: z.string().min(1),
  addressId: z.string().min(1),
  items: z.array(CartItemInputSchema).min(1).max(50),
  couponCode: z.string().trim().min(1).max(32).nullable().optional(),
  autoApplyBestCoupon: z.boolean().default(true),
  applyWallet: z.boolean().default(false),
  paymentMethod: PaymentMethodSchema,
  deliveryTiming: DeliveryTimingSchema.default('ASAP'),
  scheduledSlotId: z.string().min(1).nullable().optional(),
  contactlessInstruction: z.string().max(180).nullable().optional(),
  expectedTotalPaise: MoneyPaiseSchema.optional(), // Triggers 409 PRICE_CHANGED if stale
  groupSessionId: z.string().min(1).nullable().optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;

/** KDS Ops DTO (Prompt 2 `apps/kitchen-kds` & Prompt 1 Simulator). Customer PII strictly masked. */
export const KdsStationTicketDTOSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  kitchenId: z.string().min(1),
  status: OrderStatusSchema,
  fireAt: z.string().datetime().nullable(),
  holdStatus: HoldStatusSchema,
  kdsTicketState: KdsTicketStateSchema,
  customerDisplayMasked: z.string().min(1), // e.g. "Arjun V. (••••4321)" - zero raw PII
  contactlessInstruction: z.string().nullable(),
  sealCode: z.string().nullable(),
  sealPhotoUrl: z.string().url().nullable(),
  deliveryOtpVerified: z.boolean(),
  brandSegments: z.array(OrderBrandSegmentSchema),
  createdAt: z.string().datetime(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
});
export type KdsStationTicketDTO = z.infer<typeof KdsStationTicketDTOSchema>;

export const KdsMilestoneMutationSchema = z.object({
  targetStatus: z.enum([
    'COOKING_AT_STATION',
    'PACKED_AND_SEALED',
    'RIDER_PICKED_UP',
    'ARRIVING',
    'DELIVERED',
  ]),
  prepStation: PrepStationSchema.optional(),
  brandSegmentId: z.string().min(1).optional(),
  deliveryOtp: z.string().regex(/^\d{4}$/).optional(),
  contactlessDropOverride: z.boolean().optional(),
  note: z.string().max(200).optional(),
});
export type KdsMilestoneMutation = z.infer<typeof KdsMilestoneMutationSchema>;

export const KdsAuto86MutationSchema = z.object({
  kitchenId: z.string().min(1),
  targetType: z.enum(['MENU_ITEM', 'MODIFIER_OPTION', 'COMBO_OFFER', 'INGREDIENT_KEY']),
  targetId: z.string().min(1),
  isAvailable: z.boolean(),
  reason: z.string().max(120).nullable(),
});
export type KdsAuto86Mutation = z.infer<typeof KdsAuto86MutationSchema>;

export const KdsKitchenLoadMutationSchema = z.object({
  kitchenId: z.string().min(1),
  prepStation: PrepStationSchema,
  manualExtraMinutes: z.number().int().min(0).max(60),
});
export type KdsKitchenLoadMutation = z.infer<typeof KdsKitchenLoadMutationSchema>;

export const KdsSealPhotoMutationSchema = z.object({
  sealCode: z.string().min(4).max(32),
  sealPhotoUrl: z.string().url(),
  notes: z.string().max(160).nullable().optional(),
});
export type KdsSealPhotoMutation = z.infer<typeof KdsSealPhotoMutationSchema>;

export const KdsRiderPingMutationSchema = z.object({
  riderId: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  headingDeg: z.number().min(0).max(360).default(0),
  etaMinutes: z.number().int().min(0).max(180),
  distanceRemainingMeters: z.number().int().min(0).max(50_000),
});
export type KdsRiderPingMutation = z.infer<typeof KdsRiderPingMutationSchema>;
```

### 3.6 Wallet, Support & Real-Time WebSocket / SSE Contracts (`wallet-support.ts`, `realtime.ts`)

```typescript
import { z } from 'zod';
import { MoneyPaiseSchema, PrepStationSchema, SignedMoneyPaiseSchema } from './common';
import {
  HoldStatusSchema,
  KdsStationTicketDTOSchema,
  KdsTicketStateSchema,
  OrderMilestoneSchema,
  OrderStatusSchema,
  RiderLiveSnapshotSchema,
  TamperSealProofSchema,
} from './order';

export const WalletBucketSchema = z.enum(['REFUND_CREDIT', 'LOYALTY_COIN']);
export type WalletBucket = z.infer<typeof WalletBucketSchema>;

export const WalletEntryTypeSchema = z.enum([
  'EARN',
  'REDEEM',
  'SUPPORT_CREDIT',
  'EXPIRED',
  'REVERSAL',
]);
export type WalletEntryType = z.infer<typeof WalletEntryTypeSchema>;

export const WalletLedgerEntrySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  orderId: z.string().nullable(),
  supportTicketId: z.string().nullable(),
  bucket: WalletBucketSchema,
  entryType: WalletEntryTypeSchema,
  deltaPaise: SignedMoneyPaiseSchema,
  balanceAfterBucketPaise: MoneyPaiseSchema,
  description: z.string().min(1),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type WalletLedgerEntry = z.infer<typeof WalletLedgerEntrySchema>;

export const WalletSummarySchema = z.object({
  userId: z.string().min(1),
  totalBalancePaise: MoneyPaiseSchema,
  refundCreditBalancePaise: MoneyPaiseSchema,
  loyaltyCoinBalancePaise: MoneyPaiseSchema,
  entries: z.array(WalletLedgerEntrySchema),
  nextCursor: z.string().nullable(),
});
export type WalletSummary = z.infer<typeof WalletSummarySchema>;

export const SupportCategorySchema = z.enum([
  'MISSING_ITEM',
  'SPILL_OR_DAMAGED_SEAL',
  'WRONG_ITEM',
  'LATE_DELIVERY',
  'OTHER',
]);
export type SupportCategory = z.infer<typeof SupportCategorySchema>;

export const SupportTicketStatusSchema = z.enum([
  'AUTO_CREDITED',
  'ESCALATED_FOR_REVIEW',
  'RESOLVED',
  'REJECTED',
]);
export type SupportTicketStatus = z.infer<typeof SupportTicketStatusSchema>;

export const CreateSupportTicketBodySchema = z.object({
  orderId: z.string().min(1),
  category: SupportCategorySchema,
  affectedItemIds: z.array(z.string().min(1)).default([]),
  description: z.string().min(5).max(600),
  photoUrl: z.string().url().nullable().optional(),
});
export type CreateSupportTicketBody = z.infer<typeof CreateSupportTicketBodySchema>;

export const SupportTicketSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  orderId: z.string().min(1),
  category: SupportCategorySchema,
  affectedItemIds: z.array(z.string()),
  description: z.string().min(1),
  photoUrl: z.string().url().nullable(),
  claimedAmountPaise: MoneyPaiseSchema,
  approvedCreditPaise: MoneyPaiseSchema,
  status: SupportTicketStatusSchema,
  resolutionNote: z.string().nullable(),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
});
export type SupportTicket = z.infer<typeof SupportTicketSchema>;

/* ---------- Real-Time WebSocket & SSE Contracts ---------- */

export const OrderStatusEventPayloadSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  previousStatus: OrderStatusSchema,
  newStatus: OrderStatusSchema,
  brandSegmentId: z.string().nullable(),
  prepStation: PrepStationSchema.nullable(),
  kdsTicketState: KdsTicketStateSchema,
  holdStatus: HoldStatusSchema,
  fireAt: z.string().datetime().nullable(),
  tamperSeal: TamperSealProofSchema.nullable(),
  deliveryOtpRevealed: z.boolean(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
  milestone: OrderMilestoneSchema,
});
export type OrderStatusEvent = z.infer<typeof OrderStatusEventPayloadSchema>;

export const Inventory86UpdatedPayloadSchema = z.object({
  targetType: z.enum(['MENU_ITEM', 'MODIFIER_OPTION', 'COMBO_OFFER', 'INGREDIENT_KEY']),
  targetId: z.string().min(1),
  affectedMenuItemIds: z.array(z.string()),
  affectedModifierOptionIds: z.array(z.string()),
  isAvailable: z.boolean(),
  reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime(),
});

export const KitchenEtaUpdatedPayloadSchema = z.object({
  prepStation: PrepStationSchema,
  affectedBrandIds: z.array(z.string()),
  dynamicEtaMinutes: z.number().int().positive(),
  etaRangeMinutes: z.object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  }),
  isHighLoad: z.boolean(),
  highLoadExtraMinutes: z.number().int().nonnegative(),
});

export const RiderLocationUpdatedPayloadSchema = z.object({
  orderId: z.string().min(1),
  riderSnapshot: RiderLiveSnapshotSchema,
});

export const KdsNewTicketPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
});

export const KdsScheduledFiredPayloadSchema = z.object({
  firedOrderIds: z.array(z.string()),
  firedAt: z.string().datetime(),
  tickets: z.array(KdsStationTicketDTOSchema),
});

const BaseEnvelope = {
  eventId: z.string().min(1),
  occurredAt: z.string().datetime(),
  kitchenId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  correlationId: z.string().min(1),
};

export const RealtimeEventEnvelopeSchema = z.discriminatedUnion('eventType', [
  z.object({ ...BaseEnvelope, eventType: z.literal('ORDER_STATUS_UPDATED'), payload: OrderStatusEventPayloadSchema }),
  z.object({ ...BaseEnvelope, eventType: z.literal('INVENTORY_86_UPDATED'), payload: Inventory86UpdatedPayloadSchema }),
  z.object({ ...BaseEnvelope, eventType: z.literal('KITCHEN_ETA_UPDATED'), payload: KitchenEtaUpdatedPayloadSchema }),
  z.object({ ...BaseEnvelope, eventType: z.literal('RIDER_LOCATION_UPDATED'), payload: RiderLocationUpdatedPayloadSchema }),
  z.object({ ...BaseEnvelope, eventType: z.literal('KDS_NEW_TICKET'), payload: KdsNewTicketPayloadSchema }),
  z.object({ ...BaseEnvelope, eventType: z.literal('KDS_SCHEDULED_FIRED'), payload: KdsScheduledFiredPayloadSchema }),
]);
export type RealtimeEventEnvelope = z.infer<typeof RealtimeEventEnvelopeSchema>;
```

### 3.7 Canonical API Error Envelope (`errors.ts`)

```typescript
import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'INVALID_OTP',
  'OTP_LOCKED',
  'TOKEN_REUSE_DETECTED',
  'INVALID_WEBHOOK_SIGNATURE',
  'FORBIDDEN',
  'FORBIDDEN_CHANNEL',
  'NOT_FOUND',
  'BRAND_NOT_FOUND',
  'ADDRESS_NOT_FOUND',
  'ITEM_UNAVAILABLE',
  'SLOT_UNAVAILABLE',
  'PRICE_CHANGED',
  'OUT_OF_SERVICE_RADIUS',
  'PAYMENT_FAILED',
  'INVALID_STATE_TRANSITION',
  'SEAL_PHOTO_REQUIRED',
  'INVALID_DELIVERY_OTP',
  'CANCELLATION_CUTOFF_PASSED',
  'IDEMPOTENCY_CONFLICT',
  'VALIDATION_ERROR',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    statusCode: z.number().int().min(400).max(599),
    correlationId: z.string().min(1),
    details: z.record(z.unknown()).optional(),
    retryAfterSeconds: z.number().int().nonnegative().nullable().optional(),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;
```

---

## 4. Locked REST API & WebSocket / SSE Contract

### 4.1 Global HTTP Conventions & Error Envelope

- **Base Path:** `/v1` (Health probes at `/health/live`, `/health/ready`, `/metrics`).
- **Headers:**
  - `Authorization: Bearer <accessToken>` on all protected routes.
  - `Idempotency-Key: <UUIDv4>` mandatory on `POST /v1/orders` and recommended on `POST /v1/payments/razorpay/confirm`, `POST /v1/support/tickets`, `POST /v1/kds/orders/:id/milestone`.
  - `X-Correlation-ID: <string>` echoed on every response for end-to-end Pino tracing.
- **Pagination:** Cursor-based (`?cursor=<opaque>&limit=20`, max `limit=50`) returning `{ items, nextCursor }`.
- **Canonical Error Envelope (`4xx` / `5xx`):**
  ```json
  {
    "error": {
      "code": "ITEM_UNAVAILABLE",
      "message": "1 item in your cart was marked Sold Out (Auto-86).",
      "statusCode": 409,
      "correlationId": "cor_01J...",
      "details": { "unavailableItemIds": ["item_dum_01"] },
      "retryAfterSeconds": null
    }
  }
  ```
- **Standard Status Code Semantics:** `200 OK` | `201 Created` | `400 Bad Request` (missing required header / malformed JSON) | `401 Unauthorized` (bad/expired JWT, bad OTP, bad Razorpay HMAC) | `403 Forbidden` (RBAC role or resource ownership violation) | `404 Not Found` | `409 Conflict` (`ITEM_UNAVAILABLE`, `SLOT_UNAVAILABLE`, `PRICE_CHANGED`, `INVALID_STATE_TRANSITION`, `IDEMPOTENCY_CONFLICT`) | `422 Unprocessable Entity` (Zod validation failure) | `423 Locked` (OTP 5-attempt lockout) | `429 Too Many Requests` (rate limit with `Retry-After`).

> **PRD Story Path Reconciliation Note:** Informal route drafts in `01-discovery-prd.md` (`POST /orders/checkout`, `POST /kds/orders/:id/advance`, `PATCH /kds/inventory/86`, `/api/v1/kds/*`) are locked to the canonical `/v1/*` routes below.

### 4.2 Auth & Customer Profile Endpoints

| Method & Path | Role / Auth | Request Schema | Success Response | Error Codes | Idempotency |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /v1/auth/otp/request` | `Public` | `OtpRequestBodySchema` (`phone`) | `200 OK`: `OtpRequestResponseSchema` | `422`, `423` (locked), `429` | Cooldown `30s` per phone |
| `POST /v1/auth/otp/verify` | `Public` | `OtpVerifyBodySchema` (`challengeId`, `phone`, `otp`) | `200 OK`: `AuthSessionResponseSchema` | `401` (wrong/expired OTP), `422`, `423` (5 fails), `429` | Challenge single-use (`consumed_at`) |
| `POST /v1/auth/refresh` | `Public` (refresh token) | `RefreshTokenBodySchema` | `200 OK`: `{ tokens: AuthTokens }` | `401` (`TOKEN_REUSE_DETECTED` revokes family), `422` | Atomic single-use rotation |
| `POST /v1/auth/logout` | `Authenticated` | `{ refreshToken?: string }` | `200 OK`: `{ revoked: true }` | `401` | Idempotent |
| `GET /v1/me` *(Support)* | `Authenticated` | — | `200 OK`: `AuthUserSchema` | `401` | Read-only |
| `PATCH /v1/me/preferences` *(Support)* | `Authenticated` | `{ name?, email?, whatsappOptIn?, pushOptIn? }` | `200 OK`: `AuthUserSchema` | `401`, `422` | Idempotent |
| `POST /v1/me/push-tokens` *(Support)* | `Authenticated` | `{ expoPushToken, platform }` | `201 Created`: `{ registered: true }` | `401`, `422` | Upsert by token |

### 4.3 Catalog & Unified Search Endpoints

| Method & Path | Role / Auth | Request Schema / Query | Success Response | Error Codes | Caching / Sync |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /v1/catalog/home` | `Public` | Query: `kitchenId?` | `200 OK`: `{ kitchenPod, brands: VirtualBrand[], featuredItems: MenuItem[], activePromos: CouponEvaluation[] }` | `404` | Short TTL; client updates via WS `INVENTORY_86_UPDATED` & `KITCHEN_ETA_UPDATED` |
| `GET /v1/brands/:slug/menu` | `Public` | Param: `slug`; Query: `vegOnly`, `veganOnly`, `halalOnly`, `highProteinOnly`, `spiceLevel`, `excludeAllergens` (csv) | `200 OK`: `MenuSchema` | `404` (`BRAND_NOT_FOUND`), `422` | Returns brand theme tokens + all categories + live Auto-86 flags |
| `GET /v1/menu/search` | `Public` | Query: `q` (`min 2` chars unless filters active), `brandSlug?`, dietary/macro/allergen filters, `cursor?`, `limit?` | `200 OK`: `{ items: MenuItem[], totalMatched: number, nextCursor: string \| null }` | `422` | Cross-brand unified query |

### 4.4 Cart Quote, Upsells & Scheduled Slots

| Method & Path | Role / Auth | Request Schema / Query | Success Response | Error Codes | Business Rules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /v1/cart/quote` | `Public` or `Authenticated` | `CartQuoteRequestSchema` | `200 OK`: `CartQuoteResponseSchema` | `404` (`ADDRESS_NOT_FOUND`), `422` | Server computes all prices, GST, best coupon, wallet caps, serviceability |
| `GET /v1/cart/addons` | `Public` | Query: `kitchenId?`, `inCartBrandIds?` (csv), `inCartItemIds?` (csv), `limit=8` | `200 OK`: `{ addons: LowTicketAddon[] }` | `422` | Strictly `isAvailable=true` & `pricePaise <= 9900`; prioritizes complementary brands |
| `GET /v1/orders/scheduled-slots` | `Public` | Query: `kitchenId?`, `days=2` | `200 OK`: `{ slots: ScheduleSlot[] }` | `422` | 30-min IST windows; `cutoffAt = slotStartAt - 45m`; live capacity check |

### 4.5 Orders, Checkout, Payments & Tracking

| Method & Path | Role / Auth | Request Schema | Success Response | Error Codes | Idempotency & Invariants |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /v1/orders` | `CUSTOMER` | `CreateOrderRequestSchema` + mandatory `Idempotency-Key` header | `201 Created` (or `200` on replay): `{ order: Order, paymentSession: { provider: 'RAZORPAY' \| 'WALLET_ONLY', razorpayOrderId: string \| null, razorpayKeyId: string \| null, upiIntentUri: string \| null, amountPaise: number, currency: 'INR', mode: 'LIVE' \| 'SANDBOX' } }` | `400` (missing `Idempotency-Key`), `401`, `403`, `404`, `409` (`ITEM_UNAVAILABLE` / `SLOT_UNAVAILABLE` / `PRICE_CHANGED` / `OUT_OF_SERVICE_RADIUS` / `IDEMPOTENCY_CONFLICT`), `422` | Scoped `(userId, 'POST:/v1/orders', Idempotency-Key)`. Atomically reserves wallet balance & generates 4-digit `deliveryOtp`. `WALLET_ONLY` skips gateway and transitions immediately to `ORDER_ACCEPTED` or `SCHEDULED_HELD`. |
| `POST /v1/payments/razorpay/confirm` | `CUSTOMER` | `{ orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature, sandboxOutcome?: 'SUCCESS' \| 'FAILED' }` | `200 OK`: `{ order: Order }` | `401`, `403`, `404`, `409` (`ITEM_UNAVAILABLE` triggers auto-refund; `PAYMENT_FAILED`), `422` | Idempotent on `gateway_payment_id` (`UNIQUE`). Re-checks Auto-86 before transitioning to `ORDER_ACCEPTED` / `SCHEDULED_HELD`. |
| `POST /v1/payments/razorpay/webhook` | `GATEWAY_WEBHOOK` | Raw JSON Razorpay payload + `X-Razorpay-Signature` + `X-Razorpay-Event-Id` | `200 OK`: `{ received: true, idempotentReplay: boolean }` | `401` (`INVALID_WEBHOOK_SIGNATURE`), `422` | Raw-body HMAC-SHA256 `timingSafeEqual`. Deduplicated via `idempotency_keys` + unique `gateway_payment_id`. |
| `GET /v1/orders` | `CUSTOMER` | Query: `statusGroup=ALL\|ACTIVE\|PAST`, `cursor?`, `limit?` | `200 OK`: `{ items: Order[], nextCursor: string \| null }` | `401`, `422` | Strictly scoped to `order.userId === auth.userId`. |
| `GET /v1/orders/:id` | `CUSTOMER` (owner) or `KDS_OPERATOR` / `SUPPORT_ADMIN` | Param: `id` | `200 OK`: `OrderSchema` | `401`, `403`, `404` | `deliveryOtp` visible to owner when `RIDER_PICKED_UP` / `ARRIVING`. |
| `POST /v1/orders/:id/reorder` | `CUSTOMER` (owner) | Param: `id` | `200 OK`: `{ cartItems: CartItemInput[], unavailableItems: Array<{ menuItemId, name, reason }>, priceChanges: Array<{ menuItemId, name, previousUnitPaise, currentUnitPaise }> }` | `401`, `403`, `404` | Non-mutating live availability & price validator. |
| `POST /v1/orders/:id/cancel` *(Support)* | `CUSTOMER` (owner) | Param: `id`; `{ reason?: string }` | `200 OK`: `{ order: Order }` | `401`, `403`, `404`, `409` (`CANCELLATION_CUTOFF_PASSED`) | Allowed only in `PENDING_PAYMENT` or `SCHEDULED_HELD` `>= 15m` before `fireAt`; reverses wallet & initiates refund. |

### 4.6 Addresses, Wallet, Support & Media

| Method & Path | Role / Auth | Request Schema | Success Response | Error Codes | Rules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /v1/addresses` | `CUSTOMER` | — | `200 OK`: `{ addresses: SavedAddress[] }` | `401` | Owned by `auth.userId`. |
| `POST /v1/addresses` | `CUSTOMER` | `CreateAddressBodySchema` | `201 Created`: `{ address: SavedAddress }` | `401`, `422` | Server computes Haversine `distanceKm` & `isServiceable` (`<= 7.0 km`). |
| `PATCH /v1/addresses/:id` | `CUSTOMER` (owner) | `UpdateAddressBodySchema` | `200 OK`: `{ address: SavedAddress }` | `401`, `403`, `404`, `422` | Recomputes `distanceKm` & `isServiceable` on lat/lng update. |
| `DELETE /v1/addresses/:id` | `CUSTOMER` (owner) | Param: `id` | `200 OK`: `{ deleted: true }` | `401`, `403`, `404` | Ownership enforced. |
| `GET /v1/wallet` | `CUSTOMER` | Query: `cursor?`, `limit?` | `200 OK`: `WalletSummarySchema` | `401`, `422` | Separates `REFUND_CREDIT` and `LOYALTY_COIN` balances. |
| `POST /v1/support/tickets` | `CUSTOMER` | `CreateSupportTicketBodySchema` | `201 Created`: `{ ticket: SupportTicket }` | `401`, `403`, `404`, `409`, `422` | Requires `photoUrl` for `SPILL_OR_DAMAGED_SEAL` & `WRONG_ITEM`. Auto-credits if claim `<= 25000` paise AND `<= 2` auto-credits in rolling 30d. |
| `GET /v1/support/tickets` | `CUSTOMER` / `SUPPORT_ADMIN` | Query: `orderId?`, `cursor?`, `limit?` | `200 OK`: `{ items: SupportTicket[], nextCursor: string \| null }` | `401`, `403` | Customers see only own tickets; `SUPPORT_ADMIN` sees escalated queue. |
| `POST /v1/media/upload` *(Support)* | `Authenticated` | Multipart or JSON `{ filename, mimeType, base64Data }` (`<= 5MB`, `image/jpeg\|png\|webp`) | `201 Created`: `{ mediaId, url }` | `400`, `401`, `422` | Used for seal photos & support evidence. |

### 4.7 KDS & Ops Simulator Endpoints (Prompt 1 Simulator -> Prompt 2 KDS App)

| Method & Path | Role / Auth | Request Schema | Success Response | Error Codes | State & Outbox Side Effects |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /v1/kds/tickets` *(Prompt 2 Ready)* | `KDS_OPERATOR` | Query: `kitchenId?`, `prepStation?`, `includeHeld=true\|false` | `200 OK`: `{ tickets: KdsStationTicketDTO[] }` | `401`, `403` | Returns masked-PII KDS tickets sorted by `fireAt` / `createdAt`. |
| `POST /v1/kds/orders/:id/milestone` | `KDS_OPERATOR` | `KdsMilestoneMutationSchema` | `200 OK`: `{ order: KdsStationTicketDTO }` | `401`, `403`, `404`, `409` (`INVALID_STATE_TRANSITION` / `SEAL_PHOTO_REQUIRED` / `INVALID_DELIVERY_OTP`), `422` | Enforces sequential state machine. On `DELIVERED`, idempotently awards `floor(netFoodPaidPaise * 0.05)` `LOYALTY_COIN` via `idempotency_ref='loyalty:' + orderId`. Emits `ORDER_STATUS_UPDATED`. |
| `POST /v1/kds/inventory/86` | `KDS_OPERATOR` | `KdsAuto86MutationSchema` | `200 OK`: `{ affectedMenuItemIds, affectedModifierOptionIds, isAvailable, auto86UpdatedAt }` | `401`, `403`, `404`, `422` | Updates item/option/combo/ingredient availability + emits `INVENTORY_86_UPDATED`. |
| `POST /v1/kds/kitchen-load` | `KDS_OPERATOR` | `KdsKitchenLoadMutationSchema` | `200 OK`: `{ prepStation, dynamicEtaMinutes, isHighLoad, affectedBrandIds }` | `401`, `403`, `422` | Persists station surge delay, recomputes ETAs, emits `KITCHEN_ETA_UPDATED`. |
| `POST /v1/kds/orders/:id/seal-photo` | `KDS_OPERATOR` | `KdsSealPhotoMutationSchema` | `200 OK`: `{ orderId, tamperSeal: TamperSealProof }` | `401`, `403`, `404`, `409`, `422` | Stores `sealCode` + `sealPhotoUrl` required before/with `PACKED_AND_SEALED`. |
| `POST /v1/kds/orders/:id/rider-ping` | `KDS_OPERATOR` | `KdsRiderPingMutationSchema` | `200 OK`: `{ orderId, riderSnapshot: RiderLiveSnapshot }` | `401`, `403`, `404`, `409` (only `RIDER_PICKED_UP` \| `ARRIVING`), `422` | Updates live GPS & emits `RIDER_LOCATION_UPDATED`. |
| `POST /v1/kds/orders/fire-scheduled` | `KDS_OPERATOR` | `{ kitchenId?, forceOrderId?, simulateNowIso? }` (`simulateNowIso` disabled in `NODE_ENV=production`) | `200 OK`: `{ firedCount, firedOrderIds }` | `401`, `403`, `422` | Moves due `SCHEDULED_HELD` orders (`fireAt <= now`) to `ORDER_ACCEPTED`, `holdStatus='FIRED_TO_KDS'`, `kdsTicketState='QUEUED'`; emits `KDS_SCHEDULED_FIRED` + `ORDER_STATUS_UPDATED`. |

### 4.8 Real-Time WebSocket (`GET /v1/realtime/ws`) & SSE Fallback (`GET /v1/realtime/sse`)

- **Authentication & Channel Scoping:**
  - **Transport Auth:** React Native WebSocket / EventSource clients pass `Authorization: Bearer <accessToken>` header (or WS client sends `{ "type": "AUTH", "token": "<jwt>" }` as first frame within 3s). Tokens are **never** required in URL query strings.
  - **Guest Mode:** Allowed to subscribe ONLY to `{ "kitchenId": "<id>" }` for public `INVENTORY_86_UPDATED` and `KITCHEN_ETA_UPDATED` broadcasts.
  - **Subscription Handshake (WS Client -> Server):**
    ```json
    {
      "type": "SUBSCRIBE",
      "kitchenId": "kitchen_blr_01",
      "userId": "usr_01J...",
      "orderId": "ord_01J...",
      "kdsStation": null,
      "lastSequence": 42
    }
    ```
    Server validates authorization across all four subscription dimensions (`kitchenId`, `userId`, `orderId`, `kdsStation`):
    - `kitchenId`: allowed for Guests, `CUSTOMER`, and `KDS_OPERATOR` (receives `INVENTORY_86_UPDATED`, `KITCHEN_ETA_UPDATED`).
    - `userId`: allowed only if `auth.userId === userId`; silently denied / rejected with `FORBIDDEN_CHANNEL` if mismatched.
    - `orderId`: allowed only if `auth.role === 'CUSTOMER' && order.userId === auth.userId` OR `auth.role === 'KDS_OPERATOR'`. Else rejects with `{ "type": "ERROR", "code": "FORBIDDEN_CHANNEL" }`.
    - `kdsStation`: allowed only for `auth.role === 'KDS_OPERATOR'` (receives `KDS_NEW_TICKET`, `KDS_SCHEDULED_FIRED`, `ORDER_STATUS_UPDATED`).
  - **SSE Fallback (`GET /v1/realtime/sse`):** Accepts query params `?kitchenId=...&userId=...&orderId=...&kdsStation=...` with identical RBAC channel validation, `Authorization: Bearer <token>` header, `:ping` heartbeat every `20s`, and `Last-Event-ID: <sequence>` replay of missed `outbox_events` (5-minute window). WS clients use `lastSequence` or immediately invoke `GET /v1/orders/:id` + menu refresh on reconnect/AppState foreground.

---

## 5. Security, Reliability & Pricing Invariants

### 5.1 Authoritative Server-Side Pricing, GST & Wallet Invariants

All monetary math executes on `apps/api` using integer paise and half-up rounding (`Math.round`), matching PRD Section 6.2:
1. `unitPricePaise = menuItem.basePricePaise + sum(selectedModifiers.priceDeltaPaise) + (comboOffer?.bundlePriceDeltaPaise ?? 0)`
2. `foodSubtotalPaise = sum(unitPricePaise * quantity)`
3. **Smart Coupon Engine:** Evaluates all active coupons matching `minOrderPaise <= foodSubtotalPaise`, `distinctBrandsInCart >= minDistinctBrands`, and per-user usage limit. When `autoApplyBestCoupon=true` (and no manual override forces a valid code), selects the coupon maximizing `couponDiscountPaise = min(foodSubtotalPaise, maxDiscountPaise, computedDiscount)`.
4. `taxableFoodPaise = foodSubtotalPaise - couponDiscountPaise`
5. `foodGstPaise = Math.round(taxableFoodPaise * 0.05)`; `cgstFoodPaise = Math.floor(foodGstPaise / 2)`; `sgstFoodPaise = foodGstPaise - cgstFoodPaise`.
6. `packagingFeePaise = min(3500, distinctBrandCount * 1500)` (`₹15` per brand group, capped at `₹35`); `packagingGstPaise = Math.round(packagingFeePaise * 0.18)` split evenly (`cgst`, `sgst`).
7. `deliveryFeePaise`: `0` if `foodSubtotalPaise >= 39900`, else `2900` (`<= 3.0 km`) or `4500` (`3.0–7.0 km`); `deliveryGstPaise = Math.round(deliveryFeePaise * 0.18)` split evenly.
8. **Wallet Redemption Caps & Ordering:**
   - `grossPayablePaise = taxableFoodPaise + foodGstPaise + packagingFeePaise + packagingGstPaise + deliveryFeePaise + deliveryGstPaise`.
   - `refundCreditUsedPaise = min(availableRefundCreditPaise, grossPayablePaise)` *(consumed first, up to 100%)*.
   - `loyaltyCapPaise = min(20000, Math.floor(taxableFoodPaise * 0.25))` *(25% of taxable food, max ₹200)*.
   - `loyaltyCoinUsedPaise = min(availableLoyaltyCoinPaise, loyaltyCapPaise, grossPayablePaise - refundCreditUsedPaise)`.
   - `grandTotalPaise = grossPayablePaise - refundCreditUsedPaise - loyaltyCoinUsedPaise`.
9. **Wallet Double-Spend Prevention:** On `POST /v1/orders`, wallet deduction posts atomically inside the order-creation DB transaction (`entry_type='REDEEM'`). If payment fails (`PAYMENT_FAILED`) or order cancels before kitchen fire, an atomic `REVERSAL` ledger entry restores the exact reserved balance.

### 5.2 Authentication, OTP Brute-Force Lockout & RBAC

- **+91 OTP Hardening:**
  - Input normalized strictly to `^\+91[6-9]\d{9}$`.
  - OTP generated with `crypto.randomInt(100000, 1000000)` and stored strictly as `HMAC-SHA256(salt + otp, OTP_PEPPER_SECRET)` (never plaintext).
  - Rate Limits: `30s` resend cooldown per phone; max `3` OTP requests per `5 min` per phone (`429`); max `5` failed verification attempts per phone -> `15 min` lockout (`423 LOCKED`).
- **Token Security:**
  - Access JWT (`15 min` TTL) signed with HS256/EdDSA (`JWT_ACCESS_SECRET`), carrying `{ sub: userId, role, kitchenId, prepStation, jti }`.
  - Refresh Token (`30 day` TTL) stored in `expo-secure-store` on mobile and SHA-256 hashed in `sessions` on server. Rotating on every `POST /v1/auth/refresh`; presenting a previously rotated refresh token triggers immediate revocation of the entire `token_family_id`.
- **RBAC & Ownership Enforcement:**
  - `CUSTOMER`: strictly restricted to own `userId` records; receives `403 FORBIDDEN` on `/v1/kds/*`.
  - `KDS_OPERATOR`: authorized on `/v1/kds/*` and `GET /v1/kds/tickets` (with masked customer PII); blocked from creating customer orders or reading customer wallets/addresses.

### 5.3 Webhook Security, Idempotency & Observability

- **Razorpay Webhook Verification:** Fastify registers a custom raw-body buffer parser on `/v1/payments/razorpay/webhook` and validates `X-Razorpay-Signature` against `HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)` using `crypto.timingSafeEqual`. Invalid/missing signatures immediately return `401` and log a security audit warning.
- **Idempotency Locking:** `POST /v1/orders` requires an `Idempotency-Key` header. A `SHA-256` hash of the canonical request body is persisted in `idempotency_keys`. Matching key + matching hash replays the original HTTP status & body; matching key + different hash returns `409 IDEMPOTENCY_CONFLICT`.
- **Observability & Probes:**
  - Structured **Pino JSON** logging on every request with `correlationId`, `userId` (if auth), `route`, `statusCode`, and `durationMs`. Pino redaction strips `authorization`, `otp`, `refreshToken`, `deliveryOtp`, and `x-razorpay-signature`.
  - `GET /health/live` -> `{ status: 'ok', uptimeSeconds }` (`200`).
  - `GET /health/ready` -> verifies SQLite/Postgres `SELECT 1`, outbox worker state, and WS server readiness (`200` or `503`).
  - `GET /metrics` -> JSON/Prometheus metrics (`http_requests_total`, `http_request_duration_ms`, `ws_active_connections`, `outbox_pending_count`, `orders_created_total`).

---

## 6. Architecture Decision Records (ADRs)

### ADR-001: npm Workspaces Monorepo + `packages/shared-contracts`
- **Context:** Prompt 1 builds `apps/api` and `apps/customer-app`, while Prompt 2 attaches `apps/kitchen-kds`. Duplicating TypeScript types or validation logic across 3 apps guarantees schema drift (especially on paise GST fields, KDS states, and WS events).
- **Decision:** Adopt an **npm workspaces** monorepo with a pure TypeScript + Zod package (`packages/shared-contracts`) containing zero platform-specific (Node `fs` or React Native) dependencies.
- **Trade-offs:** (+) Zero contract drift across API, Customer App, and Prompt 2 KDS; runtime Zod parsing validates every REST boundary and WS payload. (-) Requires keeping `packages/shared-contracts` build/exports clean for both Node ESM and React Native Metro bundler (`metro.config.js` monorepo watchFolders configured in `apps/customer-app`).

### ADR-002: Expo Prebuild (CNG) + React Native New Architecture + Expo Router + Split Storage
- **Context:** The D2C app requires native-grade 60fps scrolling (`FlashList`), UPI Intent deep linking, Apple Pay / Google Pay / Razorpay native bridges, map pinning, FCM/APNs push, and `< 2.0s` cold start on mid-range Android.
- **Decision:** Standardize on **Expo Prebuild (CNG)** with `newArchEnabled: true` (Fabric, TurboModules, JSI, Hermes), **Expo Router**, **TanStack Query + Zustand + `react-native-mmkv`** for offline cart/preferences, and **`expo-secure-store`** exclusively for JWT tokens.
- **Trade-offs:** (+) Continuous Native Generation regenerates native `ios/`/`android/` cleanly in CI without manual Xcode/Gradle drift; MMKV + JSI gives synchronous cold-start cart hydration. (-) Requires Expo Development Builds (`expo-dev-client`) instead of Expo Go for native modules like MMKV, Maps, and Razorpay SDK.

### ADR-003: Integer Paise Arithmetic + Server-Side GST, Coupon & Two-Bucket Wallet Engine
- **Context:** Floating-point INR (`₹199.50 * 0.05`) causes off-by-1-paise GST mismatches and client tampering exposes promo/wallet bypasses.
- **Decision:** Represent all money strictly as **integer paise** (`MoneyPaise`), compute GST (`5%` food split `2.5%/2.5%`; `18%` packaging/delivery split `9%/9%`), evaluate the highest-saving coupon, and enforce two-bucket wallet caps (`REFUND_CREDIT` 100% first -> `LOYALTY_COIN` 25% capped at `₹200`) exclusively on `apps/api`.
- **Trade-offs:** (+) 100% deterministic invoice math, zero rounding drift, immune to client tampering. (-) Every cart mutation calls `POST /v1/cart/quote` when online (mitigated by optimistic local MMKV item counts and debounced quote refresh `< 150ms`).

### ADR-004: Fastify + `ws`/SSE + Node 24 `node:sqlite` Repository Layer with PostgreSQL + Redis Migration Path
- **Context:** Developers, CI pipelines, and QA gates must boot the full API + WebSocket stack in seconds without Docker/C++ toolchain failures, while production requires horizontal multi-instance scaling.
- **Decision:** Build `apps/api` on **Fastify + `ws` + SSE fallback**, isolating persistence behind explicit **Repository interfaces** backed by **Node 24 built-in `node:sqlite`** in local/CI and **PostgreSQL 16 + Redis PubSub** in production.
- **Trade-offs:** (+) Zero-daemon, zero-`node-gyp` local setup and ultra-fast `Fastify.inject()` integration tests; clean production upgrade path. (-) Requires maintaining SQL dialect parity between SQLite and Postgres migrations (enforced via minimal standard SQL DDL + automated migration smoke tests).

### ADR-005: Transactional Outbox + Dual-Role Real-Time Channel Authorization
- **Context:** Auto-86 updates and KDS status transitions must propagate to Customer and KDS sockets reliably within `<= 2s` without dual-write race conditions (DB commits, WS fails to emit).
- **Decision:** Persist every real-time event into `outbox_events` inside the **same ACID transaction** as the domain mutation; an outbox dispatcher publishes events to the `ws`/SSE Hub (and Push/WhatsApp jobs) keyed by `kitchenId`, `orderId`, `userId`, and `kdsStation` with strict channel authorization.
- **Trade-offs:** (+) Guaranteed consistency between DB state and real-time broadcasts plus `Last-Event-ID` catch-up support. (-) Adds one extra indexed table write per mutation (negligible at cloud-kitchen throughput).

---

## 7. Open Risks & Pre-Implementation Contract Checklist

1. **Metro Monorepo Resolution (`apps/customer-app` <-> `packages/shared-contracts`):** Expo `metro.config.js` must explicitly enable workspace `watchFolders` and `nodeModulesPaths` (or compile `shared-contracts` with `exports` pointing cleanly to `src`/`dist`) during Phase 3 scaffolding so Android/iOS bundles resolve Zod schemas cleanly.
2. **Expo Go vs Development Build Boundary:** Native `react-native-mmkv`, `react-native-maps`, and Razorpay/UPI Intent require an Expo Dev Client (`npx expo prebuild` / EAS Dev Build); CI and unit tests will include clean Jest mocks for native bridges.
3. **Node 24 `node:sqlite` Experimental Flag:** Node `v24.12.0` emits an `ExperimentalWarning` on first `import('node:sqlite')`; `apps/api` start scripts can pass `--no-warnings=ExperimentalWarning` or log cleanly without affecting behavior.
4. **Prompt 2 Readiness Verified:** Every KDS field (`prepStation`, `fireAt`, `holdStatus`, `kdsTicketState`, `sealPhotoUrl`, `deliveryOtp`) and endpoint (`/v1/kds/*`, `GET /v1/kds/tickets`, `GET /v1/realtime/ws`) is locked in `packages/shared-contracts` so Prompt 2 (`apps/kitchen-kds`) connects without backend contract changes.

---

## 8. UI/API Reconciliation Addendum (Quality Gate 2 Sign-Off)

Reconciled `03-ui-ux-design-spec.md` Section 5 against this locked contract prior to Phase 3 scaffolding:
1. **Route Naming Alignment:** Customer App Expo Router live tracking screen path locked to `app/tracking/[orderId].tsx` (deep links `kitchenroof://order/:id` normalized via `app/+native-intent.tsx`). Reorder validation endpoint locked to `POST /v1/orders/:id/reorder`.
2. **Station Load Level & ETA Label:** `VirtualBrandSchema` and `CartQuoteResponseSchema.etaSnapshot` include `stationLoadLevel: 'NORMAL' | 'BUSY' | 'HIGH_DEMAND'` alongside `isHighLoad` and `highLoadExtraMinutes` for Home/Storefront dynamic ETA pills.
3. **Auto-86 1-Tap Swap Substitutes:** `CartQuoteResponseSchema` includes `similarSubstitutesByItemId: Record<string, SimilarSubstituteItem[]>` so unavailable items in Cart offer instant 1-tap replacement suggestions.
4. **Cancellation Cutoff Preview:** `OrderSchema` includes `cancelCutoffAt: string | null` (`fireAt - 15m` for `SCHEDULED_HELD`) so the tracker displays exact free cancellation cutoffs.
5. **Support Eligibility Endpoint:** Added `GET /v1/orders/:id/support-eligibility` returning `{ isEligible, ineligibleReason, remainingAutoCredits30d, autoCreditMaxPaise, claimableItems[] }` for pre-submission Support UX transparency.
6. **WCAG AA Brand Theme Tokens:** `BrandThemeTokensSchema` separates decorative accent (`accentDecorativeHex`) from AA-verified button/hero tokens (`ctaBgHex`, `ctaTextHex`, `heroBgHex`, `heroTextHex`, `softBgHex`, `softTextHex`, plus dark mode equivalents).
