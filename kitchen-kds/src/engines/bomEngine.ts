import type { BomIngredient, BomUnit } from '@kitchenroof/shared-contracts';

export type BomStockHealth = 'OUT_86' | 'LOW' | 'HEALTHY';

export function formatMilliUnits(milliUnits: number, unit: BomUnit): string {
  if (unit === 'G') {
    if (milliUnits >= 1_000_000) {
      const kgTenths = Math.round(milliUnits / 100_000);
      return `${(kgTenths / 10).toFixed(1)} kg`;
    }
    return `${Math.round(milliUnits / 1000)} g`;
  }
  if (unit === 'ML') {
    if (milliUnits >= 1_000_000) {
      const lTenths = Math.round(milliUnits / 100_000);
      return `${(lTenths / 10).toFixed(1)} L`;
    }
    return `${Math.round(milliUnits / 1000)} ml`;
  }
  return `${Math.round(milliUnits / 1000)} pcs`;
}

export function getBomStockHealth(ing: BomIngredient): BomStockHealth {
  if (ing.isAuto86Triggered || ing.currentStockMilli <= ing.auto86ThresholdMilli) {
    return 'OUT_86';
  }
  if (ing.currentStockMilli <= ing.reorderLevelMilli) {
    return 'LOW';
  }
  return 'HEALTHY';
}

export function toMilliUnitsFromDisplay(displayQty: number, unit: BomUnit, isKgOrLiter = false): number {
  if (!Number.isFinite(displayQty) || displayQty <= 0) {
    return 0;
  }
  const factor = (unit === 'G' || unit === 'ML') && isKgOrLiter ? 1_000_000 : 1_000;
  return Math.round(displayQty * factor);
}
