import type { KdsStationTicketDTO, PrepStation } from '@kitchenroof/shared-contracts';

export interface SmartBatchGroup {
  batchKey: string;
  itemName: string;
  modifierLabel: string | null;
  prepStation: PrepStation;
  totalQuantity: number;
  orderRefs: Array<{
    orderId: string;
    orderNumber: string;
    brandName: string;
    quantity: number;
  }>;
}

/**
 * Computes Cross-Brand Smart Batching groups across active QUEUED / IN_PREP orders.
 * Never merges items with custom allergy/kitchen special instructions into a shared batch.
 */
export function computeCrossBrandBatches(
  tickets: KdsStationTicketDTO[],
  stationFilter: PrepStation | 'ALL' = 'ALL',
): SmartBatchGroup[] {
  const buckets = new Map<string, SmartBatchGroup>();

  for (const ticket of tickets) {
    if (ticket.status !== 'ORDER_ACCEPTED' && ticket.status !== 'COOKING_AT_STATION') {
      continue;
    }

    for (const seg of ticket.brandSegments) {
      if (stationFilter !== 'ALL' && seg.prepStation !== stationFilter) {
        continue;
      }
      if (seg.kdsTicketState !== 'QUEUED' && seg.kdsTicketState !== 'IN_PREP') {
        continue;
      }

      for (const item of seg.items) {
        // Items with customer allergy/special instructions stay isolated on their own ticket
        if (item.specialInstructions && item.specialInstructions.trim().length > 0) {
          continue;
        }

        const modIds = [...item.selectedModifiers]
          .map((m) => m.name.trim().toLowerCase())
          .sort()
          .join('+');
        const normalizedName = item.name.trim().toLowerCase();
        const key = `${seg.prepStation}::${normalizedName}::${modIds}`;

        const modLabel =
          item.selectedModifiers.length > 0
            ? item.selectedModifiers.map((m) => m.name).join(', ')
            : null;

        const existing = buckets.get(key) ?? {
          batchKey: key,
          itemName: item.name,
          modifierLabel: modLabel,
          prepStation: seg.prepStation,
          totalQuantity: 0,
          orderRefs: [],
        };

        existing.totalQuantity += item.quantity;
        existing.orderRefs.push({
          orderId: ticket.orderId,
          orderNumber: ticket.orderNumber,
          brandName: seg.brandName,
          quantity: item.quantity,
        });
        buckets.set(key, existing);
      }
    }
  }

  // Only surface actionable batches (>= 2 distinct orders OR >= 3 combined units)
  return [...buckets.values()]
    .filter((b) => new Set(b.orderRefs.map((o) => o.orderId)).size >= 2 || b.totalQuantity >= 3)
    .sort((a, b) => b.totalQuantity - a.totalQuantity);
}
