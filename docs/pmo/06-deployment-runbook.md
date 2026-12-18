# Deployment, Operations & Release Runbook — KitchenRoof (Prompt 1)

**Document ID:** `OPS-06`  
**Version:** `1.0`  
**Date:** `2026-12-18`  
**Prepared By:** Principal DevOps & Site Reliability Engineer  
**Scope:** `@kitchenroof/shared-contracts`, `@kitchenroof/api`, `@kitchenroof/customer-app` (`apps/kitchen-kds` reserved for Prompt 2)  
**Source Inputs:** `docs/pmo/02-architecture-and-api-contract.md` (`ARCH-02`), `docs/pmo/04-test-plan-and-qa-report.md` (`QA-04`), `docs/pmo/05-security-audit.md` (`SEC-05`)

---

## 1. Architecture & Target Environment Summary

### 1.1 Runtime Components (Current Prompt 1 State)
| Component | Path / Artifact | Runtime / Toolchain | Key Network & Storage Behavior |
|---|---|---|---|
| **Shared Contracts** | `packages/shared-contracts` | TypeScript `^5.9.3`, Zod `^4.6.7`, ESM + CJS outputs (`dist/esm`, `dist/cjs`) | Pure DTO/validation package; zero native OS deps |
| **Backend API & Realtime Hub** | `apps/api` (`apps/api/Dockerfile`) | **Node.js 24 LTS (`node:24-slim`)**, Fastify `^5.12.10`, `ws ^8.23.3`, `jose ^6.3.1` | Exposes HTTP + WS (`/v1/realtime/ws`) + SSE (`/v1/realtime/sse`) on port **`4000`**. Uses Node 24 built-in **`node:sqlite`** (`SqliteClient` WAL mode) at `/app/data/kitchenroof.db` and local disk media at `/app/uploads`. |
| **Customer Mobile App** | `apps/customer-app` (`eas.json`, `app.config.ts`) | **Expo SDK 58** (`expo ~58.1.4`), React `19.3.0`, RN `0.88.2`, New Architecture + Hermes | Android package `in.kitchenroof.customer`, iOS bundle `in.kitchenroof.customer`; `android:usesCleartextTraffic="false"` enforced via `withAndroidManifest`. |
| **Kitchen KDS App (Out of Scope)** | `apps/kitchen-kds/README.md` | Reserved for Prompt 2 | Not scaffolded or deployed in Prompt 1. |

### 1.2 Critical Persistence & Scaling Reality Check
Before deploying beyond single-node staging/pilot, operators **must** understand the actual driver status in `apps/api/src/`:

1. **Active Database Engine (`SqliteClient`):** `apps/api/src/app.ts:52` currently constructs `new SqliteClient(env.SQLITE_DB_PATH)` (`node:sqlite` `DatabaseSync` in WAL mode).
2. **PostgreSQL Placeholder (`PostgresClientPlaceholder`):** `apps/api/src/db/postgres-client.ts` contains a stub that throws `'Postgres driver is not wired in Prompt 1 local/CI mode.'` (`pg` is not yet installed in `apps/api/package.json`, and `app.ts` does not instantiate `PostgresClientPlaceholder`).
3. **In-Memory Real-Time Fanout (`RealtimeHub`):** `apps/api/src/modules/realtime/realtime.hub.ts` tracks active WS/SSE connections in-process (`Set<WsClientSession>`, `Set<SseClientSession>`) and polls `outbox_events`; `REDIS_URL` in `env.ts` is not yet wired to Redis Pub/Sub.
4. **Local Media Storage (`MediaAdapter`):** `apps/api/src/adapters/media.ts` writes uploaded images to `MEDIA_LOCAL_DIR` (`/app/uploads` in container) and serves them at `GET /uploads/:filename`. `MEDIA_STORAGE_PROVIDER=s3` is validated by schema but S3 upload/CDN is not yet implemented in `MediaAdapter`.

> **Operational Consequence:** While running `SqliteClient` + in-memory `RealtimeHub` + local disk uploads, `apps/api` **MUST run as exactly 1 replica (`min=1, max=1`) backed by persistent block storage** mounted at `/app/data` and `/app/uploads`. Horizontal multi-pod scaling (`replicas > 1`) is blocked until the PostgreSQL + Redis + S3 cutover (Section 4.3).

