# System Architecture, Sync & Kotlin TurboModule Blueprint — Kitchen KDS & Ops (`ARCH-02-KDS`)

**Document ID:** `ARCH-02-KDS`  
**Version:** `1.0`  
**Status:** Locked for Phase 3 (`shared-contracts`, `api`) & Phase 4 (`kitchen-kds`, `android/`) Parallel Implementation  
**Companion To:** [02-architecture-and-api-contract.md](./02-architecture-and-api-contract.md) (`ARCH-02`), [07-kds-charter.md](./07-kds-charter.md), [08-kds-prd-and-hardware-assessment.md](./08-kds-prd-and-hardware-assessment.md)  
**Target Stack Parity:** Node `v24.12.0` (`node:sqlite`), Fastify `^5.12.10`, `ws` `^8.23.3`, `zod` `^4.6.7`, `react` `19.3.0`, `react-native` `0.88.2` (Bare RN CLI, New Architecture Fabric + TurboModules + JSI + Hermes)

---

## 1. System Topology & End-to-End Real-Time / Sync Architecture

`apps/kitchen-kds` plugs into the Prompt 1 `@kitchenroof/api` Fastify + `ws`/SSE backbone and `@kitchenroof/shared-contracts` package without breaking any Prompt 1 customer API, database invariant, or React Native customer-app test.

### 1.1 High-Level Component Topology

```mermaid
flowchart LR
    subgraph Sources["Multi-Channel Order Sources"]
        D2C["Customer App (D2C)"]
        AGG["Aggregators (Zomato, Swiggy, Uber Eats, DoorDash, ONDC, UrbanPiper)"]
        POS["Manual POS (WhatsApp and Phone Intake)"]
    end

    subgraph Api["apps/api (Fastify + ws + node:sqlite / Postgres)"]
        WH["Aggregator Webhook Adapter (Raw HMAC-SHA256)"]
        KDSAPI["KDS Ops Routes (/v1/kds/* + Staff PIN RBAC)"]
        BOM["BOM Deduction and Auto-86 Engine (Integer milliUnits)"]
        SURGE["Auto-Surge Hysteresis Engine (+10m + Slow-Cook Pause)"]
        OUTBOX["Transactional Outbox (outbox_events)"]
        HUB["Realtime WS and SSE Hub (sequence_no replay)"]
        WH --> BOM
        KDSAPI --> BOM
        BOM --> SURGE
        SURGE --> OUTBOX
        OUTBOX --> HUB
    end

    subgraph KdsApp["apps/kitchen-kds (Bare RN 0.88.2 + New Architecture)"]
        UI["Adaptive UI (Tablet Landscape KDS / Phone Manager Ops)"]
        ENG["Pure TS Engines (Batching, All-Day Prep, Expo Checklist, Voice Parser)"]
        SQLITE[("JSI SQLite (local_kds_tickets, local_bom_items, pending_mutations, local_print_jobs)")]
        DRAIN["FIFO Reconnect Drain Loop (mutationId + Delta Sync)"]
        BRIDGE["NativeKitchenHardwareSpec TurboModule"]
        UI <--> ENG
        UI <--> SQLITE
        DRAIN <--> SQLITE
        UI --> BRIDGE
    end

    subgraph AndroidNative["android/ Kotlin Native Layer"]
        MOD["KitchenHardwareModule.kt (TCP 9100, BT SPP/BLE, WakeLock, Kiosk, STT, CameraX)"]
        SVC["KitchenAlertService.kt (Foreground MediaPlayback + USAGE_ALARM)"]
        PRN["80mm LAN Thermal Printer and 58mm BT Sticker Printer"]
        MOD --> PRN
        MOD --> SVC
    end

    D2C -- "REST + WSS" --> Api
    AGG -- "POST /v1/aggregators/webhooks/:provider" --> WH
    POS -- "POST /v1/kds/orders/manual" --> KDSAPI
    DRAIN -- "HTTPS REST + X-Staff-Action-Token" --> KDSAPI
    HUB <-- "WSS /v1/realtime/ws + SSE Fallback" --> DRAIN
    BRIDGE <--> MOD
```

### 1.2 End-to-End Order, BOM, Outbox, Offline Mutation & Print Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Ext as D2C / Aggregator / Manual POS
    participant API as Fastify API + SQLite TX
    participant Outbox as Outbox + WS Hub
    participant KDS as KDS Tablet (JSI SQLite)
    participant HW as Kotlin TurboModule (TCP 9100 / Alert)

    Ext->>API: Order accepted (D2C capture / signed webhook / manual POS)
    API->>API: BEGIN IMMEDIATE TX -> Insert order + deduct BOM milliUnits
    API->>API: Evaluate Auto-86 threshold + Auto-Surge threshold (>= highLoadThreshold)
    API->>Outbox: Insert KDS_NEW_TICKET, BOM_STOCK_UPDATED, optional INVENTORY_86_UPDATED / KITCHEN_ETA_UPDATED
    API-->>Ext: 200 / 201 Canonical Order + KdsStationTicketDTO
    Outbox-->>KDS: WS broadcast (<= 2s, monotonic sequence)
    Outbox-->>Ext: D2C INVENTORY_86_UPDATED / KITCHEN_ETA_UPDATED (<= 2s)

    KDS->>KDS: Upsert local_kds_tickets + build EscPosBuilder 80mm KOT
    KDS->>KDS: INSERT OR IGNORE local_print_jobs (printJobKey = orderId:printerId:KOT_80MM:1)
    KDS->>HW: startAlertService(NEW_ORDER) + printEscPosTcp(ip, 9100, payload, printJobKey)
    HW-->>KDS: DLE EOT probe OK -> PRINTED
    KDS->>API: POST /v1/kds/printers/jobs (idempotent printJobKey)

    Note over KDS,API: Kitchen Wi-Fi Drops Offline
    KDS->>KDS: Chef taps 64dp BUMP (<150ms): update local_kds_tickets + enqueue pending_mutations (mutationId)
    KDS->>KDS: Reprint attempt reuses same printJobKey on retry -> zero duplicate paper KOTs

    Note over KDS,API: Kitchen Wi-Fi Reconnects
    KDS->>API: Drain pending_mutations FIFO (mutationId idempotency) -> POST /v1/kds/orders/:id/milestone
    API-->>KDS: 200 OK (or 409 conflict resolved cleanly)
    KDS->>API: GET /v1/kds/sync/delta?sinceSequence=lastSeq
    API-->>KDS: Reconciled tickets, BOM stock, rack slots, pause state + currentSequence
    KDS->>API: WS SUBSCRIBE (lastSequence = currentSequence)
```

---

## 2. Backwards-Compatible `@kitchenroof/shared-contracts` Extensions

### 2.1 Zero-Regression TypeScript & Zod v4 Strategy (`zod@^4.6.7`)

Existing Prompt 1 tests (`apps/customer-app/__tests__/cartStore.test.ts` and `apps/customer-app/__tests__/components.test.tsx`) construct object literals typed as `MenuItem` and `Order` without Prompt 2 fields. In Zod v4, `z.infer<typeof Schema>` resolves to `z.output<typeof Schema>`, which marks `.default(...)` fields as **required** properties in TypeScript object literals.

To guarantee **both** runtime `.default(...)` hydration on `.parse()` **and** 100% compile-time backwards compatibility for Prompt 1 object literals:
1. New backwards-compatible fields on `OrderSchema`, `KdsStationTicketDTOSchema`, and `MenuItemSchema` use `.default(...)` or `.optional()` in Zod.
2. Exported public DTO aliases use `z.input<typeof Schema>` alongside a `Parsed` output alias:
   - `export type Order = z.input<typeof OrderSchema>;` and `export type OrderParsed = z.infer<typeof OrderSchema>;`
   - `export type KdsStationTicketDTO = z.input<typeof KdsStationTicketDTOSchema>;` and `export type KdsStationTicketParsed = z.infer<typeof KdsStationTicketDTOSchema>;`
   - `export type MenuItem = z.input<typeof MenuItemSchema>;` and `export type MenuItemParsed = z.infer<typeof MenuItemSchema>;`
3. Every `z.infer` (`Parsed`) value is structurally assignable to `z.input`, server hydrators (`OrdersService.hydrateOrder`, `OrdersService.toKdsTicketDTOFromTx`, `CatalogService.hydrateMenuItems`) always emit full defaulted values (`channel: row.channel ?? 'D2C'`, etc.), and existing Prompt 1 customer-app fixtures remain untouched and `100%` green.
4. All existing `PrepStationSchema` (`STATION_DUM_TANDOOR`, `STATION_GRILL_FRY`, `STATION_WOK`, `STATION_COLD_DESSERT`, `STATION_PACKING`) and `UserRoleSchema` (`CUSTOMER`, `KDS_OPERATOR`, `SUPPORT_ADMIN`) enum literals remain unchanged.

### 2.2 Common & Channel Primitives (`packages/shared-contracts/src/common.ts` & `errors.ts`)

```typescript
// common.ts additions
export const OrderChannelSchema = z.enum([
  'D2C',
  'ZOMATO',
  'SWIGGY',
  'UBER_EATS',
  'DOORDASH',
  'ONDC',
  'URBANPIPER',
  'WHATSAPP_POS',
  'PHONE_POS',
]);
export type OrderChannel = z.infer<typeof OrderChannelSchema>;

export const AggregatorProviderSchema = z.enum([
  'ZOMATO',
  'SWIGGY',
  'UBER_EATS',
  'DOORDASH',
  'ONDC',
  'URBANPIPER',
]);
export type AggregatorProvider = z.infer<typeof AggregatorProviderSchema>;

export const KdsStaffRoleSchema = z.enum(['LINE_CHEF', 'EXPO', 'MANAGER', 'OWNER']);
export type KdsStaffRole = z.infer<typeof KdsStaffRoleSchema>;

/** Integer micro-units (1000 = 1g / 1ml / 1pc). Zero floats for raw inventory BOM. */
export const MilliUnitsSchema = z.number().int().min(0).max(1_000_000_000);
export type MilliUnits = z.infer<typeof MilliUnitsSchema>;

export const SignedMilliUnitsSchema = z.number().int().min(-1_000_000_000).max(1_000_000_000);
export type SignedMilliUnits = z.infer<typeof SignedMilliUnitsSchema>;
```

```typescript
// errors.ts additive ApiErrorCodeSchema members (appended to existing enum)
export const ApiErrorCodeSchema = z.enum([
  // ...existing 24 Prompt 1 codes unchanged...
  'KITCHEN_PAUSED',
  'INVALID_STAFF_PIN',
  'STAFF_PIN_LOCKED',
  'RECALL_WINDOW_EXPIRED',
  'RACK_SLOT_OCCUPIED',
  'INSUFFICIENT_BOM_STOCK',
  'PRINTER_ERROR',
]);
```

### 2.3 Backwards-Compatible Extensions to `Order`, `MenuItem`, and `KdsStationTicketDTO`

```typescript
// order.ts additions
export const PackagingChecklistItemSchema = z.object({
  id: z.string().min(1),
  orderBrandGroupId: z.string().min(1),
  brandId: z.string().min(1),
  brandName: z.string().min(1),
  menuItemId: z.string().min(1),
  itemName: z.string().min(1),
  quantity: z.number().int().positive(),
  fssaiMark: FssaiMarkSchema,
  modifiersSummary: z.string().nullable().default(null),
  isChecked: z.boolean().default(false),
  checkedAt: z.string().datetime().nullable().default(null),
  checkedByStaffId: z.string().nullable().default(null),
});
export type PackagingChecklistItem = z.input<typeof PackagingChecklistItemSchema>;

