# Product Requirements Document (PRD) — Multi-Brand Cloud Kitchen Platform

**Document ID:** `PRD-01`  
**Version:** `1.0`  
**Scope Focus:** Prompt 1 — D2C Customer Ordering Mobile App (`apps/customer-app`), Shared Backend (`apps/api`), and Shared TypeScript/Zod Contracts (`packages/shared-contracts`), with explicit API/WebSocket readiness boundaries for Prompt 2 (`apps/kitchen-kds`).  
**Target Market:** India D2C (Metro & Tier-1 Urban Micro-Markets)  
**Currency & Units:** INR (`₹`) stored and computed strictly as **integer paise** (`100 paise = ₹1`).

---

## 1. Executive Summary & Problem Statement

### 1.1 Problem Statement
Indian urban food delivery customers frequently want meals across different cuisines in a single order—for example, a biryani, a smash burger, and a shake for a family dinner or hostel group. On legacy food aggregators or single-brand D2C apps:
1. **Cart Fragmentation & Fee Multiplication:** Ordering across two brands forces separate carts, separate checkouts, and multiple delivery + platform fees.
2. **Inventory Desync ("False Availability"):** Menu items appear available during browsing and checkout, only to be cancelled 15 minutes later when the kitchen runs out of a prep ingredient.
3. **Opaque Kitchen ETAs & Hygiene Trust Gaps:** Static "35–45 mins" estimates ignore real-time station load, and customers lack visual proof of tamper-proof packaging before dispatch.
4. **High Aggregator Commissions & Low D2C Retention:** Cloud kitchens lose 22–30% margin to third-party marketplaces and lack unified cross-brand loyalty wallets or self-service recovery tools.

