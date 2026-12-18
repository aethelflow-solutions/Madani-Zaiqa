import {
  type CartBrandGroup,
  type CartLineItem,
  type CartQuoteRequest,
  type CartQuoteResponse,
  type CouponEvaluation,
  FREE_DELIVERY_THRESHOLD_PAISE,
  type LowTicketAddon,
  type PrepStation,
  type SimilarSubstituteItem,
  type StationLoadLevel,
  calculateGstBreakdown,
} from '@kitchenroof/shared-contracts';
import type { DbClient } from '../../db/client.js';
import { canonicalJsonStringify, sha256Hex } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { estimateTransitMinutes, haversineDistanceKm } from '../../lib/geo.js';
import type { CatalogService, MenuItemRow } from '../catalog/catalog.service.js';

interface CouponRow {
  id: string;
  code: string;
  title: string;
  description: string;
  discount_type: 'FLAT_PAISE' | 'PERCENT';
  discount_value: number;
  max_discount_paise: number;
  min_order_paise: number;
  min_distinct_brands: number;
  valid_from: string;
  valid_until: string;
  max_uses_per_user: number;
  is_active: number;
}

export interface WalletBalances {
  refundCreditPaise: number;
  loyaltyCoinPaise: number;
}

export function getCartLineKey(input: {
  menuItemId: string;
  selectedModifierOptionIds?: string[];
  comboUpgradeId?: string | null;
  specialInstructions?: string | null;
}): string {
  const mods = [...(input.selectedModifierOptionIds ?? [])].sort().join(',');
  const combo = input.comboUpgradeId ?? '';
  const note = (input.specialInstructions ?? '').trim();
  return `${input.menuItemId}::${mods}::${combo}::${note}`;
}

export class PricingService {
  constructor(
    private readonly db: DbClient,
    private readonly catalogService: CatalogService,
  ) {}

  public getWalletBalances(userId: string): WalletBalances {
    const refundRow = this.db.queryOne<{ balance_after_bucket_paise: number }>(
      `SELECT balance_after_bucket_paise FROM wallet_ledger
       WHERE user_id = ? AND bucket = 'REFUND_CREDIT'
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [userId],
    );
    const loyaltyRow = this.db.queryOne<{ balance_after_bucket_paise: number }>(
      `SELECT balance_after_bucket_paise FROM wallet_ledger
       WHERE user_id = ? AND bucket = 'LOYALTY_COIN'
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [userId],
    );
    return {
      refundCreditPaise: refundRow?.balance_after_bucket_paise ?? 0,
      loyaltyCoinPaise: loyaltyRow?.balance_after_bucket_paise ?? 0,
    };
  }

  public getLowTicketAddons(params: {
    kitchenId: string;
    inCartBrandIds?: string[];
    inCartItemIds?: string[];
    limit?: number;
  }): LowTicketAddon[] {
    const limit = Math.max(1, Math.min(20, params.limit ?? 8));
    const inBrandSet = new Set(params.inCartBrandIds ?? []);
    const inItemSet = new Set(params.inCartItemIds ?? []);

    const rows = this.db.queryAll<MenuItemRow>(
      `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
       FROM menu_items mi
       JOIN virtual_brands vb ON vb.id = mi.brand_id
       WHERE mi.kitchen_id = ?
         AND mi.is_low_ticket_addon = 1
         AND mi.is_available = 1
         AND mi.base_price_paise <= 9900
         AND vb.is_open = 1
       ORDER BY mi.base_price_paise ASC`,
      [params.kitchenId],
    );

    const filtered = rows.filter((r) => !inItemSet.has(r.id));
    // Prioritize complementary brands not yet in cart
    filtered.sort((a, b) => {
      const aInCart = inBrandSet.has(a.brand_id) ? 1 : 0;
      const bInCart = inBrandSet.has(b.brand_id) ? 1 : 0;
      if (aInCart !== bInCart) {
        return aInCart - bInCart;
      }
      return a.base_price_paise - b.base_price_paise;
    });

    return filtered.slice(0, limit).map((row) => ({
      menuItemId: row.id,
      brandId: row.brand_id,
      brandSlug: row.brand_slug,
      brandName: row.brand_name,
      name: row.name,
      imageUrl: row.image_url,
      fssaiMark: row.fssai_mark,
      pricePaise: row.base_price_paise,
      isAvailable: row.is_available === 1,
    }));
  }

