export const KDS_LOCAL_SQL_MIGRATION = `
CREATE TABLE IF NOT EXISTS local_kds_tickets (
  order_id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  kds_ticket_state TEXT NOT NULL,
  hold_status TEXT NOT NULL,
  fire_at TEXT,
  rack_slot TEXT,
  is_geofence_hot_fired INTEGER NOT NULL DEFAULT 0,
  sequence_no INTEGER NOT NULL DEFAULT 0,
  has_pending_mutation INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_bom_items (
  ingredient_id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  sku_code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  current_stock_milli INTEGER NOT NULL,
  auto86_threshold_milli INTEGER NOT NULL,
  reorder_level_milli INTEGER NOT NULL,
  is_auto86_triggered INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_rack_slots (
  slot_code TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  zone_type TEXT NOT NULL,
  occupied_order_id TEXT,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pending_mutations (
  mutation_id TEXT PRIMARY KEY,
  order_id TEXT,
  action_type TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  body_json TEXT NOT NULL,
  seq_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_print_jobs (
  print_job_key TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  printer_id TEXT NOT NULL,
  job_type TEXT NOT NULL,
  print_attempt_generation INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  payload_base64 TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_checkpoints (
  kitchen_id TEXT PRIMARY KEY,
  last_sequence INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);
`;