### 1.3 Pre-Production Release Gates (from `QA-04` & `SEC-05`)
The staging security gate (`0 Critical`, `0 High`) is **PASS**. Public Play Store / App Store production release with real money remains gated on:
- **G1 (Persistence & Fanout):** Replace `PostgresClientPlaceholder` with `pg.Pool` (`AsyncDbClient` + `SELECT ... FOR UPDATE`), add Redis Pub/Sub to `RealtimeHub`, and wire S3 object storage in `MediaAdapter`.
- **G2 (Live Mobile Payment SDK — `DEF-002` / `SEC-015`):** Replace placeholder `'live_sdk_signature'` in `apps/customer-app/app/checkout.tsx` with native Razorpay / GPay / Apple Pay SDK integration.
- **G3 (Pre-Prod Low Security Hardening — `SEC-05` Section 4):**
  - Add route `bodyLimit: 8 * 1024 * 1024` on `POST /v1/media/upload` (`apps/api/src/modules/media/media.routes.ts`) and clean `413` error mapping in `app.ts` (`SEC-005`).
  - Re-check `coupons.max_uses_per_user` inside `withTransaction` (`orders.service.ts:524`) and add `AND status = 'PENDING_PAYMENT'` to capture `UPDATE` (`orders.service.ts:1253`) (`SEC-002`, `SEC-007`).
  - Enforce `auth.assignedKitchenId === row.kitchen_id` in `RealtimeHub.matchesSubscription` (`SEC-003`).
  - Reject `rzp_test_*` keys and `localhost`/`*` `CORS_ORIGIN` in `NODE_ENV=production` (`SEC-008`, `SEC-013`), add `iss`/`aud` JWT claims, configure `trustProxy` behind ALB/Cloud Run, require `paymentEntity.status` & `amount` in Razorpay webhooks (`SEC-009`), and strip EXIF metadata on media uploads (`SEC-011`).
  - Implement DPDP `DELETE /v1/me` erasure & export endpoints and live `expo-image-picker` attachment (`SEC-015`, `DEF-005`).

---

## 2. Required Environment Variables & Secrets Setup

### 2.1 Backend API (`apps/api/src/config/env.ts`)
All variables below are validated by `loadEnv()` at startup (`apps/api/src/server.ts`). In `NODE_ENV=production`, `loadEnv()` **terminates startup** if any production security invariant fails.