  public computeQuote(request: CartQuoteRequest, userId: string | null): CartQuoteResponse {
    const pod = this.catalogService.getKitchenPod(request.kitchenId);
    const brands = this.catalogService.listBrands(request.kitchenId);
    const brandMap = new Map(brands.map((b) => [b.id, b]));

    const itemIds = Array.from(new Set(request.items.map((i) => i.menuItemId)));
    const menuItemsById = new Map<string, ReturnType<CatalogService['hydrateMenuItems']>[number]>();
    if (itemIds.length > 0) {
      const rows = this.db.queryAll<MenuItemRow>(
        `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
         FROM menu_items mi
         JOIN virtual_brands vb ON vb.id = mi.brand_id
         WHERE mi.kitchen_id = ? AND mi.id IN (${itemIds.map(() => '?').join(',')})`,
        [request.kitchenId, ...itemIds],
      );
      for (const item of this.catalogService.hydrateMenuItems(rows)) {
        menuItemsById.set(item.id, item);
      }
    }

    const brandGroupAccum = new Map<
      string,
      {
        brand: (typeof brands)[number];
        items: CartLineItem[];
        subtotalPaise: number;
      }
    >();

    const unavailableItemIds = new Set<string>();
    const similarSubstitutesByItemId: Record<string, SimilarSubstituteItem[]> = {};
    let foodSubtotalPaise = 0;
    let maxItemPrepMinutes = 0;

    for (const inputLine of request.items) {
      const menuItem = menuItemsById.get(inputLine.menuItemId);
      if (!menuItem) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Unknown menu item ${inputLine.menuItemId} for kitchen ${request.kitchenId}.`,
          422,
        );
      }

      const brand = brandMap.get(menuItem.brandId);
      if (!brand) {
        throw new AppError('BRAND_NOT_FOUND', `Brand ${menuItem.brandId} not found.`, 404);
      }

      const selectedOptionSet = new Set(inputLine.selectedModifierOptionIds ?? []);
      const selectedModifiers: CartLineItem['selectedModifiers'] = [];
      const unavailableReasons: string[] = [];

      if (!brand.isOpen) {
        unavailableReasons.push(`${brand.name} is currently closed.`);
      }
      if (!menuItem.isAvailable) {
        unavailableReasons.push(menuItem.auto86Reason ?? 'Sold Out (Auto-86)');
      }

      let modifierDeltaPaise = 0;
      for (const group of menuItem.modifierGroups) {
        let countInGroup = 0;
        for (const opt of group.options) {
          if (selectedOptionSet.has(opt.id)) {
            countInGroup += 1;
            modifierDeltaPaise += opt.priceDeltaPaise;
            selectedModifiers.push({
              optionId: opt.id,
              name: opt.name,
              priceDeltaPaise: opt.priceDeltaPaise,
              isAvailable: opt.isAvailable,
            });
            if (!opt.isAvailable) {
              unavailableReasons.push(`Add-on "${opt.name}" is unavailable.`);
            }
          }
        }
        if (countInGroup < group.minSelect) {
          unavailableReasons.push(`Select at least ${group.minSelect} option for ${group.title}.`);
        }
        if (countInGroup > group.maxSelect) {
          throw new AppError(
            'VALIDATION_ERROR',
            `Too many options selected for modifier group "${group.title}".`,
            422,
          );
        }
      }

      let comboUpgrade: CartLineItem['comboUpgrade'] = null;
      let comboDeltaPaise = 0;
      if (inputLine.comboUpgradeId) {
        if (!menuItem.comboOffer || menuItem.comboOffer.id !== inputLine.comboUpgradeId) {
          throw new AppError(
            'VALIDATION_ERROR',
            `Invalid combo upgrade ${inputLine.comboUpgradeId} for item ${menuItem.name}.`,
            422,
          );
        }
        comboDeltaPaise = menuItem.comboOffer.bundlePriceDeltaPaise;
        comboUpgrade = {
          id: menuItem.comboOffer.id,
          title: menuItem.comboOffer.title,
          priceDeltaPaise: menuItem.comboOffer.bundlePriceDeltaPaise,
          savingsPaise: menuItem.comboOffer.savingsPaise,
          isAvailable: menuItem.comboOffer.isAvailable,
        };
        if (!menuItem.comboOffer.isAvailable) {
          unavailableReasons.push('Combo meal upgrade is temporarily unavailable.');
        }
      }

      const lineAvailable = unavailableReasons.length === 0;
      if (!lineAvailable) {
        unavailableItemIds.add(menuItem.id);
        if (!similarSubstitutesByItemId[menuItem.id]) {
          similarSubstitutesByItemId[menuItem.id] = this.findSimilarSubstitutes(
            request.kitchenId,
            menuItem.id,
            menuItem.brandId,
            menuItem.fssaiMark,
          );
        }
      }

      const unitPricePaise = menuItem.basePricePaise + modifierDeltaPaise + comboDeltaPaise;
      const lineTotalPaise = unitPricePaise * inputLine.quantity;
      foodSubtotalPaise += lineTotalPaise;
      maxItemPrepMinutes = Math.max(maxItemPrepMinutes, menuItem.prepMinutes);

      const groupEntry = brandGroupAccum.get(brand.id) ?? {
        brand,
        items: [],
        subtotalPaise: 0,
      };
      groupEntry.subtotalPaise += lineTotalPaise;
      groupEntry.items.push({
        lineKey: getCartLineKey(inputLine),
        menuItemId: menuItem.id,
        brandId: brand.id,
        name: menuItem.name,
        imageUrl: menuItem.imageUrl,
        fssaiMark: menuItem.fssaiMark,
        quantity: inputLine.quantity,
        selectedModifiers,
        comboUpgrade,
        unitPricePaise,
        lineTotalPaise,
        isAvailable: lineAvailable,
        unavailableReasons,
        specialInstructions: inputLine.specialInstructions?.trim() || null,
      });
      brandGroupAccum.set(brand.id, groupEntry);
    }

    const brandGroups: CartBrandGroup[] = Array.from(brandGroupAccum.values())
      .sort((a, b) => a.brand.sortOrder - b.brand.sortOrder)
      .map((g) => ({
        brandId: g.brand.id,
        brandSlug: g.brand.slug,
        brandName: g.brand.name,
        brandAccentHex: g.brand.themeTokens.accentDecorativeLightHex,
        prepStation: g.brand.prepStation,
        isOpen: g.brand.isOpen,
        brandSubtotalPaise: g.subtotalPaise,
        items: g.items,
      }));

    const distinctBrandCount = brandGroups.length;
    const { bestCouponApplied, couponEvaluations, couponAutoSwappedNotice } =
      this.evaluateCoupons({
        foodSubtotalPaise,
        distinctBrandCount,
        userId,
        requestedCouponCode: request.couponCode ?? null,
        autoApplyBestCoupon: request.autoApplyBestCoupon ?? true,
      });

    // Resolve address or coordinates for distance & serviceability
    let distanceKm: number | null = null;
    let isServiceable = true;
    let serviceabilityReason: string | null = null;

    if (request.addressId) {
      if (!userId) {
        throw new AppError(
          'UNAUTHORIZED',
          'Authentication is required to quote using a saved address.',
          401,
        );
      }
      const addr = this.db.queryOne<{
        user_id: string;
        lat: number;
        lng: number;
        distance_km: number;
        is_serviceable: number;
      }>(`SELECT user_id, lat, lng, distance_km, is_serviceable FROM addresses WHERE id = ?`, [
        request.addressId,
      ]);
      if (!addr || addr.user_id !== userId) {
        throw new AppError('ADDRESS_NOT_FOUND', 'Selected delivery address not found.', 404);
      }
      distanceKm = addr.distance_km;
      isServiceable = addr.is_serviceable === 1 && addr.distance_km <= pod.service_radius_km;
      if (!isServiceable) {
        serviceabilityReason = `Address is ${addr.distance_km.toFixed(1)} km away (outside ${pod.service_radius_km} km delivery zone).`;
      }
    } else if (
      typeof request.deliveryLat === 'number' &&
      typeof request.deliveryLng === 'number'
    ) {
      distanceKm = haversineDistanceKm(pod.lat, pod.lng, request.deliveryLat, request.deliveryLng);
      isServiceable = distanceKm <= pod.service_radius_km;
      if (!isServiceable) {
        serviceabilityReason = `Pinned location is ${distanceKm.toFixed(1)} km away (outside ${pod.service_radius_km} km delivery zone).`;
      }
    }

    const walletBalances = userId
      ? this.getWalletBalances(userId)
      : { refundCreditPaise: 0, loyaltyCoinPaise: 0 };

    const gstBreakdown = calculateGstBreakdown({
      foodSubtotalPaise,
      couponDiscountPaise: bestCouponApplied?.savingsPaise ?? 0,
      distinctBrandCount,
      distanceKm,
      applyWallet: request.applyWallet ?? false,
      availableRefundCreditPaise: walletBalances.refundCreditPaise,
      availableLoyaltyCoinPaise: walletBalances.loyaltyCoinPaise,
    });

    const amountToFreeDeliveryPaise = Math.max(
      0,
      FREE_DELIVERY_THRESHOLD_PAISE - foodSubtotalPaise,
    );

    const lowTicketAddons = this.getLowTicketAddons({
      kitchenId: request.kitchenId,
      inCartBrandIds: brandGroups.map((g) => g.brandId),
      inCartItemIds: itemIds,
      limit: 8,
    });

    // Dynamic kitchen ETA across involved stations
    let maxStationEta = pod.base_prep_minutes;
    let isHighLoad = false;
    let maxExtraMinutes = 0;
    let highestLoadLevel: StationLoadLevel = 'NORMAL';
    const seenStations = new Set<PrepStation>();

    for (const bg of brandGroups) {
      if (seenStations.has(bg.prepStation)) continue;
      seenStations.add(bg.prepStation);
      const info = this.catalogService.getStationEta(request.kitchenId, bg.prepStation);
      maxExtraMinutes = Math.max(maxExtraMinutes, info.highLoadExtraMinutes);
      maxStationEta = Math.max(maxStationEta, pod.base_prep_minutes + info.highLoadExtraMinutes);
      if (info.isHighLoad) {
        isHighLoad = true;
        highestLoadLevel = 'HIGH_DEMAND';
      } else if (info.stationLoadLevel === 'BUSY' && highestLoadLevel === 'NORMAL') {
        highestLoadLevel = 'BUSY';
      }
    }

    const transitMinutes = estimateTransitMinutes(distanceKm);
    const totalEta = Math.max(15, maxStationEta + Math.ceil(maxItemPrepMinutes / 2) + transitMinutes);

    const quoteHash = sha256Hex(
      canonicalJsonStringify({
        kitchenId: request.kitchenId,
        items: request.items,
        coupon: bestCouponApplied?.code ?? null,
        gstBreakdown,
        unavailableItemIds: Array.from(unavailableItemIds).sort(),
      }),
    );

    return {
      kitchenId: request.kitchenId,
      currency: 'INR',
      brandGroups,
      hasUnavailableItems: unavailableItemIds.size > 0,
      unavailableItemIds: Array.from(unavailableItemIds),
      similarSubstitutesByItemId,
      bestCouponApplied,
      couponAutoSwappedNotice,
      couponEvaluations,
      walletCoinsUsed: {
        refundCreditUsedPaise: gstBreakdown.walletRefundCreditUsedPaise,
        loyaltyCoinUsedPaise: gstBreakdown.walletLoyaltyCoinUsedPaise,
        totalWalletUsedPaise: gstBreakdown.walletAppliedPaise,
        availableRefundCreditPaise: walletBalances.refundCreditPaise,
        availableLoyaltyCoinPaise: walletBalances.loyaltyCoinPaise,
      },
      gstBreakdown,
      singleDeliveryFeePaise: gstBreakdown.deliveryFeePaise,
      freeDeliveryThresholdPaise: FREE_DELIVERY_THRESHOLD_PAISE,
      amountToFreeDeliveryPaise,
      lowTicketAddons,
      etaSnapshot: {
        minMinutes: Math.max(12, totalEta - 4),
        maxMinutes: totalEta + 4,
        stationLoadLevel: highestLoadLevel,
        isHighLoad,
        highLoadMessage: isHighLoad
          ? `High Kitchen Demand (+${maxExtraMinutes} mins)`
          : highestLoadLevel === 'BUSY'
            ? `Busy Hour (+${maxExtraMinutes} mins)`
            : null,
      },
      serviceability: {
        isServiceable,
        distanceKm,
        reason: serviceabilityReason,
      },
      quoteHash,
      quotedAt: new Date().toISOString(),
    };
  }

  private evaluateCoupons(params: {
    foodSubtotalPaise: number;
    distinctBrandCount: number;
    userId: string | null;
    requestedCouponCode: string | null;
    autoApplyBestCoupon: boolean;
  }): {
    bestCouponApplied: CouponEvaluation | null;
    couponEvaluations: CouponEvaluation[];
    couponAutoSwappedNotice: string | null;
  } {
    const nowIso = new Date().toISOString();
    const rows = this.db.queryAll<CouponRow>(
      `SELECT * FROM coupons WHERE is_active = 1 AND valid_from <= ? AND valid_until >= ?`,
      [nowIso, nowIso],
    );

    const evaluations: CouponEvaluation[] = rows.map((c) => {
      let ineligibleReason: string | null = null;
      let shortfallPaise: number | null = null;

      if (params.foodSubtotalPaise < c.min_order_paise) {
        shortfallPaise = c.min_order_paise - params.foodSubtotalPaise;
        ineligibleReason = `Add ₹${Math.ceil(shortfallPaise / 100)} more to unlock`;
      } else if (params.distinctBrandCount < c.min_distinct_brands) {
        ineligibleReason = `Add items from ${c.min_distinct_brands} or more brands to unlock`;
      } else if (params.userId) {
        const usage = this.db.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM orders
           WHERE user_id = ? AND coupon_code = ?
             AND status NOT IN ('PAYMENT_FAILED', 'CANCELLED', 'REFUNDED')`,
          [params.userId, c.code],
        );
        if ((usage?.cnt ?? 0) >= c.max_uses_per_user) {
          ineligibleReason = 'Usage limit reached for your account';
        }
      }