// Appended to OrderSchema:
export const OrderSchema = z.object({
  // ...all existing Prompt 1 fields unchanged...
  channel: OrderChannelSchema.default('D2C'),
  externalOrderId: z.string().min(1).nullable().default(null),
  externalDisplayId: z.string().min(1).nullable().default(null),
  rackSlot: z.string().min(1).nullable().default(null),
  isGeofenceHotFired: z.boolean().default(false),
  packagingChecklist: z.array(PackagingChecklistItemSchema).default([]),
});
export type Order = z.input<typeof OrderSchema>;
export type OrderParsed = z.infer<typeof OrderSchema>;
```

```typescript
// catalog.ts additions appended to MenuItemSchema:
export const MenuItemSchema = z.object({
  // ...all existing Prompt 1 fields unchanged...
  channel: OrderChannelSchema.optional(),
  slowCook: z.boolean().default(false),
  holdForRiderArrival: z.boolean().default(false),
  surgePaused: z.boolean().default(false),
  aggregatorSkuMap: z.record(z.string(), z.string()).default({}),
});
export type MenuItem = z.input<typeof MenuItemSchema>;
export type MenuItemParsed = z.infer<typeof MenuItemSchema>;
```

```typescript
// kds.ts additions appended to KdsStationTicketDTOSchema:
export const KdsStationTicketDTOSchema = z.object({
  // ...all existing Prompt 1 fields unchanged...
  channel: OrderChannelSchema.default('D2C'),
  externalOrderId: z.string().min(1).nullable().default(null),
  externalDisplayId: z.string().min(1).nullable().default(null),
  rackSlot: z.string().min(1).nullable().default(null),
  isGeofenceHotFired: z.boolean().default(false),
  geofenceHotFiredAt: z.string().datetime().nullable().default(null),
  packagingChecklist: z.array(PackagingChecklistItemSchema).default([]),
  recalledAt: z.string().datetime().nullable().default(null),
  recallReason: z.string().max(200).nullable().default(null),
  sequenceNo: z.number().int().nonnegative().optional(),
});
export type KdsStationTicketDTO = z.input<typeof KdsStationTicketDTOSchema>;
export type KdsStationTicketParsed = z.infer<typeof KdsStationTicketDTOSchema>;
```

### 2.4 New KDS Operations Schemas (`packages/shared-contracts/src/kds.ts`)

```typescript
// 1. Staff PIN Auth & Action Token
export const StaffPinAuthRequestSchema = z.object({
  kitchenId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/, 'Staff PIN must be 4 to 6 digits'),
  staffId: z.string().min(1).optional(),
  deviceId: z.string().min(1).max(120).optional(),
});
export type StaffPinAuthRequest = z.infer<typeof StaffPinAuthRequestSchema>;

export const StaffPinAuthResponseSchema = z.object({
  staffId: z.string().min(1),
  staffName: z.string().min(1),
  role: KdsStaffRoleSchema,
  assignedStation: PrepStationSchema.nullable(),
  kitchenId: z.string().min(1),
  staffActionToken: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
  verifiedAt: z.string().datetime(),
});
export type StaffPinAuthResponse = z.infer<typeof StaffPinAuthResponseSchema>;

// 2. BOM Ingredients, Recipe Lines, Receiving & Wastage
export const BomUnitSchema = z.enum(['G', 'ML', 'PCS']);
export type BomUnit = z.infer<typeof BomUnitSchema>;

export const BomIngredientSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  skuCode: z.string().min(1),
  name: z.string().min(1),
  unit: BomUnitSchema,
  currentStockMilli: MilliUnitsSchema,
  auto86ThresholdMilli: MilliUnitsSchema,
  reorderLevelMilli: MilliUnitsSchema,
  unitCostPaisePerUnit: MoneyPaiseSchema, // Cost per 1000 milliUnits (1g/1ml/1pc)
  barcodeEan: z.string().nullable(),
  linkedIngredientKey: z.string().nullable(),
  isAuto86Triggered: z.boolean(),
  updatedAt: z.string().datetime(),
});
export type BomIngredient = z.infer<typeof BomIngredientSchema>;

export const MenuItemRecipeLineSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  menuItemId: z.string().min(1),
  modifierOptionId: z.string().nullable(),
  ingredientId: z.string().min(1),
  quantityMilli: z.number().int().positive(),
  prepLossBps: z.number().int().min(0).max(5000).default(0),
});
export type MenuItemRecipeLine = z.infer<typeof MenuItemRecipeLineSchema>;

export const BomWastageReasonSchema = z.enum([
  'BURNT',
  'SPILLED',
  'EXPIRED',
  'PREP_ERROR',
  'CUSTOMER_RETURN',
]);
export type BomWastageReason = z.infer<typeof BomWastageReasonSchema>;

export const BomWastageBodySchema = z.object({
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1),
  quantityMilli: z.number().int().positive(),
  reasonCode: BomWastageReasonSchema,
  notes: z.string().max(200).nullable().optional(),
  mutationId: z.string().min(8).max(80).optional(),
});
export type BomWastageBody = z.infer<typeof BomWastageBodySchema>;

export const BomReceiveBodySchema = z.object({
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1).optional(),
  barcodeEan: z.string().min(4).max(64).nullable().optional(),
  quantityMilli: z.number().int().positive(),
  unitCostPaisePerUnit: MoneyPaiseSchema.optional(),
  supplierInvoiceRef: z.string().max(80).nullable().optional(),
  notes: z.string().max(200).nullable().optional(),
  mutationId: z.string().min(8).max(80).optional(),
}).refine((v) => Boolean(v.ingredientId || v.barcodeEan), {
  message: 'Either ingredientId or barcodeEan is required.',
});
export type BomReceiveBody = z.infer<typeof BomReceiveBodySchema>;

// 3. Manual WhatsApp / Phone POS & Normalized Aggregator Webhook Payloads
export const ManualPosOrderBodySchema = z.object({
  kitchenId: z.string().min(1),
  channel: z.enum(['WHATSAPP_POS', 'PHONE_POS']),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().min(10).max(18),
  fulfillmentType: z.enum(['DELIVERY', 'SELF_PICKUP']).default('DELIVERY'),
  deliveryAddressText: z.string().max(240).nullable().optional(),
  paymentCollectionMode: z.enum(['UPI_COLLECTED', 'CASH_AT_COUNTER', 'PAY_ON_DELIVERY']),
  items: z.array(CartItemInputSchema).min(1).max(50),
  notes: z.string().max(200).nullable().optional(),
  idempotencyKey: z.string().min(8).max(80).optional(),
});
export type ManualPosOrderBody = z.infer<typeof ManualPosOrderBodySchema>;

export const AggregatorWebhookPayloadSchema = z.object({
  externalOrderId: z.string().min(1),
  externalDisplayId: z.string().min(1),
  kitchenId: z.string().min(1).default('kitchen_blr_01'),
  eventType: z.enum(['ORDER_CREATED', 'ORDER_CANCELLED', 'RIDER_ASSIGNED', 'RIDER_ARRIVED']),
  placedAt: z.string().datetime(),
  promisedDeliveryAt: z.string().datetime().nullable().optional(),
  customerNameMasked: z.string().min(1).max(80),
  customerPhoneMasked: z.string().max(32).optional(),
  deliveryAddressText: z.string().max(240).nullable().optional(),
  contactlessInstruction: z.string().max(180).nullable().optional(),
  items: z.array(
    z.object({
      externalSkuId: z.string().min(1),
      name: z.string().min(1),
      quantity: z.number().int().positive(),
      unitPricePaise: MoneyPaiseSchema,
      modifiers: z.array(
        z.object({
          externalModifierId: z.string().min(1).optional(),
          name: z.string().min(1),
          priceDeltaPaise: MoneyPaiseSchema.default(0),
        }),
      ).default([]),
      specialInstructions: z.string().max(160).nullable().optional(),
    }),
  ).min(1),
  grossTotalPaise: MoneyPaiseSchema,
  aggregatorCommissionPaise: MoneyPaiseSchema.default(0),
  paymentType: z.enum(['PREPAID', 'COD']).default('PREPAID'),
  riderEtaMinutes: z.number().int().min(0).max(180).optional(),
  riderDistanceMeters: z.number().int().min(0).max(50_000).optional(),
  rawSignatureTimestamp: z.string().optional(),
});
export type AggregatorWebhookPayload = z.infer<typeof AggregatorWebhookPayloadSchema>;