| Variable | Default / Example | Required in Prod | Production Guard / Notes |
|---|---|:---:|---|
| `NODE_ENV` | `production` | Yes | Must be `production` outside local dev. |
| `PORT` | `4000` | Yes | Container listens on `4000` (`EXPOSE 4000`). |
| `HOST` | `0.0.0.0` | Yes | Bind interface inside container. |
| `LOG_LEVEL` | `info` | No | `fatal \| error \| warn \| info \| debug \| trace \| silent`. |
| `CORS_ORIGIN` | `https://app.kitchenroof.in` | Yes | Must be non-empty in `production` (no `*` or `localhost` in live prod). Comma-separated. |
| `DB_DRIVER` | `sqlite` | Yes | Currently `sqlite` at runtime (`postgres` fails unless `PostgresClient` is wired). |
| `SQLITE_DB_PATH` | `/app/data/kitchenroof.db` | Yes | Must point to persistent volume (`/app/data`). |
| `DATABASE_URL` | `postgresql://...` | If `DB_DRIVER=postgres` | Required by `loadEnv()` if `DB_DRIVER=postgres`. |
| `REDIS_URL` | `redis://...` | Future | Optional; reserved for multi-pod `RealtimeHub` Pub/Sub. |
| `JWT_ACCESS_SECRET` | *(Secret Manager)* | **Yes** | **>= 32 chars**, must not match dev default or contain `dev-only`, `changeme`, `replace-in-prod`. |
| `JWT_REFRESH_SECRET` | *(Secret Manager)* | **Yes** | **>= 32 chars**, same strength guard as `JWT_ACCESS_SECRET` (`loadEnv()` validates it). |
| `OTP_PEPPER_SECRET` | *(Secret Manager)* | **Yes** | **>= 32 chars**, HMAC/hash pepper for OTP & session crypto. |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | No | 15 minutes default. |
| `REFRESH_TOKEN_TTL_SECONDS` | `2592000` | No | 30 days default. |
| `ENABLE_DEV_SIMULATOR` | `false` | **Yes** | **MUST be `false`** in `NODE_ENV=production`. |
| `EXPOSE_DEV_OTP_PREVIEW` | `false` | **Yes** | **MUST be `false`** in `NODE_ENV=production`. |
| `RAZORPAY_KEY_ID` | `rzp_live_...` | **Yes** | Use `rzp_test_*` in staging, `rzp_live_*` in live prod. |
| `RAZORPAY_KEY_SECRET` | *(Secret Manager)* | **Yes** | **>= 16 chars** required in `NODE_ENV=production` (prevents silent sandbox fallback). |
| `RAZORPAY_WEBHOOK_SECRET` | *(Secret Manager)* | **Yes** | **>= 32 chars**, validated against `X-Razorpay-Signature`. |
| `SMS_PROVIDER` | `msg91` (staging: `sandbox`) | No | `notifications.ts` executes live HTTP dispatch for `msg91`; `twilio` currently falls back to sandbox log. |
| `MSG91_AUTH_KEY` | *(Secret Manager)* | If `msg91` | Required when `SMS_PROVIDER=msg91`. |
| `MSG91_DLT_TEMPLATE_ID` | *(Config)* | If `msg91` | TRAI DLT-registered OTP template ID. |
| `WHATSAPP_PROVIDER` | `meta` (staging: `sandbox`) | No | Live Graph API v20.0 call when `meta` + ID + token are set. |
| `WHATSAPP_PHONE_NUMBER_ID` | *(Config)* | If `meta` | Meta Business WhatsApp phone number ID. |
| `WHATSAPP_ACCESS_TOKEN` | *(Secret Manager)* | If `meta` | Meta Cloud API system user token. |
| `PUSH_PROVIDER` | `expo` (staging: `sandbox`) | No | Posts to `https://exp.host/--/api/v2/push/send` when `expo`. |
| `EXPO_ACCESS_TOKEN` | *(Secret Manager)* | If `expo` | Expo push access token (paired with FCM v1 / APNs keys in EAS). |
| `MEDIA_STORAGE_PROVIDER` | `local` | No | `local` writes to `MEDIA_LOCAL_DIR` (`/app/uploads`); `s3` upload adapter pending. |
| `MEDIA_PUBLIC_BASE_URL` | `https://api.kitchenroof.in/uploads` | Yes | Valid URL prefix returned by `POST /v1/media/upload`. |
| `MEDIA_LOCAL_DIR` | `/app/uploads` | Yes | Must point to persistent volume (`/app/uploads`). |
| `SUPPORT_AUTO_CREDIT_MAX_PAISE` | `25000` | No | ₹250.00 max auto-credit per ticket. |
| `SUPPORT_AUTO_CREDIT_MAX_PER_30D` | `2` | No | Max auto-credits per customer per 30 days. |
| `LOYALTY_EARN_BPS` | `500` | No | 5.00% loyalty coin accrual (`0..5000`). |

### 2.2 Customer App Build-Time Public Variables (`apps/customer-app/eas.json`)
Injected at Metro bundle time (`app.config.ts` & `src/api/config.ts`). **Never put secret keys in `EXPO_PUBLIC_*` variables.**
- `EXPO_PUBLIC_API_BASE_URL`: `https://staging-api.kitchenroof.in` (`preview`) / `https://api.kitchenroof.in` (`production`)
- `EXPO_PUBLIC_WS_BASE_URL`: `wss://staging-api.kitchenroof.in` (`preview`) / `wss://api.kitchenroof.in` (`production`)
- `EXPO_PUBLIC_KITCHEN_ID`: `kitchen_blr_01`
- `EXPO_PUBLIC_RAZORPAY_KEY_ID`: Public Razorpay key ID (`rzp_test_*` or `rzp_live_*`) once live native SDK is wired.

