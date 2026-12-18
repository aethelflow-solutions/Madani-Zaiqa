# Kitchen KDS, Aggregator Ops & Android Release Deployment Runbook (`OPS-13-KDS`)

**Document ID:** `OPS-13-KDS`  
**Version:** `1.0`  
**Date:** `2026-12-18`  
**Prepared By:** Principal DevOps & Site Reliability Engineer  
**Scope:** `@kitchenroof/kitchen-kds` (Bare React Native `0.88.2` + Android Kotlin TurboModule), `@kitchenroof/api` KDS/BOM/Aggregator extensions (`002_kds_ops.sql`), and `@kitchenroof/shared-contracts`  
**Companion To:** [06-deployment-runbook.md](./06-deployment-runbook.md) (`OPS-06` Prompt 1 Baseline), [09-kds-architecture-and-sync.md](./09-kds-architecture-and-sync.md) (`ARCH-02-KDS`), [11-kds-qa-report.md](./11-kds-qa-report.md) (`QA-05-KDS`), [12-kds-security-audit.md](./12-kds-security-audit.md) (`SEC-06-KDS`)

---

## 1. Architecture & Target Environment Summary

### 1.1 Prompt 2 Runtime & Build Matrix
| Component | Path / Artifact | Toolchain & Target Runtime | Key Operational & Network Notes |
|---|---|---|---|
| **Shared Contracts** | `packages/shared-contracts` | TypeScript `^5.9.3`, Zod `^4.6.7` (`dist/esm`, `dist/cjs`) | Uses `z.input<T>` aliases (`ADR-006`) for 100% Prompt 1 backwards compatibility; must be built (`npm run build:contracts`) before API Docker builds, Metro bundling, or Gradle Codegen. |
| **Backend API & KDS/Aggregator Hub** | `apps/api` (`apps/api/Dockerfile`) | Node.js `24` (`node:24-slim`), Fastify `^5.12.10`, `ws ^8.23.3`, `jose ^6.3.1`, `node:sqlite` (WAL mode) | Runs `001_init.sql` + `002_kds_ops.sql` idempotently on boot. Serves `/v1/kds/*`, `/v1/aggregators/webhooks/:provider`, `/v1/realtime/ws`, `/v1/realtime/sse`, `/health/live`, `/health/ready`, and `/metrics` on port `4000`. **Must remain 1 replica (`min=1, max=1`)** with persistent volumes (`/app/data`, `/app/uploads`) while `DB_DRIVER=sqlite`. |
| **Kitchen KDS & Ops Android/iOS App** | `apps/kitchen-kds` | Bare RN CLI `0.88.2`, React `19.3.0`, Hermes, New Architecture (`Fabric + TurboModules + JSI`), `op-sqlite` (`19.0.8`), `react-native-mmkv` (`3.3.3`), `vision-camera` (`4.7.3`) | Android `applicationId "com.kitchenroof.kds"`, `minSdk 26`, `compileSdk 35`, `targetSdk 35`, `buildTools 35.0.0`, `ndkVersion 27.1.12297006`, AGP `9.2.1`, Gradle `9.4.1`, JDK `17` (`temurin`). Enforces `usesCleartextTraffic="false"` in `src/main/AndroidManifest.xml` and TLS (`https://`, `wss://`) in `!__DEV__` (`src/config/env.ts`). |
| **Customer App (Prompt 1 Regression Boundary)** | `apps/customer-app` | Expo SDK `58` (`expo ~58.1.4`, `in.kitchenroof.customer`) | Receives live `INVENTORY_86_UPDATED` and `KITCHEN_ETA_UPDATED` (`<= 2s`) fanout from KDS/BOM/Auto-Surge outbox events. |

### 1.2 Pre-Floor Deployment Gates (`QA-05-KDS` & `SEC-06-KDS`)
- **CI & Automated Software Gate:** `42/42` automated tests pass across all 4 workspaces (`contracts` `6/6`, `api` `11/11`, `customer-app` `10/10`, `kitchen-kds` `15/15`), `npm audit --omit=dev --audit-level=high` exits `0` (`0` High/Critical; `0` vulnerabilities in `@kitchenroof/api`), Customer Expo `.hbc` (`5.7MB`) and KDS Metro bundle (`3.6M`) export cleanly, and `SEC-KDS-014` CI/env hygiene is remediated.
- **Native Gate `G1` (CI Gradle APK Build):** Must pass `.github/workflows/ci.yml` job `verify-kds-android-apk` (`JDK 17` + `Android SDK 35` + `NDK 27.1.12297006` + `Gradle 9.4.1`) producing `app-debug.apk` with Codegen `KitchenHardwareSpec`.
- **Floor Hardware Gates `G2–G6`:** Physical tablet verification for LAN TCP `9100` `DLE EOT` probes, 58mm BT SPP/BLE stickers, `KitchenAlertService` chime under Doze + Lock Task Kiosk, VisionCamera barcode/tamper-seal capture, and 50+ ticket 60fps UI must pass on pilot hardware before pod-wide rollout.
- **Low Residual Security Note (`SEC-KDS-003`):** Terminal tokens and offline PIN digests are encrypted via `AndroidKeyStore` AES-256-GCM (`KitchenHardwareModule.kt`), and `staffActionToken` stays strictly in volatile RAM. Offline PIN fallback (`verifyOfflinePin` in `authStore.ts`) currently uses FNV-1a without an offline lockout counter and yields `staffActionToken: ''` (preventing server mutations offline); harden with salted SHA-256/PBKDF2, 5-attempt offline lockout, and `AppState` background lock in the next hardening patch.

