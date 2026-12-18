import type {
  Allergen,
  BrandThemeTokens,
  ComboUpgrade,
  DietaryTag,
  FssaiMark,
  KitchenPodPublic,
  MacroInfo,
  Menu,
  MenuCategory,
  MenuItem,
  MenuSearchResponse,
  ModifierGroup,
  ModifierOption,
  PrepStation,
  SpiceLevel,
  StationLoadLevel,
  VirtualBrand,
} from '@kitchenroof/shared-contracts';
import type { DbClient } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { decodeOffsetCursor, encodeOffsetCursor } from '../../lib/pagination.js';

interface KitchenPodRow {
  id: string;
  name: string;
  legal_entity_name: string;
  gstin: string;
  fssai_license_number: string;
  address_line: string;
  city: string;
  lat: number;
  lng: number;
  service_radius_km: number;
  base_prep_minutes: number;
  high_load_ticket_threshold: number;
  high_load_extra_minutes: number;
  max_orders_per_slot: number;
  auto_surge_active?: number;
  auto_surge_extra_minutes?: number;
}

interface BrandRow {
  id: string;
  kitchen_id: string;
  slug: string;
  name: string;
  tagline: string;
  cuisine_summary: string;
  theme_tokens_json: string;
  prep_station: PrepStation;
  logo_url: string;
  banner_url: string;
  is_open: number;
  opens_at: string | null;
  rating_avg: number;
  rating_count: number;
  manual_load_delay_minutes: number;
  sort_order: number;
}

interface CategoryRow {
  id: string;
  brand_id: string;
  name: string;
  description: string | null;
  sort_order: number;
}

export interface MenuItemRow {
  id: string;
  kitchen_id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
  category_id: string;
  slug: string;
  name: string;
  description: string;
  image_url: string;
  base_price_paise: number;
  fssai_mark: FssaiMark;
  dietary_tags_json: string;
  spice_level: SpiceLevel;
  allergens_json: string;
  macros_json: string;
  prep_minutes: number;
  ingredient_key: string | null;
  is_bestseller: number;
  is_low_ticket_addon: number;
  is_available: number;
  auto86_reason: string | null;
  auto86_updated_at: string | null;
  sort_order: number;
  slow_cook?: number;
  hold_for_rider_arrival?: number;
  surge_paused?: number;
  aggregator_sku_map_json?: string;
}

interface ModifierGroupRow {
  id: string;
  menu_item_id: string;
  title: string;
  selection_type: 'SINGLE' | 'MULTI';
  min_select: number;
  max_select: number;
  sort_order: number;
}

interface ModifierOptionRow {
  id: string;
  group_id: string;
  name: string;
  price_delta_paise: number;
  fssai_mark: FssaiMark;
  ingredient_key: string | null;
  is_default: number;
  is_available: number;
  auto86_reason: string | null;
  auto86_updated_at: string | null;
  sort_order: number;
  slow_cook?: number;
  hold_for_rider_arrival?: number;
  surge_paused?: number;
  aggregator_sku_map_json?: string;
}

interface ComboOfferRow {
  id: string;
  menu_item_id: string;
  title: string;
  subtitle: string;
  included_side_name: string;
  included_drink_name: string;
  bundle_price_delta_paise: number;
  standalone_total_paise: number;
  is_available: number;
  auto86_reason: string | null;
  auto86_updated_at: string | null;
}

export interface CatalogFilterInput {
  vegOnly?: boolean;
  veganOnly?: boolean;
  halalOnly?: boolean;
  highProteinOnly?: boolean;
  spiceLevel?: SpiceLevel;
  excludeAllergens?: Allergen[];
}

export interface StationEtaInfo {
  prepStation: PrepStation;
  dynamicEtaMinutes: number;
  etaRangeMinutes: { min: number; max: number };
  stationLoadLevel: StationLoadLevel;
  isHighLoad: boolean;
  highLoadExtraMinutes: number;
}