### 2.3 Generating Cryptographic Secrets (Never Commit to Git)
```bash
# Generate 256-bit (64 hex char) secrets for Secret Manager / .env.staging
openssl rand -hex 32  # JWT_ACCESS_SECRET
openssl rand -hex 32  # JWT_REFRESH_SECRET
openssl rand -hex 32  # OTP_PEPPER_SECRET
openssl rand -hex 32  # RAZORPAY_WEBHOOK_SECRET
```
Store all secrets in cloud secret management (GCP Secret Manager / AWS Secrets Manager / GitHub Encrypted Secrets) and inject them at container runtime via environment references — never bake secrets into `apps/api/Dockerfile` layers.

---

## 3. CI/CD Pipeline Overview

Workflow file: `.github/workflows/ci.yml` (runs on `push` and `pull_request` to `main`, `ubuntu-latest`, Node `24`).

1. **`verify-monorepo` job:**
   - `npm ci`
   - `npm run build:contracts` (compiles `@kitchenroof/shared-contracts` ESM + CJS + `write-pkg-markers.mjs`)
   - `npm run typecheck` (strict TS checks across `shared-contracts`, `api`, `customer-app`)
   - `npm run build:api` (`apps/api/dist/`)
   - `npm test` (`5/5` contracts + `7/7` API integration + `10/10` Customer App Jest)
   - `npm audit --omit=dev --audit-level=high` (fails build on any High/Critical prod advisory)
   - Prompt 2 boundary check: ensures `apps/kitchen-kds` contains only `README.md`
   - `npx expo config --type public > /dev/null` and `npx expo export --platform android --output-dir "${{ runner.temp }}/expo-android-export"` (validates Hermes Android bundle compilation)
2. **`docker-smoke` job (`needs: verify-monorepo`):**
   - `docker compose config --quiet` (validates `docker-compose.yml`)
   - `docker build -f apps/api/Dockerfile -t kitchenroof-api:ci .` (builds non-root `node:24-slim` production image)
   - Boots `kitchenroof-api:ci` with `--read-only`, ephemeral 32-byte secrets, `NODE_ENV=production`, `ENABLE_DEV_SIMULATOR=false`, `EXPOSE_DEV_OTP_PREVIEW=false`, and verifies `GET /health/live` + `GET /health/ready` return HTTP `200`.

> **Note on Linting:** ESLint is currently not configured in the repository (`QA-04` Section 1.2). Adding `eslint.config.mjs` is recommended before Prompt 2 onboarding.

---

## 4. Step-by-Step Deployment & Migration Commands

### 4.1 Local & Staging Parity via Docker Compose
1. **Local Development Default (`DB_DRIVER=sqlite`, `NODE_ENV=development`):**
   ```bash
   cp .env.example .env   # Optional; docker-compose.yml provides dev defaults
   docker compose up -d --build
   docker compose ps
   curl -fsS http://127.0.0.1:4000/health/ready
   ```
2. **Local Production-Guard Staging Parity (`NODE_ENV=production`):**
   Create a gitignored `.env` containing generated 64-char secrets (`Section 2.3`), `NODE_ENV=production`, `ENABLE_DEV_SIMULATOR=false`, `EXPOSE_DEV_OTP_PREVIEW=false`, `CORS_ORIGIN=https://staging-app.kitchenroof.in`, and a >=16-char `RAZORPAY_KEY_SECRET` (test secret in staging), then run:
   ```bash
   docker compose up -d --build
   docker compose logs -f api
   ```
3. **Optional Infra Profile (`postgres` 16 + `redis` 7 for schema/tooling staging):**
   ```bash
   docker compose --profile infra up -d
   ```
   *(Verify Postgres & Redis health via `docker compose --profile infra ps`; `api` continues using `SqliteClient` until Section 4.3 migration completes.)*

### 4.2 Managed Staging Container Deployment (Single-Instance SQLite Pilot)
Target: Single container instance with persistent volume (e.g., GCP Compute Engine / Cloud Run Gen2 + persistent disk or AWS ECS Fargate single task with EFS) pinned to **1 replica** (`--min-instances=1 --max-instances=1` / `desiredCount=1`).