---

## 2. Required Environment Variables & Secrets Setup

### 2.1 Backend KDS, Aggregator & Proxy Variables (`.env.example` & `docker-compose.yml`)
All backend variables are validated at startup by `loadEnv()` (`apps/api/src/config/env.ts`) and `createApp()` (`apps/api/src/app.ts`).

| Variable | Dev Default | Production Requirement | Purpose & Security Guard |
|---|---|---|---|
| `TRUST_PROXY` | `false` | `false` (or `true` **only** behind 1 trusted ALB/Cloud Run/Nginx proxy) | Controls Fastify `trustProxy` (`app.ts:70`). Prevents `X-Forwarded-For` spoofing against `StaffPinService` per-IP rate limiting (`SEC-KDS-001`). |
| `AGGREGATOR_WEBHOOK_SECRET` | `dev-only-aggregator-secret-replace-in-prod-32bytes` | **>= 32 random chars** (`openssl rand -hex 32`) | Global fallback HMAC-SHA256 secret for `POST /v1/aggregators/webhooks/:provider`. `loadEnv()` rejects dev strings or `< 32` chars in `NODE_ENV=production`. |
| `AGGREGATOR_WEBHOOK_SECRET_ZOMATO` | *(empty)* | Optional `>= 32` chars | Provider-specific HMAC secret overriding `AGGREGATOR_WEBHOOK_SECRET` for `ZOMATO`. |
| `AGGREGATOR_WEBHOOK_SECRET_SWIGGY` | *(empty)* | Optional `>= 32` chars | Provider-specific HMAC secret overriding `AGGREGATOR_WEBHOOK_SECRET` for `SWIGGY`. |
| `AGGREGATOR_WEBHOOK_SECRET_ONDC` | *(empty)* | Optional `>= 32` chars | Provider-specific HMAC secret overriding `AGGREGATOR_WEBHOOK_SECRET` for `ONDC`. |
| `AGGREGATOR_WEBHOOK_SECRET_UBER_EATS` / `_DOORDASH` / `_URBANPIPER` | *(empty)* | Optional `>= 32` chars | Declared in `RawEnvSchema` (`env.ts:61-64`); leave blank to fall back to `AGGREGATOR_WEBHOOK_SECRET`. |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` / `OTP_PEPPER_SECRET` | *(dev defaults)* | **>= 32 random chars** each | `StaffPinService` derives a domain-separated HKDF-style subkey from `JWT_ACCESS_SECRET` (`staffActionKey`) for `staffActionToken`, and hashes `kds_staff_pins.pin_lookup_hmac` using `OTP_PEPPER_SECRET`. |

### 2.2 Kitchen KDS Build & Signing Variables (`apps/kitchen-kds`)
Referenced by `apps/kitchen-kds/src/config/env.ts` and `apps/kitchen-kds/android/app/build.gradle`:

| Variable | Dev Default | Staging / Production Value | Notes |
|---|---|---|---|
| `KDS_API_BASE_URL` | `http://10.0.2.2:4000` | `https://api.kitchenroof.in` | **Must start with `https://` in release (`!__DEV__`)** or JS startup throws (`env.ts:26-28`). |
| `KDS_WS_BASE_URL` | `ws://10.0.2.2:4000` | `wss://api.kitchenroof.in` | **Must start with `wss://` in release (`!__DEV__`)**. |
| `KDS_KITCHEN_ID` | `kitchen_blr_01` | Target pod ID (e.g., `kitchen_blr_01`) | Default kitchen ID prior to terminal OTP enrollment. |
| `KDS_UPLOAD_STORE_FILE` | *(empty)* | `/run/secrets/kds-upload.keystore` (or CI temp path) | Path to PKCS12/JKS upload/MDM keystore. **Never commit `.keystore` / `.jks` files.** |
| `KDS_UPLOAD_KEY_ALIAS` | *(empty)* | `kitchenroof-kds-upload` | Key alias inside `KDS_UPLOAD_STORE_FILE`. |
| `KDS_UPLOAD_STORE_PASSWORD` | *(empty)* | *(CI / Secret Manager)* | Read via `System.getenv(...)` in `app/build.gradle:42`. |
| `KDS_UPLOAD_KEY_PASSWORD` | *(empty)* | *(CI / Secret Manager)* | Read via `System.getenv(...)` in `app/build.gradle:44`. |

