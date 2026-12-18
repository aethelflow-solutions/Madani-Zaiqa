-- ==============================================================================
-- KitchenRoof Multi-Brand Cloud Kitchen Schema (001_init.sql)
-- All 20 core tables + 3 operational supporting tables
-- ==============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

-- 5. kitchen_pods
CREATE TABLE IF NOT EXISTS kitchen_pods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_entity_name TEXT NOT NULL,
  gstin TEXT NOT NULL,
  fssai_license_number TEXT NOT NULL,
  address_line TEXT NOT NULL,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  service_radius_km REAL NOT NULL CHECK(service_radius_km > 0),
  base_prep_minutes INTEGER NOT NULL,
  high_load_ticket_threshold INTEGER NOT NULL,
  high_load_extra_minutes INTEGER NOT NULL,
  max_orders_per_slot INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL UNIQUE,
  name TEXT,
  email TEXT,
  role TEXT NOT NULL CHECK(role IN ('CUSTOMER', 'KDS_OPERATOR', 'SUPPORT_ADMIN')),
  assigned_kitchen_id TEXT REFERENCES kitchen_pods(id),
  assigned_prep_station TEXT,
  whatsapp_opt_in INTEGER NOT NULL DEFAULT 0,
  push_opt_in INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- 2. otp_challenges
CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  otp_salt TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_phone_created ON otp_challenges(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_challenges(expires_at);

-- 3. sessions
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_family_id TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  device_info TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  replaced_by_session_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions(token_family_id);

-- 4. addresses
CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag TEXT NOT NULL CHECK(tag IN ('HOME', 'WORK', 'HOSTEL', 'OTHER')),
  label TEXT NOT NULL,
  flat_room_floor TEXT NOT NULL,
  building_hostel_name TEXT NOT NULL,
  street_landmark TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  contactless_instruction TEXT,
  distance_km REAL NOT NULL,
  is_serviceable INTEGER NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id, is_default DESC);

