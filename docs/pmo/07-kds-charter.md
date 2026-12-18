# Project Charter — Kitchen KDS & Ops App (`apps/kitchen-kds` — Prompt 2)

## 1. Executive Summary
This Phase-2 track delivers the companion **Kitchen KDS & Operations App** (`apps/kitchen-kds`) plus shared backend and contract extensions across `packages/shared-contracts` and `apps/api` so the D2C Customer App (Prompt 1) and Kitchen KDS Ops App (Prompt 2) operate seamlessly on a single canonical schema.

- **Primary Form Factor:** **10–14" Android Kitchen Tablets** (landscape Kitchen Station KDS & Expo Dispatch mode — default high-contrast Dark Mode, minimum `56dp+` gloved/wet-hand touch targets).
- **Secondary Form Factor:** **Android & iOS Manager/Owner Phones** (portrait responsive Ops Control mode for live bottlenecks, profitability, emergency kitchen pause, manual Auto-86, printer queue health, and Staff PIN RBAC audit logs).
- **Multi-Channel Order Intake:** Consumes orders uniformly from:
  1. **D2C Customer App** (`@kitchenroof/customer-app` via WebSocket/SSE & REST)
  2. **Third-Party Aggregators** (Zomato, Swiggy, Uber Eats, DoorDash, ONDC, UrbanPiper/Petpooja signed webhook normalization)
  3. **WhatsApp / Phone Manual POS Intake** (fast tablet/phone operator entry)

## 2. Confirmed Decisions & Constraints (Prompt 2)
- **Implementation Scope (Confirmed A1):** Extend `packages/shared-contracts` and `apps/api` (`002_kds_ops.sql` migration, aggregator webhooks, manual POS order creation, recipe-level BOM deduction/wastage/receiving, heated/ambient rack handover, print queue, emergency pause, auto-surge throttling, staff PIN RBAC, KPI analytics) alongside a full working `apps/kitchen-kds` covering **Phase 1 (Core KDS + Printing)** + **Phase 2 (BOM Inventory + Dispatch Photo Proof + Geofencing + Manager KPIs)** + **Phase 3 interfaces & hooks (Hands-free Voice Commands + AI Demand Forecasting)**.
- **Native Project Architecture (Confirmed A2):** **Bare React Native CLI** project (`react-native` `0.88.2`, `react` `19.3.0`, Hermes, New Architecture Fabric + TurboModules + JSI) under `apps/kitchen-kds/` with **direct `android/` Kotlin TurboModule sources** (`KitchenHardwareModule.kt`, Foreground Service, WakeLock, TCP `9100` LAN ESC/POS, Android Bluetooth ESC/POS, Lock Task Kiosk, Speech-to-Text intent bridge, VisionCamera/QR bridge) and Android Gradle build manifests.
- **Zero Regression Guarantee:** All Prompt 1 contracts, APIs, tests (`contracts` 5/5, `api` 7/7, `customer-app` 10/10), and security invariants remain 100% green and backwards-compatible (`packages/shared-contracts` additions strictly backwards-compatible with optional/defaulted fields).
- **Autonomous PMO Execution (Confirmed A3):** Execute Phases 0 through 6 autonomously with QA, Security, and DevOps verification gates before final handover.
- **Host Toolchain Constraint Observed:** Host macOS provides Node `v24.12.0`, npm `11.6.2`, `adb`, and `xcodebuild`, while a Java JDK runtime is not installed locally; native Android APK Gradle compilation runs in CI/Docker (`eclipse-temurin:17-jdk`) alongside local TypeScript, Metro RN bundle export, contract/API/KDS Jest verification, and Kotlin/Android manifest inspection.

## 3. PMO Phase Status (Prompt 2)

| Phase | Name | Owner(s) | Primary Deliverable | Status |
| :--- | :--- | :--- | :--- | :--- |
| Phase 0 | Intake & Charter | PMO Orchestrator | `docs/pmo/07-kds-charter.md` | Done |
| Phase 1 | PRD & Hardware Feasibility Assessment | `business-analyst` | `docs/pmo/08-kds-prd-and-hardware-assessment.md` | Done |
| Phase 2 | Sync Architecture & Tablet Wireframes | `solution-architect`, `ui-ux-designer` | `docs/pmo/09-kds-architecture-and-sync.md`, `docs/pmo/10-kds-ui-ux-spec.md` | Done |
| Phase 3 & 4a | Shared Contracts & API KDS Ops Extensions | PMO / Backend | `packages/shared-contracts`, `apps/api` (`002_kds_ops.sql`) | Done (11/11 API + 6/6 Contracts Pass) |
| Phase 4b | Bare RN KDS App & Kotlin TurboModules | PMO / Mobile & Native | `apps/kitchen-kds` (`src/`, `android/`, `ios/`) | Done (15/15 KDS + 10/10 Customer + Metro Pass) |
| Phase 5 | QA & Security Gate (All Workspaces) | `qa-engineer`, `security-engineer` | `docs/pmo/11-kds-qa-report.md`, `docs/pmo/12-kds-security-audit.md` | Done (QA GO; Security PASS WITH LOWS) |
| Phase 6 | DevOps, CI/CD & Handover | `devops-engineer` | `.github/workflows/ci.yml`, `docker-compose.yml`, `docs/pmo/13-kds-deployment-runbook.md` | Done (CI/Gradle/Env/Runbook Handover) |

## 4. Quality Gates (Prompt 2)
1. **Cross-App Schema Lock:** Zero breaking changes to `@kitchenroof/customer-app`; shared `Order`, `VirtualBrand`, `Menu`, `OrderStatusEvent`, and `KdsStationTicketDTO` strictly aligned.
2. **Offline & Hardware Integrity:** Local offline SQLite/queue idempotent on reconnect (`mutationId`, `printJobKey`); ESC/POS LAN TCP `9100` & Bluetooth interfaces match typed RN Codegen TurboModule spec + Kotlin `android/` implementation cleanly.
3. **Hard QA & Security Gate:** `0` unresolved Critical/High security issues across all workspaces (`shared-contracts`, `api`, `customer-app`, `kitchen-kds`) and `100%` automated test suites + RN bundle exports passing before Phase 6 completion.