export class CatalogService {
  constructor(private readonly db: DbClient) {}

  public getKitchenPod(kitchenId = 'kitchen_blr_01'): KitchenPodRow {
    const pod = this.db.queryOne<KitchenPodRow>(
      'SELECT * FROM kitchen_pods WHERE id = ? AND is_active = 1',
      [kitchenId],
    );
    if (!pod) {
      throw new AppError('NOT_FOUND', `Kitchen pod ${kitchenId} not found.`, 404);
    }
    return pod;
  }

  public getKitchenPodPublic(kitchenId = 'kitchen_blr_01'): KitchenPodPublic {
    const pod = this.getKitchenPod(kitchenId);
    return {
      id: pod.id,
      name: pod.name,
      legalEntityName: pod.legal_entity_name,
      gstin: pod.gstin,
      fssaiLicenseNumber: pod.fssai_license_number,
      addressLine: pod.address_line,
      city: pod.city,
      lat: pod.lat,
      lng: pod.lng,
      serviceRadiusKm: pod.service_radius_km,
      basePrepMinutes: pod.base_prep_minutes,
    };
  }

  public getStationEta(kitchenId: string, prepStation: PrepStation): StationEtaInfo {
    const pod = this.getKitchenPod(kitchenId);
    const loadRow = this.db.queryOne<{ manual_extra_minutes: number }>(
      `SELECT manual_extra_minutes FROM kitchen_station_loads WHERE kitchen_id = ? AND prep_station = ?`,
      [kitchenId, prepStation],
    );
    const manualExtra = loadRow?.manual_extra_minutes ?? 0;

    const openTickets = this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM order_brand_groups obg
       JOIN orders o ON o.id = obg.order_id
       WHERE o.kitchen_id = ?
         AND obg.prep_station = ?
         AND o.status IN ('ORDER_ACCEPTED', 'COOKING_AT_STATION')
         AND obg.kds_ticket_state IN ('QUEUED', 'IN_PREP')`,
      [kitchenId, prepStation],
    );

    const queueCount = openTickets?.cnt ?? 0;
    const queueExtra =
      queueCount > pod.high_load_ticket_threshold
        ? pod.high_load_extra_minutes + Math.min(10, (queueCount - pod.high_load_ticket_threshold) * 2)
        : queueCount >= 4
          ? 3
          : 0;

    const totalExtra = manualExtra + queueExtra + (pod.auto_surge_extra_minutes ?? 0);
    const isHighLoad =
      pod.auto_surge_active === 1 ||
      queueCount >= pod.high_load_ticket_threshold ||
      manualExtra >= pod.high_load_extra_minutes;
    const stationLoadLevel: StationLoadLevel = isHighLoad
      ? 'HIGH_DEMAND'
      : totalExtra > 0
        ? 'BUSY'
        : 'NORMAL';

    const dynamicEtaMinutes = pod.base_prep_minutes + totalExtra + 8;
    return {
      prepStation,
      dynamicEtaMinutes,
      etaRangeMinutes: {
        min: Math.max(12, dynamicEtaMinutes - 3),
        max: dynamicEtaMinutes + 5,
      },
      stationLoadLevel,
      isHighLoad,
      highLoadExtraMinutes: totalExtra,
    };
  }

  public listBrands(kitchenId = 'kitchen_blr_01'): VirtualBrand[] {
    this.getKitchenPod(kitchenId);
    const rows = this.db.queryAll<BrandRow>(
      `SELECT * FROM virtual_brands WHERE kitchen_id = ? ORDER BY sort_order ASC`,
      [kitchenId],
    );
    return rows.map((row) => this.mapBrand(row));
  }

  public getHomeCatalog(kitchenId = 'kitchen_blr_01'): {
    kitchenPod: KitchenPodPublic;
    brands: VirtualBrand[];
    featuredItems: MenuItem[];
    activePromos: Array<{
      code: string;
      title: string;
      description: string;
      isEligible: boolean;
      savingsPaise: number;
      ineligibleReason: string | null;
      shortfallPaise: number | null;
    }>;
  } {
    const kitchenPod = this.getKitchenPodPublic(kitchenId);
    const brands = this.listBrands(kitchenId);
    const itemRows = this.db.queryAll<MenuItemRow>(
      `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
       FROM menu_items mi
       JOIN virtual_brands vb ON vb.id = mi.brand_id
       WHERE mi.kitchen_id = ? AND mi.is_low_ticket_addon = 0
       ORDER BY mi.is_bestseller DESC, vb.sort_order ASC, mi.sort_order ASC
       LIMIT 24`,
      [kitchenId],
    );
    const featuredItems = this.hydrateMenuItems(itemRows);

    const couponRows = this.db.queryAll<{
      code: string;
      title: string;
      description: string;
      max_discount_paise: number;
    }>(`SELECT code, title, description, max_discount_paise FROM coupons WHERE is_active = 1`);

    return {
      kitchenPod,
      brands,
      featuredItems,
      activePromos: couponRows.map((c) => ({
        code: c.code,
        title: c.title,
        description: c.description,
        isEligible: true,
        savingsPaise: c.max_discount_paise,
        ineligibleReason: null,
        shortfallPaise: null,
      })),
    };
  }

  public getBrandMenu(slug: string, filters: CatalogFilterInput = {}): Menu {
    const brandRow = this.db.queryOne<BrandRow>(`SELECT * FROM virtual_brands WHERE slug = ?`, [
      slug,
    ]);
    if (!brandRow) {
      throw new AppError('BRAND_NOT_FOUND', `Virtual brand "${slug}" not found.`, 404);
    }

    const brand = this.mapBrand(brandRow);
    const categoryRows = this.db.queryAll<CategoryRow>(
      `SELECT id, brand_id, name, description, sort_order
       FROM menu_categories
       WHERE brand_id = ? AND is_active = 1
       ORDER BY sort_order ASC`,
      [brandRow.id],
    );

    const itemRows = this.db.queryAll<MenuItemRow>(
      `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
       FROM menu_items mi
       JOIN virtual_brands vb ON vb.id = mi.brand_id
       WHERE mi.brand_id = ?
       ORDER BY mi.sort_order ASC`,
      [brandRow.id],
    );
    const hydrated = this.hydrateMenuItems(itemRows).filter((item) =>
      this.matchesFilters(item, filters),
    );

    const itemsByCategory = new Map<string, MenuItem[]>();
    for (const item of hydrated) {
      const bucket = itemsByCategory.get(item.categoryId) ?? [];
      bucket.push(item);
      itemsByCategory.set(item.categoryId, bucket);
    }

    const categories: MenuCategory[] = categoryRows
      .map((cat) => ({
        id: cat.id,
        brandId: cat.brand_id,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sort_order,
        items: itemsByCategory.get(cat.id) ?? [],
      }))
      .filter((cat) => cat.items.length > 0 || !this.hasAnyFilter(filters));

    return {
      brand,
      categories,
      lastSyncedAt: new Date().toISOString(),
    };
  }

  public searchMenu(params: {
    q?: string;
    brandSlug?: string;
    filters?: CatalogFilterInput;
    cursor?: string;
    limit?: number;
    kitchenId?: string;
  }): MenuSearchResponse {
    const kitchenId = params.kitchenId ?? 'kitchen_blr_01';
    const offset = decodeOffsetCursor(params.cursor);
    const limit = params.limit ?? 20;

    const sqlParams: (string | number)[] = [kitchenId];
    let brandClause = '';
    if (params.brandSlug) {
      brandClause = 'AND vb.slug = ?';
      sqlParams.push(params.brandSlug);
    }

    const rows = this.db.queryAll<MenuItemRow>(
      `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
       FROM menu_items mi
       JOIN virtual_brands vb ON vb.id = mi.brand_id
       WHERE mi.kitchen_id = ? ${brandClause}
       ORDER BY mi.is_bestseller DESC, vb.sort_order ASC, mi.sort_order ASC`,
      sqlParams,
    );

    const queryLower = params.q?.trim().toLowerCase() ?? '';
    const hydrated = this.hydrateMenuItems(rows).filter((item) => {
      if (queryLower.length > 0) {
        const haystack = `${item.name} ${item.description} ${item.brandName}`.toLowerCase();
        if (!haystack.includes(queryLower)) {
          return false;
        }
      }
      return this.matchesFilters(item, params.filters ?? {});
    });

    const page = hydrated.slice(offset, offset + limit);
    const nextCursor =
      offset + limit < hydrated.length ? encodeOffsetCursor(offset + limit) : null;

    return {
      items: page,
      totalMatched: hydrated.length,
      nextCursor,
    };
  }

  public hydrateMenuItems(rows: MenuItemRow[]): MenuItem[] {
    if (rows.length === 0) {
      return [];
    }

    const itemIds = rows.map((r) => r.id);
    const placeholders = itemIds.map(() => '?').join(',');

    const groups = this.db.queryAll<ModifierGroupRow>(
      `SELECT * FROM modifier_groups WHERE menu_item_id IN (${placeholders}) ORDER BY sort_order ASC`,
      itemIds,
    );
    const groupIds = groups.map((g) => g.id);
    const options =
      groupIds.length > 0
        ? this.db.queryAll<ModifierOptionRow>(
            `SELECT * FROM modifier_options WHERE group_id IN (${groupIds.map(() => '?').join(',')}) ORDER BY sort_order ASC`,
            groupIds,
          )
        : [];

    const combos = this.db.queryAll<ComboOfferRow>(
      `SELECT * FROM combo_offers WHERE menu_item_id IN (${placeholders})`,
      itemIds,
    );

    const optionsByGroup = new Map<string, ModifierOption[]>();
    for (const opt of options) {
      const list = optionsByGroup.get(opt.group_id) ?? [];
      list.push({
        id: opt.id,
        groupId: opt.group_id,
        name: opt.name,
        priceDeltaPaise: opt.price_delta_paise,
        fssaiMark: opt.fssai_mark,
        ingredientKey: opt.ingredient_key,
        isDefault: opt.is_default === 1,
        isAvailable: opt.is_available === 1,
        auto86Reason: opt.auto86_reason,
        auto86UpdatedAt: opt.auto86_updated_at,
        sortOrder: opt.sort_order,
      });
      optionsByGroup.set(opt.group_id, list);
    }

    const groupsByItem = new Map<string, ModifierGroup[]>();
    for (const grp of groups) {
      const list = groupsByItem.get(grp.menu_item_id) ?? [];
      list.push({
        id: grp.id,
        menuItemId: grp.menu_item_id,
        title: grp.title,
        selectionType: grp.selection_type,
        minSelect: grp.min_select,
        maxSelect: grp.max_select,
        sortOrder: grp.sort_order,
        options: optionsByGroup.get(grp.id) ?? [],
      });
      groupsByItem.set(grp.menu_item_id, list);
    }

    const comboByItem = new Map<string, ComboUpgrade>();
    for (const c of combos) {
      comboByItem.set(c.menu_item_id, {
        id: c.id,
        menuItemId: c.menu_item_id,
        title: c.title,
        subtitle: c.subtitle,
        includedSideName: c.included_side_name,
        includedDrinkName: c.included_drink_name,
        bundlePriceDeltaPaise: c.bundle_price_delta_paise,
        standaloneTotalPaise: c.standalone_total_paise,
        savingsPaise: Math.max(0, c.standalone_total_paise - c.bundle_price_delta_paise),
        isAvailable: c.is_available === 1,
        auto86Reason: c.auto86_reason,
        auto86UpdatedAt: c.auto86_updated_at,
      });
    }

    return rows.map((row) => ({
      id: row.id,
      kitchenId: row.kitchen_id,
      brandId: row.brand_id,
      brandSlug: row.brand_slug,
      brandName: row.brand_name,
      categoryId: row.category_id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      imageUrl: row.image_url,
      basePricePaise: row.base_price_paise,
      fssaiMark: row.fssai_mark,
      dietaryTags: JSON.parse(row.dietary_tags_json) as DietaryTag[],
      spiceLevel: row.spice_level,
      allergens: JSON.parse(row.allergens_json) as Allergen[],
      macros: JSON.parse(row.macros_json) as MacroInfo,
      prepMinutes: row.prep_minutes,
      ingredientKey: row.ingredient_key,
      isBestseller: row.is_bestseller === 1,
      isLowTicketAddon: row.is_low_ticket_addon === 1,
      isAvailable: row.is_available === 1,
      auto86Reason: row.auto86_reason,
      auto86UpdatedAt: row.auto86_updated_at,
      modifierGroups: groupsByItem.get(row.id) ?? [],
      comboOffer: comboByItem.get(row.id) ?? null,
      slowCook: row.slow_cook === 1,
      holdForRiderArrival: row.hold_for_rider_arrival === 1,
      surgePaused: row.surge_paused === 1,
      aggregatorSkuMap: row.aggregator_sku_map_json
        ? (JSON.parse(row.aggregator_sku_map_json) as Record<string, string>)
        : {},
    }));
  }

  private mapBrand(row: BrandRow): VirtualBrand {
    const eta = this.getStationEta(row.kitchen_id, row.prep_station);
    return {
      id: row.id,
      kitchenId: row.kitchen_id,
      slug: row.slug,
      name: row.name,
      tagline: row.tagline,
      cuisineSummary: row.cuisine_summary,
      themeTokens: JSON.parse(row.theme_tokens_json) as BrandThemeTokens,
      prepStation: row.prep_station,
      logoUrl: row.logo_url,
      bannerUrl: row.banner_url,
      isOpen: row.is_open === 1,
      opensAt: row.opens_at,
      dynamicEtaMinutes: eta.dynamicEtaMinutes,
      etaRangeMinutes: eta.etaRangeMinutes,
      stationLoadLevel: eta.stationLoadLevel,
      isHighLoad: eta.isHighLoad,
      highLoadExtraMinutes: eta.highLoadExtraMinutes,
      rating: row.rating_avg,
      ratingCount: row.rating_count,
      sortOrder: row.sort_order,
    };
  }

  private hasAnyFilter(filters: CatalogFilterInput): boolean {
    return Boolean(
      filters.vegOnly ||
        filters.veganOnly ||
        filters.halalOnly ||
        filters.highProteinOnly ||
        filters.spiceLevel ||
        (filters.excludeAllergens && filters.excludeAllergens.length > 0),
    );
  }

  private matchesFilters(item: MenuItem, filters: CatalogFilterInput): boolean {
    if (filters.vegOnly && item.fssaiMark !== 'VEG') {
      return false;
    }
    if (filters.veganOnly && !item.dietaryTags.includes('VEGAN')) {
      return false;
    }
    if (filters.halalOnly && !item.dietaryTags.includes('HALAL')) {
      return false;
    }
    if (filters.highProteinOnly && item.macros.proteinGrams < 25) {
      return false;
    }
    if (filters.spiceLevel && item.spiceLevel !== filters.spiceLevel) {
      return false;
    }
    if (filters.excludeAllergens && filters.excludeAllergens.length > 0) {
      for (const excluded of filters.excludeAllergens) {
        if (item.allergens.includes(excluded)) {
          return false;
        }
      }
    }
    return true;
  }
}