1. **Pre-Deploy Backup (Mandatory before replacing running container):**
   ```bash
   # Trigger consistent online SQLite WAL checkpoint + backup via sqlite3 or Node
   docker exec kitchenroof-api node -e "
     const { DatabaseSync } = require('node:sqlite');
     const db = new DatabaseSync('/app/data/kitchenroof.db');
     db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
     db.exec(\"VACUUM INTO '/app/data/kitchenroof.db.predeploy.bak';\");
   "
   # Copy backup off-host before container swap
   docker cp kitchenroof-api:/app/data/kitchenroof.db.predeploy.bak "./backups/kitchenroof-$(date -u +%Y%m%dT%H%M%SZ).db"
   ```
2. **Build, Tag & Push Immutable Image (digest-pinned):**
   ```bash
   GIT_SHA=$(git rev-parse --short HEAD)
   docker build -f apps/api/Dockerfile -t "ghcr.io/<org>/kitchenroof-api:${GIT_SHA}" .
   docker push "ghcr.io/<org>/kitchenroof-api:${GIT_SHA}"
   ```
3. **Deploy New Revision (with `apps/api` Migration Startup):**
   - On container start, `createApp()` (`apps/api/src/app.ts:54-57`) runs `runMigrations(db)` idempotently inside `db.withTransaction()` (recording applied versions in `schema_migrations`), followed by idempotent `seedDatabase(db)`.
   - Because `SQLite` uses an exclusive persistent file lock (`PRAGMA busy_timeout = 5000`), **use Recreate / Stop-Old-Then-Start-New** (brief 2–5s readiness pause) rather than concurrent blue/green writes against the same `.db` file!
   - Wait for `GET /health/ready` (`HTTP 200`, `{"status":"ready","db":true,...}`) before declaring rollout healthy.

### 4.3 Database Migration Sequencing & SQLite-to-PostgreSQL 16 Cutover Plan
1. **Current Schema (`001_init.sql`):**
   - `apps/api/src/db/migrations/001_init.sql` defines 20 core tables + 3 operational supporting tables (`push_devices`, `notification_dispatch_logs`, `kitchen_station_loads`) plus `schema_migrations`.
   - Note: `001_init.sql` uses SQLite-friendly types (`TEXT`, `INTEGER`, `REAL`). As documented in `apps/api/src/db/postgres-client.ts`, production PostgreSQL 16 should map `*_json` to `JSONB`, timestamps to `TIMESTAMPTZ`, paise totals to `BIGINT`, and boolean flags to `BOOLEAN`.
2. **Zero-Downtime Multi-Pod Cutover Sequence (Future Milestone):**
   - **Step 1:** Implement `PostgresClient` (`pg.Pool`) behind `AsyncDbClient` in `apps/api/src/db/postgres-client.ts` with positional `$1, $2` parameters, `BEGIN ISOLATION LEVEL READ COMMITTED`, and `SELECT ... FOR UPDATE` on `orders`, `wallet_ledger`, and `idempotency_keys` (plus `SEC-002`/`SEC-007`/`SEC-010` atomic SQL updates).
   - **Step 2:** Wire `RedisPubSub` (`REDIS_URL`) into `apps/api/src/modules/realtime/realtime.hub.ts` and `MediaAdapter` (`S3`) in `apps/api/src/adapters/media.ts`.
   - **Step 3:** Provision managed PostgreSQL 16 + Redis 7 (`TLS` + private VPC), apply Postgres DDL migration (`001_init_pg.sql`), backfill/export any pilot SQLite rows during a scheduled maintenance window, switch `DB_DRIVER=postgres` + `DATABASE_URL` + `REDIS_URL`, and run canary validation on 1 pod before scaling `replicas >= 2` with rolling updates (`maxUnavailable=0`, `maxSurge=1`).

### 4.4 Mobile App EAS Build & Store Submission (`apps/customer-app`)
Configuration file: `apps/customer-app/eas.json` (requires `eas-cli >= 16.0.0` and an authenticated Expo account via `eas login` or `EXPO_TOKEN`).

1. **Verify Expo Config & Bundle Locally First:**
   ```bash
   npm run build:contracts
   cd apps/customer-app
   npx expo config --type public > /dev/null
   npx expo export --platform android --output-dir /tmp/kitchenroof-expo-check
   ```