---

## 3. CI/CD Pipeline Overview (`.github/workflows/ci.yml`)

All GitHub Actions in `.github/workflows/ci.yml` are pinned to full 40-character commit SHAs (`SEC-KDS-014` supply-chain hardening):

1. **`verify-monorepo`** (`ubuntu-latest`, Node `24`):
   - `npm ci` -> `npm run build:contracts` -> `npm run typecheck` (all 4 workspaces) -> `npm run build:api` -> `npm test` (`contracts` + `api` + `customer-app` + `kitchen-kds`) -> `npm audit --omit=dev --audit-level=high`.
   - Customer App Expo config + Android Hermes export (`npx expo config --type public`, `npx expo export --platform android`).
   - Kitchen KDS Metro Android bundle (`npm run bundle:android --workspace=@kitchenroof/kitchen-kds`).
2. **`verify-kds-android-apk`** (`needs: verify-monorepo`, `ubuntu-latest`):
   - Provisions Node `24`, builds `@kitchenroof/shared-contracts`, sets up JDK `17` (`temurin`), Android SDK `35` (`platforms;android-35`, `build-tools;35.0.0`, `ndk;27.1.12297006`, `cmake;3.22.1`), and Gradle `9.4.1` (`gradle/actions/setup-gradle`).
   - Generates an ephemeral `apps/kitchen-kds/android/app/debug.keystore` via `keytool`.
   - Executes `gradle -p apps/kitchen-kds/android :app:generateCodegenArtifactsFromSchema assembleDebug --no-daemon --stacktrace` (verifying `KitchenHardwareSpec` C++/Java Codegen, `KitchenHardwareModule.kt`, `KitchenAlertService.kt`, manifests, and `res/`), verifies `app-debug.apk` size > 0, and uploads it as a 7-day CI artifact.
3. **`docker-smoke`** (`needs: verify-monorepo`, `ubuntu-latest`):
   - Validates `docker compose config --quiet`, builds `apps/api/Dockerfile`, boots the container read-only with `NODE_ENV=production`, `TRUST_PROXY=false`, and generated 32-byte `AGGREGATOR_WEBHOOK_SECRET` + Razorpay/JWT/OTP secrets, verifies `200` on `/health/live` & `/health/ready`, and confirms unauthenticated `GET /metrics` returns `401`.

---

## 4. Bare React Native Android APK & AAB Build Steps (`apps/kitchen-kds`)

### 4.1 Toolchain & Monorepo Gradle Notes
- **Gradle Version Pin (`9.4.1`):** `@react-native/gradle-plugin@0.88.2` targets Gradle `9.4.1` (Kotlin `2.2.0`). Avoid running a newer system Gradle (e.g., `9.7.1` with Kotlin `2.4.0`), which fails compiling `:gradle-plugin:settings-plugin` with a Kotlin metadata version mismatch.
- **AGP 9.2.1 Settings (`gradle.properties` & `app/build.gradle`):** `apps/kitchen-kds/android/gradle.properties` sets `android.builtInKotlin=false` and `android.newDsl=false` (required by third-party native modules such as `react-native-vision-camera@4.7.3` under AGP `9.2.1`), and `app/build.gradle` uses `proguard-android-optimize.txt` plus dynamic Node resolution for hoisted `@react-native/codegen` and workspace-local `@react-native/gradle-plugin`.
- **Gradle Wrapper Setup (When Running `./gradlew` Directly):**
  `apps/kitchen-kds/android/` intentionally omits binary `gradle-wrapper.jar` from Git. Copy the exact React Native `0.88.2` wrapper files from `node_modules` or generate one with Gradle `9.4.1`:
  ```bash
  # Option 1 (Recommended — uses exact RN 0.88.2 wrapper pinned to gradle-9.4.1-bin.zip):
  cp -R apps/kitchen-kds/node_modules/@react-native/gradle-plugin/gradle apps/kitchen-kds/android/
  cp apps/kitchen-kds/node_modules/@react-native/gradle-plugin/gradlew* apps/kitchen-kds/android/
  chmod +x apps/kitchen-kds/android/gradlew

  # Option 2 (If Gradle 9.4.1 is already on PATH):
  gradle -p apps/kitchen-kds/android wrapper --gradle-version 9.4.1 --distribution-type bin
  ```