// 4. Ticket Recall, Rack Assignment, Geofence Hot-Fire & Mutation Idempotency
export const KdsRecallBodySchema = z.object({
  prepStation: PrepStationSchema.optional(),
  brandSegmentId: z.string().min(1).optional(),
  reason: z.string().min(2).max(200).default('Operator recall'),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsRecallBody = z.infer<typeof KdsRecallBodySchema>;

export const KdsRackAssignBodySchema = z.object({
  kitchenId: z.string().min(1),
  rackSlotCode: z.string().regex(/^[HB]-\d{1,2}$/, 'Rack slot must follow H-1 or B-1 format'),
  action: z.enum(['ASSIGN', 'RELEASE']).default('ASSIGN'),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsRackAssignBody = z.infer<typeof KdsRackAssignBodySchema>;

export const KdsRackSlotSchema = z.object({
  slotCode: z.string().min(1),
  kitchenId: z.string().min(1),
  zoneType: z.enum(['HEATED', 'AMBIENT']),
  occupiedOrderId: z.string().nullable(),
  occupiedOrderNumber: z.string().nullable(),
  assignedAt: z.string().datetime().nullable(),
});
export type KdsRackSlot = z.infer<typeof KdsRackSlotSchema>;

export const KdsHotFireBodySchema = z.object({
  kitchenId: z.string().min(1).optional(),
  triggerSource: z.enum(['GEOFENCE_RIDER', 'MANUAL_EXPO']).default('GEOFENCE_RIDER'),
  etaMinutes: z.number().int().min(0).max(60).optional(),
  distanceMeters: z.number().int().min(0).max(5000).optional(),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsHotFireBody = z.infer<typeof KdsHotFireBodySchema>;

// 5. Emergency Kitchen Pause & Auto-Surge State
export const KdsKitchenPauseBodySchema = z.object({
  kitchenId: z.string().min(1),
  isPaused: z.boolean(),
  pauseMinutes: z.number().int().min(5).max(240).default(20),
  reason: z.string().min(3).max(200).optional(),
  notifyAggregators: z.boolean().default(true),
});
export type KdsKitchenPauseBody = z.infer<typeof KdsKitchenPauseBodySchema>;

export const KitchenPauseStateSchema = z.object({
  kitchenId: z.string().min(1),
  isPaused: z.boolean(),
  pausedAt: z.string().datetime().nullable(),
  resumeAt: z.string().datetime().nullable(),
  reason: z.string().nullable(),
  pausedByStaffId: z.string().nullable(),
  isAutoSurgeActive: z.boolean().default(false),
  activeSurgeExtraMinutes: z.number().int().nonnegative().default(0),
  surgePausedItemIds: z.array(z.string()).default([]),
});
export type KitchenPauseState = z.infer<typeof KitchenPauseStateSchema>;

// 6. Printers & Idempotent Print Jobs
export const KdsPrinterConfigSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(['STATION_KOT', 'EXPO_STICKER', 'BACKUP_KOT']),
  prepStation: PrepStationSchema.nullable(),
  transport: z.enum(['LAN_TCP_9100', 'BT_SPP', 'BT_BLE', 'SIMULATOR']),
  ipAddress: z.string().nullable(),
  tcpPort: z.number().int().min(1).max(65535).default(9100),
  bluetoothMac: z.string().nullable(),
  paperWidthMm: z.union([z.literal(80), z.literal(58)]),
  isDefault: z.boolean(),
  isEnabled: z.boolean(),
  lastProbeStatus: z.enum(['ONLINE', 'OFFLINE', 'PAPER_OUT', 'COVER_OPEN', 'UNKNOWN']).default('UNKNOWN'),
  lastProbedAt: z.string().datetime().nullable(),
});
export type KdsPrinterConfig = z.infer<typeof KdsPrinterConfigSchema>;

export const KdsPrintJobSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  orderId: z.string().min(1),
  printerId: z.string().min(1),
  jobType: z.enum(['KOT_80MM', 'BRAND_STICKER_58MM', 'EXPO_RECEIPT_80MM', 'TEST_PAGE']),
  printAttemptGeneration: z.number().int().positive(),
  /** Canonical idempotency key: `${orderId}:${printerId}:${jobType}:${printAttemptGeneration}` */
  printJobKey: z.string().min(1),
  status: z.enum(['QUEUED', 'PRINTING', 'PRINTED', 'FAILED']),
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  payloadBase64: z.string().optional(),
  createdAt: z.string().datetime(),
  printedAt: z.string().datetime().nullable(),
});
export type KdsPrintJob = z.infer<typeof KdsPrintJobSchema>;

// 7. Analytics KPIs, Virtual Brand P&L & AI Demand Forecast Baseline
export const KdsAnalyticsSummarySchema = z.object({
  kitchenId: z.string().min(1),
  windowLabel: z.enum(['TODAY', '7D', '30D']),
  generatedAt: z.string().datetime(),
  kpis: z.object({
    activeQueueCount: z.number().int().nonnegative(),
    avgKotToStartSeconds: z.number().int().nonnegative(),
    p95KotToStartSeconds: z.number().int().nonnegative(),
    avgCookTimeSeconds: z.number().int().nonnegative(),
    avgReadyToPickupWaitSeconds: z.number().int().nonnegative(),
    orderAccuracyPct: z.number().min(0).max(100),
    foodCostPct: z.number().min(0).max(200),
    totalOrdersCount: z.number().int().nonnegative(),
    slaBreachCount: z.number().int().nonnegative(),
  }),
  stationBottlenecks: z.array(
    z.object({
      prepStation: PrepStationSchema,
      activeCount: z.number().int().nonnegative(),
      avgCookSeconds: z.number().int().nonnegative(),
      slaBreachCount: z.number().int().nonnegative(),
      isAutoSurgeActive: z.boolean(),
      extraEtaMinutes: z.number().int().nonnegative(),
    }),
  ),
  brandProfitability: z.array(
    z.object({
      brandId: z.string().min(1),
      brandName: z.string().min(1),
      orderCount: z.number().int().nonnegative(),
      grossRevenuePaise: MoneyPaiseSchema,
      discountPaise: MoneyPaiseSchema,
      /** Redacted (`null`) unless verified OWNER staffActionToken is present. */
      aggregatorCommissionPaise: MoneyPaiseSchema.nullable(),
      bomCogsPaise: MoneyPaiseSchema,
      wastageCostPaise: MoneyPaiseSchema,
      /** Redacted (`null`) unless verified OWNER staffActionToken is present. */
      netContributionPaise: z.number().int().nullable(),
      foodCostPct: z.number().min(0).max(200),
    }),
  ),
  demandForecast: z.object({
    modelLabel: z.string().min(1),
    horizonHours: z.number().int().positive(),
    generatedAt: z.string().datetime(),
    hourlyBuckets: z.array(
      z.object({
        hourLabel: z.string().min(1),
        windowStartIso: z.string().datetime(),
        predictedOrders: z.number().int().nonnegative(),
        confidenceBand: z.enum(['HIGH', 'MEDIUM', 'LOW']),
        topPrepRecommendations: z.array(
          z.object({
            menuItemId: z.string().min(1),
            itemName: z.string().min(1),
            predictedUnits: z.number().int().nonnegative(),
            deltaVsBaselinePct: z.number().int(),
            rawIngredientName: z.string().min(1),
            recommendedPrepMilli: z.number().int().nonnegative(),
            unit: BomUnitSchema,
          }),
        ),
      }),
    ),
  }),
});
export type KdsAnalyticsSummary = z.infer<typeof KdsAnalyticsSummarySchema>;

// 8. Immutable Audit Log & Sequence Delta Sync
export const KdsAuditActionTypeSchema = z.enum([
  'STAFF_PIN_VERIFIED',
  'STAFF_PIN_FAILED',
  'TICKET_BUMP',
  'TICKET_RECALL',
  'RACK_ASSIGN',
  'RACK_RELEASE',
  'GEOFENCE_HOT_FIRE',
  'SEAL_PHOTO_UPLOADED',
  'HANDOVER_VERIFIED',
  'HANDOVER_OVERRIDE',
  'AUTO_86_TOGGLED',
  'BOM_RECEIVE',
  'BOM_WASTAGE',
  'KITCHEN_PAUSE_TOGGLED',
  'AUTO_SURGE_TRIGGERED',
  'PRINT_REPRINT',
  'KIOSK_EXIT',
]);
export type KdsAuditActionType = z.infer<typeof KdsAuditActionTypeSchema>;

export const KdsAuditLogSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  staffId: z.string().nullable(),
  staffName: z.string().min(1),
  staffRole: z.union([KdsStaffRoleSchema, z.literal('SYSTEM')]),
  deviceId: z.string().nullable(),
  actionType: KdsAuditActionTypeSchema,
  targetType: z.string().min(1),
  targetId: z.string().min(1),
  reason: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  occurredAt: z.string().datetime(),
});
export type KdsAuditLog = z.infer<typeof KdsAuditLogSchema>;

// Note: KdsMilestoneMutationSchema also gains optional backwards-compatible fields:
// `mutationId?: string`, `packagingChecklist?: PackagingChecklistItem[]`
```

### 2.5 Extended `RealtimeEventEnvelopeSchema` (`packages/shared-contracts/src/realtime.ts`)

Five new discriminated union members are added while keeping the existing six (`ORDER_STATUS_UPDATED`, `INVENTORY_86_UPDATED`, `KITCHEN_ETA_UPDATED`, `RIDER_LOCATION_UPDATED`, `KDS_NEW_TICKET`, `KDS_SCHEDULED_FIRED`) unchanged:

```typescript
export const KdsTicketUpdatedPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
  prepStation: PrepStationSchema.nullable(),
  mutationId: z.string().nullable().default(null),
  actorStaffId: z.string().nullable().default(null),
});

export const KdsTicketRecalledPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
  recalledFromState: KdsTicketStateSchema,
  prepStation: PrepStationSchema.nullable(),
  reason: z.string().nullable(),
  actorStaffId: z.string().nullable(),
  occurredAt: z.string().datetime(),
});

export const KitchenPauseUpdatedPayloadSchema = KitchenPauseStateSchema;

export const BomStockUpdatedPayloadSchema = z.object({
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1),
  ingredientKey: z.string().nullable(),
  name: z.string().min(1),
  previousStockMilli: MilliUnitsSchema,
  newStockMilli: MilliUnitsSchema,
  auto86ThresholdMilli: MilliUnitsSchema,
  movementType: z.enum(['ORDER_DEDUCT', 'RECEIVE', 'WASTAGE', 'ADJUST', 'REVERSAL']),
  auto86Triggered: z.boolean(),
  updatedAt: z.string().datetime(),
});