2. **Build Development Client (Internal QA Devices):**
   ```bash
   cd apps/customer-app
   eas build --platform android --profile development
   eas build --platform ios --profile development
   ```
   *(Note: Because `app.config.ts` sets `android:usesCleartextTraffic="false"`, local dev builds must target an HTTPS tunnel such as `EXPO_PUBLIC_API_BASE_URL=https://dev-tunnel.kitchenroof.in`, not plain `http://`.)*
3. **Build Preview APK / Simulator (Staging Verification):**
   ```bash
   cd apps/customer-app
   eas build --platform all --profile preview
   ```
4. **Build & Submit Production Store Artifacts (Only After `QA-04` Section 6.2 & `SEC-05` Blockers Clear):**
   ```bash
   cd apps/customer-app
   # Configure Play Store Service Account & App Store Connect API Key once in EAS:
   #   eas credentials
   eas build --platform android --profile production
   eas build --platform ios --profile production

   # Submit to Play Console internal track (draft) & TestFlight / App Store Connect:
   eas submit --platform android --profile production
   eas submit --platform ios --profile production
   ```

---

## 5. Post-Deploy Smoke Tests, Monitoring & Alerting Checks

### 5.1 Immediate Post-Deploy Smoke Suite
Run against the deployed API URL (`BASE_URL=https://staging-api.kitchenroof.in`):

```bash
# 1. Liveness & DB Readiness (must both return HTTP 200)
curl -fsS "${BASE_URL}/health/live"
curl -fsS "${BASE_URL}/health/ready"

# 2. Public Catalog Smoke Check (seeded virtual brands & menu items)
curl -fsS "${BASE_URL}/v1/catalog/home?kitchenId=kitchen_blr_01" | head -c 400

# 3. Security Guard Verification in NODE_ENV=production
#    /metrics and /v1/realtime/status MUST return 401 without operator Bearer JWT
test "$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}/metrics")" = "401"
test "$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}/v1/realtime/status")" = "401"

# 4. Authenticated /metrics Scrape (requires KDS_OPERATOR or SUPPORT_ADMIN JWT)
curl -fsS -H "Authorization: Bearer ${OPERATOR_JWT}" -H "Accept: text/plain" "${BASE_URL}/metrics"
```

### 5.2 Observability, Metrics & Alerting Thresholds
- **Structured Logging:** Fastify Pino outputs JSON logs with `X-Correlation-ID` (`cor_<uuid>`) and redacts `req.headers.authorization`, `req.headers["x-razorpay-signature"]`, `otp`, `refreshToken`, `deliveryOtp`, `*.accessToken`, `*.refreshToken`, `*.devOtpPreview`.
- **Prometheus Metrics (`GET /metrics` with `Accept: text/plain` + Operator Bearer token in `production`):**
  - `http_requests_total`, `http_request_duration_ms`
  - `ws_active_connections`, `outbox_pending_count`, `orders_created_total`
- **Recommended Alerts:**
  1. **Readiness Failure:** `GET /health/ready` != `200` for > 30s -> Page On-Call SRE.
  2. **Outbox Backlog:** `outboxPendingCount > 50` sustained > 2m (indicates WS/Push/WhatsApp dispatch stall).
  3. **5xx Error Spike:** HTTP `5xx` > 1% over 5m (`INTERNAL_ERROR` in Pino logs).
  4. **Webhook Signature Failures:** Burst of `401` on `POST /v1/payments/razorpay/webhook` (possible secret mismatch after rotation or spoofed traffic) or `422` amount mismatch alerts.
  5. **Disk / Volume Saturation:** `/app/data` or `/app/uploads` disk utilization > 75% (critical for SQLite WAL growth and local media uploads).

---

## 6. Secrets Rotation Procedures

Perform rotations during low-traffic windows and update secret values in Secret Manager before rolling the container.