### 4.2 Ephemeral `debug.keystore` & Local/CI Debug APK Build
```bash
# 1. Install deps & compile shared contracts + verify JS Metro bundle
npm ci
npm run build:contracts
npm run bundle:android --workspace=@kitchenroof/kitchen-kds && rm -f /tmp/kitchenroof-kds.android.bundle

# 2. Generate ephemeral debug.keystore (gitignored via .gitignore)
keytool -genkeypair -v \
  -keystore apps/kitchen-kds/android/app/debug.keystore \
  -storepass android \
  -alias androiddebugkey \
  -keypass android \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"

# 3. Compile Codegen + Kotlin TurboModules + Debug APK (requires JDK 17 & Android SDK 35 + NDK 27.1)
cd apps/kitchen-kds/android
./gradlew :app:generateCodegenArtifactsFromSchema assembleDebug --no-daemon --stacktrace
# Output: apps/kitchen-kds/android/app/build/outputs/apk/debug/app-debug.apk
```

### 4.3 Reproducible Docker Build Command (JDK 17 + Android SDK 35)
Run from the monorepo root when building cleanly without a host JDK/SDK (e.g., macOS build agents or self-hosted CI runners):

```bash
docker run --rm \
  -v "$(pwd)":/workspace \
  -w /workspace \
  -e JAVA_HOME=/opt/java/openjdk \
  -e KDS_API_BASE_URL=https://staging-api.kitchenroof.in \
  -e KDS_WS_BASE_URL=wss://staging-api.kitchenroof.in \
  -e KDS_KITCHEN_ID=kitchen_blr_01 \
  eclipse-temurin:17-jdk bash -lc '
    set -euo pipefail
    apt-get update && apt-get install -y --no-install-recommends curl unzip git ca-certificates && rm -rf /var/lib/apt/lists/*
    curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
    apt-get install -y --no-install-recommends nodejs

    # Install Android Command Line Tools + SDK 35 + Build-Tools 35.0.0 + NDK 27.1 + CMake
    export ANDROID_HOME=/opt/android-sdk
    mkdir -p "${ANDROID_HOME}/cmdline-tools"
    curl -fsSL https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -o /tmp/cmdline.zip
    unzip -q /tmp/cmdline.zip -d "${ANDROID_HOME}/cmdline-tools"
    mv "${ANDROID_HOME}/cmdline-tools/cmdline-tools" "${ANDROID_HOME}/cmdline-tools/latest"
    yes | "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null
    "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" \
      "platform-tools" "platforms;android-35" "build-tools;35.0.0" "ndk;27.1.12297006" "cmake;3.22.1"

    npm ci
    npm run build:contracts

    # Generate ephemeral debug keystore & copy RN 0.88.2 Gradle 9.4.1 wrapper
    keytool -genkeypair -noprompt \
      -keystore apps/kitchen-kds/android/app/debug.keystore \
      -storepass android -alias androiddebugkey -keypass android \
      -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
    cp -R apps/kitchen-kds/node_modules/@react-native/gradle-plugin/gradle apps/kitchen-kds/android/
    cp apps/kitchen-kds/node_modules/@react-native/gradle-plugin/gradlew* apps/kitchen-kds/android/
    chmod +x apps/kitchen-kds/android/gradlew

    ./apps/kitchen-kds/android/gradlew -p apps/kitchen-kds/android \
      :app:generateCodegenArtifactsFromSchema assembleDebug --no-daemon
  '
```

### 4.4 Release Signing (Play Store Internal / Managed MDM APK & AAB)
1. **Generate Upload / MDM Keystore (Once, Stored in Secure Vault — Never in Git):**
   ```bash
   keytool -genkeypair -v \
     -keystore /secure-vault/kds-release-upload.keystore \
     -alias kitchenroof-kds-upload \
     -keyalg RSA -keysize 4096 -validity 10000 \
     -dname "CN=KitchenRoof Ops,OU=Engineering,O=KitchenRoof,L=Bengaluru,ST=KA,C=IN"
   ```
2. **Build Signed Release APK (MDM / Tablet Sideload) & Play Store AAB:**
   ```bash
   export KDS_API_BASE_URL="https://api.kitchenroof.in"
   export KDS_WS_BASE_URL="wss://api.kitchenroof.in"
   export KDS_KITCHEN_ID="kitchen_blr_01"
   export KDS_UPLOAD_STORE_FILE="/secure-vault/kds-release-upload.keystore"
   export KDS_UPLOAD_KEY_ALIAS="kitchenroof-kds-upload"
   read -rsp "Keystore Password: " KDS_UPLOAD_STORE_PASSWORD; echo
   read -rsp "Key Password: " KDS_UPLOAD_KEY_PASSWORD; echo
   export KDS_UPLOAD_STORE_PASSWORD KDS_UPLOAD_KEY_PASSWORD

   # MDM sideload APK + Play Store AAB (Proguard/R8 enabled via proguard-android-optimize.txt)
   ./apps/kitchen-kds/android/gradlew -p apps/kitchen-kds/android \
     clean assembleRelease bundleRelease --no-daemon
   ```
