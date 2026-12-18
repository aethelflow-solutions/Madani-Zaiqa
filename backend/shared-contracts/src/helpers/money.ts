import type { GstBreakdown, MoneyPaise } from '../common.js';

export const FREE_DELIVERY_THRESHOLD_PAISE: MoneyPaise = 39_900;
export const PACKAGING_FEE_PER_BRAND_PAISE: MoneyPaise = 1_500;
export const PACKAGING_FEE_MAX_PAISE: MoneyPaise = 3_500;
export const LOYALTY_COIN_MAX_FOOD_SHARE = 0.25;
export const LOYALTY_COIN_MAX_PAISE: MoneyPaise = 20_000;

/** Formats integer paise in Indian numbering system (`₹1,249` or `₹1,249.50`). */
export function formatInrPaise(
  paise: number,
  options?: { forceDecimals?: boolean; includeSign?: boolean },
): string {
  const isNegative = paise < 0;
  const absPaise = Math.abs(Math.round(paise));
  const hasRemainder = absPaise % 100 !== 0;
  const rupees = absPaise / 100;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: options?.forceDecimals || hasRemainder ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);

  const sign = isNegative ? '-' : options?.includeSign && absPaise > 0 ? '+' : '';
  return `${sign}₹${formatted}`;
}

export interface CalculateGstInput {
  foodSubtotalPaise: MoneyPaise;
  couponDiscountPaise: MoneyPaise;
  distinctBrandCount: number;
  distanceKm: number | null;
  isSelfPickup?: boolean;
  applyWallet: boolean;
  availableRefundCreditPaise: MoneyPaise;
  availableLoyaltyCoinPaise: MoneyPaise;
}

/** Deterministic integer-paise GST, packaging, delivery, and two-bucket wallet breakdown. */
export function calculateGstBreakdown(input: CalculateGstInput): GstBreakdown {
  const foodSubtotalPaise = Math.max(0, Math.round(input.foodSubtotalPaise));
  if (foodSubtotalPaise === 0 || input.distinctBrandCount <= 0) {
    return {
      foodSubtotalPaise: 0,
      couponDiscountPaise: 0,
      taxableFoodPaise: 0,
      cgstFoodPaise: 0,
      sgstFoodPaise: 0,
      foodGstPaise: 0,
      packagingFeePaise: 0,
      cgstPackagingPaise: 0,
      sgstPackagingPaise: 0,
      packagingGstPaise: 0,
      deliveryFeePaise: 0,
      cgstDeliveryPaise: 0,
      sgstDeliveryPaise: 0,
      deliveryGstPaise: 0,
      totalTaxPaise: 0,
      grandTotalBeforeWalletPaise: 0,
      walletRefundCreditUsedPaise: 0,
      walletLoyaltyCoinUsedPaise: 0,
      walletAppliedPaise: 0,
      grandTotalPaise: 0,
    };
  }

  const couponDiscountPaise = Math.min(
    foodSubtotalPaise,
    Math.max(0, Math.round(input.couponDiscountPaise)),
  );
  const taxableFoodPaise = foodSubtotalPaise - couponDiscountPaise;

  const foodGstPaise = Math.round(taxableFoodPaise * 0.05);
  const cgstFoodPaise = Math.floor(foodGstPaise / 2);
  const sgstFoodPaise = foodGstPaise - cgstFoodPaise;

  const packagingFeePaise = Math.min(
    PACKAGING_FEE_MAX_PAISE,
    Math.max(0, input.distinctBrandCount) * PACKAGING_FEE_PER_BRAND_PAISE,
  );
  const packagingGstPaise = Math.round(packagingFeePaise * 0.18);
  const cgstPackagingPaise = Math.floor(packagingGstPaise / 2);
  const sgstPackagingPaise = packagingGstPaise - cgstPackagingPaise;

  const deliveryFeePaise = input.isSelfPickup
    ? 0
    : foodSubtotalPaise >= FREE_DELIVERY_THRESHOLD_PAISE
      ? 0
      : input.distanceKm !== null && input.distanceKm <= 3.0
        ? 2_900
        : 4_500;
  const deliveryGstPaise = Math.round(deliveryFeePaise * 0.18);
  const cgstDeliveryPaise = Math.floor(deliveryGstPaise / 2);
  const sgstDeliveryPaise = deliveryGstPaise - cgstDeliveryPaise;

  const totalTaxPaise = foodGstPaise + packagingGstPaise + deliveryGstPaise;
  const grandTotalBeforeWalletPaise =
    taxableFoodPaise + packagingFeePaise + deliveryFeePaise + totalTaxPaise;

  let walletRefundCreditUsedPaise = 0;
  let walletLoyaltyCoinUsedPaise = 0;

  if (input.applyWallet) {
    walletRefundCreditUsedPaise = Math.min(
      Math.max(0, Math.round(input.availableRefundCreditPaise)),
      grandTotalBeforeWalletPaise,
    );
    const loyaltyCapPaise = Math.min(
      LOYALTY_COIN_MAX_PAISE,
      Math.floor(taxableFoodPaise * LOYALTY_COIN_MAX_FOOD_SHARE),
    );
    const remainingPayable = grandTotalBeforeWalletPaise - walletRefundCreditUsedPaise;
    walletLoyaltyCoinUsedPaise = Math.min(
      Math.max(0, Math.round(input.availableLoyaltyCoinPaise)),
      loyaltyCapPaise,
      remainingPayable,
    );
  }

  const walletAppliedPaise = walletRefundCreditUsedPaise + walletLoyaltyCoinUsedPaise;
  const grandTotalPaise = Math.max(0, grandTotalBeforeWalletPaise - walletAppliedPaise);

  return {
    foodSubtotalPaise,
    couponDiscountPaise,
    taxableFoodPaise,
    cgstFoodPaise,
    sgstFoodPaise,
    foodGstPaise,
    packagingFeePaise,
    cgstPackagingPaise,
    sgstPackagingPaise,
    packagingGstPaise,
    deliveryFeePaise,
    cgstDeliveryPaise,
    sgstDeliveryPaise,
    deliveryGstPaise,
    totalTaxPaise,
    grandTotalBeforeWalletPaise,
    walletRefundCreditUsedPaise,
    walletLoyaltyCoinUsedPaise,
    walletAppliedPaise,
    grandTotalPaise,
  };
}
