# UI/UX Design & Design System Specification — Multi-Brand Cloud Kitchen D2C App (`apps/customer-app`)

**Document ID:** `UX-SPEC-03`  
**Version:** `1.0`  
**Scope:** Prompt 1 — D2C Customer Ordering Mobile App (`apps/customer-app`, iOS & Android via Expo Prebuild / CNG, React Native New Architecture, Expo Router)  
**Source References:** `docs/pmo/00-project-charter.md`, `docs/pmo/01-discovery-prd.md`  
**Market & Precision Standard:** India D2C (`en-IN`), integer paise arithmetic formatted as `₹` (`100 paise = ₹1`), WCAG 2.1 AA Accessibility.

---

## 1. Deliverable 3 — Screen Flow & Navigation Map

### 1.1 Information Architecture & Navigation Philosophy

The app uses a **4-tab primary architecture** paired with a **persistent Sticky Multi-Brand Cart Bar** and **task-focused stack/modal sheets** for linear high-conversion flows (Storefront -> Customizer -> Cart -> Checkout -> Live Tracking).

- **Guest Browsing First:** Users land directly on **Home Discovery** without forced login (`US-501`). Browsing, searching, customizing, and adding items to the local MMKV cart work immediately offline or unauthenticated.
- **Auth Gate at Commitment:** `+91 Phone OTP` (`app/auth/otp.tsx`) triggers only when transitioning to **Checkout**, **Wallet**, **Saved Addresses**, **Orders/Reorder (if unauthenticated)**, or **Self-Service Support**, preserving the destination via a `redirectTo` parameter.
- **One Kitchen Roof Visual Anchor:** Regardless of which themed virtual brand storefront the user visits, the **Sticky Multi-Brand Cart Bar** and **Location/Roof Trust Strip** preserve unified platform chrome (`"1 Kitchen Roof • 1 Delivery Fee"`).

---

### 1.2 End-to-End User Flow & Visual Navigation Graph

```mermaid
flowchart TD
    DeepLink["Deep Link / Universal Link\n(kitchenroof://brand/:slug, order/:id, cart?promo=...)"] --> RootGate["Root Provider & Link Intent Handler\n(app/_layout.tsx)"]
    ColdStart["App Launch (<2.0s)"] --> RootGate

    RootGate --> Tabs["Bottom Tab Navigator\n(app/(tabs)/_layout.tsx)"]

    subgraph PrimaryTabs["Primary Bottom Tabs (+ Persistent Sticky Cart Bar)"]
        Home["Home Discovery\n(app/(tabs)/index.tsx)\nLocation + Load ETA + Brand Switcher + FlashList"]
        Search["Unified Search\n(app/(tabs)/search.tsx)\nCross-Brand Search + Dietary/Macro/Allergen"]
        Orders["Orders History\n(app/(tabs)/orders.tsx)\nActive Banner + Past Orders + 1-Tap Reorder"]
        Wallet["Kitchen Wallet\n(app/(tabs)/wallet.tsx)\nCoins + Refund Credits + Ledger + Prefs"]
    end

    Tabs --> Home
    Tabs --> Search
    Tabs --> Orders
    Tabs --> Wallet

    Home -- "Tap Location Pill" --> Addresses["Saved Addresses & Map Pin\n(app/addresses.tsx)\nHome/Work/Hostel + 7km Check"]
    Home -- "Tap Search Bar" --> Search
    Home -- "Tap Brand Card" --> Storefront["Themed Brand Storefront\n(app/brand/[slug].tsx)\nDynamic Brand Theme + Trust Bar + Auto-86"]
    Search -- "Tap Brand Pill" --> Storefront

    Home -- "Tap Dish / + Add" --> Customizer["Item Customizer Sheet\n(ItemCustomizerSheet)\nRequired Radio + Add-ons + Make-it-a-Meal"]
    Search -- "Tap Dish / + Add" --> Customizer
    Storefront -- "Tap Dish / + Add" --> Customizer

    Customizer -- "Add to Cart (MMKV + Query Sync)" --> StickyBar["Sticky Multi-Brand Cart Bar\n(2 Brands • 3 Items • ₹648)"]
    StickyBar -- "View Cart" --> Cart["Multi-Brand Cart\n(app/cart.tsx)\nGrouped by Brand + Best Coupon + <=₹99 Add-ons"]

    Cart -- "View All Coupons" --> CouponSheet["Coupons Drawer Sheet\n(Auto-Best + Shortfall Hints)"]
    Cart -- "Auto-86 Conflict: Swap" --> Customizer

    Orders -- "1-Tap Reorder (Live 86/Price Check)" --> Cart
    Orders -- "View GST Invoice" --> InvoiceModal["GST Tax Invoice Modal\n(CGST/SGST 5% Food + 18% Pkg)"]
    Orders -- "Help with Order" --> AuthCheckSupport{"Authenticated?"}
    AuthCheckSupport -- "No" --> OtpAuth["+91 Phone OTP Auth\n(app/auth/otp.tsx)"]
    AuthCheckSupport -- "Yes" --> Support["Self-Service Support\n(app/support/[orderId].tsx)\n<=₹250 Instant Credit or Escalation"]

    Cart -- "Proceed to Checkout" --> AuthCheckCheckout{"Authenticated?"}
    AuthCheckCheckout -- "No" --> OtpAuth
    OtpAuth -- "Verified (SecureStore JWT) + Redirect" --> Checkout

    AuthCheckCheckout -- "Yes" --> Checkout["Checkout Sheet / Screen\n(app/checkout.tsx)\nHold-and-Fire Slot + Wallet + GST + UPI/Razorpay/GPay/Apple Pay"]
    Checkout -- "Change Address" --> Addresses
    Checkout -- "Payment Captured (Idempotent)" --> Tracking["Live Kitchen-to-Door Tracking\n(app/tracking/[orderId].tsx)\n6 KDS Milestones + Station Badges + Seal Photo + Rider Map + 4-Digit OTP"]

    Orders -- "Tap Active Order" --> Tracking
    Tracking -- "Tap Seal Thumbnail" --> SealZoom["Tamper-Proof Seal Zoom Modal\n(Seal ID Verification)"]
    Tracking -- "Delivered: View Invoice" --> InvoiceModal
    Tracking -- "Delivered: Help" --> Support
    Tracking -- "Delivered: 1-Tap Reorder" --> Cart
```

---

### 1.3 Complete Route Inventory & Expo Router Directory Map

#### Exact Expo Router Directory Structure (`apps/customer-app/app/`)

```text
apps/customer-app/
├── app/
│   ├── _layout.tsx                  # Root Stack: SafeArea, GestureHandler, TanStack Query, Theme, WS/SSE, Auth, BottomSheet, Toast
│   ├── +native-intent.tsx           # Universal Link & deep-link normalizer (kitchenroof:// & https://kitchenroof.in)
│   ├── (tabs)/
│   │   ├── _layout.tsx              # Bottom Tabs (Home, Search, Orders, Wallet) + Anchored Sticky Multi-Brand Cart Bar
│   │   ├── index.tsx                # Home: Multi-Brand Discovery, Location Header, Kitchen Load ETA, Brand Switcher, Feed
│   │   ├── search.tsx               # Unified Cross-Brand Search & Dietary / Macro / Spice / Allergen Filters
│   │   ├── orders.tsx               # Order History, Active Order Banner, 1-Tap Reorder, GST Invoice trigger
│   │   └── wallet.tsx               # Kitchen Wallet (Refund Credits + Loyalty Coins), Ledger, Push/WhatsApp/Theme Prefs
│   ├── brand/
│   │   └── [slug].tsx               # Themed Virtual Brand Storefront (nizam-dum-house, smash-and-stack, wok-and-flame, sweet-vault)
│   ├── cart.tsx                     # Multi-Brand Cart (Brand Groups, Best Savings Coupon, <=₹99 Add-ons, Auto-86 Recovery)
│   ├── checkout.tsx                 # Checkout (Address, Scheduled Hold-and-Fire Slot, Wallet Toggle, GST Split, UPI/GPay/Apple Pay/Razorpay)
│   ├── tracking/
│   │   └── [orderId].tsx            # Live Order Tracker (6 KDS Stages, Station Chips, Tamper Seal Photo, Rider Map, 4-Digit OTP)
│   ├── addresses.tsx                # Saved Addresses (Home/Work/Hostel/Other) + Draggable Map Pin + 7km Serviceability Check
│   ├── auth/
│   │   └── otp.tsx                  # +91 Phone OTP Authentication Modal (SecureStore JWT + redirectTo support)
│   └── support/
│       └── [orderId].tsx            # In-App Self-Service Support (Issue Category, Photo Upload, Instant Wallet Credit / Escalation)
└── src/
    ├── components/
    │   ├── sheets/
    │   │   ├── ItemCustomizerSheet.tsx   # Dish Variants, Required Radios, Auto-86 Add-ons, 1-Tap "Make it a Meal"
    │   │   ├── CouponDrawerSheet.tsx     # Eligible & Shortfall Coupons + Manual Promo Entry
    │   │   ├── TamperSealZoomModal.tsx   # Pinch-to-zoom Tamper-Proof Seal Verification Photo Modal
    │   │   ├── GstInvoiceModal.tsx       # Itemized GST Tax Invoice (FSSAI, GSTIN, 2.5%+2.5% Food, 9%+9% Pkg)
    │   │   └── ReorderConflictSheet.tsx  # Reorder Auto-86 / Price Change Summary Modal
    │   ├── cart/
    │   │   └── StickyMultiBrandCartBar.tsx
    │   └── dietary/
    │       ├── FssaiMark.tsx
    │       ├── SpicePill.tsx
    │       ├── AllergenPill.tsx
    │       └── MacroBadge.tsx
    └── theme/
        └── tokens.ts                # Light, Dark, and Per-Virtual-Brand theme tokens
```

#### Structured Route & Access Matrix