### 1.2 Product Vision & Multi-Brand Cloud Kitchen Differentiators
Our platform powers a **single physical cloud kitchen roof hosting multiple distinct virtual food brands** (e.g., *Nizam's Dum House*, *Smash & Stack Burgers*, *Wok & Flame Pan-Asian*, *Sweet Vault Shakes & Desserts*), delivered directly to consumers via a native-grade iOS/Android D2C app:

1. **One Kitchen Roof, Unified Multi-Brand Cart:** Customers browse visually distinct virtual brand storefronts, combine dishes across any combination of brands into **one unified cart**, apply one optimized promo/wallet combo, pay in **one checkout**, and pay **one delivery fee**.
2. **Live Kitchen Sync (Auto-86 & Dynamic Prep ETA):** Inventory ("Auto-86") and kitchen station queue depths synchronize over WebSocket/SSE between the backend/KDS hub and every active customer session. Out-of-stock ingredients immediately disable affected dishes/variants across all brands, and ETAs adjust dynamically based on real-time station backlog.
3. **Granular Kitchen-to-Door Trust:** Customers track 6 real-time milestones (`ORDER_ACCEPTED` -> `COOKING_AT_STATION` -> `PACKED_AND_SEALED` -> `RIDER_PICKED_UP` -> `ARRIVING` -> `DELIVERED`), inspect an actual **Tamper-Proof Seal Photo Verification Badge**, and confirm handoff using a **4-digit Delivery OTP**.
4. **Contract-First Two-Prompt Readiness:** Every menu, cart, order, Auto-86, hold-and-fire slot, and KDS milestone DTO lives in `packages/shared-contracts`. Prompt 1 delivers the D2C mobile app + shared backend + KDS/rider simulator endpoints; Prompt 2 connects the Kitchen KDS tablet app (`apps/kitchen-kds`) directly to the exact same contracts without backend rewrites.

### 1.3 Representative Virtual Brands (Seed Catalog)
| Brand ID | Brand Display Name | Cuisine & Positioning | Primary Theme Accent | KDS Prep Station |
| :--- | :--- | :--- | :--- | :--- |
| `brand_biryani` | **Nizam's Dum House** | Hyderabadi dum biryanis, kebabs, mirchi ka salan | Royal Saffron (`#D97706`) / Deep Maroon | `STATION_DUM_TANDOOR` |
| `brand_burgers` | **Smash & Stack** | Double-smash burgers, loaded fries, spicy tenders | Ember Red (`#DC2626`) / Charcoal | `STATION_GRILL_FRY` |
| `brand_asian` | **Wok & Flame** | High-protein rice bowls, dim sum, chili garlic noodles | Jade Teal (`#0D9488`) / Obsidian | `STATION_WOK` |
| `brand_desserts` | **Sweet Vault** | Thick shakes, gulab jamun jars, molten brownies | Berry Plum (`#9333EA`) / Cream | `STATION_COLD_DESSERT` |

---

## 2. Target Market Localization (India D2C)

| Localization Dimension | Requirement & Specification |
| :--- | :--- |
| **Currency & Precision** | All prices, discounts, taxes, wallet coins, and totals are stored as **integer paise** (`number` / `int`). Display formatting uses Indian numbering (`en-IN`, e.g., `₹1,249` when divisible by 100, `₹1,249.50` otherwise). |
| **GST Breakdown** | Transparent tax line items compliant with Indian cloud kitchen billing:<br>• **Food GST (5%)**: `2.5% CGST + 2.5% SGST` applied to taxable food subtotal (`foodSubtotalPaise - item/couponFoodDiscountPaise`).<br>• **Packaging Fee & GST (18%)**: `9% CGST + 9% SGST` on container/packaging charges (and delivery fee if taxable, itemized cleanly as `packagingFeePaise`, `packagingGstPaise`, `deliveryFeePaise`, `deliveryGstPaise`). |
| **Authentication** | **+91 Mobile OTP** (`^[6-9]\d{9}$` local 10 digits, normalized to `+91XXXXXXXXXX`). 6-digit OTP, 30s resend cooldown, max 5 failed attempts / 15-min lockout. Guest browsing permitted; auth enforced at checkout, wallet, addresses, and support. |
| **Address Model** | India-specific address schema: Flat/Room/Floor, Building/Hostel Name, Street/Campus Landmark, PIN Code (6 digits), GPS pin (`lat`, `lng`), Delivery Radius Validation against Kitchen Pod, Contactless Drop Instructions, and **Saved Tags**: `Home`, `Work`, `Hostel`, `Other`. |
| **Dietary Markers** | FSSAI-standard visual marks on every menu item: **Veg** (green dot-in-square), **Non-Veg** (brown/red triangle-in-square), **Egg** (yellow/amber dot-in-square), plus badges for **Vegan**, **Halal**, **High-Protein** (`>= 25g`), Spice Level (`Mild`, `Medium`, `Fiery`), and **Allergens** (`Nuts`, `Dairy`, `Gluten`, `Soy`, `Shellfish`). |
| **Payment Rails** | **UPI Intent** (GPay, PhonePe, Paytm, BHIM), **Razorpay Checkout** (Cards, Netbanking, UPI Collect), **Google Pay** (Android), **Apple Pay** (iOS), plus **Kitchen Wallet Coins** partial/full combo. Prepaid-only in MVP (COD excluded to avoid RTO/tamper-seal disputes). |
| **Language** | English (`en-IN`) for MVP; all UI strings externalized via typed translation keys to support Hindi (`hi-IN`) & regional expansion in Phase 2. |

---

## 3. Deliverable 1 — Feasibility & Phasing Matrix

### 3.1 Feature Classification & Phasing Matrix

| Feature / Capability | Effort | Conversion / Retention Impact | Impact Rationale | Third-Party Dependencies | Phase Classification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Multi-Brand Storefronts & Unified Cross-Brand Cart** | Med | **High** | Core differentiator: eliminates multiple delivery fees and unlocks higher AOV (+25–35% multi-brand attach rate). | None (internal catalog + MMKV/API) | **MVP (Phase 1)** |
| **Unified Cross-Brand Search & Dietary/Macro/Allergen Filters** | Low–Med | **High** | Fast discovery across all brands for mixed-diet groups (Veg/Halal/High-Protein/Spice) directly improves browse-to-cart conversion. | None | **MVP (Phase 1)** |
| **Dish Customizer & 1-Tap "Make it a Meal" Combo Builder** | Med | **High** | Raises AOV with minimal friction; deterministic modifier validation prevents KDS prep errors. | None | **MVP (Phase 1)** |
| **Real-Time Auto-86 Inventory Sync (WebSocket/SSE)** | Med | **High** | Prevents post-payment cancellations, preserves customer trust, and keeps KDS/D2C synced (`<= 2s`). | Internal WS/SSE hub (Prompt 2 KDS hooks ready) | **MVP (Phase 1)** |
| **Dynamic Kitchen Prep ETA (Station Queue Load)** | Med | **Med–High** | Accurate ETAs lower cart abandonment and post-order "Where is my order?" support tickets. | Google Maps Distance Matrix / Haversine fallback | **MVP (Phase 1)** |
| **Smart "Best Savings Applied" Coupon Engine** | Med | **High** | Automatically maximizes discount at cart/checkout, eliminating coupon hunting and checkout drop-off. | None (server-side deterministic rule engine) | **MVP (Phase 1)** |
| **Low-Ticket Checkout Add-Ons Strip** | Low | **Med–High** | Captures high-margin impulse items (chutney, chaas, brownies ₹25–₹89) right before payment. | None | **MVP (Phase 1)** |
| **India Checkout: Razorpay, UPI Intent, GPay, Apple Pay & GST Split** | High | **High** | UPI Intent + native wallets account for >75% of urban Indian food payments; server-verified webhooks guarantee zero leakage. | Razorpay SDK/API, NPCI UPI Intent, Apple Pay / Google Pay | **MVP (Phase 1)** |
| **+91 Phone OTP Auth & SecureStore Session Persistence** | Med | **High** | Industry-standard frictionless Indian D2C onboarding; persists sessions securely across app restarts. | SMS OTP Gateway (MSG91/Twilio; dev sandbox adapter) | **MVP (Phase 1)** |
| **Scheduled Delivery Synced with KDS Hold-and-Fire Slots** | Med | **Med–High** | Captures planned office lunches and family dinners with predictable kitchen batching (`fireAt` schedule). | Internal scheduler + KDS contract | **MVP (Phase 1)** |
| **1-Tap Repeat Reorder (with Live 86 & Price Check)** | Low | **High** | Highest-converting flow for repeat office/hostel users (reduces order time from ~3 min to <15 sec). | None | **MVP (Phase 1)** |
| **Live 6-Stage KDS Milestones + Tamper Seal Photo Badge** | Med | **High** | Differentiates cloud kitchen hygiene and builds confidence in pre-paid delivery. | Object storage / CDN for seal image + WS/SSE | **MVP (Phase 1)** |
| **Live Rider Map + Contactless Instructions + 4-Digit Delivery OTP** | Med | **Med–High** | Prevents wrong-gate hostel/tech-park drops and ensures verified handoff. | Google Maps / Apple Maps + Location permissions | **MVP (Phase 1)** |
| **Cross-Brand Kitchen Wallet & Loyalty Coins (Earn/Redeem)** | Med | **High** | Drives direct D2C repeat retention across virtual brands without aggregator dependence. | None (internal atomic ledger) | **MVP (Phase 1)** |
| **Transactional Push (FCM/APNs) & WhatsApp Cloud API Alerts** | Med | **Med–High** | Proactive milestone & OTP alerts cut support contacts and re-engage repeat buyers. | Expo Notifications (FCM/APNs), Meta WhatsApp Cloud API (sandbox log adapter in dev) | **MVP (Phase 1)** |
| **In-App Self-Service Support & Automated Wallet Credit Caps** | Med | **High** | Turns service failures into instant retention via capped auto-refunds in wallet coins without agent overhead. | None (rule engine + photo upload) | **MVP (Phase 1)** |
| **Rule-Based Cross-Brand Upsells & Time-of-Day Merchandising** | Low | **Med** | Delivers 80% of personalization value in MVP (e.g., pairing drinks with biryani, late-night snacks) at near-zero complexity. | None | **MVP (Phase 1)** |
| **Offline Cart Persistence via MMKV** | Low | **Med** | Preserves multi-brand cart across network drops (hostel basements/elevators) and cold restarts. | `react-native-mmkv` | **MVP (Phase 1)** |
| **ML-Based AI Personalization Models (Collaborative Filtering / Embeddings)** | High | **Med** | Meaningful uplift only after >= 50k historical orders; premature before transaction data accumulates. | Feature store, ML inference service, analytics pipeline | **Growth (Phase 2)** |
| **Group Ordering (Shared Real-Time Multi-User Cart Link)** | High | **Med–High** | Strong virality for hostels & offices, but requires multi-user cart locking, deep-link guest sessions, and split-bill UX. | Deep-link / Universal Links, multi-user WS room | **Growth (Phase 2)** |
| **5-Day & 10-Day Meal Subscriptions / Meal Passes** | High | **High** | Locks in recurring lunch/dinner revenue, but requires UPI AutoPay mandates, daily skip/swap calendar, and forecast batching. | Razorpay Subscriptions / UPI AutoPay mandates | **Growth (Phase 2)** |
| **Passkeys (WebAuthn / FIDO2 Passwordless Auth)** | Med–High | **Low–Med** | Good security UX for returning users, but +91 OTP + SecureStore refresh tokens already provide optimal D2C conversion in India. | iOS Associated Domains, Android Digital Asset Links, WebAuthn RP | **Growth (Phase 2)** |

### 3.2 Phase 1 MVP vs. Phase 2 Foundations Boundary
To prevent rework when Phase 2 begins, Prompt 1 cleanly puts **extensible contract foundations** in place without building Phase 2 UI/complexity:
- **Group Ordering:** Phase 1 `Cart` and `Order` schemas are single-owner (`userId`), with an optional nullable `orderMetadata` / `groupSessionId?: string | null` extension slot reserved in shared contracts.
- **AI Personalization:** Phase 1 implements deterministic rule-based cross-brand add-ons and "Popular in Your Time Slot" merchandising; user events (`view_item`, `add_to_cart`, `purchase`) are structured for future Phase 2 ML ingestion.
- **Meal Subscriptions:** Phase 1 builds the atomic **Kitchen Wallet Ledger** (`EARN`, `REDEEM`, `SUPPORT_CREDIT`) and **Hold-and-Fire Slot Engine**, which directly power daily subscription redemptions in Phase 2.
- **Passkeys:** Phase 1 builds clean token-based auth (`+91 OTP` -> JWT access/refresh in `SecureStore`), keeping auth provider modular so `WebAuthn` assertion verification can plug in as an additional auth strategy in Phase 2.

### 3.3 Explicit Non-Goals (Out of Scope for Prompt 1)
1. **Kitchen KDS Tablet App UI (`apps/kitchen-kds`):** Strictly deferred to **Prompt 2**. Prompt 1 provides the API, WebSocket hub, shared contracts, and KDS/Rider simulation endpoints for QA and demos.
2. **Multi-Kitchen / Multi-City Dispatch Routing:** Prompt 1 serves one physical multi-brand kitchen pod within a defined service radius (though `kitchenId` is modeled in schemas for future horizontal scale).
3. **Third-Party Restaurant Marketplace Onboarding:** All virtual brands are kitchen-owned/operated under one roof.
4. **Cash on Delivery (COD) & Multi-Card Split Payment:** Excluded in Phase 1 to eliminate fake orders, RTO losses, and contactless/tamper-seal cash handling conflicts.
5. **Native Hindi/Regional UI Translation Copy:** Architecture externalizes strings (`i18n`), while actual localized copy ships in Phase 2.

---

## 4. User Personas & Role-Based Access Control (RBAC)

### 4.1 Target User Personas

| Persona | Profile & Context | Core Goals | Key Pain Points | Primary Features Used |
| :--- | :--- | :--- | :--- | :--- |
| **P1: Arjun Verma**<br>*"Office Lunch Orderer"* | 27, Product Engineer at a Bengaluru Tech Park. Orders solo or with 1 colleague between 12:00–1:30 PM. | Quick reorder under 15 seconds, high-protein macro transparency, predictable arrival between meetings. | Orders arriving 25 min late into a client call; tedious multi-screen checkouts; lack of macro info. | 1-Tap Reorder, Scheduled 1:00 PM Slot, High-Protein Filter, `Work` Address Tag, UPI Intent (GPay). |
| **P2: Riya Sharma**<br>*"Hostel Late-Night Craver"* | 20, Engineering Student in a Pune Hostel. Orders between 10:30 PM–1:30 AM with roommates. | Combine fries/burgers + shakes + biryani in 1 cart with 1 delivery fee; instant wallet cashback; easy gate pickup. | Paying 3x delivery charges across brands; late-night items getting cancelled after payment; guard-gate handoff confusion. | Multi-Brand Cart, Auto-86 Live Indicators, `Hostel` Tag + Contactless Note, Low-Ticket Add-ons, Wallet Coins, Self-Service Missing-Item Credit. |
| **P3: Meera & Karthik Nair**<br>*"Family Multi-Brand Dinner Planners"* | 36, Working Parents in a Hyderabad Gated Community ordering for 4 (kids + parents). | Satisfy diverse tastes & dietary needs (Veg, Halal, No Nuts, Mild Spice) in one checkout with strict hygiene proof. | Allergen ambiguity; missing/tampered containers; juggling separate delivery riders arriving at different times. | Brand Storefronts, Veg/Halal/Allergen/Spice Filters, "Make it a Meal" Builder, Scheduled 8:00 PM Slot, Tamper-Proof Seal Photo, Delivery OTP. |
| **P4: Kitchen & Ops Simulator**<br>*(Internal System Actor / Prompt 2 Bridge)* | Cloud Kitchen Station Lead / Packing Lead / Delivery Simulator (Prompt 1 admin/test actor; becomes KDS App user in Prompt 2). | Flip Auto-86 flags instantly, advance KDS milestones per station, attach tamper-seal photo, dispatch rider pings. | Desynced menus causing angry calls; delayed hold-and-fire order visibility. | Protected KDS & Simulator endpoints (`Auto-86`, `Advance Milestone`, `Upload Seal Photo`, `Fire Scheduled Orders`). |

### 4.2 Role & Permission Matrix (RBAC)

| Role | Browse Brands & Menus | Manage Local/Server Cart | Place Orders & Pay | View/Manage Own Addresses, Wallet & Support | Advance KDS Milestones / Toggle Auto-86 / Upload Seal Photo | Receive Payment Webhooks |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Guest (Unauthenticated)** | ✅ Yes | ✅ Local MMKV Cart | ❌ Redirects to +91 OTP | ❌ No | ❌ Forbidden (`401`) | ❌ No |
| **Customer (`CUSTOMER`)** | ✅ Yes | ✅ Synced Cart | ✅ Own Orders Only | ✅ Own Records Only (`userId` scoped) | ❌ Forbidden (`403`) | ❌ No |
| **KDS / Ops Simulator (`KDS_OPERATOR`)** | ✅ Yes | ❌ N/A | ❌ N/A | ❌ Cannot read customer PII beyond ticket mask | ✅ Authorized (Prompt 2 KDS & Prompt 1 Simulators) | ❌ No |
| **Support Admin (`SUPPORT_ADMIN`)** | ✅ Yes | ❌ N/A | ❌ N/A | ✅ Escalated Tickets Only | ❌ No (View-Only Audit) | ❌ No |
| **Payment Webhook (`GATEWAY_WEBHOOK`)** | ❌ N/A | ❌ N/A | ❌ N/A | ❌ N/A | ❌ N/A | ✅ Verified by HMAC-SHA256 Signature |

---

## 5. Functional Requirements & User Stories

### Epic A: Multi-Brand Discovery & Smart Menu

#### `US-101` — Virtual Brand Storefronts with Distinct Visual Themes [MVP]
- **Story:** As a Customer, I want to browse each virtual brand under the kitchen roof in its own themed storefront while clearly seeing that all brands share one cart and one delivery fee, so I enjoy distinct culinary identities without fragmented ordering.
- **Acceptance Criteria:**
  - **Given** the customer is on the Home screen, **When** brands finish loading, **Then** all active virtual brands under the kitchen pod render in a brand switcher strip and hero cards with each brand's theme accent color, tagline, rating, and live prep ETA range.
  - **Given** the customer taps a brand card (e.g., *Smash & Stack*), **When** the Brand Storefront opens, **Then** the header, badges, and CTA accents adopt that brand's theme tokens while displaying a persistent banner: `"Kitchen Roof: Combine any brands • 1 Delivery Fee"`.
  - **Given** a brand is temporarily closed or outside operating hours, **When** its storefront is viewed, **Then** a `"Currently Closed • Opens at HH:MM"` banner appears and add-to-cart actions for that brand are disabled while allowing browsing.

#### `US-102` — Unified Cross-Brand Search & Category Navigation [MVP]
- **Story:** As a Customer, I want to search for dishes, ingredients, or brands across all virtual brands from a single search bar, so I don't have to switch between storefronts to find what I'm craving.
- **Acceptance Criteria:**
  - **Given** the customer types `"paneer"` or `"brownie"` in the global search bar, **When** at least 2 characters are entered (debounced <= 250ms), **Then** matching dishes from all virtual brands appear grouped or badged with their source brand name and price in `₹`.
  - **Given** a search returns zero matches under current filters, **When** the empty state renders, **Then** the app displays a `"Clear filters"` action and popular cross-brand recommendations.
  - **Given** the menu list contains 100+ items across brands, **When** the user scrolls rapidly on a mid-range Android device, **Then** FlashList maintains smooth scrolling (`60fps` target) with no clipped cards or missing images.

#### `US-103` — Dietary, Spice, Allergen & Macro Filters [MVP]
- **Story:** As a health-conscious or dietary-restricted Customer, I want to filter menus by Veg, Vegan, Halal, High-Protein, Spice Level, and Allergen exclusions and see macro info, so I can safely pick meals for myself and my family.
- **Acceptance Criteria:**
  - **Given** the menu or search screen is open, **When** the customer activates `Veg Only` and `Exclude: Nuts`, **Then** only vegetarian dishes without `Nuts` in their allergen list remain visible across all brand sections, and every card displays the FSSAI Veg/Non-Veg/Egg indicator.
  - **Given** the customer selects `High-Protein (>=25g)` and `Spice: Mild`, **When** results update, **Then** each matching dish displays its protein grams, calorie badge, and spice indicator (`Mild` / `Medium` / `Fiery`).
  - **Given** an item contains a known allergen (`Dairy`, `Nuts`, `Gluten`, `Soy`), **When** the item card or detail sheet opens, **Then** allergen tags are explicitly rendered in high-contrast warning pills.

#### `US-104` — Dish Customizer & 1-Tap "Make it a Meal" Combo Builder [MVP]
- **Story:** As a Customer, I want to customize dish variants/add-ons and upgrade any eligible main dish into a meal combo with 1 tap, so I get exact preparation and better value effortlessly.
- **Acceptance Criteria:**
  - **Given** the customer taps a customizable item (e.g., *Hyderabadi Chicken Dum Biryani*), **When** the customizer bottom sheet opens, **Then** required option groups (e.g., Portion Size `minSelect=1, maxSelect=1`) and optional add-on groups (e.g., `Extra Salan`, `Boiled Egg`, `maxSelect=3`) render with exact integer paise price deltas.
  - **Given** a required customization group has not been selected, **When** the customer taps `"Add to Cart"`, **Then** the CTA highlights the missing required group with an inline validation message and prevents submission.
  - **Given** an item has an eligible `"Make it a Meal"` pairing (e.g., `+ Mint Raita + Masala Thums Up for ₹99 instead of ₹140`), **When** the customer toggles the 1-tap combo switch, **Then** the combo side and drink attach to the cart line item showing the savings badge and updated total in paise.

#### `US-105` — Real-Time Auto-86 Inventory Sync [MVP]
- **Story:** As a Customer, I want out-of-stock dishes and add-ons to update immediately on my screen without refreshing, so I never waste time ordering an item the kitchen just ran out of.
- **Acceptance Criteria:**
  - **Given** the customer is browsing a storefront or viewing search results while connected to the WebSocket/SSE stream, **When** the backend/KDS emits an `INVENTORY_86_UPDATED` event marking `itemId` (or `variantId`/`addonId`) as `isAvailable: false`, **Then** within `<= 2 seconds` the item's Add button switches to a disabled `"Sold Out (Auto-86)"` badge and suggests in-stock alternatives.
  - **Given** a specific add-on (e.g., `Truffle Mayo`) is Auto-86'd while the main burger remains available, **When** the customizer sheet opens, **Then** the unavailable add-on is disabled (`"Unavailable"`) while the base burger remains orderable.
  - **Given** the customer's network briefly drops and reconnects, **When** WebSocket reconnects or screen focuses, **Then** the client fetches fresh menu availability via REST so no stale in-stock cache remains.

#### `US-106` — Dynamic Kitchen Prep ETA [MVP]
- **Story:** As a Customer, I want to see a realistic delivery ETA reflecting current kitchen station load before I check out, so I know whether food will arrive on time for my break.
- **Acceptance Criteria:**
  - **Given** the kitchen pod is handling active orders, **When** the customer views Home, Brand Storefront, or Cart, **Then** the displayed ETA range (e.g., `25–32 mins`) reflects `max(stationQueueEtaMinutes) + itemPrepMinutes + estimatedTransitMinutes` computed by the backend.
  - **Given** a brand's assigned station queue exceeds high-load threshold (e.g., > 8 open tickets), **When** the customer views that brand or cart, **Then** a subtle `"High Kitchen Demand (+6 mins)"` indicator explains the dynamic adjustment.

---

### Epic B: Frictionless Cart, Checkout & Scheduling

#### `US-201` — Cross-Brand Grouped Unified Cart [MVP]
- **Story:** As a Customer ordering across multiple virtual brands, I want all items grouped cleanly by brand in one unified cart with a single delivery fee, so I see exactly what I'm getting and save on delivery fees.
- **Acceptance Criteria:**
  - **Given** the customer adds items from *Nizam's Dum House* and *Sweet Vault*, **When** the Cart screen opens, **Then** items appear under brand sub-headers showing each brand's subtotal, while the billing summary applies **one delivery fee** (or `₹0` once unified cart food subtotal meets the free-delivery threshold, e.g., `₹399`).
  - **Given** the customer adjusts quantity (`+` / `-`) or removes the last item of a brand, **When** quantity reaches `0`, **Then** the line item and its empty brand header collapse cleanly, and totals recalculate immediately via server cart preview or authoritative quote.
  - **Given** the customer closes the app or loses cellular signal mid-browse, **When** the app reopens offline, **Then** the cart persists locally in `MMKV` and reconciles against live server pricing/Auto-86 status once connectivity returns.

#### `US-202` — Smart "Best Savings Applied" Coupon Engine [MVP]
- **Story:** As a Customer, I want the checkout to automatically discover and apply the coupon that saves me the most money, so I never miss a discount or waste time guessing promo codes.
- **Acceptance Criteria:**
  - **Given** the cart has eligible coupons (e.g., `WELCOME100`: ₹100 off >= ₹299; `FEAST20`: 20% off up to ₹180 on >= ₹599; `COMBO75`: ₹75 off when ordering >= 2 virtual brands), **When** the cart total reaches ₹650 across 2 brands, **Then** the server automatically selects and applies `FEAST20` (₹130 savings > ₹100 > ₹75) and displays `"Best Savings Applied: FEAST20 (-₹130)"`.
  - **Given** the customer taps `"View All Coupons"`, **When** the coupon drawer opens, **Then** eligible coupons show exact savings in `₹`, ineligible coupons display the shortfall reason (e.g., `"Add ₹120 more to unlock"`), and the user may switch or enter a custom code manually.
  - **Given** the customer removes an item dropping the cart below a coupon's minimum order value, **When** cart totals recalculate, **Then** the backend automatically swaps to the next-best eligible coupon or removes the invalidated coupon with a clear toast notice.

#### `US-203` — Low-Ticket Cross-Brand Checkout Add-Ons [MVP]
- **Story:** As a Customer reviewing my cart, I want to add quick low-priced sides, drinks, or desserts right inside the cart screen, so I can complete my meal or reach free delivery without navigating back to menus.
- **Acceptance Criteria:**
  - **Given** the Cart screen has at least 1 item, **When** the `"Complete Your Meal"` horizontal strip renders, **Then** up to 8 in-stock items priced `<= ₹99` (prioritizing complementary items from brands not yet in cart or popular beverages/desserts) appear with a 1-tap `+ Add` button.
  - **Given** a recommended add-on is Auto-86'd in real time, **When** the `INVENTORY_86_UPDATED` event arrives, **Then** that add-on is immediately removed from the checkout add-on strip.

#### `US-204` — 1-Tap Repeat Reorder with Live Validation [MVP]
- **Story:** As a repeat Customer, I want to reorder a previous multi-brand order with one tap, while being warned if anything is sold out or repriced, so my regular orders take seconds.
- **Acceptance Criteria:**
  - **Given** the customer has at least one past delivered order, **When** they tap `"Reorder"` on Home or Order History, **Then** the client validates every item, variant, and add-on against live menu prices and Auto-86 availability.
  - **Given** all items from the past order are available, **When** validation succeeds, **Then** the items populate the cart (replacing or confirming merge if current cart is non-empty) and navigate directly to Cart.
  - **Given** one dish from the past order is currently Auto-86'd or repriced, **When** the customer taps `"Reorder"`, **Then** available items are added to the cart and a clear summary sheet lists `"1 item unavailable (Sold Out)"` or `"Price updated by +₹10"` before checkout.

#### `US-205` — Scheduled Delivery Synced with KDS Hold-and-Fire Slots [MVP]
- **Story:** As a Customer planning lunch or family dinner ahead of time, I want to schedule my order for a specific 30-minute window so the kitchen starts cooking right before my slot rather than letting food sit cold.
- **Acceptance Criteria:**
  - **Given** the customer taps the delivery timing selector in Cart/Checkout, **When** choosing `"Schedule for Later"`, **Then** available 30-minute windows (e.g., `1:00 PM – 1:30 PM`, `8:00 PM – 8:30 PM`) for Today and Tomorrow load from the backend with remaining kitchen capacity.
  - **Given** a slot starts in less than the minimum kitchen lead-time cutoff (e.g., `< 45 minutes` from `now`), **When** slots are queried or submitted, **Then** that slot is unavailable/disabled and cannot be booked.
  - **Given** a scheduled order is paid successfully, **When** the order is persisted, **Then** its status enters `SCHEDULED_HELD` with an explicit server-computed `fireAt = slotStartAt - prepDuration - 10 mins` timestamp so the KDS holds prep until `fireAt`.
  - **Given** the customer delays checkout and a selected slot crosses its cutoff before payment submission, **When** `POST /orders/checkout` runs, **Then** the server returns `409 SLOT_EXPIRED` and the UI prompts the customer to pick a new slot or switch to `ASAP` without clearing their cart.

#### `US-206` — India Multi-Rail Checkout (UPI Intent, Razorpay, GPay, Apple Pay & Wallet) [MVP]
- **Story:** As a Customer, I want to pay smoothly using UPI apps (GPay/PhonePe/Paytm), Apple Pay, Cards, or Kitchen Wallet Coins with clear GST breakdown, so checkout completes in seconds without payment anxiety.
- **Acceptance Criteria:**
  - **Given** the customer taps `"Proceed to Pay"` with a serviceable address selected, **When** the Checkout sheet loads, **Then** it displays itemized Food Subtotal, Packaging Fee, GST (`CGST 2.5% + SGST 2.5%` food + packaging GST), Delivery Fee, Coupon Discount, Wallet Coins Applied, and authoritative Payable Total (`₹`).
  - **Given** the customer toggles `"Use Kitchen Wallet Coins"`, **When** enabled, **Then** the server applies `REFUND_CREDIT` balance up to `100%` of the payable order total and `LOYALTY_COIN` balance up to `25%` of `taxableFoodPaise` (capped at `₹200` / `20000` paise per order), consuming `REFUND_CREDIT` first per Section 6.2.
  - **Given** the customer chooses `UPI Intent` / `GPay` / `Apple Pay` / `Card`, **When** payment initiates, **Then** the backend creates an idempotent `PaymentIntent` (`Razorpay order_id` or sandbox token) and handles:
    - **Success:** signature verified server-side -> order transitions to `ORDER_ACCEPTED` (or `SCHEDULED_HELD`) -> navigates to Live Tracking.
    - **Cancelled / Failed:** cart remains intact, order payment record marked `FAILED`, and customer can retry payment immediately.
    - **Pending / App Switch Delay:** app polls payment status with backoff until confirmed or timed out cleanly.

#### `US-207` — Group Ordering via Shared Multi-User Cart Link [Phase 2 — Growth]
- **Story:** As a Host organizing a hostel or office group order, I want to share a deep link so friends can add their own dishes from any virtual brand into my cart before I check out once.
- **Acceptance Criteria:**
  - **Given** a logged-in customer starts a Group Cart session in Phase 2, **When** invited participants open the shared link, **Then** participants can add/remove their tagged items in real time until the Host locks the cart and completes single-payer checkout.
  - **Note:** Excluded from Phase 1 MVP UI; `groupSessionId?: string | null` reserved in contracts for Phase 2 extensibility.

---

### Epic C: Live Kitchen-to-Door Tracking & Trust

#### `US-301` — Granular 6-Stage KDS Milestone Tracker [MVP]
- **Story:** As a Customer waiting for my order, I want real-time visibility into exact kitchen stations and delivery stages, so I always know what is happening with my food.
- **Acceptance Criteria:**
  - **Given** an active order is placed, **When** the customer views the Live Order Tracker, **Then** the timeline displays all 6 sequential milestones with timestamps:
    1. `ORDER_ACCEPTED`
    2. `COOKING_AT_STATION` (plus per-brand station chips e.g. *Dum Station: Cooking* / *Grill Station: Ready*)
    3. `PACKED_AND_SEALED`
    4. `RIDER_PICKED_UP`
    5. `ARRIVING`
    6. `DELIVERED`
  - **Given** the order is scheduled for later, **When** viewed prior to `fireAt`, **Then** the tracker shows `SCHEDULED_HELD` with `"Scheduled for [Slot Window] • Kitchen fires at [fireAt]"` and allows cancellation up to cutoff.
  - **Given** the backend/KDS emits an `ORDER_STATUS_UPDATED` WebSocket/SSE event, **When** received by the customer app, **Then** the milestone stepper and dynamic ETA animate immediately without requiring manual refresh.

#### `US-302` — Tamper-Proof Seal Photo Verification Badge [MVP]
- **Story:** As a hygiene-conscious Customer, I want to see an actual photo of my sealed multi-brand bag once packed, so I have visual proof my food wasn't opened during transit.
- **Acceptance Criteria:**
  - **Given** an order reaches `PACKED_AND_SEALED`, **When** the packing station attaches a tamper-seal photo and seal code (e.g., `SEAL-8842`), **Then** the Live Order Tracker unlocks a `"Tamper-Proof Seal Verified"` badge with thumbnail preview, seal ID, and packing timestamp.
  - **Given** the customer taps the badge, **When** the seal modal opens, **Then** the full photo renders with zoom capability and verification guidance (`"Check seal ID #SEAL-8842 matches your bag sticker before sharing OTP"`).

#### `US-303` — Live Rider Map, Contactless Instructions & 4-Digit Delivery OTP [MVP]
- **Story:** As a Customer, I want to track my rider on a map, set contactless drop instructions, and confirm delivery with a 4-digit OTP, so my order isn't dropped at the wrong hostel gate or marked delivered falsely.
- **Acceptance Criteria:**
  - **Given** the order is in `RIDER_PICKED_UP` or `ARRIVING`, **When** the customer opens the Live Tracker, **Then** an interactive map displays the Kitchen Pod pin, Customer Delivery Pin, live Rider marker updating via `RIDER_LOCATION_UPDATED`, and countdown ETA.
  - **Given** the order has reached `RIDER_PICKED_UP` or `ARRIVING`, **When** the customer views the handoff card, **Then** a prominently displayed **4-digit Delivery OTP** (e.g., `4 8 2 9`), contactless instruction badge (e.g., `"Leave with Hostel Guard"`), and masked Call Rider action appear.
  - **Given** the rider attempts delivery completion on the backend/simulator, **When** OTP verification is triggered without matching the 4-digit OTP (unless overridden by verified contactless drop photo proof), **Then** the transition to `DELIVERED` is rejected.

#### `US-304` — Saved Addresses with Map Pinning & Hostel/Work/Home Tags [MVP]
- **Story:** As a Customer delivering to campuses, offices, or gated homes, I want to pin my exact gate on a map and save addresses tagged `Home`, `Work`, or `Hostel`, so riders find me on the first try.
- **Acceptance Criteria:**
  - **Given** the customer creates or edits an address, **When** they drag the map pin or use current GPS location, **Then** latitude/longitude update accurately and the server validates serviceability within the kitchen delivery radius (e.g., `<= 7.0 km` Haversine).
  - **Given** the pinned location lies outside the kitchen delivery radius, **When** the customer taps `"Save Address"`, **Then** an informative `"Outside current 7 km delivery zone"` warning appears and prevents checkout selection for that address.
  - **Given** the customer tags an address as `Hostel`, **When** saved, **Then** hostel-specific instruction hints (Block/Room/Main Gate/Security drop) are supported and rendered cleanly in checkout and rider cards.

---

### Epic D: Retention, Loyalty & Self-Service Support

#### `US-401` — Cross-Brand Kitchen Wallet & Loyalty Coins [MVP]
- **Story:** As a repeat Customer, I want to earn Loyalty Coins across every virtual brand and spend them seamlessly on my next order from any brand, so ordering direct rewards me far better than aggregator apps.
- **Acceptance Criteria:**
  - **Given** an order transitions to `DELIVERED`, **When** loyalty settlement executes (idempotently once per order), **Then** the customer's Kitchen Wallet receives **5% cashback in Coins** (`1 Coin = ₹1 = 100 paise`) on net paid food subtotal (`floor(netFoodPaidPaise * 0.05)`), recorded in the immutable wallet ledger.
  - **Given** the customer has a positive wallet balance at checkout, **When** they toggle `"Apply Wallet Balance"`, **Then** `REFUND_CREDIT` balance applies up to `100%` of the payable order total, while `LOYALTY_COIN` rewards apply up to `25%` of `taxableFoodPaise` (capped at `₹200` / `20000` paise per order), strictly enforced by the server per Section 6.2.
  - **Given** the customer opens the Kitchen Wallet screen, **When** loaded, **Then** available balance (`₹`), breakdown (`Cashback Coins` vs `Instant Refund Credits`), and chronological transaction ledger (`EARN`, `REDEEM`, `SUPPORT_CREDIT`, `EXPIRED`) render accurately.

#### `US-402` — Transactional Push (FCM/APNs) & WhatsApp Cloud API Alerts [MVP]
- **Story:** As a Customer, I want instant Push and optional WhatsApp notifications when my order is accepted, packed with seal photo, arriving with OTP, or delivered, so I don't have to stare at the tracking screen.
- **Acceptance Criteria:**
  - **Given** the customer grants push notification permission and/or opts into WhatsApp updates, **When** order status changes to `ORDER_ACCEPTED`, `PACKED_AND_SEALED`, `ARRIVING` (including 4-digit OTP), or `DELIVERED`, **Then** the backend dispatches idempotent notification jobs to FCM/APNs and the WhatsApp Cloud API adapter (logging structured payload in local dev/sandbox when external credentials are absent).
  - **Given** a customer disables WhatsApp alerts in Profile Preferences, **When** subsequent milestones occur, **Then** WhatsApp dispatch is skipped while in-app/push notifications respect push preference settings.

#### `US-403` — In-App Self-Service Support & Automated Wallet Credit Engine [MVP]
- **Story:** As a Customer experiencing a missing item, spill, wrong dish, or severe delay, I want to resolve it in-app within 30 seconds and get an instant wallet credit when eligible, so a bad meal doesn't ruin my trust.
- **Acceptance Criteria:**
  - **Given** a `DELIVERED` order (within 24 hours of delivery) or an active order delayed `> 20 minutes` past guaranteed SLA, **When** the customer taps `"Help with Order"` and selects an issue category (`MISSING_ITEM`, `SPILL_OR_DAMAGED_SEAL`, `WRONG_ITEM`, `LATE_DELIVERY`), **Then** they can select affected order item(s), attach an optional/required photo (required for spill/wrong item), and submit.
  - **Given** the calculated claim value is within the automated instant-credit threshold (`<= ₹250` / `25000 paise` per order AND customer has `<= 2` automated credits in the rolling 30-day window), **When** submitted, **Then** the backend immediately resolves the ticket as `AUTO_CREDITED`, credits the customer's Wallet atomically, and displays confirmation within `<= 2 seconds`.
  - **Given** the claim exceeds `₹250` or the 30-day frequency cap, **When** submitted, **Then** the ticket is persisted with status `ESCALATED_FOR_REVIEW`, assigned a ticket ID, and displays a clear `"Support team reviewing • Response within 2 hours"` status without silent rejection.

#### `US-404` — GST Tax Invoice & Order History View [MVP]
- **Story:** As a Customer (especially corporate lunch orderers seeking reimbursement), I want to view itemized past orders with complete GST breakdowns and order statuses, so I can track expenses and repeat orders easily.
- **Acceptance Criteria:**
  - **Given** the customer opens Order History, **When** orders load, **Then** past and active orders render sorted newest-first showing brands involved, total paid in `₹`, date/time, current status badge, and `"Reorder"` / `"View Invoice"` actions.
  - **Given** the customer opens Order Detail / Tax Invoice, **When** rendered, **Then** it shows Kitchen Legal Name, FSSAI License Number, GSTIN, itemized dishes grouped by brand, Food GST (2.5% CGST + 2.5% SGST), Packaging Fee + GST, Delivery Fee, Discounts, Wallet Used, and Payment Reference ID.

#### `US-405` — 5-Day & 10-Day Meal Subscriptions / Meal Passes [Phase 2 — Growth]
- **Story:** As an office worker or hostel student, I want to buy a discounted 5-day or 10-day lunch/dinner pass and schedule daily meals automatically or swap dishes before cutoff, so I save money on weekday meals.
- **Acceptance Criteria:**
  - **Given** Meal Passes launch in Phase 2, **When** a user purchases a 5-day or 10-day pass via UPI AutoPay or prepaid bundle, **Then** they receive daily meal credits redeemable across eligible bowls/biryanis with support for skip/pause up to 2 hours prior to each day's slot.
  - **Note:** Excluded from Phase 1 MVP; Phase 1 Wallet + Scheduled Hold-and-Fire architecture lays the foundation.

---

### Epic E: Security, Auth & Server-Side Integrity

#### `US-501` — +91 Phone OTP Authentication & SecureStore Token Persistence [MVP]
- **Story:** As a Customer, I want fast +91 phone OTP sign-in that keeps me safely logged in across app restarts without exposing my session tokens, so I don't need to remember passwords.
- **Acceptance Criteria:**
  - **Given** an unauthenticated user enters an invalid mobile number (not 10 digits starting with `6–9`), **When** tapping `"Send OTP"`, **Then** inline validation prevents the API call and requests a valid Indian `+91` mobile number.
  - **Given** a valid `+91` number requests OTP more than 3 times in 5 minutes or enters 5 consecutive wrong OTPs, **When** the next attempt occurs, **Then** the server enforces rate limiting (`429 TOO_MANY_REQUESTS` with retry countdown) or temporary lockout (`423 LOCKED`).
  - **Given** OTP verification succeeds, **When** JWT access + refresh tokens return, **Then** tokens are persisted strictly in `expo-secure-store` (iOS Keychain / Android Keystore), never in plain `MMKV` or `AsyncStorage`, and automatically refresh seamlessly on `401` before retrying the failed request once.

#### `US-502` — Server-Side Authoritative Pricing, GST, Promo & Wallet Calculation [MVP]
- **Story:** As the Platform Owner, I want all prices, taxes, coupon discounts, delivery fees, and wallet redemptions calculated exclusively on the backend, so compromised or outdated client apps can never underpay or bypass promo caps.
- **Acceptance Criteria:**
  - **Given** the client submits a quote or checkout payload containing item IDs, variants, add-ons, quantities, coupon code, wallet toggle, and address ID, **When** the server evaluates the order, **Then** any client-supplied prices or totals are ignored (or rejected if schema forbids them), and all amounts are computed from authoritative server database records in integer paise.
  - **Given** a price changed between cart view and checkout, **When** checkout runs with an optional `expectedTotalPaise` guard or returns quote diff, **Then** the server warns or rejects stale quotes (`409 PRICE_CHANGED`) so the customer sees the exact final payable amount before paying.

#### `US-503` — Checkout & Payment Webhook Idempotency [MVP]
- **Story:** As a Customer and Platform Owner, I want double-taps, flaky retries, and duplicate Razorpay webhooks to never create duplicate orders, double-debit wallet coins, or double-credit loyalty rewards.
- **Acceptance Criteria:**
  - **Given** a client sends `POST /orders/checkout` with an `Idempotency-Key` header and taps Pay twice rapidly, **When** the second identical request arrives, **Then** the backend returns the exact original created order/payment intent without deducting wallet balance twice or inserting a second order.
  - **Given** Razorpay (or sandbox simulator) sends the same `payment.captured` webhook payload twice, **When** HMAC-SHA256 signature verification passes, **Then** the first call transitions the order and marks payment captured, while the duplicate webhook logs an idempotent hit and returns `200 OK` with zero duplicate state mutations or loyalty coin double-credits.
  - **Given** a webhook arrives with an invalid or missing signature, **When** verified, **Then** the backend immediately rejects it with `401 Unauthorized` and logs a security audit event.

#### `US-504` — KDS & Rider Ops Authorization Boundary (Prompt 1 -> Prompt 2) [MVP]
- **Story:** As a Security & Systems Architect, I want KDS mutation endpoints (Auto-86 toggles, kitchen milestone transitions, seal photo attachment, rider GPS pings) strictly isolated behind operator/simulator authorization and shared contract schemas, so Prompt 1 customers cannot tamper with orders and Prompt 2 KDS plugs in cleanly.
- **Acceptance Criteria:**
  - **Given** an authenticated `CUSTOMER` attempts to call `POST /kds/orders/:id/advance`, `PATCH /kds/inventory/86`, or `POST /kds/orders/:id/seal-photo`, **When** RBAC middleware inspects the token role, **Then** the backend responds `403 Forbidden`.
  - **Given** the Prompt 1 QA suite or demo panel calls those endpoints using a valid `KDS_OPERATOR` / dev-simulator token (strictly guarded in production), **When** valid Zod payloads from `packages/shared-contracts` are sent, **Then** the backend updates state, persists audit events, and broadcasts real-time WebSocket/SSE updates to subscribed customer clients.

---

### Epic F: Growth Phase 2 Stories (Documented for Roadmap Traceability)

#### `US-601` — Biometric Passkeys (WebAuthn / FIDO2) [Phase 2 — Growth]
- **Story:** As a returning Customer, I want to authenticate using FaceID / Fingerprint Passkeys instead of waiting for an SMS OTP on repeat logins.
- **Scope Boundary:** Phase 2 feature requiring Associated Domains / Digital Asset Links and WebAuthn Relying Party verification; Phase 1 uses +91 OTP + SecureStore silent refresh.

#### `US-602` — ML Personalization & Smart Meal Recommendations [Phase 2 — Growth]
- **Story:** As a frequent Customer, I want personalized home feeds ranked by my past cuisine preferences, spice profile, and weekday ordering times.
- **Scope Boundary:** Phase 2 feature built atop Phase 1 structured analytics events; Phase 1 uses deterministic rule-based merchandising & complementary cart add-ons.

---

## 6. Data Entities & Deterministic Business Rules

### 6.1 Core Domain Entities (Shared Contracts Blueprint)
- **Kitchen & Catalog:** `KitchenPod`, `VirtualBrand`, `MenuCategory`, `MenuItem`, `MenuVariant`, `AddonGroup`, `AddonOption`
- **Cart & Promo:** `CartDraft` (local MMKV + server sync), `CartLineItem`, `Coupon`, `CheckoutQuote`
- **Orders & KDS Sync:** `Order`, `OrderBrandGroup`, `OrderLineItem`, `OrderStatusEvent`, `StationPrepTicket`, `KitchenTimeSlot`, `TamperSealProof`, `RiderTelemetry`
- **User, Wallet & Support:** `UserProfile`, `SavedAddress`, `WalletAccount`, `WalletTransaction`, `SupportTicket`, `NotificationPreference`, `NotificationDispatchLog`

### 6.2 Authoritative Pricing, GST & Wallet Rules (Integer Paise)
All arithmetic uses integer paise and half-up rounding (`Math.round`):
1. **Line Item Base:** `unitPricePaise = variantPricePaise + sum(selectedAddonPricesPaise)` (or `comboBundlePricePaise` when "Make it a Meal" is active).
2. **Food Subtotal (`foodSubtotalPaise`):** `sum(lineItem.unitPricePaise * lineItem.quantity)`.
3. **Promo Discount (`couponDiscountPaise`):** Computed on `foodSubtotalPaise` (capped at `coupon.maxDiscountPaise` and never exceeding `foodSubtotalPaise`).
4. **Taxable Food Amount (`taxableFoodPaise`):** `foodSubtotalPaise - couponDiscountPaise`.
5. **Food GST (`foodGstPaise`):** `Math.round(taxableFoodPaise * 0.05)` split evenly for invoice display (`cgstFoodPaise = Math.floor(foodGstPaise / 2)`, `sgstFoodPaise = foodGstPaise - cgstFoodPaise`).
6. **Packaging Fee & GST:**
   - `packagingFeePaise`: e.g., `₹15` (`1500` paise) per distinct brand container group (capped at `₹35` / `3500` paise max across multi-brand order) or configurable per item.
   - `packagingGstPaise`: `Math.round(packagingFeePaise * 0.18)` (9% CGST + 9% SGST).
7. **Delivery Fee & GST:**
   - `deliveryFeePaise`: `0` if `foodSubtotalPaise >= 39900` (`₹399`), else distance-tiered (`₹29` `<= 3 km`, `₹45` `3–7 km`).
   - `deliveryGstPaise`: `Math.round(deliveryFeePaise * 0.18)` (or `0` when free delivery).
8. **Wallet Redemption (`walletAppliedPaise`):**
   - `REFUND_CREDIT` balance (from support credits) applies up to `100%` of gross payable amount.
   - `LOYALTY_COIN` balance applies up to `25%` of `taxableFoodPaise` (and max `₹200` / `20000` paise per order).
   - `REFUND_CREDIT` is consumed before `LOYALTY_COIN` automatically to maximize customer usability.
9. **Final Payable (`grandTotalPaise`):**  
   `max(0, taxableFoodPaise + foodGstPaise + packagingFeePaise + packagingGstPaise + deliveryFeePaise + deliveryGstPaise - walletAppliedPaise)`

### 6.3 Order State Machine
```
[PENDING_PAYMENT]
   ├──(payment failed / abandoned)──> [PAYMENT_FAILED]
   ├──(payment captured & scheduled slot)──> [SCHEDULED_HELD]
   │        ├──(customer cancels >= 15m before fireAt)──> [CANCELLED] -> [REFUNDED]
   │        └──(now >= fireAt)──> [ORDER_ACCEPTED]
   └──(payment captured & ASAP)──> [ORDER_ACCEPTED]
                                        └──> [COOKING_AT_STATION]
                                                  └──> [PACKED_AND_SEALED] (requires TamperSealProof)
                                                            └──> [RIDER_PICKED_UP] (unlocks 4-digit OTP + rider map)
                                                                      └──> [ARRIVING]
                                                                                └──> [DELIVERED] (requires OTP match; awards 5% loyalty coins)
```
*(Cancellation allowed by customer only in `PENDING_PAYMENT` or `SCHEDULED_HELD` before `fireAt`; once `ORDER_ACCEPTED` or cooking starts, self-service cancellation routes to support.)*

---

## 7. Non-Functional Requirements & Critical Edge Cases

### 7.1 Performance & Mobile UX Targets
- **Cold App Startup:** `< 2.0 seconds` from tap to interactive Home screen on mid-range Android (Snapdragon 695 / 6GB RAM, Android 12+, Hermes engine + RN New Architecture enabled).
- **Scrolling & Animations:** Sustained `60 fps` (`< 16.67 ms` frame time) across 100+ item cross-brand feeds using `@shopify/flash-list`, `expo-image` memory/disk caching, and Reanimated 3 worklets.
- **API Latency (p95):** `< 150 ms` for menu/cart reads, `< 300 ms` for checkout quote & order creation, `< 2.0 s` end-to-end WebSocket propagation for Auto-86 and KDS status events.
- **Theming & Accessibility:** Full **Light** and **Dark** theme support (system-aware + manual toggle) preserving brand accents with WCAG 2.1 AA contrast (`>= 4.5:1` text, `>= 3:1` UI controls), minimum `48x48 dp` / `44x44 pt` tap targets, and screen-reader labels for FSSAI dietary badges and Auto-86 states.

### 7.2 Security, Compliance & Privacy
- **Transport & Token Storage:** TLS 1.2+ in production; JWT access/refresh tokens stored exclusively in `expo-secure-store` (Keychain/Keystore).
- **Server Authority:** Zero trust in client pricing/totals; server validates all item IDs, quantities, modifiers, coupon eligibility, slot validity, and wallet balances atomically within database transactions.
- **Webhook Security:** Razorpay webhooks verified via HMAC-SHA256 (`X-Razorpay-Signature`) using timing-safe comparison.
- **India DPDP Act 2023 & FSSAI:** Explicit opt-in toggle for WhatsApp notifications; ability to request account deactivation/anonymization; kitchen FSSAI license number and allergen warnings prominently surfaced.

### 7.3 Critical Edge Cases & Recovery Rules
| Edge Case | Deterministic Behavior |
| :--- | :--- |
| **1. Item Auto-86'd While in Cart (Before Payment)** | Real-time WS/SSE updates cart item badge to `"Sold Out (Auto-86)"`; `"Proceed to Pay"` blocks with inline action `"Remove Unavailable Item"` or `"Swap with Similar"` (cannot pay with 86'd item). |
| **2. Item Auto-86'd During Payment Authorization Race** | If an item is 86'd between `PaymentIntent` creation and capture/confirmation, the backend rolls back order placement, flags payment for immediate automatic refund (to source/wallet), and emits `409 ITEM_UNAVAILABLE` with affected item IDs so UI prompts quick recovery. |
| **3. Scheduled Slot Cutoff Reached Before Checkout Completes** | `POST /orders/checkout` validates `now <= slot.cutoffAt` (`slotStartAt - 45 mins`) and `slot.activeOrders < slot.maxCapacity`. Expired or full slots return `409 SLOT_UNAVAILABLE` without clearing cart; UI opens slot picker highlighting next open slots or `ASAP`. |
| **4. Offline Cart Persistence via MMKV** | Cart selections persist synchronously on-device in `react-native-mmkv` across offline states and app force-kills. Offline banner informs user `"Offline — cart saved locally"`; upon reconnect, app runs cart re-validation against `/cart/quote` to refresh prices and Auto-86 flags. |
| **5. Duplicate Payment Webhook / Double-Tap Checkout** | Every checkout requires a client-generated UUID `Idempotency-Key`, and every gateway capture enforces a unique `gatewayPaymentId` database constraint. Duplicate webhooks return `200 OK` without duplicating orders, wallet deductions, or loyalty coin awards. |
| **6. WebSocket Disconnect During Live Order Tracking** | Client uses exponential backoff + jitter reconnect for WS/SSE and triggers an immediate catch-up `GET /orders/:id` reconciliation fetch on reconnect or AppState foreground transition so milestones never go stale. |
| **7. KDS Readiness Contract Boundary (Prompt 2)** | `packages/shared-contracts` defines the complete KDS event & DTO surface (`KdsStationTicketDTO`, `Auto86MutationDTO`, `OrderStatusTransitionDTO`, `TamperSealUploadDTO`, `HoldAndFireJobDTO`). `apps/api` exposes role-protected `/api/v1/kds/*` endpoints tested via simulator in Prompt 1 so `apps/kitchen-kds` connects seamlessly in Prompt 2 with zero breaking changes. |

