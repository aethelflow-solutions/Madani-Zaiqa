# Project Charter — Multi-Brand Cloud Kitchen Platform (Prompt 1: D2C Customer App & Shared Core)

## 1. Executive Summary
This project delivers a production-ready **Multi-Brand Cloud Kitchen** software platform structured as a TypeScript monorepo. Under one physical kitchen roof, multiple virtual food brands (e.g., Biryani, Burgers, Desserts & Shakes) operate seamlessly so customers can combine items from multiple brands into **one unified cart, one checkout, and one delivery fee**, backed by real-time inventory ("Auto-86") and kitchen-to-door milestone tracking.

Execution is intentionally sequenced into two phases per client direction:
- **Prompt 1 (Current Scope):** Shared TypeScript contracts (`packages/shared-contracts`), shared Node/TypeScript API + WebSocket server (`apps/api`), and the D2C Customer Ordering Mobile App (`apps/customer-app`) for iOS & Android.
- **Prompt 2 (Deferred Pending User Input):** Companion Kitchen KDS Ops App (`apps/kitchen-kds`) plugging directly into the exact same backend and `packages/shared-contracts`. Prompt 2 will NOT begin until Prompt 1 passes QA & Security gates and the user supplies Prompt 2.

## 2. Confirmed Decisions & Constraints
- **Workspace Classification:** Greenfield (`/Users/wasimattari/Food Mobile Android App`)
- **Monorepo Layout:**
  - `packages/shared-contracts` — Shared DTOs, Zod/runtime schemas, money/tax helpers, WebSocket & SSE event contracts (`Menu`, `VirtualBrand`, `Cart`, `Order`, `OrderStatusEvent`, KDS sync payloads).
  - `apps/api` — Shared Node.js + TypeScript REST & WebSocket/SSE backend powering `apps/customer-app` now and `apps/kitchen-kds` in Prompt 2.
  - `apps/customer-app` — React Native (New Architecture: Fabric + TurboModules + JSI, Hermes), TypeScript strict mode, Expo Prebuild (CNG) + Development Builds + Expo Router.
  - `apps/kitchen-kds` — Placeholder reserved for Prompt 2.
- **Primary Market & Payment Rail:** India (`INR`, paise integer minor units, GST breakdown, UPI Intent + Razorpay/GPay/Apple Pay/Cards, `Home` / `Work` / `Hostel` saved address tags, +91 OTP auth).
- **Autonomous Execution Mode:** Execute Prompt 1 end-to-end autonomously through Phase 6 DevOps readiness, then stop and request Prompt 2 from the user.
- **Local Tooling Detected:** Node `v24.12.0`, npm `11.6.2`, Git `2.54.0` (using npm workspaces).

## 3. Core Technical Stack (Prompt 1)
- **Customer App (`apps/customer-app`):** Expo Prebuild (CNG), Expo Router, React Native New Architecture, TypeScript strict, Reanimated + Gesture Handler, `@shopify/flash-list`, TanStack Query, Zustand + `react-native-mmkv`, Expo SecureStore (Keychain/Keystore), WebSocket/SSE client, Expo Notifications (FCM/APNs), Location & Map Pinning.
- **Shared Contracts (`packages/shared-contracts`):** Pure TypeScript + Zod validation schemas shared across backend, customer app, and future KDS app.
- **Shared Backend (`apps/api`):** Fastify (TypeScript), `ws` WebSocket / SSE real-time hub, Zod schema validation, server-side authoritative price/GST/promo/wallet calculation, SQLite / Prisma or repository persistence layer (zero external DB runtime friction for local verification + Postgres/Docker ready for production), JWT + OTP auth, simulated KDS & Rider milestone endpoints ready for real KDS takeover in Prompt 2.

## 4. PMO Phase Status

| Phase | Name | Owner(s) | Primary Deliverable | Status |
| :--- | :--- | :--- | :--- | :--- |
| Phase 0 | Intake & Charter | PMO Orchestrator | `docs/pmo/00-project-charter.md` | Done |
| Phase 1 | Discovery, PRD & Feasibility Matrix | `business-analyst` | `docs/pmo/01-discovery-prd.md` | Done |
| Phase 2 | Architecture, Shared Contracts & UI/UX Spec | `solution-architect`, `ui-ux-designer` | `docs/pmo/02-architecture-and-api-contract.md`, `docs/pmo/03-ui-ux-design-spec.md` | Done |
| Phase 3 | Monorepo & Shared Contracts Scaffolding | PMO / Scaffold | Root configs, `packages/shared-contracts` | Done |
| Phase 4 | Implementation (API + Customer App) | `backend-engineer`, `frontend-engineer` | `apps/api`, `apps/customer-app` | Done |
| Phase 5 | QA & Security Gate | `qa-engineer`, `security-engineer` | `docs/pmo/04-test-plan-and-qa-report.md`, `docs/pmo/05-security-audit.md` | Done (0 Crit/High; 22/22 Tests Pass) |
| Phase 6 | DevOps, CI/CD & Handover | `devops-engineer` | Docker, CI/CD, `docs/pmo/06-deployment-runbook.md` | Done (Ready for Staging; Prompt 2 Awaited) |

## 5. Quality Gates
1. **Contract Gate:** `packages/shared-contracts` compiles cleanly under `tsc --strict` and covers every DTO required by both D2C Customer App and future Kitchen KDS Ops App.
2. **UI/API Reconciliation Gate:** Screen flows and UI states match API endpoints and WebSocket events 1:1 before Phase 4 implementation.
3. **Hard QA & Security Gate:** Zero unresolved Critical/High security issues and 100% MVP acceptance criteria verified by automated tests before Phase 6 completion.
4. **Prompt 2 Boundary Gate:** Do not scaffold or implement `apps/kitchen-kds` UI/app until the user explicitly provides Prompt 2.