| Route Path | Screen Title | Presentation | Auth Required | Primary Entry Points | Deep Link Support |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/(tabs)/index` | Home Discovery | Tab Root | No (Guest OK) | App launch, Home tab | `kitchenroof://` |
| `/(tabs)/search` | Unified Search | Tab Root | No (Guest OK) | Search tab, Home search bar | `kitchenroof://search?q=...` |
| `/(tabs)/orders` | Orders & Reorder | Tab Root | Soft (prompts OTP if guest) | Orders tab | `kitchenroof://orders` |
| `/(tabs)/wallet` | Kitchen Wallet | Tab Root | Soft (prompts OTP if guest) | Wallet tab | `kitchenroof://wallet` |
| `/brand/[slug]` | Brand Storefront | Stack Push | No (Guest OK) | Home brand cards, Search brand pills, Deep link | `kitchenroof://brand/:slug`, `https://kitchenroof.in/brand/:slug` |
| `/cart` | Multi-Brand Cart | Stack Push | No (Guest OK) | Sticky Cart Bar, Reorder, Deep link | `kitchenroof://cart?promo=...`, `https://kitchenroof.in/cart?promo=...` |
| `/checkout` | Checkout & Pay | Stack Push / Modal | **Yes** (`+91 OTP` gate) | Cart `"Proceed to Checkout"` | None (internal flow only) |
| `/tracking/[orderId]` | Live Order Tracker | Stack Push (reset stack on pay) | **Yes** (`userId` scoped) | Checkout success, Orders active card, Push/WhatsApp | `kitchenroof://order/:id`, `https://kitchenroof.in/order/:id` |
| `/addresses` | Saved Addresses & Pin | Modal / Stack Push | **Yes** (or GPS preview -> OTP on save) | Home location pill, Checkout `"Change"` | None |
| `/auth/otp` | +91 OTP Sign-In | Full-Screen Modal | Public | Checkout, Wallet, Orders, Support, Deep link auth guard | None |
| `/support/[orderId]` | Order Help & Credits | Stack Push | **Yes** (`userId` scoped) | Orders `"Help"`, Tracking `"Need Help?"` | `kitchenroof://support/:orderId` |

---

### 1.4 Deep Linking & Universal Links Specification

Designed for Instagram bio/story swipe-ups, hostel/PG QR flyers, and transactional/promotional WhatsApp notifications.

| Campaign / Channel | URI Pattern (Custom Scheme & Universal Link) | Parsing & Runtime Behavior | Edge / Auth Handling |
| :--- | :--- | :--- | :--- |
| **Virtual Brand Campaign** *(Instagram / QR Flyer)* | `kitchenroof://brand/nizam-dum-house`<br>`https://kitchenroof.in/brand/nizam-dum-house` | Canonical brand slugs: `nizam-dum-house`, `smash-and-stack`, `wok-and-flame`, `sweet-vault`. Opens `/brand/[slug]` with Home kept below in back stack (`initialRouteName="(tabs)"`). | If slug is unknown/inactive, show friendly fallback toast `"Brand unavailable right now"` and route to Home Discovery. |
| **WhatsApp Promo Cart Link** *(WhatsApp Broadcast)* | `kitchenroof://cart?promo=FEAST20`<br>`https://kitchenroof.in/cart?promo=FEAST20` | Extracts `promo` query param, persists `pendingPromoCode` in MMKV, and routes to `/cart`. Calls `POST /cart/quote` with promo attached. | If cart is empty on arrival, `/cart` shows a `"Promo FEAST20 saved!"` banner with a `"Browse Dishes to Unlock"` CTA back to Home; auto-applies as soon as subtotal qualifies. |
| **Live Order Update Link** *(WhatsApp / Push)* | `kitchenroof://order/ord_8842`<br>`https://kitchenroof.in/order/ord_8842` | Normalizes via `+native-intent.tsx` -> `/tracking/ord_8842`. Triggers immediate `GET /orders/ord_8842` + WS subscription. | If user is logged out, redirects to `/auth/otp?redirectTo=/tracking/ord_8842`. If `403/404` (wrong account), shows `"Order not found on this number"` with option to switch account. |
| **Expo Native Config** | `scheme: "kitchenroof"` | iOS `associatedDomains: ["applinks:kitchenroof.in"]` (`apple-app-site-association`); Android `intentFilters` (`autoVerify: true` via `assetlinks.json`). | Graceful web fallback page on `https://kitchenroof.in/*` when app is not installed. |

---

## 2. Design System & Tokens (Light + Dark + Per-Virtual-Brand Themes)

### 2.1 Color Philosophy & Verified WCAG 2.1 AA Contrast Matrix

All color pairs have been mathematically verified against **WCAG 2.1 AA** (`>= 4.5:1` for normal text `< 18pt`, `>= 3.0:1` for large text `>= 18pt` / bold `>= 14pt` and non-text UI boundaries/icons).

#### Core Neutral & Platform Semantic Tokens

| Token Path | Light Mode Hex | Dark Mode Hex | Verified Contrast Ratio (Light / Dark) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `bg.canvas` | `#FAFAFA` | `#09090B` | Base canvas | App screen background |
| `bg.surface` | `#FFFFFF` | `#141417` | Card container | Primary cards, bottom sheets, list items |
| `bg.surfaceElevated` | `#FFFFFF` | `#1E1E24` | Raised surface | Sticky headers, modals, dropdowns |
| `bg.surfaceSubtle` | `#F4F4F5` | `#27272A` | Nested surface | Search inputs, chip backgrounds, skeleton base |
| `bg.surfaceInverse` | `#18181B` | `#27272A` | Sticky Cart Bar (`17.72:1` w/ white) | Persistent Sticky Multi-Brand Cart Bar, toast pills |
| `text.primary` | `#18181B` | `#FAFAFA` | `17.72:1` on surface / `17.61:1` on surface | Headings, dish titles, prices (`₹`) |
| `text.secondary` | `#52525B` | `#A1A1AA` | `7.73:1` on surface / `7.17:1` on surface | Dish descriptions, sub-labels, timestamps |
| `text.tertiary` | `#71717A` | `#8E8E98` | `4.83:1` on surface / `5.67:1` on surface | Captions, metadata, helper text |
| `text.disabled` | `#52525B` | `#A1A1AA` | `6.09:1` on `#E4E4E7` / `5.81:1` on `#27272A` | Auto-86 `"Sold Out"` badges (readable even when disabled) |
| `text.inverse` | `#FFFFFF` | `#09090B` | `17.72:1` / `19.06:1` | Text on inverse primary buttons |
| `border.subtle` | `#E4E4E7` | `#27272A` | Decorative divider | Hairline dividers, card outlines |
| `border.control` | `#71717A` | `#71717A` | `4.83:1` / `3.80:1` (`>= 3.0:1` UI SC 1.4.11) | Unselected radio rings, checkboxes, text input borders |
| `brand.platformPrimary` | `#C2410C` | `#FB923C` | `5.18:1` w/ `#FFFFFF` / `8.79:1` w/ `#09090B` | KitchenRoof platform CTAs (Home, Cart, Checkout, Wallet) |
| `brand.platformPrimaryText` | `#FFFFFF` | `#09090B` | `5.18:1` / `8.79:1` | Text inside platform primary CTA |
| `status.successBg` | `#DCFCE7` | `#052E16` | `4.57:1` / `10.62:1` w/ `status.successText` | `"Fast Prep"`, `"Tamper Seal Verified"`, `"Best Savings"` |
| `status.successText` | `#15803D` | `#86EFAC` | `5.02:1` on white / `10.62:1` on bg | Success text & icon ink |
| `status.warningBg` | `#FEF3C7` | `#451A03` | `6.37:1` / `12.03:1` w/ `status.warningText` | `"Busy Hour"`, `"High Kitchen Demand"`, Allergen pills |
| `status.warningText` | `#92400E` | `#FDE68A` | `6.37:1` / `12.03:1` | Warning banner text & allergen label |
| `status.errorBg` | `#FEE2E2` | `#450A0A` | `5.30:1` / `8.51:1` w/ `status.errorText` | Validation errors, Auto-86 cart alert, `"Outside 7km"` |
| `status.errorText` | `#B91C1C` | `#FCA5A5` | `5.30:1` / `8.51:1` | Error text & destructive actions |
| `status.infoBg` | `#DBEAFE` | `#172554` | `5.49:1` / `8.15:1` w/ `status.infoText` | Scheduled Hold-and-Fire banner, OTP instructions |
| `status.infoText` | `#1D4ED8` | `#93C5FD` | `5.49:1` / `8.15:1` | Informational text & links |
| `cartBar.unlockBg` | `#10B981` | `#34D399` | `5.88:1` / `7.75:1` w/ `#052E16` | Sticky Cart Bar `"View Cart"` pill & progress fill |
| `cartBar.unlockText` | `#052E16` | `#052E16` | `5.88:1` / `7.75:1` | `"View Cart"` high-contrast ink |

---

### 2.2 Dynamic Virtual Brand Theme Overrides (4 Seed Brands)

> **Contrast Guardrail (Verified AA):** Notice that raw Royal Saffron (`#D97706`) with white text yields `3.19:1` (fails `<18pt` text AA), and raw Jade Teal (`#0D9488`) with white text yields `3.74:1`. Therefore, every virtual brand separates its **Signature Decorative Accent** (borders, icons, indicator dots) from its **Accessible CTA Fill & Text Ink** (`>= 4.5:1` verified) so brand distinctiveness never compromises accessibility!

> **Cohesion Rule:** Storefront headers, category indicator underlines, `"Make it a Meal"` highlight borders, and item `+ Add` buttons adopt the active brand theme. The **Sticky Multi-Brand Cart Bar**, **Location Pill**, and **Checkout Flow** stay anchored in **KitchenRoof Platform Tokens**.