      let savingsPaise = 0;
      if (!ineligibleReason && params.foodSubtotalPaise > 0) {
        const rawDiscount =
          c.discount_type === 'FLAT_PAISE'
            ? c.discount_value
            : Math.round((params.foodSubtotalPaise * c.discount_value) / 100);
        savingsPaise = Math.min(params.foodSubtotalPaise, c.max_discount_paise, rawDiscount);
      }

      return {
        code: c.code,
        title: c.title,
        description: c.description,
        isEligible: ineligibleReason === null && savingsPaise > 0,
        savingsPaise,
        ineligibleReason,
        shortfallPaise,
      };
    });

    const eligible = evaluations
      .filter((e) => e.isEligible)
      .sort((a, b) => b.savingsPaise - a.savingsPaise);

    const bestEligible = eligible[0] ?? null;
    const requestedUpper = params.requestedCouponCode?.trim().toUpperCase() || null;

    if (requestedUpper && !params.autoApplyBestCoupon) {
      const matched = evaluations.find((e) => e.code === requestedUpper);
      if (matched && matched.isEligible) {
        return {
          bestCouponApplied: matched,
          couponEvaluations: evaluations,
          couponAutoSwappedNotice: null,
        };
      }
      if (bestEligible) {
        return {
          bestCouponApplied: bestEligible,
          couponEvaluations: evaluations,
          couponAutoSwappedNotice: `${requestedUpper} is not eligible; auto-applied ${bestEligible.code} instead.`,
        };
      }
      return {
        bestCouponApplied: null,
        couponEvaluations: evaluations,
        couponAutoSwappedNotice: `${requestedUpper} was removed because cart requirements are not met.`,
      };
    }

    return {
      bestCouponApplied: bestEligible,
      couponEvaluations: evaluations,
      couponAutoSwappedNotice: null,
    };
  }

  private findSimilarSubstitutes(
    kitchenId: string,
    excludeItemId: string,
    brandId: string,
    fssaiMark: string,
  ): SimilarSubstituteItem[] {
    const rows = this.db.queryAll<MenuItemRow>(
      `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
       FROM menu_items mi
       JOIN virtual_brands vb ON vb.id = mi.brand_id
       WHERE mi.kitchen_id = ?
         AND mi.id != ?
         AND mi.is_available = 1
         AND vb.is_open = 1
         AND mi.is_low_ticket_addon = 0
       ORDER BY (CASE WHEN mi.brand_id = ? THEN 0 ELSE 1 END),
                (CASE WHEN mi.fssai_mark = ? THEN 0 ELSE 1 END),
                mi.is_bestseller DESC
       LIMIT 3`,
      [kitchenId, excludeItemId, brandId, fssaiMark],
    );

    return rows.map((r) => ({
      menuItemId: r.id,
      brandId: r.brand_id,
      brandSlug: r.brand_slug,
      brandName: r.brand_name,
      name: r.name,
      imageUrl: r.image_url,
      fssaiMark: r.fssai_mark,
      basePricePaise: r.base_price_paise,
    }));
  }
}
