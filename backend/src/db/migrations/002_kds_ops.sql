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

-- 13. Staff PIN Rate Limiting & Attempt Window Tracker (prevents PIN-only brute force)
CREATE TABLE IF NOT EXISTS kds_pin_attempts (
  rate_key TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kds_pin_attempts_kitchen
  ON kds_pin_attempts(kitchen_id, locked_until);

-- 14. Append-Only Immutability Guards on Audit & BOM Ledger Tables
CREATE TRIGGER IF NOT EXISTS trg_kds_audit_logs_no_update
BEFORE UPDATE ON kds_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'kds_audit_logs is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_kds_audit_logs_no_delete
BEFORE DELETE ON kds_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'kds_audit_logs cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_bom_movements_no_update
BEFORE UPDATE ON bom_stock_movements
BEGIN
  SELECT RAISE(ABORT, 'bom_stock_movements is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_bom_movements_no_delete
BEFORE DELETE ON bom_stock_movements
BEGIN
  SELECT RAISE(ABORT, 'bom_stock_movements cannot be deleted');
END;