| Brand ID / Slug | Brand Name | Theme Mode | Signature Accent (Icon/Border) | CTA Fill (`accentCtaBg`) | CTA Ink (`accentCtaText`) | Verified CTA Contrast | Hero Surface (`heroBg`) | Hero Text (`heroText`) | Verified Hero Contrast | Soft Tint (`softBg` / `softText`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `brand_biryani`<br>`nizam-dum-house` | **Nizam's Dum House** | **Light**<br>**Dark** | `#D97706` (Royal Saffron)<br>`#F59E0B` | `#B45309`<br>`#F59E0B` | `#FFFFFF`<br>`#18181B` | **`5.02:1`**<br>**`8.25:1`** | `#450A0A` (Deep Maroon)<br>`#2A0808` | `#FEF3C7`<br>`#FEF3C7` | **`14.50:1`**<br>**`16.10:1`** | `#FEF3C7` / `#92400E` (`6.37:1`)<br>`#2A1608` / `#FCD34D` (`11.97:1`) |
| `brand_burgers`<br>`smash-and-stack` | **Smash & Stack** | **Light**<br>**Dark** | `#DC2626` (Ember Red)<br>`#F87171` | `#DC2626`<br>`#B91C1C` | `#FFFFFF`<br>`#FFFFFF` | **`4.83:1`**<br>**`6.47:1`** | `#18181B` (Charcoal)<br>`#0F0F12` | `#FCA5A5`<br>`#FCA5A5` | **`9.33:1`**<br>**`10.12:1`** | `#FEE2E2` / `#B91C1C` (`5.30:1`)<br>`#2D0C0C` / `#FCA5A5` (`9.46:1`) |
| `brand_asian`<br>`wok-and-flame` | **Wok & Flame** | **Light**<br>**Dark** | `#0D9488` (Jade Teal)<br>`#2DD4BF` | `#0F766E`<br>`#2DD4BF` | `#FFFFFF`<br>`#09090B` | **`5.47:1`**<br>**`10.69:1`** | `#042F2E` (Obsidian Jade)<br>`#031E1D` | `#99F6E4`<br>`#99F6E4` | **`11.48:1`**<br>**`12.90:1`** | `#CCFBF1` / `#115E59` (`6.73:1`)<br>`#082623` / `#5EEAD4` (`10.82:1`) |
| `brand_desserts`<br>`sweet-vault` | **Sweet Vault** | **Light**<br>**Dark** | `#9333EA` (Berry Plum)<br>`#C084FC` | `#9333EA`<br>`#C084FC` | `#FFFFFF`<br>`#09090B` | **`5.38:1`**<br>**`7.53:1`** | `#FFFBEB` (Warm Cream)<br>`#220E36` (Deep Plum) | `#581C87`<br>`#F3E8FF` | **`10.49:1`**<br>**`12.71:1`** | `#F3E8FF` / `#6B21A8` (`7.39:1`)<br>`#220E36` / `#D8B4FE` (`10.03:1`) |

---

### 2.3 FSSAI Dietary Marks, Spice Pills, Allergen Pills & Macro Badges

Never convey food safety or dietary status by color alone. Every badge pairs **distinct geometry/iconography + explicit text** (or `accessibilityLabel` on compact FSSAI icons).

| Indicator Type | Visual Geometry & Token Spec | Light Color | Dark Color | Contrast vs Surface | Text / Screen Reader Label |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **FSSAI Veg** | `14x14dp` square (`2px` radius, `1.5px` border) + centered `6dp` filled circle | `#15803D` | `#22C55E` | `5.02:1` / `8.07:1` | `"Vegetarian"` |
| **FSSAI Non-Veg** | `14x14dp` square (`2px` radius, `1.5px` border) + centered upward equilateral triangle (`7dp`) per FSSAI 2021 spec | `#B91C1C` | `#EF4444` | `6.47:1` / `4.89:1` | `"Non-Vegetarian"` |
| **FSSAI Egg** | `14x14dp` square (`2px` radius, `1.5px` border) + centered `6dp` filled circle | `#B45309` | `#F59E0B` | `5.02:1` / `8.56:1` | `"Contains Egg"` |
| **Vegan / Halal** | Compact pill (`height: 20dp`, `px: 6dp`, `radius: 6dp`) with Leaf (`Vegan`) or Shield-Check (`Halal`) icon | `#DCFCE7` bg / `#15803D` fg | `#052E16` bg / `#86EFAC` fg | `4.57:1` / `10.62:1` | `"Vegan"` / `"Halal Certified"` |
| **Spice: Mild** | 1 filled flame/chili + 2 outline + `"Mild"` | `#F4F4F5` bg / `#52525B` fg | `#27272A` bg / `#D4D4D8` fg | `7.03:1` / `10.10:1` | `"Spice level: Mild"` |
| **Spice: Medium** | 2 filled flames + 1 outline + `"Medium"` | `#FEF3C7` bg / `#92400E` fg | `#451A03` bg / `#FDE68A` fg | `6.37:1` / `12.03:1` | `"Spice level: Medium"` |
| **Spice: Fiery** | 3 filled flames + `"Fiery"` | `#FEE2E2` bg / `#B91C1C` fg | `#450A0A` bg / `#FCA5A5` fg | `5.30:1` / `8.51:1` | `"Spice level: Fiery"` |
| **Allergen Warning** | Alert-triangle icon + bold label (`Nuts`, `Dairy`, `Gluten`, `Soy`, `Shellfish`) | `#FEF3C7` bg / `#92400E` fg / `#D97706` 1px border | `#451A03` bg / `#FDE68A` fg / `#F59E0B` 1px border | `6.37:1` / `12.03:1` | `"Contains allergen: Nuts"` |
| **Macro Badge** | Dumbbell/bolt micro-icon + `"28g Protein"` (`>=25g` highlighted) & `"540 kcal"` | `#DBEAFE` bg / `#1D4ED8` fg | `#172554` bg / `#93C5FD` fg | `5.49:1` / `8.15:1` | `"28 grams protein, 540 calories"` |

---

### 2.4 Typography Scale, Spacing Grid, Radii, Elevation & Breakpoints

#### Typography Scale
- **Display / Headings:** `PlusJakartaSans` (fallback: `SF Pro Display` iOS / `Roboto` Android)
- **Body / UI:** `Inter` (fallback: `SF Pro Text` / `Roboto`)
- **Tabular Prices, OTP & Invoice Codes:** `JetBrainsMono` (or `fontVariant: ['tabular-nums']` on all `₹` amounts so prices never jitter during quantity step updates)

| Token | Font Family | Size (`sp`) | Line Height | Weight | Letter Spacing | Primary Use |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `type.monoOtp` | `JetBrainsMono` | `32` | `40` | `700` | `+6.0` | 4-Digit Delivery OTP card, 6-Digit Auth OTP boxes |
| `type.display` | `PlusJakartaSans` | `26` | `32` | `800` | `-0.4` | Brand Storefront Hero title, Wallet Total (`₹300`) |
| `type.h1` | `PlusJakartaSans` | `22` | `28` | `700` | `-0.3` | Screen titles (`Your Cart`, `Checkout`) |
| `type.h2` | `PlusJakartaSans` | `18` | `24` | `700` | `-0.2` | Section headers (`Nizam's Dum House`, `Active Order`) |
| `type.h3` | `PlusJakartaSans` | `16` | `22` | `600` | `-0.1` | Dish card title, Sheet section headings |
| `type.bodyLg` | `Inter` | `15` | `22` | `500` | `0` | Primary button labels, Customizer option titles |
| `type.body` | `Inter` | `14` | `20` | `400` | `0` | Dish descriptions, address lines, ledger entries |
| `type.bodySm` | `Inter` | `13` | `18` | `500` | `0` | Secondary metadata, GST line items, coupon descriptions |
| `type.caption` | `Inter` | `12` | `16` | `500` | `+0.1` | Dietary/macro pills, ETA badges, station chips |
| `type.micro` | `Inter` | `11` | `14` | `600` | `+0.3` | Bottom tab labels, allergen tags, uppercase overlines |

#### 4px Spacing Scale, Radii & Touch Geometry
- **Spacing Scale (`4px` base):** `space.0 = 0`, `space.1 = 4`, `space.2 = 8`, `space.3 = 12`, `space.4 = 16` *(screen horizontal gutter)*, `space.5 = 20`, `space.6 = 24`, `space.8 = 32`, `space.10 = 40`, `space.12 = 48`, `space.16 = 64`.
- **Border Radii:** `xs: 4` (FSSAI square/micro chips), `sm: 8` (inputs, compact pills, thumbnails), `md: 12` (dish cards, inline banners, buttons), `lg: 16` (hero cards, cart brand groups, wallet card), `xl: 20` (sticky cart bar), `sheet: 24` (bottom sheet top-left/top-right corners), `full: 9999` (filter chips, circular icon buttons).
- **Minimum Touch Targets:** `48x48 dp` (Android) / `44x44 pt` (iOS). Compact controls (e.g., `32x32` visual `+/-` stepper buttons or close `X` icon) MUST include `hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}` and minimum `8dp` gap between adjacent interactive targets.
- **Thumb-Zone & Bottom Sheet Sizing:**
  - Primary CTAs (`Proceed to Checkout`, `Pay ₹624`, `Add to Cart`) sit in the bottom thumb zone (`height: 52dp`, `marginBottom: safeAreaBottom + 12dp`).
  - Bottom sheets (`ItemCustomizerSheet`, `CouponDrawerSheet`) snap cleanly to `['60%', '90%']` (`maxHeight: 92%` of viewport) with `enableDynamicSizing` capped safely below the status bar + top inset.

#### Elevation / Shadows (Light vs. Dark Mode)
- **Light Mode:**
  - `elevation.sm` (dish cards): `shadowColor: '#18181B', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3, elevation: 2`
  - `elevation.md` (Sticky Cart Bar, Floating Pills): `shadowColor: '#18181B', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 10, elevation: 6`
  - `elevation.lg` (Bottom Sheets, Modals): `shadowColor: '#18181B', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.14, shadowRadius: 16, elevation: 12`
- **Dark Mode:** Drop shadows are barely visible on dark surfaces; therefore Dark Mode replaces heavy shadow opacity with **`1px` crisp surface borders (`#27272A` / `#3F3F46`) + stepped luminance (`#09090B` -> `#141417` -> `#1E1E24`)** while retaining minimal `elevation` for Android z-order layering.

#### Responsive Breakpoints
| Breakpoint | Width (`dp`/`pt`) | Layout Rules |
| :--- | :--- | :--- |
| `compact` | `< 360` | Single-column feed, compact brand switcher cards (`128dp` wide), `12dp` screen padding, wraps long price + CTA rows vertically if font scale >= `1.3x`. |
| `standard` | `360 – 429` | Primary target (Pixel / Galaxy / iPhone standard). `16dp` horizontal padding, `104x104dp` right-aligned dish thumbnail. |
| `large` | `430 – 599` | Pro Max / Ultra phones. Wider brand cards (`156dp`), 4-chip quick filter visibility without horizontal overflow. |
| `tablet` | `>= 600` | `numColumns={2}` on FlashList dish grids, Cart/Checkout switches to 2-column split (Left: items/slots; Right: sticky GST summary & Pay CTA), Bottom Sheets max-width `540dp` centered. |

---

### 2.5 Implementation-Ready TypeScript Theme Token Snippet (`src/theme/tokens.ts`)

```typescript
export type BrandSlug =
  | 'nizam-dum-house'
  | 'smash-and-stack'
  | 'wok-and-flame'
  | 'sweet-vault';

export interface ThemePalette {
  mode: 'light' | 'dark';
  bg: {
    canvas: string;
    surface: string;
    surfaceElevated: string;
    surfaceSubtle: string;
    surfaceInverse: string;
  };
  text: {
    primary: string;
    secondary: string;
    tertiary: string;
    disabled: string;
    inverse: string;
  };
  border: {
    subtle: string;
    control: string;
  };
  brand: {
    platformPrimary: string;
    platformPrimaryText: string;
  };
  status: {
    successBg: string;
    successText: string;
    warningBg: string;
    warningText: string;
    errorBg: string;
    errorText: string;
    infoBg: string;
    infoText: string;
  };
  fssai: {
    veg: string;
    nonVeg: string;
    egg: string;
  };
  cartBar: {
    bg: string;
    text: string;
    ctaBg: string;
    ctaText: string;
  };
}

export interface VirtualBrandTheme {
  brandId: string;
  slug: BrandSlug;
  displayName: string;
  accentDecorative: string;
  ctaBg: string;
  ctaText: string;
  heroBg: string;
  heroText: string;
  softBg: string;
  softText: string;
}

export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: {
    canvas: '#FAFAFA',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceSubtle: '#F4F4F5',
    surfaceInverse: '#18181B',
  },
  text: {
    primary: '#18181B',
    secondary: '#52525B',
    tertiary: '#71717A',
    disabled: '#52525B',
    inverse: '#FFFFFF',
  },
  border: {
    subtle: '#E4E4E7',
    control: '#71717A',
  },
  brand: {
    platformPrimary: '#C2410C',
    platformPrimaryText: '#FFFFFF',
  },
  status: {
    successBg: '#DCFCE7',
    successText: '#15803D',
    warningBg: '#FEF3C7',
    warningText: '#92400E',
    errorBg: '#FEE2E2',
    errorText: '#B91C1C',
    infoBg: '#DBEAFE',
    infoText: '#1D4ED8',
  },
  fssai: {
    veg: '#15803D',
    nonVeg: '#B91C1C',
    egg: '#B45309',
  },
  cartBar: {
    bg: '#18181B',
    text: '#FFFFFF',
    ctaBg: '#10B981',
    ctaText: '#052E16',
  },
};

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: {
    canvas: '#09090B',
    surface: '#141417',
    surfaceElevated: '#1E1E24',
    surfaceSubtle: '#27272A',
    surfaceInverse: '#27272A',
  },
  text: {
    primary: '#FAFAFA',
    secondary: '#A1A1AA',
    tertiary: '#8E8E98',
    disabled: '#A1A1AA',
    inverse: '#09090B',
  },
  border: {
    subtle: '#27272A',
    control: '#71717A',
  },
  brand: {
    platformPrimary: '#FB923C',
    platformPrimaryText: '#09090B',
  },
  status: {
    successBg: '#052E16',
    successText: '#86EFAC',
    warningBg: '#451A03',
    warningText: '#FDE68A',
    errorBg: '#450A0A',
    errorText: '#FCA5A5',
    infoBg: '#172554',
    infoText: '#93C5FD',
  },
  fssai: {
    veg: '#22C55E',
    nonVeg: '#EF4444',
    egg: '#F59E0B',
  },
  cartBar: {
    bg: '#27272A',
    text: '#FAFAFA',
    ctaBg: '#34D399',
    ctaText: '#052E16',
  },
};

export const VIRTUAL_BRAND_THEMES: Record<
  'light' | 'dark',
  Record<BrandSlug, VirtualBrandTheme>
> = {
  light: {
    'nizam-dum-house': {
      brandId: 'brand_biryani',
      slug: 'nizam-dum-house',
      displayName: "Nizam's Dum House",
      accentDecorative: '#D97706',
      ctaBg: '#B45309',
      ctaText: '#FFFFFF',
      heroBg: '#450A0A',
      heroText: '#FEF3C7',
      softBg: '#FEF3C7',
      softText: '#92400E',
    },
    'smash-and-stack': {
      brandId: 'brand_burgers',
      slug: 'smash-and-stack',
      displayName: 'Smash & Stack',
      accentDecorative: '#DC2626',
      ctaBg: '#DC2626',
      ctaText: '#FFFFFF',
      heroBg: '#18181B',
      heroText: '#FCA5A5',
      softBg: '#FEE2E2',
      softText: '#B91C1C',
    },
    'wok-and-flame': {
      brandId: 'brand_asian',
      slug: 'wok-and-flame',
      displayName: 'Wok & Flame',
      accentDecorative: '#0D9488',
      ctaBg: '#0F766E',
      ctaText: '#FFFFFF',
      heroBg: '#042F2E',
      heroText: '#99F6E4',
      softBg: '#CCFBF1',
      softText: '#115E59',
    },
    'sweet-vault': {
      brandId: 'brand_desserts',
      slug: 'sweet-vault',
      displayName: 'Sweet Vault',
      accentDecorative: '#9333EA',
      ctaBg: '#9333EA',
      ctaText: '#FFFFFF',
      heroBg: '#FFFBEB',
      heroText: '#581C87',
      softBg: '#F3E8FF',
      softText: '#6B21A8',
    },
  },
  dark: {
    'nizam-dum-house': {
      brandId: 'brand_biryani',
      slug: 'nizam-dum-house',
      displayName: "Nizam's Dum House",
      accentDecorative: '#F59E0B',
      ctaBg: '#F59E0B',
      ctaText: '#18181B',
      heroBg: '#2A0808',
      heroText: '#FEF3C7',
      softBg: '#2A1608',
      softText: '#FCD34D',
    },
    'smash-and-stack': {
      brandId: 'brand_burgers',
      slug: 'smash-and-stack',
      displayName: 'Smash & Stack',
      accentDecorative: '#F87171',
      ctaBg: '#B91C1C',
      ctaText: '#FFFFFF',
      heroBg: '#0F0F12',
      heroText: '#FCA5A5',
      softBg: '#2D0C0C',
      softText: '#FCA5A5',
    },
    'wok-and-flame': {
      brandId: 'brand_asian',
      slug: 'wok-and-flame',
      displayName: 'Wok & Flame',
      accentDecorative: '#2DD4BF',
      ctaBg: '#2DD4BF',
      ctaText: '#09090B',
      heroBg: '#031E1D',
      heroText: '#99F6E4',
      softBg: '#082623',
      softText: '#5EEAD4',
    },
    'sweet-vault': {
      brandId: 'brand_desserts',
      slug: 'sweet-vault',
      displayName: 'Sweet Vault',
      accentDecorative: '#C084FC',
      ctaBg: '#C084FC',
      ctaText: '#09090B',
      heroBg: '#220E36',
      heroText: '#F3E8FF',
      softBg: '#220E36',
      softText: '#D8B4FE',
    },
  },
};

export const SPACING = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const RADII = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  sheet: 24,
  full: 9999,
} as const;
```

---

## 3. Detailed Screen Wireframes & Micro-Interactions

### 3.1 Home Discovery (`app/(tabs)/index.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| [PIN] HOSTEL v   Koramangala Block 4...   [Fast 18m]  |  <- Sticky Header + Dynamic Load ETA Pill
+-------------------------------------------------------+
| (Optional Offline Banner: "Offline • Cart saved")     |
+-------------------------------------------------------+
| [Q] Search biryanis, smash burgers, shakes...         |  <- Taps smoothly into Search Tab
+-------------------------------------------------------+
|  1 KITCHEN ROOF • MIX ANY BRANDS • 1 DELIVERY FEE     |  <- Roof Trust Pill Strip
+-------------------------------------------------------+
|  ORDER AGAIN IN 1 TAP                                 |  <- Shown if user has >= 1 past order
|  +-------------------------------------------------+  |
|  | Nizam's + Sweet Vault • 2 items • ₹428 [Reorder]|  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  EXPLORE VIRTUAL BRANDS                               |  <- Horizontal Brand Switcher
|  +------------+ +------------+ +------------+ +-----+ |
|  | [Saffron]  | | [EmberRed] | | [JadeTeal] | |[Plum| |
|  | Nizam's    | | Smash &    | | Wok &      | |Sweet| |
|  | Dum House  | | Stack      | | Flame      | |Vault| |
|  | 22-28m     | | 18-24m     | | 16-22m     | |12-16| |
|  +------------+ +------------+ +------------+ +-----+ |
+-------------------------------------------------------+
| [Veg Only] [Halal] [High-Protein >=25g] [Mild] [NoNuts|  <- Horizontal Filter Chips
+-------------------------------------------------------+
|  TRENDING ACROSS ALL BRANDS (FlashList)               |
|  +-------------------------------------------------+  |
|  | [Nizam's Dum House]              [28g Protein]  |  |
|  | (o) Hyderabadi Chicken Dum Biryani   +--------+ |  |
|  | [Medium]  [Contains Dairy]           |  IMG   | |  |
|  | ₹349  •  Slow-cooked basmati...      | [+ADD] | |  |
|  +-------------------------------------------------+  |
|  | [Smash & Stack]                 [Sold Out (86)] |  |
|  | (o) Truffle Double Smash Burger      +--------+ |  |
|  | [Mild]  [Gluten] [Dairy]             | GRAYED | |  |
|  | ₹299  •  Auto-86'd • See Similar ->  +--------+ |  |
|  +-------------------------------------------------+  |
+=======================================================+
| [2 Brands • 3 Items]  ₹648        [View Cart ->]      |  <- Sticky Multi-Brand Cart Bar
| ===== Free Delivery Unlocked! =====================   |
+-------------------------------------------------------+
|  [Home]       [Search]       [Orders]      [Wallet]   |  <- Bottom Tabs
+-------------------------------------------------------+
```

#### Key Component Anatomy & States
- **Dynamic Kitchen Load ETA Pill:**
  - `NORMAL` load: Green chip `"Fast Prep: 18 mins"` (`status.successBg` / `status.successText`).
  - `BUSY` load: Amber chip `"Busy Hour: 32 mins"` (`status.warningBg` / `status.warningText`). Tapping opens a compact popover explaining `"All 4 kitchens under 1 roof • Dum & Grill stations busy (+6 mins)"`.
- **Interactive States:**
  - *Default / Active:* Brand cards scale `0.97` on press; tapping opens `/brand/[slug]`.
  - *Loading / Skeleton:* Shimmer rectangles for Location pill, 4 Brand switcher squares, 5 filter chips, and 4 vertical dish cards (`estimatedItemSize: 132`).
  - *Empty (All filters excluded everything):* `"No dishes match Veg + High-Protein + No Nuts"` with `"Reset Filters"` CTA button.
  - *Offline (MMKV):* Non-blocking top amber banner `"Offline • Showing cached menu & saved cart"` (`status.warningBg`); tapping `+ Add` still updates MMKV local cart!
  - *Server Error:* `"Couldn't refresh live menu"` card with `"Retry"` CTA while keeping last cached MMKV catalog visible if available.

---

### 3.2 Unified Cross-Brand Search (`app/(tabs)/search.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  [Q] paneer                    [x] Clear           |  <- Auto-focus Input (<= 250ms debounce)
+-------------------------------------------------------+
| [Veg Only *] [High-Protein] [No Nuts *] [Filters (2)] |  <- Active filter chips + Full Filter Drawer
+-------------------------------------------------------+
|  SPICE: [All] [Mild] [Medium] [Fiery]                 |  <- Expandable Filter Strip
|  EXCLUDE ALLERGENS: [x Nuts] [ ] Dairy [ ] Gluten     |
+-------------------------------------------------------+
|  14 MATCHING DISHES ACROSS 3 BRANDS                   |
|  +-------------------------------------------------+  |
|  | [Nizam's Dum House]                             |  |
|  | (.) Paneer Tikka Dum Biryani         +--------+ |  |
|  | [Medium] [26g Protein] [Dairy]       |  IMG   | |  |
|  | ₹319                                 | [+ADD] | |  |
|  +-------------------------------------------------+  |
|  | [Wok & Flame]                                   |  |
|  | (.) Crispy Chili Paneer Bowl         +--------+ |  |
|  | [Fiery] [Soy] [Gluten]               |  IMG   | |  |
|  | ₹289                                 | [1 -/+]| |  |
|  +-------------------------------------------------+  |
+=======================================================+
| [2 Brands • 3 Items]  ₹648        [View Cart ->]      |
+-------------------------------------------------------+
```

#### Search Microcopy & States
- **Initial State (< 2 chars, no filters):** Shows `"Recent Searches"` chips (`"dum biryani"`, `"brownie"`, `"protein bowl"`) and `"Popular Right Now"` 2x2 quick chips across brands.
- **Zero-Match Empty State:** Illustration + `"No dishes found for 'avocado' with your filters"` + primary button `"Clear Filters"` + horizontal `"Try Popular Cross-Brand Picks"`.
- **Auto-86 Live Update:** Any search card receiving `INVENTORY_86_UPDATED` switches immediately (`<= 2s`) to disabled `"Sold Out (Auto-86)"` pill without resetting scroll position.

---

### 3.3 Themed Brand Storefront (`app/brand/[slug].tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  [Brand Logo] Nizam's Dum House     [Q]   [Share]  |  <- Brand Hero Header (Deep Maroon #450A0A)
|     Hyderabadi Dum Biryanis & Kebabs                  |
|     * 4.7 (1.2k) • Prep: 22-28m  [High Demand +6m]    |
+-------------------------------------------------------+
|  1 KITCHEN ROOF • COMBINE ANY BRANDS • 1 DELIVERY FEE |  <- Persistent Trust Strip
+-------------------------------------------------------+
|  (If closed: "Currently Closed • Opens at 11:00 AM")  |  <- Disables Add buttons cleanly
+-------------------------------------------------------+
| [Recommended] [Dum Biryanis] [Kebabs] [Combos] [Sides]|  <- Sticky Category Jump Bar (Brand Accent Underline)
| [o Veg Only]   [High-Protein >=25g]                   |
+-------------------------------------------------------+
|  DUM BIRYANIS (6)                                     |
|  +-------------------------------------------------+  |
|  | (o) Hyderabadi Chicken Dum Biryani   +--------+ |  |
|  | * Bestseller  [Medium]  [28g Protein]|  IMG   | |  |
|  | ₹349                                 | [+ADD] | |  |
|  | Slow-cooked saffron basmati...       |Customiz| |  |
|  | [Allergen: Dairy]                    +--------+ |  |
|  +-------------------------------------------------+  |
|  | (.) Subz Handi Biryani (Veg)         +--------+ |  |
|  | [Mild]  [Sold Out (Auto-86)]         | GRAYED | |  |
|  | ₹289 • Restocking soon               | [86'd] | |  |
|  | -> Tap for similar in-stock biryanis +--------+ |  |
+-------------------------------------------------------+
| [2 Brands • 3 Items]  ₹648        [View Cart ->]      |  <- KitchenRoof Platform Cart Bar
+-------------------------------------------------------+
```

#### Storefront Behavioral Rules
- **Theme Isolation:** Hero background, category active indicator, and `+ ADD` button fill use `VIRTUAL_BRAND_THEMES[mode][slug]`.
- **Auto-86 Gray-Out State:** Dish thumbnail switches to `opacity: 0.45` grayscale tint, `+ ADD` turns into a non-interactive muted pill `"Sold Out (Auto-86)"`, and tapping `"See similar in-stock"` scrolls smoothly to the nearest available item in the category (or opens similar recommendations).
- **Closed Brand State:** Top warning banner `"Currently Closed • Opens at 11:00 AM"` (`status.warningBg`); menu remains scrollable for discovery while `+ ADD` buttons read `"Closed"` and are disabled (`accessibilityState={{ disabled: true }}`).

---

### 3.4 Item Customizer & 1-Tap "Make it a Meal" Bottom Sheet (`ItemCustomizerSheet`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
|                       =====                           |  <- Drag Handle (Snap 60% / 90%)
|  (o) Hyderabadi Chicken Dum Biryani              [X]  |
|  ₹349  •  [28g Protein]  [590 kcal]  [Medium]         |
|  [!] Contains: Dairy                                  |  <- Allergen Warning Pill
+-------------------------------------------------------+
|  MAKE IT A MEAL • SAVE ₹41            [Toggle: ON]    |  <- 1-Tap Upsell Card (Brand Soft Tint)
|  + Mint Raita + Masala Thums Up (250ml)               |
|  Combo price: +₹99 (Worth ₹140)                       |
+-------------------------------------------------------+
|  PORTION SIZE               [REQUIRED • Pick 1]       |  <- Red inline banner if missing on submit
|  (*) Single Handi (350g)                     Included |
|  ( ) Jumbo Handi (650g)                       +₹180   |
+-------------------------------------------------------+
|  ADD-ONS (Optional • Up to 3)                         |
|  [x] Extra Mirchi Ka Salan                    +₹35    |
|  [ ] Roasted Boiled Egg (1 pc)                +₹25    |
|  [ ] Truffle Garlic Raita      [Unavailable]  +₹45    |  <- Auto-86 Add-on Lock (grayed, disabled)
+-------------------------------------------------------+
|  COOKING NOTE (Optional)                              |
|  [ Less oil, extra mint leaves...               0/80 ]|
+-------------------------------------------------------+
|  [ -  1  + ]     [ Add to Cart  •  ₹483 ]             |  <- Sticky Thumb-Zone Footer (Live Paise Sum)
+-------------------------------------------------------+
```

#### Customizer Validation & Auto-86 Rules
- **Required Radio Guard:** Tapping `"Add to Cart"` without selecting a `minSelect >= 1` group triggers `Haptics.notificationAsync(Warning)`, highlights the group header in `status.errorBg` with `"Please choose 1 option to continue"`, and smoothly scrolls the sheet to that group.
- **Partial Auto-86 Lock:** If an optional add-on (e.g., `Truffle Garlic Raita`) is Auto-86'd via WS while the sheet is open, that checkbox immediately disables with `"Unavailable"` pill (`isAvailable: false`) and auto-unchecks if selected, updating the footer paise total without closing the sheet!
- **Make it a Meal Card:** Single tap toggles `mealUpsellSelected`. If any bundled combo item is Auto-86'd, the card hides or displays `"Meal upgrade unavailable right now"`.

---

### 3.5 Multi-Brand Cart (`app/cart.tsx`) & Sticky Cart Bar

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  Your Multi-Brand Cart          [Clear Cart]       |
+-------------------------------------------------------+
|  [!] 1 item sold out while browsing (Auto-86)         |  <- Shown ONLY on Auto-86 conflict
|      "Truffle Fries" is out of stock.                 |
|      [Remove Item]   [Swap with Peri-Peri Fries]      |
+-------------------------------------------------------+
|  [Check] 1 Kitchen Roof • 1 Delivery Fee Applied      |
|  FREE Delivery Unlocked! (Orders >= ₹399)             |
+-------------------------------------------------------+
|  [Saffron Dot] NIZAM'S DUM HOUSE       Subtotal ₹483  |  <- Brand Group 1
|  +-------------------------------------------------+  |
|  | (o) Hyderabadi Chicken Dum Biryani   [- 1 +]    |  |
|  |     Single • +Extra Salan • Meal Combo   ₹483   |  |
|  +-------------------------------------------------+  |
|  [Plum Dot] SWEET VAULT                Subtotal ₹149  |  <- Brand Group 2
|  +-------------------------------------------------+  |
|  | (.) Molten Chocolate Brownie Jar     [- 1 +]    |  |
|  |     Warm with Dark Choc Drizzle          ₹149   |  |
|  +-------------------------------------------------+  |
|  + Add more items from Sweet Vault ->                 |
+-------------------------------------------------------+
|  COMPLETE YOUR MEAL (UNDER ₹99)                       |  <- Low-Ticket Add-on Carousel
|  +--------------+ +--------------+ +---------------+  |
|  | Masala Chaas | | Peri-Peri    | | Gulab Jamun   |  |
|  | ₹49  [+ Add] | | Dip   ₹35[+]| | 2pc   ₹69 [+] |  |
|  +--------------+ +--------------+ +---------------+  |
+-------------------------------------------------------+
|  [Tag] BEST SAVINGS APPLIED: FEAST20 (-₹126)          |  <- Auto-Coupon Engine Banner
|        Saved ₹126 automatically!  [View All (3) ->]   |
+-------------------------------------------------------+
|  Bill Summary (Incl. GST): Food ₹632 - Promo ₹126...  |
+-------------------------------------------------------+
|  Deliver to: HOSTEL (Block C)  •  Now (24-30 mins)    |
|  [         Proceed to Checkout  •  ₹564         ]     |  <- Blocked if Auto-86 conflict unresolved
+-------------------------------------------------------+
```

#### Cart Microcopy & Edge States
- **Empty Cart State:** Clean illustration + `"Your multi-brand bag is empty"` + `"Combine biryanis, burgers, bowls & shakes in one order with 1 delivery fee"` + CTA `"Explore 4 Brands"`.
- **Auto-86 Conflict Resolution:** If an item in cart is Auto-86'd (`isAvailable === false`), `"Proceed to Checkout"` changes to muted disabled state (`"Resolve 1 Sold-Out Item Above"`). Tapping `"Swap with Similar"` opens `ItemCustomizerSheet` or adds the suggested in-stock replacement in 1 tap.
- **Best Savings Coupon Drawer (`CouponDrawerSheet`):**
  - Top: `"Enter Promo Code"` input + `"Apply"` button.
  - Eligible section: Cards sorted descending by savings (`FEAST20 - Save ₹126` marked `"BEST VALUE"`, `WELCOME100 - Save ₹100`, `COMBO75 - Save ₹75`).
  - Ineligible section: Muted cards with exact shortfall copy (`"Add ₹168 more to unlock SAVE200"`).

---

### 3.6 Checkout Sheet / Screen (`app/checkout.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  Checkout                          Total: ₹564     |
+-------------------------------------------------------+
|  DELIVERY ADDRESS                        [Change]     |
|  [HOSTEL] Block C, Room 402, Tech Campus, 560038      |
|  Contactless Note: [ Leave with Hostel Security    ]  |
+-------------------------------------------------------+
|  DELIVERY TIMING (KDS Hold-and-Fire Synced)           |
|  [ (*) Deliver Now (24-30m) ]  [ ( ) Schedule Later ] |
|  (When Schedule selected:)                            |
|  Today: [1:00-1:30 PM (4 left)] [1:30-2:00 PM]        |
|  [2:00-2:30 PM]   Tomorrow: [12:30-1:00 PM]           |
|  "Kitchen starts cooking right before your slot."     |
+-------------------------------------------------------+
|  KITCHEN WALLET BALANCE                  [Toggle: ON] |
|  Available: ₹300 (₹120 Refund Credit + 180 Coins)     |
|  Applied: -₹247 (Refund ₹120 + Coins ₹127)            |
+-------------------------------------------------------+
|  BILL & GST BREAKDOWN                                 |
|  Item Subtotal (2 Brands)                    ₹632.00  |
|  Coupon Savings (FEAST20)                   -₹126.00  |
|  Taxable Food Value                          ₹506.00  |
|  Food GST (2.5% CGST + 2.5% SGST)             ₹25.30  |
|  Packaging Fee (Multi-Brand Cap)              ₹30.00  |
|  Packaging GST (9% CGST + 9% SGST)             ₹5.40  |
|  Delivery Fee (Free >= ₹399)                   ₹0.00  |
|  Kitchen Wallet Applied                     -₹247.00  |
|  ---------------------------------------------------  |
|  TO PAY                                      ₹319.70  |
+-------------------------------------------------------+
|  PAY VIA (Prepaid Only for Tamper-Proof Hygiene)      |
|  (*) UPI Intent: [GPay] [PhonePe] [Paytm] [BHIM]      |
|  ( ) Google Pay / Apple Pay (Platform Express)        |
|  ( ) Cards / Netbanking / UPI ID (Razorpay)           |
+-------------------------------------------------------+
|  [         Pay ₹319.70 via Google Pay          ]      |  <- Idempotent Pay CTA
+-------------------------------------------------------+
```

#### Checkout Rules & Failure Recovery
- **Wallet Cap Explanation Microcopy:** Inline info tooltip under toggle: `"Refund credits cover up to 100%; Loyalty coins cover up to 25% of taxable food (max ₹200/order)."`
- **Scheduled Slot Validation (`409 SLOT_UNAVAILABLE`):** If cutoff (`< 45 mins` prior) passes during checkout, modal highlights `"1:00–1:30 PM slot just closed"` with 1-tap buttons `"Switch to 1:30–2:00 PM"` or `"Deliver Now (24–30 mins)"` without clearing cart.
- **Price Change Guard (`409 PRICE_CHANGED`):** Shows exact delta dialog (`"Menu price updated by +₹15. New total: ₹334.70"`) with `"Review Cart"` or `"Accept & Pay ₹334.70"`.
- **Payment Failed / Cancelled:** Retains cart and selected slot intact; shows non-destructive banner `"Payment wasn't completed — your cart is safe"` with `"Retry Payment"` CTA.
- **Payment Pending (UPI App Switch Delay):** Full-screen calm state `"Confirming payment with your UPI app..."` with spinner and 3s backoff poll (max 45s) before offering `"Check Order Status"` / `"Retry"`.

---

### 3.7 Live Kitchen-to-Door Tracking (`app/tracking/[orderId].tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  Order #KR-4829               [Need Help?]         |
|     Arriving in 14 mins • Live from Kitchen Pod       |
+-------------------------------------------------------+
|  +-------------------------------------------------+  |
|  |         [MAP: Kitchen Pod ---*--- Hostel Gate]  |  |  <- Live Rider Marker (RIDER_PICKED_UP / ARRIVING)
|  |            Rider: Karthik R. • 1.2 km away      |  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  +-------------------------------------------------+  |
|  | DELIVERY OTP        [  4   8   2   9  ]         |  |  <- Giant Mono Digits (Unlocked on Pickup)
|  | Share only after verifying Seal #SEAL-8842      |  |
|  | [Contactless: Leave with Hostel Security] [Call]|  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  +-------------------------------------------------+  |
|  | [IMG]  TAMPER-PROOF SEAL VERIFIED    [Zoom ->]  |  |  <- Unlocks at PACKED_AND_SEALED
|  | Thumb  Seal ID: #SEAL-8842 • Sealed at 12:41 PM |  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  KITCHEN-TO-DOOR MILESTONES                           |
|  (v) 1. Order Accepted                       12:18 PM |
|  (v) 2. Cooking at Stations                  12:20 PM |
|         [Dum & Tandoor: Ready] [Cold Dessert: Ready]  |  <- Per-Brand Station Chips
|  (v) 3. Packed & Tamper-Sealed (#SEAL-8842)  12:41 PM |
|  (v) 4. Rider Picked Up                      12:44 PM |
|  (*) 5. Arriving at Hostel Gate                LIVE   |  <- Pulsing Active Ring
|  ( ) 6. Delivered (4-Digit OTP Verified)              |
+-------------------------------------------------------+
```

#### Tracking Special States
- **Scheduled Hold State (`SCHEDULED_HELD`):** Replaces live map & OTP with calm blue banner: `"Scheduled for Today, 1:00 PM – 1:30 PM • Kitchen fires fresh at 12:32 PM"` + `"Cancel Order (Free Refund)"` button enabled until `fireAt - 15 mins`.
- **Tamper-Proof Seal Zoom Modal (`TamperSealZoomModal`):** Full-screen dark viewer with pinch-to-zoom seal photo, large `#SEAL-8842` verification tag, packing timestamp, and checklist `"Confirm seal tape is unbroken and code matches bag before giving OTP 4829"`.
- **Delivered State:** Replaces OTP card with Celebration Banner: `"Delivered at 12:56 PM • +25 Kitchen Coins Added!"` + quick actions: `"1-Tap Reorder"`, `"View GST Invoice"`, `"Help with Order"`.

---

### 3.8 Saved Addresses & Map Pinning (`app/addresses.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| <-  Delivery Addresses                                |
+-------------------------------------------------------+
|  SAVED ADDRESSES                                      |
|  +-------------------------------------------------+  |
|  | [HOSTEL] Default • Block C, Room 402            |  |
|  | Near North Gate, Koramangala 560038    [Edit/Del]|  |
|  +-------------------------------------------------+  |
|  | [WORK] Tech Park Tower B, Floor 6               |  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  ADD / PIN NEW ADDRESS                                |
|  +-------------------------------------------------+  |
|  |      [Draggable Map Pin + 7km Zone Ring]        |  |
|  |                  [Use GPS]                      |  |
|  +-------------------------------------------------+  |
|  (If > 7.0 km: "Outside current 7 km delivery zone")  |  <- Disables Save Address button
|  Tag:  [Home]   [Work]   [* Hostel]   [Other]         |
|  [ Flat / Room / Block *     ] [ Building / Campus * ]|
|  [ Landmark / Gate           ] [ 6-Digit PIN *       ]|
|  Drop Instruction: [Leave with Hostel Guard] [At Door]|
|  [                Save Address                  ]     |
+-------------------------------------------------------+
```

---

### 3.9 +91 Phone OTP Authentication (`app/auth/otp.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
| [X]                                                   |
|  Sign in to KitchenRoof                               |
|  Complete your order & earn 5% Coins on every meal.   |
+-------------------------------------------------------+
|  Step 1: Mobile Number                                |
|  [ +91 | 9 8 7 6 5 4 3 2 1 0 ]   (^[6-9]\d{9}$ check) |
|  [           Send 6-Digit OTP               ]         |
+-------------------------------------------------------+
|  Step 2: Enter OTP sent to +91 98765 43210   [Edit]   |
|  [ 4 ]  [ 9 ]  [ 1 ]  [ 2 ]  [ _ ]  [ _ ]             |  <- SMS Autofill (oneTimeCode / sms-otp)
|  Resend OTP in 00:24                                  |
+-------------------------------------------------------+
|  (429 Error: "Too many OTPs. Wait 4m 12s")            |
|  (423 Error: "5 wrong attempts. Locked for 15 mins")  |
+-------------------------------------------------------+
```

---

### 3.10 Orders History, GST Invoice & Self-Service Support

#### Orders Tab (`app/(tabs)/orders.tsx`) & Self-Service Support (`app/support/[orderId].tsx`)

```text
ORDERS TAB                                    SELF-SERVICE SUPPORT
+---------------------------------------+     +---------------------------------------+
|  Orders                               |     | <- Help with Order #KR-4829           |
+---------------------------------------+     +---------------------------------------+
|  ACTIVE ORDER (1)                     |     |  What went wrong?                     |
|  [LIVE] Nizam's + Sweet Vault • ₹564  |     |  (*) Missing Item  ( ) Spill/Seal Torn|
|  Arriving in 14m • OTP: 4829 [Track]  |     |  ( ) Wrong Item    ( ) Late (>20m)    |
+---------------------------------------+     +---------------------------------------+
|  PAST ORDERS                          |     |  SELECT AFFECTED ITEM(S)              |
|  +----------------------------------+ |     |  [x] Molten Brownie Jar         ₹149  |
|  | #KR-4710 • 14 Dec • Delivered    | |     |  [ ] Hyderabadi Dum Biryani     ₹349  |
|  | Nizam's + Smash & Stack • ₹698   | |     +---------------------------------------+
|  | [1-Tap Reorder] [Invoice] [Help] | |     |  ATTACH PHOTO (Optional for Missing)  |
|  +----------------------------------+ |     |  [ + Upload Photo ]                   |
+---------------------------------------+     +---------------------------------------+
                                              |  Eligible for Instant Wallet Credit!  |
                                              |  Claim Value: ₹149 (Cap: <= ₹250)     |
                                              |  [ Submit & Get Instant ₹149 Credit ] |
                                              +---------------------------------------+
```

- **1-Tap Reorder Live Validation (`ReorderConflictSheet`):**
  - If current cart already has items: prompt `"Replace current cart with #KR-4710 or merge?"`.
  - If items changed: `"1 item sold out (Truffle Fries) • 1 item repriced (+₹10)"` -> `"Add Available Items to Cart"`.
- **Self-Service Support Outcomes:**
  - `AUTO_CREDITED` (`<= ₹250` & `<= 2` auto-credits in 30 days): Green confirmation modal `"₹149 Credited Instantly!"` + `"View Wallet Balance"` button.
  - `ESCALATED_FOR_REVIEW` (`> ₹250` or cap exceeded): Info modal `"Ticket #SUP-902 Created • Support team reviewing within 2 hours"` (no silent rejection).
- **GST Tax Invoice Modal (`GstInvoiceModal`):** Displays Legal Name, Kitchen FSSAI License Number, GSTIN, Invoice Number, Itemized Brand Groups, Food Taxable Value, `CGST 2.5% + SGST 2.5%`, Packaging Fee + `CGST 9% + SGST 9%`, Delivery Fee + GST, Coupon, Wallet Deduction, Payment Reference ID, and `"Share / Download PDF"` action.

---

### 3.11 Kitchen Wallet & Preferences (`app/(tabs)/wallet.tsx`)

#### Structural ASCII Blueprint

```text
+-------------------------------------------------------+
|  Kitchen Wallet & Settings                            |
+-------------------------------------------------------+
|  +-------------------------------------------------+  |
|  |  AVAILABLE BALANCE               ₹300.00        |  |  <- Brand Platform Gradient Card
|  |  [Refund Credits: ₹120]  [Loyalty Coins: 180]   |  |
|  |  Earn 5% Coins on every delivered order         |  |
|  +-------------------------------------------------+  |
+-------------------------------------------------------+
|  PREFERENCES                                          |
|  Push Order Alerts                        [Toggle ON] |
|  WhatsApp Milestones & OTP (DPDP Opt-in)  [Toggle ON] |
|  Appearance: [System] [Light] [Dark]                  |
|  Saved Addresses (3)                              ->  |
+-------------------------------------------------------+
|  WALLET LEDGER                                        |
|  [+₹149] Support Credit • Order #KR-4710     15 Dec   |
|  [ +25 ] 5% Cashback Coins • Order #KR-4829  17 Dec   |
|  [ -80 ] Redeemed at Checkout • #KR-4690     10 Dec   |
+-------------------------------------------------------+
```

---

### 3.12 Micro-Interactions & 60fps Performance Specification

| Interaction | Animation / Haptic Spec | Technical Guardrails |
| :--- | :--- | :--- |
| **Add-to-Cart Button Bounce** | Reanimated 3 worklet (`useSharedValue`): `scale` `1 -> 0.92 (60ms) -> 1.06 (110ms) -> 1 (withSpring)` + `Haptics.impactAsync(Medium)`. | Run exclusively on UI thread (`worklet`); skip spring overshoot if `useReducedMotion()` is `true` (use `120ms` opacity fade). |
| **Sticky Cart Bar Entry/Exit** | `translateY` `96 -> 0` with `withSpring({ damping: 20, stiffness: 240 })` when `cartCount` goes `0 -> 1`; subtle pulse on `totalPaise` text change. | Reserve bottom padding (`84dp`) on scrollable lists so the last menu item is never occluded behind the Sticky Cart Bar. |
| **6-Stage Milestone Pulse** | Active stage indicator ring animates `scale 1.0 -> 1.35` & `opacity 0.6 -> 0.0` over `1400ms` loop. | Pause pulse loop when screen loses focus (`useIsFocused()`) or app backgrounds to save battery. |
| **Skeleton Shimmer** | Left-to-right linear gradient sweep (`1200ms` duration, `#E4E4E7 -> #F4F4F5 -> #E4E4E7` Light; `#27272A -> #3F3F46 -> #27272A` Dark). | If `AccessibilityInfo.isReduceMotionEnabled()`, render static `#E4E4E7`/`#27272A` blocks with zero sweep animation. |
| **60fps `@shopify/flash-list`** | `estimatedItemSize`: `132` (Home/Storefront dish cards), `148` (Orders cards), `72` (Wallet ledger rows). `getItemType={(item) => item.rowType}` (`brand_header` \| `dish_card` \| `banner` \| `footer_spacer`). | Stable `keyExtractor`, memoized `renderItem`, no inline arrow functions in cells, `expo-image` with `recyclingKey={item.id}`, `cachePolicy="memory-disk"`, and BlurHash placeholder. |
| **Haptic Map** | `Light`: `+`/`-` stepper, filter chip toggle, radio select.<br>`Medium`: Add to Cart, Make it a Meal toggle, Payment submit.<br>`Success`: Order accepted, Instant wallet credit.<br>`Warning`: Required modifier missing, Auto-86 conflict, Offline pay attempt. | Respect OS haptics preferences; fail silently on simulators/unsupported hardware. |

---

## 4. Accessibility (WCAG 2.1 AA) & Edge-State Matrix

### 4.1 Screen Reader, Focus Management & Keyboard Navigation Spec

| Component / Element | `accessibilityRole` | `accessibilityLabel` / `accessibilityValue` Pattern | `accessibilityState` / Live Region / Focus Rules |
| :--- | :--- | :--- | :--- |
| **FSSAI Dietary Mark + Dish Card** | `button` (card) / `image` (mark) | `"Vegetarian. Paneer Tikka Dum Biryani from Nizam's Dum House. Medium spice. 26 grams protein. Contains Dairy. 319 rupees."` | Combine non-interactive badges inside card into single coherent screen-reader announcement; keep `+ Add` as distinct sibling accessible button. |
| **Auto-86 Dish Card** | `text` / `button` | `"Sold out, Auto-86. Truffle Double Smash Burger from Smash & Stack. Tap to view similar in-stock burgers."` | `accessibilityState={{ disabled: true }}` on the Add control; `"See similar"` button remains enabled. |
| **Customizer Required Radio** | `radiogroup` / `radio` | `"Portion Size, required. Single Handi 350 grams, included in price."` | `accessibilityState={{ checked: isSelected }}`; on missing validation error, move screen reader focus (`AccessibilityInfo.setAccessibilityFocus`) to error banner! |
| **Auto-86 Add-on Checkbox** | `checkbox` | `"Truffle Garlic Raita, 45 rupees. Currently unavailable."` | `accessibilityState={{ disabled: true, checked: false }}`. |
| **Quantity Stepper (`- 1 +`)** | `adjustable` (or sibling buttons) | `"-"` button: `"Decrease quantity of Molten Brownie Jar"`<br>`"+"` button: `"Increase quantity of Molten Brownie Jar"` | `accessibilityValue={{ text: "1 in cart" }}` on count label; minimum `48x48dp` hitSlop. |
| **4-Digit Delivery OTP Card** | `text` | `"Delivery OTP is 4, 8, 2, 9. Share only after verifying tamper seal number SEAL 8842."` | Pronounce digits individually (comma-separated) so TalkBack/VoiceOver never reads `"four thousand eight hundred twenty-nine"`. |
| **6-Stage KDS Milestones** | `progressbar` + `list` | `"Order milestone 5 of 6: Arriving at Hostel Gate. Rider is 1.2 kilometers away."` | Container uses `accessibilityLiveRegion="polite"` so real-time WebSocket stage transitions announce automatically without stealing focus. |
| **Bottom Sheets & Modals** | Modal container | Title announced on open | Set `accessibilityViewIsModal={true}` so TalkBack/VoiceOver traps focus inside sheet and ignores background screen; restore focus to trigger button on dismiss. |

#### Interactive State Tokens Across All Controls (Keyboard, Pointer & Touch)

| Control Type | Default | Hover (Tablet/Web/Pointer) | Focus-Visible (Keyboard / D-Pad) | Active / Pressed | Validation / Server Error |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary CTA Button** | Solid `ctaBg` + `ctaText` (`>= 4.8:1`) | Darken/tint overlay `+6%` luminance | `2dp` outer ring `#1D4ED8` (Light, `6.70:1`) / `#60A5FA` (Dark, `7.23:1`) with `2dp` offset | `scale(0.97)` + `opacity: 0.9` | Disabled during flight with inline spinner `"Processing..."` or banner above CTA |
| **Dish / Order Card** | `bg.surface` + `1px` `border.subtle` | `bg.surfaceElevated` + `elevation.md` | `2dp` focus outline around card boundary | `scale(0.985)` (disabled when Auto-86) | Server error replaces list section with retry card `"Couldn't load items • Retry"` |
| **Filter / Category Chip** | `bg.surfaceSubtle` + `text.primary` | `border.control` highlight | `2dp` ring `#1D4ED8` / `#60A5FA` | Selected fills `brand.ctaBg` + `brand.ctaText` + checkmark | Empty state renders `"Clear Filters"` action |
| **Text Input / OTP Box** | `bg.surface` + `1.5px` `border.control` | `border.control` darkened | `2px` border `#1D4ED8` (Light) / `#60A5FA` (Dark) | Caret active + keyboard avoid scroll | `2px` `status.errorText` border + icon + inline error text below field |
| **Radio / Checkbox Row** | `1.5px` `border.control` ring/box | Row tint `bg.surfaceSubtle` | Row `2dp` outline + `accessibilityState` | Filled brand check/dot + `Haptics.Light` | Required missing group gets `status.errorBg` header + inline message |

---

### 4.2 Comprehensive Edge-State & Failure Recovery Matrix

| Scenario | Trigger | Visual State & UI Microcopy | Recovery Action & State Persistence |
| :--- | :--- | :--- | :--- |
| **Cold Start / Network Loading** | Initial fetch of brands/menus or quote | Brand-colored hero skeleton + neutral card shimmer (`<= 2s` cold start target) | Cancels gracefully on unmount; shows partial MMKV cache immediately if warm launch |
| **Empty Search Results** | Query + active dietary/allergen filters return `0` items | Clean plate illustration: `"No dishes match 'pasta' with Veg + No Nuts"` | Primary `"Clear All Filters"` button + `"Popular Across KitchenRoof"` horizontal suggestions |
| **Empty Cart** | Cart cleared or last item decremented to `0` | Bag illustration: `"Your multi-brand bag is empty"` / `"Add from any of 4 brands for 1 delivery fee"` | `"Explore Brands"` CTA returns to Home Discovery |
| **Empty Orders / Ledger** | New user with 0 past orders or 0 wallet events | Orders: `"No orders yet — your first meal earns 5% Kitchen Coins!"`<br>Wallet: `"No wallet activity yet"` | `"Browse Trending Dishes"` CTA |
| **Offline Mode (MMKV)** | `NetInfo` detects disconnected / unreachable | Non-blocking amber top banner: `"Offline • Cart & saved menu available locally"` | Browse cached menu & add/edit MMKV cart freely; Checkout button disabled (`"Reconnect to Place Order"`); auto-syncs `/cart/quote` immediately on reconnect |
| **Auto-86 Real-Time (Feed/Sheet)** | WS `INVENTORY_86_UPDATED` sets `isAvailable=false` | Dish card grays out -> `"Sold Out (Auto-86)"`; Add-on checkbox locks -> `"Unavailable"` | `"See Similar In-Stock"` jumps to available substitute; base dish remains orderable if only add-on 86'd |
| **Auto-86 Conflict (In Cart)** | WS or `/cart/quote` detects unavailable cart item | Red inline Cart alert: `"1 item sold out while browsing"` + grayed cart row | Checkout blocked until user taps `"Remove Item"` or `"Swap with Similar"` |
| **Auto-86 Race (Checkout)** | `POST /orders/checkout` returns `409 ITEM_UNAVAILABLE` | Modal: `"Just sold out in the kitchen! Your payment was not charged (or auto-refund initiated)."` | Lists affected item(s), returns to `/cart` with item highlighted for 1-tap swap/removal |
| **Slot Cutoff Passed** | `POST /orders/checkout` returns `409 SLOT_UNAVAILABLE` | Amber sheet: `"1:00–1:30 PM slot reached kitchen cutoff"` | Highlights next open slots (`1:30–2:00 PM`) + `"Deliver Now"` button without clearing cart |
| **Price Changed Stale Quote** | `POST /orders/checkout` returns `409 PRICE_CHANGED` | Info modal showing old vs new total (`"Total updated by +₹15 to ₹334.70"`) | `"Accept & Pay ₹334.70"` or `"Review Cart"` |
| **OTP Rate Limit / Lockout** | `429 TOO_MANY_REQUESTS` / `423 LOCKED` | Red inline alert with live countdown timer (`"Too many OTP attempts. Try again in 14m 52s."`) | Disables Submit button until countdown hits `00:00` |
| **Payment Failed / Cancelled** | Razorpay/UPI returns cancel or error | Amber toast/banner: `"Payment cancelled — your cart and slot are saved"` | Immediate `"Retry Payment"` button (generates fresh attempt with safe idempotency handling) |
| **WS Disconnect During Tracking** | WebSocket drops on elevator/basement network | Subtle grey pill in tracker header: `"Reconnecting live updates..."` | Exponential backoff + jitter WS reconnect + immediate catch-up `GET /orders/:id` on reconnect & foreground resume |

---

## 5. UX-Discovered API & Shared Contract Requirements (UI/API Reconciliation)

During screen mapping, the following data requirements were identified for `packages/shared-contracts` and `apps/api` (aligning with Quality Gate 2 before Phase 4):

1. **Per-Brand Operational & Load Metadata (`GET /brands`):** Each `VirtualBrand` DTO requires `slug` (`nizam-dum-house`, `smash-and-stack`, `wok-and-flame`, `sweet-vault`), `isOpen: boolean`, `nextOpenAt?: string`, `stationLoadLevel: 'NORMAL' | 'BUSY' | 'HIGH_DEMAND'`, `prepEtaMin: number`, `prepEtaMax: number`, and `demandSurchargeMinutes: number` for the Home ETA Pill and Storefront Closed banner.
2. **Menu Item Dietary, Allergen & Meal Upsell Schema (`MenuItem`):** Requires `dietaryType: 'VEG' | 'NON_VEG' | 'EGG'`, `isVegan: boolean`, `isHalal: boolean`, `spiceLevel: 'MILD' | 'MEDIUM' | 'FIERY'`, `allergens: AllergenType[]`, `proteinGrams?: number`, `caloriesKcal?: number`, and `mealUpsell?: { title: string; summary: string; comboPricePaise: number; standalonePricePaise: number; isAvailable: boolean }`.
3. **Cart Quote Response (`POST /cart/quote`):** Must return:
   - `brandGroups[]` (`brandId`, `brandName`, `brandSlug`, `brandSubtotalPaise`, `items[]`)
   - `autoAppliedCoupon` & `couponsCatalog[]` (with `eligible: boolean`, `savingsPaise`, `shortfallMessage?: string`)
   - `lowTicketAddons[]` (`<= 9900` paise, in-stock, cross-brand prioritized)
   - `unavailableCartItemIds[]` + `similarSubstitutesByItemId` for 1-tap Auto-86 swap.
4. **1-Tap Reorder Preview (`POST /orders/:orderId/reorder-preview`):** Must return itemized availability diff and price delta (`unavailableItems[]`, `priceChanges[]`, `validLineItems[]`) prior to overwriting/merging the client MMKV cart.
5. **Wallet Split Exposure (`GET /wallet` & `CheckoutQuote`):** Must expose separate `refundCreditPaise` (`100%` usable) and `loyaltyCoinPaise` (`25%` taxable food cap / `₹200` max) balances alongside `appliedRefundCreditPaise` and `appliedLoyaltyCoinPaise` in quotes.
6. **Live Order Tracking Payload (`GET /orders/:orderId` & `ORDER_STATUS_UPDATED`):** Requires `stationStatuses[]` (`brandId`, `brandName`, `stationName`, `state`), `tamperSealProof?: { sealCode, photoUrl, packedAt }`, `deliveryOtp?: string` (surfaced when `status` is `RIDER_PICKED_UP` or `ARRIVING`), `riderTelemetry?: { lat, lng, maskedPhone, firstName }`, and `scheduledSlot?: { startAt, endAt, fireAt, cancelCutoffAt }`.
7. **Support Eligibility & Auto-Credit Preview (`GET /orders/:orderId/support-eligibility`):** Exposes `isEligible: boolean`, `ineligibleReason?: string`, `remainingAutoCredits30d: number`, `autoCreditMaxPaise: number` (`25000`), and per-item claimable refund values so the Support screen accurately communicates instant credit vs. escalation before submission.