3. **Verify Release Binary Security & Signature Before Floor Rollout:**
   ```bash
   "${ANDROID_HOME}/build-tools/35.0.0/apksigner" verify --print-certs \
     apps/kitchen-kds/android/app/build/outputs/apk/release/app-release.apk

   # Confirm release manifest omits debug networkSecurityConfig and keeps usesCleartextTraffic=false
   "${ANDROID_HOME}/build-tools/35.0.0/aapt2" dump xmltree \
     apps/kitchen-kds/android/app/build/outputs/apk/release/app-release.apk \
     --file AndroidManifest.xml | grep -E "usesCleartextTraffic|networkSecurityConfig|ACCESS_FINE_LOCATION"
   ```

---

## 5. Kitchen Pod Floor Hardware Provisioning Checklist

Execute this checklist per tablet and per Kitchen Pod before switching live orders onto the floor.

### 5.1 Android Tablet MDM Kiosk & Lock Task Provisioning
- [ ] **Clean Device State:** Factory-reset the Android 12–14 tablet (`10–14"` primary station/expo tablet). During initial setup wizard, **skip adding personal Google accounts** (required for Android Device Owner enrollment).
- [ ] **Enroll Enterprise MDM / Device Owner:**
  - *Managed MDM (Recommended — Android Enterprise / Esper / Hexnode):* Enroll the tablet via QR/zero-touch provisioning, push the signed `com.kitchenroof.kds` release APK, and add `com.kitchenroof.kds` to the MDM **Lock Task Allowlist** (`DevicePolicyManager.setLockTaskPackages(adminComponent, ["com.kitchenroof.kds"])`).
  - *Direct ADB Lab / Pilot Mode (`dpm`):* Note that `apps/kitchen-kds/android` currently uses `KitchenHardwareModule.setLockTaskMode()` (calling `activity.startLockTask()` and checking `dpm.isDeviceOwnerApp` / `dpm.isLockTaskPermitted` / `am.lockTaskModeState`). When using a dedicated MDM Device Policy Controller (DPC) package `<DPC_COMPONENT>`, set Device Owner before adding accounts:
    ```bash
    adb install -r apps/kitchen-kds/android/app/build/outputs/apk/release/app-release.apk
    adb shell dpm set-device-owner <MDM_DPC_PACKAGE>/<ADMIN_RECEIVER_CLASS>
    # Verify Screen Pinning / Lock Task fallback if no MDM DPC is installed:
    adb shell settings put system lock_to_app_enabled 1
    ```
- [ ] **Disable Battery Optimization / Doze Kills:**
  ```bash
  adb shell dumpsys deviceidle whitelist +com.kitchenroof.kds
  adb shell cmd appops set com.kitchenroof.kds RUN_ANY_IN_BACKGROUND allow
  ```
- [ ] **Hardware Security Post-Provisioning:** Set Android Alarm stream volume to **100%**, enable `Keep Screen On`, disable **Developer Options / USB Debugging** before mounting the tablet on the line, and verify **Manager PIN -> Toggle Kiosk** records `KIOSK_EXIT` into `kds_audit_logs` (`POST /v1/kds/kiosk/audit`).
- [ ] **Enroll Terminal:** Launch KDS (`TerminalAuthScreen`), sign in once with the pod's `KDS_OPERATOR` phone + OTP (`usr_kds_*` with non-null `assigned_kitchen_id`), and confirm tokens are stored in `AndroidKeyStore` (`kr_kds_keystore_prefs`).

### 5.2 Static LAN DHCP Reservations (80mm ESC/POS TCP `9100` KOT Printers)
`KitchenHardwareModule.kt:198-210, 828-844` strictly enforces **numeric private RFC1918 IPv4** (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) and **ports `9100–9102`** (zero DNS lookups, blocking SSRF `SEC-KDS-005`).
- [ ] Place kitchen tablets and 80mm Ethernet thermal printers (e.g., Epson TM-T82X / TVS RP-3200) on the **isolated Kitchen Pod LAN/VLAN** with **AP Client Isolation DISABLED** so TCP `9100` sockets and `/24` subnet discovery reach printers directly.
- [ ] Configure **Static DHCP MAC-to-IP Reservations** in the kitchen pod router (matching `kds_printers` DB records):
  - `STATION_DUM_TANDOOR` 80mm KOT -> e.g. `192.168.1.51:9100`
  - `STATION_GRILL_FRY` 80mm KOT -> e.g. `192.168.1.52:9100`
  - `STATION_WOK` / `STATION_COLD_DESSERT` / `BACKUP_KOT` -> consecutive static reservations (e.g. `.53`, `.54`, `.55`)