export const PrintJobStatusPayloadSchema = z.object({
  printJobId: z.string().min(1),
  printJobKey: z.string().min(1),
  orderId: z.string().min(1),
  printerId: z.string().min(1),
  status: z.enum(['QUEUED', 'PRINTING', 'PRINTED', 'FAILED']),
  lastError: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
```

**Realtime Hub Routing Rules (`apps/api/src/modules/realtime/realtime.hub.ts`):**
- `KITCHEN_PAUSE_UPDATED`: Broadcast to all clients subscribed to `kitchenId` (both D2C storefront & KDS tablets).
- `KDS_TICKET_UPDATED`, `KDS_TICKET_RECALLED`, `BOM_STOCK_UPDATED`, `PRINT_JOB_STATUS`: Strictly restricted to authenticated `KDS_OPERATOR` or `SUPPORT_ADMIN` sockets whose `assignedKitchenId` matches `row.kitchen_id` (and filtered by `kdsStation` where applicable). Customers never receive internal KDS/BOM/print events.

---

## 3. Backend SQLite Migration (`002_kds_ops.sql`) & KDS API Architecture

### 3.1 Database Entity-Relationship Extension

```mermaid
erDiagram
    KITCHEN_PODS ||--o{ BOM_INGREDIENTS : holds_stock
    KITCHEN_PODS ||--o{ RACK_SLOTS : owns_racks
    KITCHEN_PODS ||--o{ KDS_STAFF_PINS : enrolls_staff
    KITCHEN_PODS ||--o{ KDS_PRINTERS : configures
    KITCHEN_PODS ||--o{ KDS_AUDIT_LOGS : records

    MENU_ITEMS ||--o{ MENU_ITEM_RECIPES : maps_to
    MODIFIER_OPTIONS ||--o{ MENU_ITEM_RECIPES : customizes
    BOM_INGREDIENTS ||--o{ MENU_ITEM_RECIPES : consumed_by
    BOM_INGREDIENTS ||--o{ BOM_STOCK_MOVEMENTS : tracks_ledger

    ORDERS ||--o| RACK_SLOTS : occupies
    ORDERS ||--o{ KDS_PRINT_JOBS : prints
    ORDERS ||--o{ BOM_STOCK_MOVEMENTS : deducts
    KDS_PRINTERS ||--o{ KDS_PRINT_JOBS : spools
    AGGREGATOR_WEBHOOK_EVENTS }o..o| ORDERS : ingests
```

### 3.2 Exact SQLite DDL (`apps/api/src/db/migrations/002_kds_ops.sql`)

All `ALTER TABLE` additions use SQLite-compatible single-column `ADD COLUMN` statements with defaults on `NOT NULL` columns, followed by `CREATE UNIQUE INDEX` where uniqueness is required. Added to `MIGRATIONS` in `apps/api/src/db/migrate.ts` as `{ version: '002_kds_ops', filename: '002_kds_ops.sql' }`.

```sql
-- ==============================================================================
-- KitchenRoof KDS & Kitchen Ops Extensions (002_kds_ops.sql)
-- Strictly additive migration on top of 001_init.sql
-- ==============================================================================

-- 1. Extend kitchen_pods with Emergency Pause & Auto-Surge controls
ALTER TABLE kitchen_pods ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kitchen_pods ADD COLUMN paused_at TEXT;
ALTER TABLE kitchen_pods ADD COLUMN pause_resume_at TEXT;
ALTER TABLE kitchen_pods ADD COLUMN pause_reason TEXT;
ALTER TABLE kitchen_pods ADD COLUMN paused_by_staff_id TEXT;
ALTER TABLE kitchen_pods ADD COLUMN auto_surge_active INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kitchen_pods ADD COLUMN auto_surge_extra_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kitchen_pods ADD COLUMN auto_surge_triggered_at TEXT;

-- 2. Extend orders with multi-channel ingestion, rack slot, geofence hot-fire & expo checklist
ALTER TABLE orders ADD COLUMN channel TEXT NOT NULL DEFAULT 'D2C';
ALTER TABLE orders ADD COLUMN external_order_id TEXT;
ALTER TABLE orders ADD COLUMN external_display_id TEXT;
ALTER TABLE orders ADD COLUMN aggregator_commission_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN rack_slot TEXT;
ALTER TABLE orders ADD COLUMN is_geofence_hot_fired INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN geofence_hot_fired_at TEXT;
ALTER TABLE orders ADD COLUMN packaging_checklist_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN recalled_at TEXT;
ALTER TABLE orders ADD COLUMN recall_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_channel_external
  ON orders(channel, external_order_id) WHERE external_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_rack_slot
  ON orders(kitchen_id, rack_slot) WHERE rack_slot IS NOT NULL;

-- 3. Extend menu_items with Auto-Surge slow-cook, geofence crisp hold & aggregator SKU mapping
ALTER TABLE menu_items ADD COLUMN slow_cook INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN hold_for_rider_arrival INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN surge_paused INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN aggregator_sku_map_json TEXT NOT NULL DEFAULT '{}';

-- 4. Raw BOM Ingredients (integer milliUnits: 1000 = 1g / 1ml / 1pc)
CREATE TABLE IF NOT EXISTS bom_ingredients (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  sku_code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK(unit IN ('G', 'ML', 'PCS')),
  current_stock_milli INTEGER NOT NULL DEFAULT 0 CHECK(current_stock_milli >= 0),
  auto86_threshold_milli INTEGER NOT NULL DEFAULT 0 CHECK(auto86_threshold_milli >= 0),
  reorder_level_milli INTEGER NOT NULL DEFAULT 0 CHECK(reorder_level_milli >= 0),
  unit_cost_paise_per_unit INTEGER NOT NULL DEFAULT 0 CHECK(unit_cost_paise_per_unit >= 0),
  barcode_ean TEXT,
  linked_ingredient_key TEXT,
  is_auto86_triggered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(kitchen_id, sku_code)
);
CREATE INDEX IF NOT EXISTS idx_bom_ing_key
  ON bom_ingredients(kitchen_id, linked_ingredient_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bom_barcode
  ON bom_ingredients(kitchen_id, barcode_ean) WHERE barcode_ean IS NOT NULL;

-- 5. Recipe BOM Mapping (MenuItem + optional ModifierOption -> Raw Ingredient)
CREATE TABLE IF NOT EXISTS menu_item_recipes (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  modifier_option_id TEXT REFERENCES modifier_options(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES bom_ingredients(id) ON DELETE CASCADE,
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
  prep_loss_bps INTEGER NOT NULL DEFAULT 0 CHECK(prep_loss_bps >= 0 AND prep_loss_bps <= 5000),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_line_unique
  ON menu_item_recipes(menu_item_id, COALESCE(modifier_option_id, ''), ingredient_id);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredient
  ON menu_item_recipes(ingredient_id);

-- 6. Immutable BOM Stock Ledger (Order Deduction, Receiving, Wastage, Reversal)
CREATE TABLE IF NOT EXISTS bom_stock_movements (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES bom_ingredients(id) ON DELETE CASCADE,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK(movement_type IN ('ORDER_DEDUCT', 'RECEIVE', 'WASTAGE', 'ADJUST', 'REVERSAL')),
  delta_milli INTEGER NOT NULL,
  balance_after_milli INTEGER NOT NULL CHECK(balance_after_milli >= 0),
  unit_cost_paise_per_unit INTEGER NOT NULL DEFAULT 0,
  total_cost_paise INTEGER NOT NULL DEFAULT 0,
  reason_code TEXT,
  supplier_invoice_ref TEXT,
  notes TEXT,
  actor_staff_id TEXT,
  mutation_id TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bom_mov_mutation
  ON bom_stock_movements(kitchen_id, mutation_id) WHERE mutation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bom_mov_ing_created
  ON bom_stock_movements(ingredient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bom_mov_order
  ON bom_stock_movements(order_id) WHERE order_id IS NOT NULL;

-- 7. Heated & Ambient Pickup Rack Slots
CREATE TABLE IF NOT EXISTS rack_slots (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  slot_code TEXT NOT NULL,
  zone_type TEXT NOT NULL CHECK(zone_type IN ('HEATED', 'AMBIENT')),
  occupied_order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  assigned_by_staff_id TEXT,
  assigned_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(kitchen_id, slot_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rack_occupied_order
  ON rack_slots(occupied_order_id) WHERE occupied_order_id IS NOT NULL;

-- 8. Staff PIN RBAC Registry (salted scrypt + HMAC lookup fingerprint)
CREATE TABLE IF NOT EXISTS kds_staff_pins (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL CHECK(staff_role IN ('LINE_CHEF', 'EXPO', 'MANAGER', 'OWNER')),
  assigned_station TEXT,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  pin_lookup_hmac TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(kitchen_id, pin_lookup_hmac)
);
CREATE INDEX IF NOT EXISTS idx_staff_pins_kitchen
  ON kds_staff_pins(kitchen_id, is_active, staff_role);

-- 9. Thermal Printer Registry (80mm LAN TCP 9100 + 58mm Bluetooth SPP/BLE)
CREATE TABLE IF NOT EXISTS kds_printers (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('STATION_KOT', 'EXPO_STICKER', 'BACKUP_KOT')),
  prep_station TEXT,
  transport TEXT NOT NULL CHECK(transport IN ('LAN_TCP_9100', 'BT_SPP', 'BT_BLE', 'SIMULATOR')),
  ip_address TEXT,
  tcp_port INTEGER NOT NULL DEFAULT 9100,
  bluetooth_mac TEXT,
  paper_width_mm INTEGER NOT NULL CHECK(paper_width_mm IN (80, 58)),
  is_default INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  last_probe_status TEXT NOT NULL DEFAULT 'UNKNOWN',
  last_probed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kds_printers_kitchen
  ON kds_printers(kitchen_id, is_enabled, prep_station);

-- 10. Idempotent Thermal Print Spooler Jobs
CREATE TABLE IF NOT EXISTS kds_print_jobs (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  printer_id TEXT NOT NULL REFERENCES kds_printers(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL CHECK(job_type IN ('KOT_80MM', 'BRAND_STICKER_58MM', 'EXPO_RECEIPT_80MM', 'TEST_PAGE')),
  print_attempt_generation INTEGER NOT NULL CHECK(print_attempt_generation >= 1),
  print_job_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('QUEUED', 'PRINTING', 'PRINTED', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  payload_base64 TEXT,
  requested_by_staff_id TEXT,
  created_at TEXT NOT NULL,
  printed_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_print_jobs_status
  ON kds_print_jobs(kitchen_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_print_jobs_order
  ON kds_print_jobs(order_id);

-- 11. Append-Only Staff Action Audit Logs
CREATE TABLE IF NOT EXISTS kds_audit_logs (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  staff_id TEXT,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL CHECK(staff_role IN ('LINE_CHEF', 'EXPO', 'MANAGER', 'OWNER', 'SYSTEM')),
  device_id TEXT,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT,
  metadata_json TEXT,
  mutation_id TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_kitchen_occurred
  ON kds_audit_logs(kitchen_id, occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_mutation
  ON kds_audit_logs(kitchen_id, mutation_id) WHERE mutation_id IS NOT NULL;

-- 12. Aggregator Webhook Raw Event Log & Deduplication
CREATE TABLE IF NOT EXISTS aggregator_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  external_order_id TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  signature_valid INTEGER NOT NULL,
  processing_status TEXT NOT NULL CHECK(processing_status IN ('RECEIVED', 'PROCESSED', 'DUPLICATE', 'REJECTED', 'FAILED')),
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  raw_payload_json TEXT NOT NULL,
  error_message TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  UNIQUE(provider, external_event_id)
);
CREATE INDEX IF NOT EXISTS idx_agg_webhook_order
  ON aggregator_webhook_events(provider, external_order_id);
```

> **Postgres Parity Note:** In `postgres-client.ts`, `INTEGER` stock milli-units map to `BIGINT`, `TEXT` timestamps map to `TIMESTAMPTZ`, and `*_json` columns map to `JSONB`, matching `ARCH-02` §2.1.

### 3.3 Locked KDS & Aggregator REST Endpoints

> **PRD Path Reconciliation Note:** Informal route placeholders in `08-kds-prd-and-hardware-assessment.md` (`/v1/kds/webhooks/:channel`, `/v1/kds/print-jobs`) are canonically locked to `POST /v1/aggregators/webhooks/:provider` and `POST /v1/kds/printers/jobs` below.

All `/v1/kds/*` routes enforce `requireKdsOperator` (`KDS_OPERATOR` or `SUPPORT_ADMIN` JWT + `assignedKitchenId` match). Privileged endpoints additionally validate `X-Staff-Action-Token` (short-lived HS256 JWT issued by `POST /v1/kds/staff/verify-pin`). Existing Prompt 1 endpoints (`/v1/kds/tickets`, `/v1/kds/orders/:id/milestone`, `/v1/kds/inventory/86`, `/v1/kds/kitchen-load`, `/v1/kds/orders/:id/seal-photo`, `/v1/kds/orders/:id/rider-ping`, `/v1/kds/orders/fire-scheduled`) continue working with `KDS_OPERATOR` bearer token alone so Prompt 1 integration tests remain `100%` green.

| Method & Path | Auth & Staff RBAC | Request Schema / Query | Success Response | Error Codes | Transaction, Idempotency & Outbox Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /v1/aggregators/webhooks/:provider` | `HMAC-SHA256` raw-body signature (`Public` route) | Param: `provider` (`zomato\|swiggy\|uber_eats\|doordash\|ondc\|urbanpiper`), `AggregatorWebhookPayloadSchema` + `X-Aggregator-Signature` + `X-Aggregator-Event-Id` | `200 OK`: `{ received: true, idempotentReplay: boolean, orderId?: string }` | `401` (`INVALID_WEBHOOK_SIGNATURE`), `404`, `422` | Scoped raw-buffer parser (`timingSafeEqual`). Deduplicates via `(provider, external_event_id)` & `(channel, external_order_id)`. Normalizes SKUs -> inserts `orders`, `order_brand_groups`, `order_items`, runs BOM deduction + Auto-86 + Auto-Surge, emits `KDS_NEW_TICKET`. |
| `POST /v1/kds/orders/manual` | `KDS_OPERATOR` + Staff (`EXPO`, `MANAGER`, `OWNER`) | `ManualPosOrderBodySchema` + optional `Idempotency-Key` | `201 Created` (`200` replay): `{ order: Order, ticket: KdsStationTicketDTO }` | `401`, `403`, `409` (`ITEM_UNAVAILABLE`, `KITCHEN_PAUSED`), `422` | Computes authoritative INR paise & GST (`calculateGstBreakdown`), checks Auto-86/pause, deducts BOM + evaluates Auto-Surge inside TX, emits `ORDER_STATUS_UPDATED` + `KDS_NEW_TICKET`. |
| `POST /v1/kds/orders/:id/recall` | `KDS_OPERATOR` + Staff (`LINE_CHEF`/`EXPO` `<= 5m` pre-seal; `MANAGER`/`OWNER` unrestricted) | Param: `id`; `KdsRecallBodySchema` | `200 OK`: `{ ticket: KdsStationTicketDTO, auditLogId: string }` | `401`, `403`, `404`, `409` (`RECALL_WINDOW_EXPIRED`, `INVALID_STATE_TRANSITION`) | Idempotent via `idempotency_keys` (`mutationId`). Reverts segment/order back to `COOKING_AT_STATION` (`IN_PREP`), records `recalled_at`, inserts `kds_audit_logs`, emits `KDS_TICKET_RECALLED` + `ORDER_STATUS_UPDATED`. |
| `POST /v1/kds/orders/:id/rack` | `KDS_OPERATOR` + Staff (`EXPO`, `MANAGER`, `OWNER`) | Param: `id`; `KdsRackAssignBodySchema` | `200 OK`: `{ orderId: string, rackSlot: string \| null, slot: KdsRackSlot }` | `401`, `403`, `404`, `409` (`RACK_SLOT_OCCUPIED`), `422` | Atomically frees any prior slot on `orderId`, claims target `rack_slots` row if unoccupied, updates `orders.rack_slot`, logs `RACK_ASSIGN` / `RACK_RELEASE`, emits `KDS_TICKET_UPDATED`. |
| `POST /v1/kds/orders/:id/hot-fire` | `KDS_OPERATOR` | Param: `id`; `KdsHotFireBodySchema` | `200 OK`: `{ ticket: KdsStationTicketDTO, newlyFired: boolean }` | `401`, `403`, `404` | Latches `is_geofence_hot_fired = 1` + `geofence_hot_fired_at` idempotently (subsequent triggers return `newlyFired: false` without duplicate chime). Emits `KDS_TICKET_UPDATED`. |
| `GET /v1/kds/bom` | `KDS_OPERATOR` | Query: `kitchenId?`, `lowStockOnly?` | `200 OK`: `{ ingredients: BomIngredient[], recipes: MenuItemRecipeLine[], recentMovements: BomStockMovement[] }` | `401`, `403` | Returns integer `milliUnits` inventory + recipe links for local JSI SQLite sync. |
| `POST /v1/kds/bom/receive` | `KDS_OPERATOR` + Staff (`MANAGER`, `OWNER`) | `BomReceiveBodySchema` | `200 OK`: `{ ingredient: BomIngredient, restoredMenuItemIds: string[] }` | `401`, `403`, `404`, `422` | Idempotent on `mutationId`. Increments `current_stock_milli`, updates weighted-avg integer `unit_cost_paise_per_unit`, auto-restores items previously Auto-86'd by BOM (`is_auto86_triggered = 1` -> `0`) + emits `INVENTORY_86_UPDATED` + `BOM_STOCK_UPDATED`. |
| `POST /v1/kds/bom/wastage` | `KDS_OPERATOR` + Staff (`MANAGER`, `OWNER`) | `BomWastageBodySchema` | `200 OK`: `{ ingredient: BomIngredient, auto86Triggered: boolean, affectedMenuItemIds: string[] }` | `401`, `403`, `404`, `409` (`INSUFFICIENT_BOM_STOCK`), `422` | Idempotent on `mutationId`. Deducts `quantityMilli`, logs integer paise wastage cost, evaluates Auto-86 threshold (`newStock <= threshold`) + emits `BOM_STOCK_UPDATED` and optional `INVENTORY_86_UPDATED`. |
| `POST /v1/kds/pause` | `KDS_OPERATOR` + Staff (`MANAGER`, `OWNER`) | `KdsKitchenPauseBodySchema` | `200 OK`: `KitchenPauseStateSchema` | `401`, `403`, `404`, `422` | Updates `kitchen_pods` pause window, blocks new D2C checkout (`409 KITCHEN_PAUSED`), emits `KITCHEN_PAUSE_UPDATED` (`<= 2s`), triggers outbound aggregator pause adapter. |
| `GET /v1/kds/printers` | `KDS_OPERATOR` | Query: `kitchenId?` | `200 OK`: `{ printers: KdsPrinterConfig[], recentJobs: KdsPrintJob[] }` | `401`, `403` | Lists LAN `9100`, BT SPP/BLE, and Simulator printer profiles + spooler queue state. |
| `POST /v1/kds/printers/jobs` | `KDS_OPERATOR` | `{ kitchenId, orderId, printerId, jobType, printAttemptGeneration, status, lastError?, payloadBase64? }` | `201 Created` (`200` if `printJobKey` exists): `{ job: KdsPrintJob, idempotentReplay: boolean }` | `401`, `403`, `404`, `422` | Computes canonical `printJobKey = "${orderId}:${printerId}:${jobType}:${printAttemptGeneration}"`. Upserts status/attempts safely; never creates a duplicate logical print row; emits `PRINT_JOB_STATUS`. |
| `POST /v1/kds/staff/verify-pin` | `KDS_OPERATOR` (enrolled terminal JWT) | `StaffPinAuthRequestSchema` | `200 OK`: `StaffPinAuthResponseSchema` | `401` (`INVALID_STAFF_PIN`), `422`, `423` (`STAFF_PIN_LOCKED`), `429` | Verifies 4–6 digit PIN via HMAC lookup + salted `scrypt` + `timingSafeEqual`. `5` failures lock for `5m`. Audits `STAFF_PIN_VERIFIED`/`FAILED`, returns 15-min HS256 `staffActionToken`. |
| `GET /v1/kds/analytics` | `KDS_OPERATOR` (+ optional `X-Staff-Action-Token`) | Query: `kitchenId?`, `window=TODAY\|7D\|30D` | `200 OK`: `KdsAnalyticsSummarySchema` | `401`, `403`, `422` | Computes live KOT-to-Start, Cook Time, Ready-to-Pickup Wait, Food Cost %, station bottlenecks, brand P&L (commissions/net margin redacted unless `OWNER` token), and `ForecastProvider` heuristic baseline. |
| `GET /v1/kds/audit-logs` | `KDS_OPERATOR` + Staff (`MANAGER`, `OWNER`) | Query: `kitchenId?`, `actionType?`, `staffId?`, `cursor?`, `limit?` | `200 OK`: `{ items: KdsAuditLog[], nextCursor: string \| null }` | `401`, `403`, `422` | Cursor-paginated append-only audit query. Zero `PUT`/`DELETE` routes exist. |
| `GET /v1/kds/sync/delta` | `KDS_OPERATOR` | Query: `kitchenId?`, `sinceSequence`, `prepStation?` | `200 OK`: `{ currentSequence, resetRequired, tickets, bomIngredients, rackSlots, pauseState, events }` | `401`, `403`, `422` | If `sinceSequence` precedes retention (`> 500` behind or `0`), sets `resetRequired: true` and returns full active state; otherwise returns delta events + updated records for sequence-gap healing. |

### 3.4 Server BOM Deduction, Auto-86 Cascade & Auto-Surge Threshold Engines

**1. Transactional BOM Deduction + Auto-86 Cascade (`BomService.deductForOrderTx`):**
- Executes inside the **same `db.withTransaction(...)`** when an order enters `ORDER_ACCEPTED` (D2C Razorpay capture, `WALLET_ONLY` checkout, Manual POS, Aggregator `ORDER_CREATED`, or `SCHEDULED_HELD -> ORDER_ACCEPTED` inside `/v1/kds/orders/fire-scheduled`). Scheduled orders do **not** deduct stock while `SCHEDULED_HELD`.
- Resolves all `menu_item_recipes` matching `(menu_item_id, modifier_option_id IS NULL)` plus any selected modifier options `(menu_item_id, modifier_option_id IN selectedIds)`.
- Integer-only deduction per ingredient:
  ```text
  rawRequiredMilli = sum(recipe.quantityMilli * orderItem.quantity)
  grossRequiredMilli = rawRequiredMilli + Math.floor((rawRequiredMilli * recipe.prepLossBps) / 10_000)
  actualDeductMilli = Math.min(ingredient.currentStockMilli, grossRequiredMilli)
  newStockMilli = ingredient.currentStockMilli - actualDeductMilli
  costPaise = Math.round((actualDeductMilli * ingredient.unitCostPaisePerUnit) / 1000)
  ```
- Inserts `bom_stock_movements` (`ORDER_DEDUCT`), emits `BOM_STOCK_UPDATED` via `appendOutboxEvent`.
- **Auto-86 Cascade:** Whenever `newStockMilli <= auto86ThresholdMilli` (from `ORDER_DEDUCT` or `WASTAGE`):
  - Sets `bom_ingredients.is_auto86_triggered = 1`.
  - Updates `is_available = 0, auto86_reason = 'Ingredient out of stock: ' || ingredient.name` across **all virtual brands** in `kitchen_id` for every `menu_items`, `modifier_options`, and `combo_offers` linked via `menu_item_recipes` or `linked_ingredient_key`.
  - Emits `INVENTORY_86_UPDATED` via `appendOutboxEvent` (reaching D2C & KDS clients in `<= 2.0s` via `realtimeHub.flushOutbox()`) and queues non-blocking outbound aggregator 86 webhook notifications.
- **Auto-Restore on Restock:** `POST /v1/kds/bom/receive` checks `newStockMilli > auto86ThresholdMilli`; for items where **all** recipe ingredients are now above threshold (and not `surge_paused = 1`), restores `is_available = 1, auto86_reason = NULL` and emits `INVENTORY_86_UPDATED`.

**2. Auto-Surge Threshold Engine (`SurgeEngine.evaluateInTx`):**
- Triggered inside ticket creation/fire and milestone completion transactions.
- Counts active kitchen tickets (`status IN ('ORDER_ACCEPTED', 'COOKING_AT_STATION')`) per station and pod-wide against `kitchen_pods.high_load_ticket_threshold`.
- **Trigger (`activeQueue >= highLoadThreshold` and `auto_surge_active == 0`):**
  - Sets `kitchen_pods.auto_surge_active = 1`, `auto_surge_extra_minutes = 10` (or `high_load_extra_minutes`), `auto_surge_triggered_at = nowIso`.
  - Marks all `menu_items` in `kitchen_id` with `slow_cook = 1 AND is_available = 1` as `is_available = 0, surge_paused = 1, auto86_reason = 'Paused during Kitchen Surge (+10m)'`.
  - Emits `KITCHEN_ETA_UPDATED` (`stationLoadLevel: 'HIGH_DEMAND'`, `isHighLoad: true`, `highLoadExtraMinutes >= 10`), `INVENTORY_86_UPDATED` (for paused `slowCook` items), `KITCHEN_PAUSE_UPDATED`, and `kds_audit_logs` (`AUTO_SURGE_TRIGGERED`).
- **Hysteresis Recovery:** When `activeQueue <= Math.max(0, highLoadThreshold - 3)` and elapsed surge time `>= 5 minutes`, resets `auto_surge_active = 0`, restores `surge_paused = 1` items (unless BOM-depleted), and emits recovery events (`NORMAL` / `BUSY`).
- **Existing `POST /v1/kds/orders/:id/rider-ping` Hook:** When `etaMinutes <= 3 || distanceRemainingMeters <= 500` and order has any line item whose `menu_items.hold_for_rider_arrival = 1` and `is_geofence_hot_fired = 0`, sets `is_geofence_hot_fired = 1` and emits `KDS_TICKET_UPDATED` (`<= 2s`).

---

## 4. Offline-First Local JSI SQLite & Idempotent Sync Architecture (`apps/kitchen-kds`)

### 4.1 Local SQLite Schema (JSI `op-sqlite` + In-Memory Test Driver)

`apps/kitchen-kds` stores operational state behind a typed `KdsLocalRepository` interface backed by `@op-engineering/op-sqlite` (C++ JSI SQLite in WAL mode on tablet/phone) and a deterministic `SqliteSyncTestDriver` for Jest unit/integration tests without native compilation.

```sql
-- 1. Cached Active & Recently Completed KDS Tickets
CREATE TABLE IF NOT EXISTS local_kds_tickets (
  order_id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'D2C',
  external_order_id TEXT,
  external_display_id TEXT,
  status TEXT NOT NULL,
  hold_status TEXT NOT NULL,
  kds_ticket_state TEXT NOT NULL,
  fire_at TEXT,
  rack_slot TEXT,
  is_geofence_hot_fired INTEGER NOT NULL DEFAULT 0,
  geofence_hot_fired_at TEXT,
  customer_display_masked TEXT NOT NULL,
  contactless_instruction TEXT,
  seal_code TEXT,
  seal_photo_url TEXT,
  delivery_otp_verified INTEGER NOT NULL DEFAULT 0,
  brand_segments_json TEXT NOT NULL,
  packaging_checklist_json TEXT NOT NULL DEFAULT '[]',
  recalled_at TEXT,
  recall_reason TEXT,
  server_sequence INTEGER NOT NULL DEFAULT 0,
  local_version INTEGER NOT NULL DEFAULT 0,
  has_pending_mutation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  estimated_delivery_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_local_tickets_status ON local_kds_tickets(kitchen_id, status, created_at);

-- 2. Local BOM Inventory Projection
CREATE TABLE IF NOT EXISTS local_bom_items (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  sku_code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_stock_milli INTEGER NOT NULL,
  auto86_threshold_milli INTEGER NOT NULL,
  reorder_level_milli INTEGER NOT NULL,
  unit_cost_paise_per_unit INTEGER NOT NULL,
  barcode_ean TEXT,
  linked_ingredient_key TEXT,
  is_auto86_triggered INTEGER NOT NULL DEFAULT 0,
  server_sequence INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 3. FIFO Pending Mutations Queue (Idempotent via mutation_id)
CREATE TABLE IF NOT EXISTS pending_mutations (
  mutation_id TEXT PRIMARY KEY,
  seq_order INTEGER NOT NULL,
  kitchen_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  staff_id TEXT,
  staff_role TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'IN_FLIGHT', 'FAILED_CONFLICT', 'APPLIED')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_fifo ON pending_mutations(status, seq_order ASC);

-- 4. Idempotent Local Thermal Print Queue
CREATE TABLE IF NOT EXISTS local_print_jobs (
  print_job_key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  printer_id TEXT NOT NULL,
  job_type TEXT NOT NULL,
  print_attempt_generation INTEGER NOT NULL,
  transport TEXT NOT NULL,
  target_address TEXT NOT NULL,
  paper_width_mm INTEGER NOT NULL,
  escpos_base64 TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('QUEUED', 'PRINTING', 'PRINTED', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  synced_to_server INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  printed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_local_print_queue ON local_print_jobs(status, created_at ASC);

-- 5. Local Staff Audit Log Buffer (Synced to server when online)
CREATE TABLE IF NOT EXISTS local_audit_log (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  staff_id TEXT,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  device_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT,
  metadata_json TEXT,
  synced_to_server INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL
);

-- 6. Reconnect Delta Sync Cursor Checkpoint
CREATE TABLE IF NOT EXISTS sync_checkpoints (
  kitchen_id TEXT PRIMARY KEY,
  last_server_sequence INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT NOT NULL
);
```

### 4.2 Optimistic Bump, Recall State Machine & Reconnect FIFO Drain Loop

```mermaid
stateDiagram-v2
    [*] --> QUEUED : New Ticket / Scheduled Fired
    QUEUED --> IN_PREP : Tap Start / Optimistic Station Bump (<150ms)
    IN_PREP --> STATION_READY : Tap Bump Done (Segment Ready)
    STATION_READY --> PACKED : All Segments Ready + Seal Photo + Rack
    STATION_READY --> IN_PREP : Recall (LINE_CHEF <= 5m or MANAGER)
    PACKED --> IN_PREP : Post-Seal Recall (MANAGER / OWNER PIN only)
    PACKED --> RIDER_PICKED_UP : QR / 4-Digit OTP Verified (Frees Rack Slot)
    RIDER_PICKED_UP --> [*] : Handed Off
```

**FIFO Reconnect Drain & Conflict Resolution Rules (`SyncEngine.drainAndReconcile()`):**
1. **Single-Flight Mutex:** Only one drain loop executes at a time (triggered by `NetInfo` online restore, WS reconnect, or 10s heartbeat).
2. **Step 1 — FIFO Drain (`ORDER BY seq_order ASC`):**
   - Reads the oldest `PENDING` row from `pending_mutations`.
   - Marks it `IN_FLIGHT` and dispatches the HTTP request with `Idempotency-Key: <mutationId>`, `payload.mutationId`, and the captured `staffActionToken` (if still valid, or `staffId` attribution).
   - **2xx Success:** Marks row `APPLIED`, decrements `has_pending_mutation` if no newer pending mutations target `entity_id`, and merges server response into `local_kds_tickets` / `local_bom_items`.
   - **5xx / Network Timeout:** Increments `retry_count`, computes capped exponential backoff (`1s -> 2s -> 4s -> 8s -> max 30s`), resets to `PENDING`, and pauses drain until `next_retry_at`.
   - **409 Conflict (`INVALID_STATE_TRANSITION`, `ITEM_UNAVAILABLE`, `RACK_SLOT_OCCUPIED`, `RECALL_WINDOW_EXPIRED`):** Marks row `FAILED_CONFLICT` with `last_error`, clears `has_pending_mutation`, surfaces a non-blocking banner (`"Order #KR-104 updated on another terminal — synced latest server state"`), and continues draining subsequent FIFO items so one stale conflict never head-of-line blocks the kitchen queue.
3. **Step 2 — Delta Catch-Up (`GET /v1/kds/sync/delta?sinceSequence=...`):**
   - Executes **after** FIFO drain completes so server truth reflects all accepted offline actions.
   - If `resetRequired === true`, replaces `local_kds_tickets` (excluding rows with still-unapplied `PENDING` mutations), `local_bom_items`, `rackSlots`, and `pauseState` inside one local SQLite transaction and sets `sync_checkpoints.last_server_sequence = currentSequence`.
   - Otherwise applies delta events/tickets in ascending `sequence` order, ignoring stale events where `event.sequence <= ticket.server_sequence`.

### 4.3 Idempotent Thermal Print Queue (`printJobKey`)

- **Canonical Key Format:** `printJobKey = "${orderId}:${printerId}:${jobType}:${printAttemptGeneration}"`.
  - Automatic KOT on order fire: `printAttemptGeneration = 1` (`ord_123:prn_tandoor_80:KOT_80MM:1`).
  - Automatic 58mm brand sticker on pack: `ord_123:prn_expo_58:BRAND_STICKER_58MM:1`.
  - Explicit staff reprint: increments `printAttemptGeneration = maxExistingGeneration + 1` (`...:2`) and logs `PRINT_REPRINT` in `local_audit_log`.
- **Zero-Duplicate Guarantee:**
  1. Before sending bytes to `KitchenHardwareModule`, the spooler executes `INSERT OR IGNORE INTO local_print_jobs`. If a row already exists with `status = 'PRINTED'`, the spooler immediately aborts printing and returns the existing receipt without touching the printer socket.
  2. During a Wi-Fi drop or TCP socket timeout (`2500ms` connect / `3000ms` write), the retry worker re-uses the **exact same `printJobKey`** and increments `attempts`.
  3. On `KitchenHardwareModule.kt`, an in-memory `ConcurrentHashMap<String, Boolean>` + `SharedPreferences` ring buffer guards against duplicate concurrent JS/re-render calls with the same `printJobKey`.
  4. Server telemetry (`POST /v1/kds/printers/jobs`) uses `print_job_key UNIQUE` to record state transitions (`QUEUED -> PRINTING -> PRINTED / FAILED`) idempotently.

### 4.4 Pure TypeScript Deterministic Engines (`apps/kitchen-kds/src/engines/`)

1. **Cross-Brand Smart Batching (`batching.ts`):**
   - Filters tickets in `QUEUED` or `IN_PREP` for the active `PrepStation`.
   - Normalizes each line item into a strict grouping key:
     `batchKey = "${menuItemId}::${[...selectedModifiers.map(m => m.optionId)].sort().join(',')}::${comboTitle ?? ''}::${(specialInstructions ?? '').trim().toLowerCase()}"`
   - **Allergen & Custom Modifier Safety:** Items with different modifiers or any `specialInstructions` receive distinct `batchKey` values and are **never** merged into generic batches.
   - Emits `SmartBatchGroup[]` sorted by `(maxSlaUrgency DESC, totalQuantity DESC)`, linking each `contributingOrders` reference (`orderId`, `orderNumber`, `brandName`, `brandAccentHex`, `brandSegmentId`, `lineItemId`, `quantity`) so `"Bump Batch (5x)"` atomically generates per-order mutations in one SQLite transaction.

2. **All-Day Prep Counter (`prepCounter.ts`):**
   - Pure reducer `computeAllDayPrepCounts(tickets: KdsStationTicketDTO[], prepStation: PrepStation | 'ALL')` summing un-bumped quantities per `(menuItemId, dishName, fssaiMark, modifierBadge)` across active `QUEUED` and `IN_PREP` segments, sorted descending by count in `< 2ms` for 150+ tickets.

3. **Expo Packaging Checklist Builder (`expoChecklist.ts`):**
   - Pure deterministic builder `buildExpoChecklist(ticket: KdsStationTicketDTO)` expanding every `OrderBrandSegment` item, modifier, combo side/drink, and a brand cutlery/napkin verification line into `PackagingChecklistItem[]`, preserving already-checked timestamps/staff IDs and computing `{ checkedCount, totalCount, pendingStations, isComplete }`.

---

## 5. Bare React Native CLI `0.88.2` + `android/` Kotlin TurboModule Architecture

### 5.1 Monorepo Directory Tree (`apps/kitchen-kds`)

Aligned with root `package.json` npm workspaces (`"apps/*"`) and `@kitchenroof/customer-app` dependency versions (`react@19.3.0`, `react-native@0.88.2`, `zod@^4.6.7`, `react-native-reanimated@4.7.1`, `react-native-worklets@0.13.3`, `@shopify/flash-list@^2.3.3`, `@tanstack/react-query@^5.108.8`, `zustand@^5.1.0`, `react-native-mmkv@^3.3.3`):

```text
apps/kitchen-kds/
├── package.json                        # Bare RN 0.88.2 + React 19.3.0 + codegenConfig ("KitchenHardwareSpec")
├── tsconfig.json                       # Extends ../../tsconfig.base.json (strict: true)
├── babel.config.js                     # module:metro-react-native-babel-preset + reanimated plugin
├── metro.config.js                     # Monorepo watchFolders + nodeModulesPaths for @kitchenroof/shared-contracts
├── index.js                            # AppRegistry.registerComponent('KitchenKds', () => App)
├── jest.config.js
├── jest.setup.ts                       # Mocks for TurboModule, op-sqlite, mmkv, reanimated, vision-camera
├── android/
│   ├── build.gradle                    # AGP + Kotlin + compileSdk 35 / targetSdk 35 / minSdk 26
│   ├── settings.gradle
│   ├── gradle.properties               # newArchEnabled=true, hermesEnabled=true
│   └── app/
│       ├── build.gradle
│       └── src/main/
│           ├── AndroidManifest.xml     # LAN, BT 12+ neverForLocation, Foreground mediaPlayback, Audio, Camera
│           ├── res/raw/kds_chime.wav   # Loud industrial kitchen chime asset
│           └── java/com/kitchenroof/kds/
│               ├── MainActivity.kt
│               ├── MainApplication.kt  # Registers KitchenHardwarePackage()
│               └── hardware/
│                   ├── KitchenHardwarePackage.kt    # BaseReactPackage + ReactModuleInfoProvider
│                   ├── KitchenHardwareModule.kt     # NativeKitchenHardwareSpec Kotlin TurboModule
│                   └── KitchenAlertService.kt       # Sticky Foreground Service (USAGE_ALARM + Vibrator)
├── ios/
│   ├── Podfile                         # RCT_NEW_ARCH_ENABLED=1 for iOS Manager/Owner Phone parity
│   └── KitchenKds/Info.plist
├── src/
│   ├── App.tsx                         # Root Providers (QueryClient, Theme, RealtimeSync, StaffPinGate)
│   ├── config/env.ts                   # API base URL, kitchenId, terminal enrollment keys
│   ├── native/
│   │   ├── specs/
│   │   │   └── NativeKitchenHardware.ts             # RN Codegen TurboModule Spec
│   │   ├── KitchenHardwareService.ts                # Typed TS wrapper + iOS/Simulator safe fallbacks
│   │   └── EscPosBuilder.ts                         # Pure TS 80mm KOT + 58mm sticker byte-stream builder
│   ├── db/
│   │   ├── schema.ts                   # Local SQLite DDL & migrations
│   │   ├── repository.ts               # op-sqlite JSI driver + in-memory test driver
│   │   └── printSpooler.ts             # printJobKey idempotent queue + retry worker
│   ├── sync/
│   │   ├── wsClient.ts                 # WSS + SSE client with lastSequence reconnect
│   │   └── syncEngine.ts               # Optimistic bump/recall state machine + FIFO drain + delta reconcile
│   ├── engines/
│   │   ├── batching.ts                 # Pure TS Cross-Brand Smart Batching
│   │   ├── prepCounter.ts              # Pure TS All-Day Prep Counter
│   │   ├── expoChecklist.ts            # Pure TS Expo Packaging Checklist builder
│   │   ├── bomEngine.ts                # Pure TS milliUnits stock estimator & Auto-86 preview
│   │   └── voiceParser.ts              # Deterministic kitchen voice command grammar
│   ├── state/
│   │   ├── authStore.ts                # Enrolled terminal JWT + MMKV Keystore-encrypted staff verifier
│   │   └── uiStore.ts                  # Active station, batch mode, kiosk flag, voice state
│   ├── navigation/
│   │   ├── RootNavigator.tsx           # Breakpoint switch: >=768dp Tablet Split vs <600dp Phone Ops
│   │   ├── TabletKdsNavigator.tsx
│   │   └── ManagerPhoneNavigator.tsx
│   ├── screens/
│   │   ├── StationKdsScreen.tsx        # Landscape 3-4 col FlashList grid + All-Day Prep + Batch strip
│   │   ├── ExpoDispatchScreen.tsx      # Checklist + Rack Picker + 58mm Sticker + Seal Camera + QR/OTP
│   │   ├── HeldScheduledScreen.tsx     # Hold-and-Fire countdown + manual early-fire
│   │   ├── ManualPosScreen.tsx         # WhatsApp & Phone POS intake
│   │   ├── BomInventoryScreen.tsx      # Stock levels + Barcode Receive + 1-Tap Wastage + Auto-86
│   │   ├── ManagerDashboardScreen.tsx  # Live KPIs, Station Bottlenecks, Brand P&L, Emergency Pause
│   │   ├── AiForecastScreen.tsx        # AI Prep Volume & Prep-Ahead Demand Forecast cards
│   │   └── PrinterAuditSettingsScreen.tsx # LAN/BT Printer probes, Kiosk PIN lock, Audit Logs
│   └── components/                     # 56dp+/64dp gloved controls, Reanimated SLA timers, Staff PIN Modal
└── __tests__/
```

### 5.2 RN Codegen Spec (`NativeKitchenHardware.ts`) & `package.json` Config

`apps/kitchen-kds/package.json` declares New Architecture Codegen:
```json
"codegenConfig": {
  "name": "KitchenHardwareSpec",
  "type": "modules",
  "jsSrcsDir": "src/native/specs",
  "android": {
    "javaPackageName": "com.kitchenroof.kds.hardware"
  }
}
```

Exact TurboModule specification (`apps/kitchen-kds/src/native/specs/NativeKitchenHardware.ts`):

```typescript
import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface PrintTcpOptions {
  ip: string;
  port: number;
  payloadBase64: string;
  timeoutMs: number;
  printJobKey: string;
}

export interface PrintBluetoothOptions {
  macAddress: string;
  transport: string; // 'BT_SPP' | 'BT_BLE'
  payloadBase64: string;
  printJobKey: string;
}

export interface PrintHardwareResult {
  success: boolean;
  printJobKey: string;
  probeStatus: string; // 'ONLINE' | 'OFFLINE' | 'PAPER_OUT' | 'COVER_OPEN' | 'SIMULATED'
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number;
}

export interface DiscoveredPrinter {
  id: string;
  name: string;
  transport: string; // 'LAN_TCP_9100' | 'BT_SPP' | 'BT_BLE'
  ipAddress: string | null;
  port: number;
  bluetoothMac: string | null;
  isPaired: boolean;
}

export interface AlertServiceOptions {
  title: string;
  message: string;
  alertType: string; // 'NEW_ORDER' | 'SLA_RED' | 'HOT_FIRE' | 'PRINTER_ERROR'
  playChime: boolean;
  repeatChime: boolean;
}

export interface LockTaskStatus {
  supported: boolean;
  active: boolean;
  isDeviceOwner: boolean;
}

export interface VoiceListenOptions {
  locale: string; // e.g. 'en-IN'
  continuous: boolean;
  partialResults: boolean;
}

export interface CaptureHardwareOptions {
  mode: string; // 'BARCODE' | 'SEAL_PHOTO'
  maxDimensionPx: number; // default 1080
  maxBytes: number; // default 307200 (300 KB)
}

export interface CaptureHardwareResult {
  cancelled: boolean;
  mode: string;
  barcodeValue: string | null;
  localFileUri: string | null;
  base64Jpeg: string | null;
  width: number;
  height: number;
  byteSize: number;
}

export interface Spec extends TurboModule {
  printEscPosTcp(options: PrintTcpOptions): Promise<PrintHardwareResult>;
  printEscPosBluetooth(options: PrintBluetoothOptions): Promise<PrintHardwareResult>;
  discoverPrinters(mode: string): Promise<DiscoveredPrinter[]>;
  keepScreenOn(enabled: boolean): Promise<boolean>;
  startAlertService(options: AlertServiceOptions): Promise<boolean>;
  stopAlertService(): Promise<boolean>;
  setLockTaskMode(enabled: boolean): Promise<LockTaskStatus>;
  startVoiceListening(options: VoiceListenOptions): Promise<boolean>;
  stopVoiceListening(): Promise<boolean>;
  scanBarcodeOrCapturePhoto(options: CaptureHardwareOptions): Promise<CaptureHardwareResult>;
}

export default TurboModuleRegistry.get<Spec>('KitchenHardware');
```

> **Cross-Platform Safety Note:** `KitchenHardwareService.ts` wraps `TurboModuleRegistry.get<Spec>('KitchenHardware')` (never `getEnforcing` at module import time) so iOS Manager Phones and Jest test runners degrade gracefully (`{ supported: false }`, remote print routing via `POST /v1/kds/printers/jobs`, Notifee local push) without native module crashes.

### 5.3 Android Native Kotlin Implementation Blueprint (`android/`)

1. **`AndroidManifest.xml` Permissions & Service Declarations:**
   - `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, `VIBRATE`, `RECORD_AUDIO`, `CAMERA`
   - `POST_NOTIFICATIONS` (Android 13+ API 33)
   - `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (Android 14+ API 34)
   - Bluetooth legacy (`BLUETOOTH`, `BLUETOOTH_ADMIN`, `maxSdkVersion="30"`) + Android 12+ (`BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN` with `android:usesPermissionFlags="neverForLocation"`).
   - `<service android:name=".hardware.KitchenAlertService" android:exported="false" android:foregroundServiceType="mediaPlayback" />`.

2. **`KitchenHardwarePackage.kt`:**
   - Implements `BaseReactPackage` (`getModule(name, reactContext)` instantiating `KitchenHardwareModule` when `name == KitchenHardwareModule.NAME`, plus `getReactModuleInfoProvider` declaring `isTurboModule = true`). Wired in `MainApplication.kt`'s `PackageList(this).packages.apply { add(KitchenHardwarePackage()) }`.

3. **`KitchenHardwareModule.kt`:**
   - **TCP `9100` Printing (`printEscPosTcp`):** Runs on `Dispatchers.IO` (`CoroutineScope` / bounded `ExecutorService`). Deduplicates in-flight/completed `printJobKey` in memory cache (`ConcurrentHashMap`), opens `java.net.Socket()` with `connect(InetSocketAddress(ip, port), timeoutMs)` (`2500ms`), `soTimeout = timeoutMs` (`3000ms`), executes `DLE EOT 1` (`0x10 0x04 0x01`) + `DLE EOT 2` (`0x10 0x04 0x02`) status probe (`bit 3` offline, `bit 2` cover open, `bit 5` paper out), writes `Base64.decode(payloadBase64, Base64.DEFAULT)`, flushes, closes socket in `finally`.
   - **Bluetooth SPP & BLE Printing (`printEscPosBluetooth`):** Validates runtime `BLUETOOTH_CONNECT` on `API >= 31`. For `BT_SPP`, retrieves `BluetoothAdapter.getRemoteDevice(mac)`, cancels discovery, opens `createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"))` and streams ESC/POS bytes. For `BT_BLE`, connects `BluetoothGatt`, discovers writable characteristic (`PROPERTY_WRITE` / `PROPERTY_WRITE_NO_RESPONSE`), and writes MTU-chunked frames (`<= 20..180 bytes`).
   - **Printer Discovery (`discoverPrinters`):** Returns bonded Bluetooth printers (`BluetoothAdapter.bondedDevices`) and probes local subnet `/24` port `9100` with `300ms` connect timeout on bounded thread pool (`16` threads).
   - **WakeLock (`keepScreenOn`):** Runs on `UiThreadUtil.runOnUiThread` toggling `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON` on `currentActivity?.window`.
   - **Kiosk Lock Task (`setLockTaskMode`):** Queries `DevicePolicyManager.isDeviceOwnerApp(packageName)` / `isLockTaskPermitted(packageName)` and calls `activity.startLockTask()` or `activity.stopLockTask()` inside `UiThreadUtil.runOnUiThread`, returning `{ supported, active, isDeviceOwner }`.
   - **Speech-to-Text (`startVoiceListening`, `stopVoiceListening`):** Checks `RECORD_AUDIO`, creates `android.speech.SpeechRecognizer` on main thread, passes `RecognizerIntent.ACTION_RECOGNIZE_SPEECH` with `EXTRA_PARTIAL_RESULTS = true`, `EXTRA_LANGUAGE = options.locale`, and streams `onVoicePartialResult`, `onVoiceFinalResult`, `onVoiceError`, and `onVoiceStateChanged` via `RCTDeviceEventEmitter`. Restarts recognizer loop cleanly if `continuous == true`.
   - **Capture & Compression Fallback (`scanBarcodeOrCapturePhoto`):** Primary UI uses `react-native-vision-camera` + ML Kit Barcode Frame Processor; native module provides fallback `MediaStore.ACTION_IMAGE_CAPTURE` activity launcher + off-main-thread `BitmapFactory` downscale (`maxDimensionPx = 1080`), EXIF stripping (re-encode clean JPEG), and iterative quality reduction (`85 -> 70 -> 55`) until `byteSize <= 307200` (`300 KB`).

4. **`KitchenAlertService.kt`:**
   - Starts via `ContextCompat.startForegroundService(context, intent)` with high-importance `NotificationChannel` (`kds_critical_alerts`), `ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK` (falling back cleanly to `SHORT_SERVICE` if triggered transiently when media focus is restricted).
   - Acquires a short `PARTIAL_WAKE_LOCK` (`<= 60s` per alert burst) and plays `res/raw/kds_chime.wav` through `MediaPlayer` configured with `AudioAttributes.USAGE_ALARM` + `CONTENT_TYPE_SONIFICATION` (bypassing standard media volume mutes) alongside `VibrationEffect.createWaveform`.

5. **ESC/POS Binary Byte-Stream Generator (`EscPosBuilder.ts`):**
   - Pure TypeScript builder producing `Uint8Array` and `base64` with zero native dependencies (100% unit-testable in Jest):
     - **Init & Sanitization:** `ESC @` (`0x1B 0x40`), strips non-CP437 emojis to crisp ASCII equivalents (`[VEG]`, `[NON-VEG]`, `[EGG]`) so thermal printers never print garbled glyphs or stall.
     - **80mm KOT Layout (`48 columns`):** Double-height/double-width `GS ! 0x11` header (`ORDER #KR-104 • ZOMATO`), inverted `GS B 1` channel/rush/hot-fire banner, station name, brand divider, `ESC E 1` bold quantities + indented `>> MODIFIER / ALLERGEN` lines, `GS V 66 0` partial feed-and-cut.
     - **58mm Adhesive Brand Sticker Layout (`32 columns`):** Brand name, `Order #KR-104 • Bag 1/2`, Veg/Non-Veg mark, item summary, Tamper Seal ID, and native `GS ( k` QR code (`sealCode` / handover verification payload).

---

## 6. Architecture Decision Records (ADRs)

*(Continuing sequentially from `ADR-001`–`ADR-005` in `02-architecture-and-api-contract.md`.)*

### ADR-006: Backwards-Compatible Zod v4 Extensions via `z.input<T>` Aliasing
- **Context:** Adding `channel`, `rackSlot`, `isGeofenceHotFired`, and `packagingChecklist` with `.default(...)` to `OrderSchema` / `MenuItemSchema` makes `z.infer<T>` (`z.output`) treat those fields as required in TypeScript literals, breaking existing `customer-app` test fixtures.
- **Decision:** Keep `.default(...)` on Zod schemas for runtime parsing safety while exporting `Order`, `MenuItem`, and `KdsStationTicketDTO` as `z.input<typeof Schema>` (and exporting `*Parsed = z.infer<typeof Schema>`).
- **Trade-offs:** (+) Zero edits or regressions in `apps/customer-app` tests; runtime `.parse()` guarantees defaults. (-) KDS code consuming `Order`/`KdsStationTicketDTO` uses `ticket.channel ?? 'D2C'` or parses through `KdsStationTicketDTOSchema`.

### ADR-007: Bare React Native CLI `0.88.2` + Kotlin TurboModule (vs. Expo Managed / CNG)
- **Context:** Industrial kitchen hardware requires raw TCP `9100` sockets (`DLE EOT` status probing), Bluetooth Classic SPP RFCOMM streams, sticky `USAGE_ALARM` Foreground Services, `FLAG_KEEP_SCREEN_ON`, and Android Lock Task Kiosk pinning with deterministic manifest/Gradle control.
- **Decision:** Scaffold `apps/kitchen-kds` as a **Bare React Native CLI `0.88.2` (`react@19.3.0`)** project with New Architecture enabled (`Fabric + TurboModules + JSI + Hermes`), `NativeKitchenHardwareSpec` Codegen, and direct `android/` Kotlin sources, while keeping iOS Manager Phone UI functional via graceful capability fallbacks.
- **Trade-offs:** (+) Deterministic industrial hardware integration and zero Expo Go ejection limitations. (-) Native Android APK compilation requires JDK 17 + Android SDK 35 (executed in CI Docker container per Charter `07-kds-charter.md`, while Metro bundle + TypeScript + Jest run locally on macOS).

### ADR-008: Offline-First JSI SQLite (`op-sqlite`) + FIFO `mutationId` Drain + Sequence Delta Sync
- **Context:** Kitchen Wi-Fi dropouts cannot stall ticket bumping or duplicate bumps/prints on reconnect.
- **Decision:** Persist active tickets, BOM items, `pending_mutations`, and `local_print_jobs` in JSI SQLite; execute `<150ms` optimistic UI updates locally; drain mutations strictly FIFO with `mutationId` server idempotency (`idempotency_keys`); and reconcile via `GET /v1/kds/sync/delta?sinceSequence=...`.
- **Trade-offs:** (+) Instant local responsiveness and deterministic conflict healing (`409` server-wins reconciliation). (-) Requires careful separation between pending local overrides and incoming delta updates (`has_pending_mutation` flag).

### ADR-009: Idempotent Thermal Print Spooler (`printJobKey`) + `DLE EOT` Hardware Probe
- **Context:** Retrying a timed-out LAN or Bluetooth print job during flaky Wi-Fi often prints duplicate KOTs, causing chefs to cook orders twice.
- **Decision:** Key every logical print job globally across client SQLite, Kotlin TurboModule memory guard, and server `kds_print_jobs` by `printJobKey = "${orderId}:${printerId}:${jobType}:${printAttemptGeneration}"`. Reprints explicitly increment `printAttemptGeneration`; network retries reuse the same key.
- **Trade-offs:** (+) Mathematically eliminates duplicate automatic KOT prints. (-) Requires operators to tap `"Reprint"` (incrementing generation) when intentionally wanting a second physical slip.

### ADR-010: Integer `milliUnits` BOM Ledger & Transactional Auto-86 / Auto-Surge Hysteresis
- **Context:** Floating-point inventory math (`0.22 kg - 0.18 kg`) drifts over thousands of orders, and flapping surge thresholds cause rapid menu toggling.
- **Decision:** Track all BOM quantities in integer `milliUnits` (`1000 = 1g/1ml/1pc`) and unit costs in integer paise inside SQLite ACID transactions (`ORDER_DEDUCT`, `RECEIVE`, `WASTAGE`), cascading Auto-86 to D2C + aggregators in `<= 2s`, and enforcing hysteresis (`threshold - 3` for `>= 5m`) on Auto-Surge recovery.
- **Trade-offs:** (+) Exact COGS/Food Cost % accounting and zero menu flickering during rush spikes. (-) Requires recipe seeding and conversion at UI display time (`milliUnits / 1000`).

### ADR-011: Two-Layer KDS Security (Enrolled Terminal JWT + Short-Lived Staff PIN `staffActionToken`)
- **Context:** Shared line tablets cannot undergo 30-second OTP logins at every shift change, yet sensitive actions (Manual 86, Wastage, Emergency Pause, `>5m` Recall, Handover Override) require individual accountability.
- **Decision:** Bind the tablet using `KDS_OPERATOR` JWT, and switch operator identity in `<2s` via 4–6 digit Staff PIN (`kds_staff_pins` salted `scrypt`, `5`-attempt/`5`-min lockout) issuing a 15-minute HS256 `staffActionToken` (`X-Staff-Action-Token`) audited into append-only `kds_audit_logs`.
- **Trade-offs:** (+) Sub-2-second shift handoffs with airtight RBAC and backward compatibility for Prompt 1 terminal APIs. (-) Offline PIN switches rely on Keystore-encrypted local verifiers synced while online.

---

## 7. Open Risks & Contract Verification Checklist

| Risk / Integration Point | Severity | Mitigation & Phase 3–6 Verification |
| :--- | :---: | :--- |
| **Customer App Zod / Type Regression** | **High** | Enforce `z.input<T>` on extended DTOs and re-run `npm run test` across `shared-contracts`, `api`, `customer-app`, and `kitchen-kds` after every Phase 3/4 edit. |
| **Metro Monorepo Resolution in Bare RN `0.88.2`** | **Med** | Configure `apps/kitchen-kds/metro.config.js` with `watchFolders = [monorepoRoot]` and `nodeModulesPaths` matching `apps/customer-app`, verified via `npx react-native bundle` smoke export. |
| **Offline Mutation vs. Multi-Tablet Race** | **Med** | FIFO drain treats `409 INVALID_STATE_TRANSITION` as `FAILED_CONFLICT` (non-blocking) and pulls server truth via `/v1/kds/sync/delta`, never discarding newer mutations for other tickets. |
| **Android 14+ Foreground Service & BT Permissions** | **Med** | Declare `foregroundServiceType="mediaPlayback"` and Android 12+ `BLUETOOTH_CONNECT` / `BLUETOOTH_SCAN` (`neverForLocation`) in `AndroidManifest.xml`, plus safe iOS/Simulator capability fallbacks in `KitchenHardwareService.ts`. |
| **Host Lack of Local Java JDK for Gradle** | **Low** | Local macOS gate validates TS, Jest suites, Metro RN bundle export, and static Kotlin/Manifest/Gradle inspection; CI Docker (`eclipse-temurin:17-jdk` + Android SDK 35) compiles `./gradlew assembleDebug`. |