---

## 8. Assumptions, Open Questions & Business Risks

### 8.1 Working Assumptions (To Enable Autonomous Prompt 1 Execution)
1. **Single Kitchen Pod Coverage:** Prompt 1 configures one flagship multi-brand kitchen pod (e.g., Indiranagar/Koramangala Bengaluru coordinates, `7.0 km` service radius) with 4 virtual brands and `kitchenId` modeled on all tables for future multi-pod scaling.
2. **External Gateway Adapters in Local/Sandbox Mode:** Razorpay, SMS OTP (`+91`), WhatsApp Cloud API, and Map/Rider GPS run behind clean interface adapters in `apps/api`—supporting live provider credentials via `.env` while defaulting safely to deterministic sandbox/mock providers in local dev/CI (strictly gated off in `NODE_ENV=production`).
3. **Self-Service Auto-Credit Policy:** Default caps are set to `<= ₹250` per order and `<= 2` auto-credits per 30 days, configurable via backend environment/policy config.
4. **Packaging GST Rate:** Food GST fixed at `5%` (2.5% CGST + 2.5% SGST) and packaging/delivery fee GST at `18%` (9% CGST + 9% SGST), matching standard Indian cloud kitchen invoicing.

### 8.2 Critical Ambiguities / Client Confirmations Needed Before Production Launch
1. **Brand Legal Names, FSSAI & GSTIN:** Confirm production legal entity name, registered GSTIN, and FSSAI license numbers for invoice footer display.
2. **Packaging GST Interpretation:** Confirm with client tax counsel whether packaging charges are bundled into composite 5% restaurant GST or invoiced separately at 18% GST under the registered SAC code.
3. **Auto-Credit Caps & Loyalty Expiry:** Confirm `₹250` automated support cap, `5%` coin earn rate, `25%` coin redemption cap, and whether loyalty coins expire after 90 days.
4. **Production Vendor Credentials:** Provision live Razorpay Key/Webhook Secret, MSG91/Twilio DLT-approved OTP template IDs (mandatory for India `+91` SMS), Meta WhatsApp Cloud API template approvals, Google Maps API keys, and FCM/APNs credentials prior to production release.

### 8.3 Key Business & Technical Risks
- **DLT Registration Delays (India SMS):** Unregistered SMS templates get blocked by Indian telecom operators; mitigate by keeping OTP adapter modular and registering DLT headers early.
- **High-Load Multi-Brand Sync Contention:** Four brands sharing one physical fryer/packaging station can bottleneck ETAs; mitigate by linking multiple brands to physical KDS station queues in the ETA formula.
- **Auto-Credit Abuse:** Fraudulent "missing item" claims erode margins; mitigate via rolling 30-day frequency caps, order-level cap, photo requirement for spills/wrong items, and tamper-seal photo verification prior to dispatch.