- [ ] Verify ESC/POS `DLE EOT 1` (`0x10 0x04 0x01`) & `DLE EOT 2` (`0x10 0x04 0x02`) status probing using Manager `"TEST_PAGE"` print (`POST /v1/kds/printers/jobs` with `EXPO`/`MANAGER`/`OWNER` PIN) and confirm `PrinterRecoverySheet` opens within `<= 2.5s` when the paper latch is popped (`COVER_OPEN` / `PAPER_OUT`).

### 5.3 Bluetooth SPP / BLE 58mm Brand Sticker Printer Pairing
`KitchenHardwareModule.kt:304-327` requires every Bluetooth printer MAC to be **pre-paired in Android OS `bondedDevices`** before `printEscPosBluetooth` will transmit ESC/POS bytes.
- [ ] Power on each 58mm adhesive sticker printer (Expo station), open **Android Settings -> Connected Devices -> Pair new device**, and pair (`BT_SPP` RFCOMM `00001101-0000-1000-8000-00805F9B34FB` or `BT_BLE` GATT).
- [ ] Record the uppercase MAC (`AA:BB:CC:DD:EE:FF`) into `kds_printers.bluetooth_mac` for `role = 'EXPO_STICKER'` (`paper_width_mm = 58`).
- [ ] Note that `AndroidManifest.xml` declares `BLUETOOTH_SCAN` with `android:usesPermissionFlags="neverForLocation"` and `BLUETOOTH_CONNECT` on Android 12+ (`API 31+`) — **no GPS/Location permission prompt is needed**.
- [ ] Print a multi-brand 2-bag test order and verify both 58mm adhesive stickers (`BAG 1/2`, `BAG 2/2`) and `GS ( k` QR handover scan readability.

### 5.4 Camera, Microphone & Notification Permissions
- [ ] **Permissions Check (`KitchenHardwareService.ensurePermissions`):** On first use, approve Android runtime prompts for:
  - `CAMERA` (VisionCamera EAN-13 BOM receiving + `MediaStore` tamper-seal bag photo capture, compressed to `<= 1080px`, `<= 300 KB` EXIF-stripped JPEG)
  - `RECORD_AUDIO` (Android `SpeechRecognizer` hands-free `"Bump"`, `"Recall"`, `"86"` voice commands in `en-IN`)
  - `POST_NOTIFICATIONS` (Android 13+ API 33+, required for `KitchenAlertService` `kds_critical_alerts` channel)
  - `BLUETOOTH_CONNECT` & `BLUETOOTH_SCAN` (Android 12+ API 31+)
- [ ] Verify audio chime playback (`res/raw/kds_chime.wav` on `USAGE_ALARM`) with the tablet screen dimmed.

---

## 6. Backend KDS / Aggregator Production Checklist

### 6.1 `NODE_ENV=production` Seed Block & Initial Pod Provisioning (`SEC-KDS-002`)
`apps/api/src/app.ts:58-67` and `apps/api/src/server.ts:6-7` enforce a **hard production seed block**:
- `shouldSeed = env.NODE_ENV !== 'production' && options.seed !== false` (and `createApp` throws `'Refusing to run development seed inside NODE_ENV=production.'` if `options.seed` is truthy).
- **Never** rely on `seed.ts` in production (dev PINs `1111`/`2222`/`3333`/`9999` and test accounts are blocked). Instead, execute a one-time production provisioning script against the persistent SQLite DB (inside a maintenance window while `api` is stopped or via a controlled migration job):
  1. Insert `kitchen_pods`, `virtual_brands`, `menu_items` (including `slow_cook`, `hold_for_rider_arrival`, and verified `aggregator_sku_map_json`), `modifier_groups`/`modifier_options`, and `rack_slots` (`H-1..H-4`, `B-1..B-4`).
  2. Insert `bom_ingredients` (real `sku_code`, `unit`, `auto86_threshold_milli`, `reorder_level_milli`, `unit_cost_paise_per_unit`, `barcode_ean`) and `menu_item_recipes`.
  3. Insert `kds_printers` with real static LAN IPv4 addresses (`192.168.x.x:9100`) and paired Bluetooth MACs.
  4. Insert terminal operators in `users` (`role = 'KDS_OPERATOR'`, **non-null** `assigned_kitchen_id`, `assigned_prep_station = NULL` for multi-station KDS boards).
  5. Insert staff PINs into `kds_staff_pins` using `hashStaffPin(kitchenId, realPin, process.env.OTP_PEPPER_SECRET)` from `apps/api/src/lib/crypto.ts` (salted `scrypt` + keyed HMAC lookup).