-- 6. virtual_brands
CREATE TABLE IF NOT EXISTS virtual_brands (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  cuisine_summary TEXT NOT NULL,
  theme_tokens_json TEXT NOT NULL,
  prep_station TEXT NOT NULL,
  logo_url TEXT NOT NULL,
  banner_url TEXT NOT NULL,
  is_open INTEGER NOT NULL DEFAULT 1,
  opens_at TEXT,
  rating_avg REAL NOT NULL,
  rating_count INTEGER NOT NULL,
  manual_load_delay_minutes INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brands_kitchen ON virtual_brands(kitchen_id, sort_order);

-- 7. menu_categories
CREATE TABLE IF NOT EXISTS menu_categories (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES virtual_brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_categories_brand ON menu_categories(brand_id, sort_order);

-- 8. menu_items
CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id),
  brand_id TEXT NOT NULL REFERENCES virtual_brands(id),
  category_id TEXT NOT NULL REFERENCES menu_categories(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT NOT NULL,
  base_price_paise INTEGER NOT NULL CHECK(base_price_paise >= 0),
  fssai_mark TEXT NOT NULL CHECK(fssai_mark IN ('VEG', 'NON_VEG', 'EGG')),
  dietary_tags_json TEXT NOT NULL,
  spice_level TEXT NOT NULL CHECK(spice_level IN ('NONE', 'MILD', 'MEDIUM', 'FIERY')),
  allergens_json TEXT NOT NULL,
  macros_json TEXT NOT NULL,
  prep_minutes INTEGER NOT NULL,
  ingredient_key TEXT,
  is_bestseller INTEGER NOT NULL DEFAULT 0,
  is_low_ticket_addon INTEGER NOT NULL DEFAULT 0,
  is_available INTEGER NOT NULL DEFAULT 1,
  auto86_reason TEXT,
  auto86_updated_at TEXT,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(brand_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_items_brand_cat ON menu_items(brand_id, category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_items_ingredient ON menu_items(kitchen_id, ingredient_key);
CREATE INDEX IF NOT EXISTS idx_items_addons ON menu_items(kitchen_id, is_low_ticket_addon, is_available);

-- 9. modifier_groups
CREATE TABLE IF NOT EXISTS modifier_groups (
  id TEXT PRIMARY KEY,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  selection_type TEXT NOT NULL CHECK(selection_type IN ('SINGLE', 'MULTI')),
  min_select INTEGER NOT NULL,
  max_select INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  CHECK(min_select >= 0 AND max_select >= min_select)
);
CREATE INDEX IF NOT EXISTS idx_mod_groups_item ON modifier_groups(menu_item_id, sort_order);

-- 10. modifier_options
CREATE TABLE IF NOT EXISTS modifier_options (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price_delta_paise INTEGER NOT NULL CHECK(price_delta_paise >= 0),
  fssai_mark TEXT NOT NULL CHECK(fssai_mark IN ('VEG', 'NON_VEG', 'EGG')),
  ingredient_key TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_available INTEGER NOT NULL DEFAULT 1,
  auto86_reason TEXT,
  auto86_updated_at TEXT,
  sort_order INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mod_opts_group ON modifier_options(group_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_mod_opts_ingredient ON modifier_options(ingredient_key);

-- 11. combo_offers
CREATE TABLE IF NOT EXISTS combo_offers (
  id TEXT PRIMARY KEY,
  menu_item_id TEXT NOT NULL UNIQUE REFERENCES menu_items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  included_side_name TEXT NOT NULL,
  included_drink_name TEXT NOT NULL,
  bundle_price_delta_paise INTEGER NOT NULL,
  standalone_total_paise INTEGER NOT NULL,
  ingredient_key TEXT,
  is_available INTEGER NOT NULL DEFAULT 1,
  auto86_reason TEXT,
  auto86_updated_at TEXT,
  CHECK(bundle_price_delta_paise >= 0 AND standalone_total_paise >= bundle_price_delta_paise)
);

-- 12. coupons
CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK(discount_type IN ('FLAT_PAISE', 'PERCENT')),
  discount_value INTEGER NOT NULL,
  max_discount_paise INTEGER NOT NULL,
  min_order_paise INTEGER NOT NULL,
  min_distinct_brands INTEGER NOT NULL DEFAULT 1,
  valid_from TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  max_uses_per_user INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_coupons_active ON coupons(is_active, valid_from, valid_until);

-- 13. orders
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  group_session_id TEXT,
  status TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  gateway_order_id TEXT,
  gateway_payment_id TEXT,
  delivery_timing TEXT NOT NULL,
  slot_id TEXT,
  slot_window_label TEXT,
  slot_start_at TEXT,
  slot_end_at TEXT,
  fire_at TEXT,
  cancel_cutoff_at TEXT,
  hold_status TEXT NOT NULL,
  kds_ticket_state TEXT NOT NULL,
  food_subtotal_paise INTEGER NOT NULL,
  coupon_code TEXT,
  coupon_discount_paise INTEGER NOT NULL,
  taxable_food_paise INTEGER NOT NULL,
  cgst_food_paise INTEGER NOT NULL,
  sgst_food_paise INTEGER NOT NULL,
  food_gst_paise INTEGER NOT NULL,
  packaging_fee_paise INTEGER NOT NULL,
  cgst_packaging_paise INTEGER NOT NULL,
  sgst_packaging_paise INTEGER NOT NULL,
  packaging_gst_paise INTEGER NOT NULL,
  delivery_fee_paise INTEGER NOT NULL,
  cgst_delivery_paise INTEGER NOT NULL,
  sgst_delivery_paise INTEGER NOT NULL,
  delivery_gst_paise INTEGER NOT NULL,
  wallet_refund_used_paise INTEGER NOT NULL,
  wallet_loyalty_used_paise INTEGER NOT NULL,
  grand_total_paise INTEGER NOT NULL,
  address_snapshot_json TEXT NOT NULL,
  contactless_instruction TEXT,
  delivery_otp TEXT NOT NULL,
  delivery_otp_verified_at TEXT,
  seal_code TEXT,
  seal_photo_url TEXT,
  seal_notes TEXT,
  sealed_at TEXT,
  sealed_by_operator_id TEXT,
  rider_snapshot_json TEXT,
  loyalty_settled_at TEXT,
  estimated_delivery_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_gateway_payment ON orders(gateway_payment_id) WHERE gateway_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_kds_queue ON orders(kitchen_id, status, kds_ticket_state, fire_at);
CREATE INDEX IF NOT EXISTS idx_orders_slot_capacity ON orders(kitchen_id, slot_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_gateway_order ON orders(gateway_order_id);

-- 14. order_brand_groups
CREATE TABLE IF NOT EXISTS order_brand_groups (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  brand_id TEXT NOT NULL REFERENCES virtual_brands(id),
  brand_slug TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  brand_accent_hex TEXT NOT NULL,
  prep_station TEXT NOT NULL,
  kds_ticket_state TEXT NOT NULL,
  brand_subtotal_paise INTEGER NOT NULL,
  station_eta_minutes INTEGER NOT NULL,
  started_at TEXT,
  ready_at TEXT,
  UNIQUE(order_id, brand_id)
);
CREATE INDEX IF NOT EXISTS idx_obg_station ON order_brand_groups(prep_station, kds_ticket_state);

-- 15. order_items
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_brand_group_id TEXT NOT NULL REFERENCES order_brand_groups(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
  item_name_snapshot TEXT NOT NULL,
  fssai_mark TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  selected_modifiers_json TEXT NOT NULL,
  combo_offer_id TEXT,
  combo_title_snapshot TEXT,
  unit_price_paise INTEGER NOT NULL CHECK(unit_price_paise >= 0),
  line_total_paise INTEGER NOT NULL,
  special_instructions TEXT
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

-- 16. order_status_history
CREATE TABLE IF NOT EXISTS order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id TEXT,
  actor_role TEXT NOT NULL,
  note TEXT,
  metadata_json TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_osh_order ON order_status_history(order_id, occurred_at ASC);

-- 18. support_tickets (defined before wallet_ledger due to FK)
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  category TEXT NOT NULL,
  affected_item_ids_json TEXT NOT NULL,
  description TEXT NOT NULL,
  photo_url TEXT,
  claimed_amount_paise INTEGER NOT NULL,
  approved_credit_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('AUTO_CREDITED', 'ESCALATED_FOR_REVIEW', 'RESOLVED', 'REJECTED')),
  resolution_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE(order_id, category)
);
CREATE INDEX IF NOT EXISTS idx_support_user_30d ON support_tickets(user_id, status, created_at DESC);

-- 17. wallet_ledger
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  order_id TEXT REFERENCES orders(id),
  support_ticket_id TEXT REFERENCES support_tickets(id),
  bucket TEXT NOT NULL CHECK(bucket IN ('REFUND_CREDIT', 'LOYALTY_COIN')),
  entry_type TEXT NOT NULL CHECK(entry_type IN ('EARN', 'REDEEM', 'SUPPORT_CREDIT', 'EXPIRED', 'REVERSAL')),
  delta_paise INTEGER NOT NULL,
  balance_after_bucket_paise INTEGER NOT NULL CHECK(balance_after_bucket_paise >= 0),
  idempotency_ref TEXT,
  description TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_idempotency_ref ON wallet_ledger(idempotency_ref) WHERE idempotency_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wallet_user_created ON wallet_ledger(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_user_bucket ON wallet_ledger(user_id, bucket, created_at DESC);

-- 19. idempotency_keys
CREATE TABLE IF NOT EXISTS idempotency_keys (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  response_status_code INTEGER,
  response_body_json TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE(scope, endpoint, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_idem_expires ON idempotency_keys(expires_at);

-- 20. outbox_events
CREATE TABLE IF NOT EXISTS outbox_events (
  id TEXT PRIMARY KEY,
  sequence_no INTEGER NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  order_id TEXT,
  user_id TEXT,
  prep_station TEXT,
  correlation_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox_events(status, sequence_no ASC);
CREATE INDEX IF NOT EXISTS idx_outbox_kitchen_seq ON outbox_events(kitchen_id, sequence_no DESC);

-- Supporting Table 21: push_devices
CREATE TABLE IF NOT EXISTS push_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expo_push_token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK(platform IN ('ios', 'android', 'web')),
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id, is_active);

-- Supporting Table 22: notification_dispatch_logs
CREATE TABLE IF NOT EXISTS notification_dispatch_logs (
  id TEXT PRIMARY KEY,
  outbox_event_id TEXT NOT NULL REFERENCES outbox_events(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('PUSH', 'WHATSAPP', 'SMS')),
  recipient_user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  payload_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(outbox_event_id, channel, recipient_user_id)
);

-- Supporting Table 23: kitchen_station_loads
CREATE TABLE IF NOT EXISTS kitchen_station_loads (
  kitchen_id TEXT NOT NULL REFERENCES kitchen_pods(id) ON DELETE CASCADE,
  prep_station TEXT NOT NULL,
  manual_extra_minutes INTEGER NOT NULL DEFAULT 0 CHECK(manual_extra_minutes >= 0),
  updated_by_user_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, prep_station)
);