| Secret | Runtime Impact on Rotation | Exact Rotation Steps |
|---|---|---|
| **`JWT_ACCESS_SECRET`** | Immediately invalidates all active 15-min access JWTs (`auth.service.ts:93`); mobile clients automatically recover via `POST /v1/auth/refresh` on next `401`. | 1. Generate `openssl rand -hex 32`.<br>2. Update secret in Secret Manager.<br>3. Restart `api` container.<br>4. Verify `/health/ready` and fresh login/refresh flow. |
| **`JWT_REFRESH_SECRET`** | Currently validated at boot by `loadEnv()` (`>= 32` chars); refresh tokens themselves are opaque SHA-256 hashed tokens in `sessions` (`SEC-013`). | 1. Generate `openssl rand -hex 32`.<br>2. Update secret and restart `api`. Zero user session disruption. |
| **`OTP_PEPPER_SECRET`** | Invalidates unconsumed in-flight 5-min OTP challenges (`otp_challenges`). | 1. Generate `openssl rand -hex 32`.<br>2. Update secret during off-peak window and restart `api`. Active users only retry OTP if verifying mid-restart. |
| **`RAZORPAY_KEY_SECRET` & `RAZORPAY_WEBHOOK_SECRET`** | Misaligned webhook secret causes `401` on `POST /v1/payments/razorpay/webhook` (`razorpay.ts:96-102`). | 1. Rotate key/webhook secret in Razorpay Dashboard (or configure new webhook secret).<br>2. Update Secret Manager immediately.<br>3. Restart `api` and test webhook HMAC signature delivery via Razorpay Dashboard test event. |
| **`MSG91_AUTH_KEY` / `WHATSAPP_ACCESS_TOKEN`** | Outbound OTP SMS (`msg91`) or WhatsApp milestone alerts fail until updated (`notifications.ts`). | 1. Generate new token in MSG91 / Meta Business Manager (keep old token valid briefly if provider supports overlap).<br>2. Update Secret Manager and restart `api`.<br>3. Revoke old token after verifying dispatch in `notification_dispatch_logs`. |
| **`EXPO_ACCESS_TOKEN` / FCM v1 / APNs Keys** | Push notifications (`exp.host`) fail delivery (`notifications.ts:63-85`). | 1. Update FCM/APNs credentials in Expo EAS (`eas credentials`) or rotate `EXPO_ACCESS_TOKEN` in Expo dashboard.<br>2. Update Secret Manager and restart `api`.<br>3. Verify push receipt via test order status update. |

---

## 7. Rollback Procedure

### 7.1 Backend API Rollback (Container + SQLite)
1. **Determine whether DB schema changed:**
   - Currently only `001_init` exists (`apps/api/src/db/migrate.ts`). If rolling back an image that introduced no destructive schema change, simply redeploy the previous known-good image digest:
     ```bash
     docker stop kitchenroof-api
     docker pull "ghcr.io/<org>/kitchenroof-api:<PREVIOUS_GOOD_SHA>"
     # Re-run with exact persistent mounts /app/data & /app/uploads and previous env
     ```
2. **If DB corruption or destructive migration occurred (Restore Pre-Deploy Backup):**
   ```bash
   # 1. Stop API container completely so SQLite WAL/SHM locks close
   docker stop kitchenroof-api

   # 2. Restore verified pre-deploy SQLite backup (move stale -wal/-shm aside)
   #    Replace <VOLUME_MOUNT> with host/volume path for /app/data
   mv <VOLUME_MOUNT>/kitchenroof.db <VOLUME_MOUNT>/kitchenroof.db.broken.$(date +%s)
   rm -f <VOLUME_MOUNT>/kitchenroof.db-wal <VOLUME_MOUNT>/kitchenroof.db-shm
   cp ./backups/kitchenroof-<TIMESTAMP>.db <VOLUME_MOUNT>/kitchenroof.db
   chown 1000:1000 <VOLUME_MOUNT>/kitchenroof.db

   # 3. Boot previous known-good image digest and verify /health/ready
   docker start kitchenroof-api
   curl -fsS http://127.0.0.1:4000/health/ready
   ```

### 7.2 Customer Mobile App Rollback
- **Store Binaries (`eas submit`):** Because `eas.json` defaults Play Store `submit.production.android.track` to `"internal"` (`"releaseStatus": "draft"`), halt promotion in Google Play Console / App Store Connect prior to staged rollout expansion; if already rolled out to partial percentage, halt staged rollout in Play Console / App Store Connect and promote the previous stable version code.
- **OTA JS Updates (if `eas update` is adopted later):** Republish the previous JS bundle commit to the `production` channel (`eas update:republish --group <PREVIOUS_GROUP_ID>`), noting native `app.config.ts` / SDK changes cannot be rolled back via OTA and require a new binary build.