### 6.2 `AGGREGATOR_WEBHOOK_SECRET` Rotation & Anti-Replay Verification
`AggregatorsService.processWebhook()` (`apps/api/src/modules/aggregators/aggregators.service.ts:57-88`) resolves `AGGREGATOR_WEBHOOK_SECRET_<PROVIDER>` first, falling back to `AGGREGATOR_WEBHOOK_SECRET`, enforces a `±5 minute` replay window when `x-aggregator-timestamp` is sent, and rejects exact-body forged `Event-Id` replays via `aggregator_webhook_events`.
1. **Generate New 256-Bit Secret:** `openssl rand -hex 32` (never reuse secrets across environments or providers).
2. **Coordinated Rotation Sequence:**
   - Update the secret in the aggregator partner portal (Zomato / Swiggy / ONDC / UrbanPiper) during a low-order window (or stage via per-provider `AGGREGATOR_WEBHOOK_SECRET_<PROVIDER>`).
   - Update Secret Manager -> redeploy/restart `apps/api` container cleanly.
   - Trigger a synthetic signed webhook test event and confirm HTTP `200` (and `401 INVALID_WEBHOOK_SIGNATURE` for stale secret).
   - Monitor for `401` bursts on `POST /v1/aggregators/webhooks/:provider` immediately after cutover.

### 6.3 `002_kds_ops.sql` Append-Only Ledger Backup & Restore
`apps/api/src/db/migrations/002_kds_ops.sql:235-258` enforces **SQLite `BEFORE UPDATE` and `BEFORE DELETE` abort triggers** on:
- `kds_audit_logs` (`trg_kds_audit_logs_no_update`, `trg_kds_audit_logs_no_delete`)
- `bom_stock_movements` (`trg_bom_movements_no_update`, `trg_bom_movements_no_delete`)

Because these ledgers are strictly immutable at the SQLite engine layer (and `SQLite` operates in WAL mode), **never** copy raw `.db` files directly off a running container without checkpointing or using `VACUUM INTO`, and never attempt in-place `DELETE`/`UPDATE` trims on those tables.

1. **Consistent Online Pre-Deploy & Scheduled Backups:**
   ```bash
   BACKUP_TS=$(date -u +%Y%m%dT%H%M%SZ)
   docker exec kitchenroof-api node -e "
     const { DatabaseSync } = require('node:sqlite');
     const db = new DatabaseSync('/app/data/kitchenroof.db');
     db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
     db.exec(\"VACUUM INTO '/app/data/kitchenroof-${BACKUP_TS}.bak';\");
   "
   docker cp "kitchenroof-api:/app/data/kitchenroof-${BACKUP_TS}.bak" "./backups/kitchenroof-${BACKUP_TS}.db"
   docker exec kitchenroof-api rm -f "/app/data/kitchenroof-${BACKUP_TS}.bak"

   # Verify offline backup integrity & append-only triggers
   node -e "
     const { DatabaseSync } = require('node:sqlite');
     const db = new DatabaseSync('./backups/kitchenroof-${BACKUP_TS}.db', { readOnly: true });
     console.log(db.prepare('PRAGMA integrity_check;').all());
     console.log(db.prepare(\"SELECT version, applied_at FROM schema_migrations ORDER BY version;\").all());
   "
   ```
   Ship `./backups/*.db` to encrypted off-host object storage (SSE-KMS, 35+ day retention for GST/FSSAI audit compliance).

2. **Backup Restore Procedure (Preserving Append-Only Ledgers):**
   ```bash
   # 1. Stop API container completely to release exclusive WAL/SHM locks
   docker stop kitchenroof-api

   # 2. Preserve broken DB for forensics and remove stale WAL/SHM sidecars
   VOLUME_PATH="/var/lib/docker/volumes/kitchenroof_sqlite_data/_data" # Adjust to host mount
   mv "${VOLUME_PATH}/kitchenroof.db" "${VOLUME_PATH}/kitchenroof.db.broken.$(date +%s)"
   rm -f "${VOLUME_PATH}/kitchenroof.db-wal" "${VOLUME_PATH}/kitchenroof.db-shm"

   # 3. Restore verified snapshot with non-root `node` UID/GID (1000:1000)
   cp "./backups/kitchenroof-${BACKUP_TS}.db" "${VOLUME_PATH}/kitchenroof.db"
   chown 1000:1000 "${VOLUME_PATH}/kitchenroof.db"

   # 4. Boot container and verify readiness + triggers
   docker start kitchenroof-api
   curl -fsS http://127.0.0.1:4000/health/ready
   ```

---

## 7. Post-Deploy Smoke Tests, Monitoring & Alerting Checks

### 7.1 Post-Deploy Smoke Suite (`BASE_URL=https://api.kitchenroof.in`)
```bash
# 1. Liveness, DB Readiness & Metrics Auth Guard
curl -fsS "${BASE_URL}/health/live"
curl -fsS "${BASE_URL}/health/ready"
test "$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}/metrics")" = "401"

# 2. Authenticated Prometheus Scrape (requires KDS_OPERATOR or SUPPORT_ADMIN Bearer JWT)
curl -fsS -H "Authorization: Bearer ${OPERATOR_JWT}" -H "Accept: text/plain" "${BASE_URL}/metrics"

# 3. KDS Board, BOM, Rack & Sync Delta Reachability
curl -fsS -H "Authorization: Bearer ${OPERATOR_JWT}" "${BASE_URL}/v1/kds/tickets?kitchenId=kitchen_blr_01" | head -c 400
curl -fsS -H "Authorization: Bearer ${OPERATOR_JWT}" "${BASE_URL}/v1/kds/bom?kitchenId=kitchen_blr_01" | head -c 400
curl -fsS -H "Authorization: Bearer ${OPERATOR_JWT}" "${BASE_URL}/v1/kds/sync/delta?kitchenId=kitchen_blr_01&sinceSequence=0" | head -c 400

# 4. Aggregator Webhook Negative Auth Check (unsigned request MUST fail 401)
test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE_URL}/v1/aggregators/webhooks/zomato")" = "401"
```

### 7.2 KDS & Aggregator Alerting Thresholds
In addition to Prompt 1 alerts in `06-deployment-runbook.md` Section 5.2 (`health/ready`, `outbox_pending_count > 50`, `5xx > 1%`, disk `> 75%`):
1. **Kitchen Pod WS Disconnect:** `ws_active_connections == 0` during active service hours (`11:00–23:30 IST`) for `> 60s` -> Alert Pod Lead + SRE (tablets fell back to SSE or lost Wi-Fi).
2. **Aggregator Webhook `401` / `422` Spike:** `INVALID_WEBHOOK_SIGNATURE` (`401`), `STALE_WEBHOOK_TIMESTAMP` (`401`), or `UNMAPPED_AGGREGATOR_SKU` (`422`) `>= 3` events in `5m` -> Alert Ops On-Call (secret mismatch or unmapped partner menu SKU).
3. **Staff PIN Lockout Burst:** `STAFF_PIN_LOCKED` (`423`) / `RATE_LIMITED` (`429`) spike on `/v1/kds/staff/verify-pin` -> Verify `TRUST_PROXY` setting and check tablet for brute-force or misconfigured staff PINs.
4. **Auto-Surge / Emergency Pause Duration:** `auto_surge_active == 1` or `is_paused == 1` sustained `> 45m` -> Notify Area Kitchen Manager.
5. **Thermal Print Spooler Failures:** Repeated `status = 'FAILED'` rows in `kds_print_jobs` -> Alert Pod Expo Lead (`PrinterRecoverySheet` reroute to `BACKUP_KOT`).

---

## 8. Rollback Procedure

### 8.1 Backend API & `002_kds_ops.sql` Rollback
1. **Image-Only Rollback (No Schema Breakage):**
   Because `002_kds_ops.sql` is strictly additive on `001_init.sql`, rolling back `apps/api` to a prior `002_kds_ops`-compatible image requires only stopping the container, pulling the prior immutable digest (`ghcr.io/<org>/kitchenroof-api:<PREVIOUS_GOOD_SHA>`), and starting it against `/app/data` and `/app/uploads`.
2. **Database / Migration Rollback:**
   SQLite `ALTER TABLE` additions in `002_kds_ops.sql` cannot be cleanly undone in-place without dropping tables or losing append-only audit/BOM rows written after deploy. Always restore the verified pre-deploy `VACUUM INTO` snapshot using **Section 6.3 Step 2**, then start the previous known-good container digest and confirm `GET /health/ready` returns `200`.

### 8.2 Kitchen KDS Android App Rollback
- **Enterprise MDM Rollout:** Pause phased ring deployment (`canary pod -> remaining pods`), re-pin the previous known-good `versionCode` APK in MDM, and push remote update/re-install.
- **Direct ADB Floor Rollback (Only if Version Code Downgrade Is Required During Pilot):**
  ```bash
  # -r replaces existing app; -d allows versionCode downgrade ONLY for debuggable/dev builds or after MDM uninstall
  adb install -r -d path/to/previous-good-kds.apk
  ```
  *(Note: For production release-signed APKs, Android forbids `-d` downgrades over a higher `versionCode` without uninstalling first; either bump `versionCode` with the reverted commit in CI and push forward, or uninstall/re-enroll via MDM and re-sign terminal OTP + re-sync `GET /v1/kds/sync/delta?sinceSequence=0`.)*
