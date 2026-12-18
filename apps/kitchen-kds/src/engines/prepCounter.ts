import type { FssaiMark, KdsStationTicketDTO, PrepStation } from '@kitchenroof/shared-contracts';

export interface AllDayPrepItem {
  key: string;
  itemName: string;
  prepStation: PrepStation;
  fssaiMark: FssaiMark;
  totalQuantity: number;
  orderCount: number;
}

/**
 * Aggregates every un-packed item currently in flight across kitchen stations
 * for the live All-Day Prep Counter sidebar.
 */
export function computeAllDayPrepCounts(
  tickets: KdsStationTicketDTO[],
  stationFilter: PrepStation | 'ALL' = 'ALL',
): AllDayPrepItem[] {
  const map = new Map<string, AllDayPrepItem & { orderIds: Set<string> }>();

  for (const ticket of tickets) {
    if (
      ticket.status !== 'ORDER_ACCEPTED' &&
      ticket.status !== 'COOKING_AT_STATION'
    ) {
      continue;
    }

    for (const seg of ticket.brandSegments) {
      if (stationFilter !== 'ALL' && seg.prepStation !== stationFilter) {
        continue;
      }
      if (seg.kdsTicketState === 'PACKED' || seg.kdsTicketState === 'STATION_READY') {
        continue;
      }

      for (const item of seg.items) {
        const key = `${seg.prepStation}::${item.menuItemId}`;
        const existing = map.get(key) ?? {
          key,
          itemName: item.name,
          prepStation: seg.prepStation,
          fssaiMark: item.fssaiMark,
          totalQuantity: 0,
          orderCount: 0,
          orderIds: new Set<string>(),
        };
        existing.totalQuantity += item.quantity;
        existing.orderIds.add(ticket.orderId);
        existing.orderCount = existing.orderIds.size;
        map.set(key, existing);
      }
    }
  }

  return [...map.values()]
    .map(({ orderIds: _omit, ...rest }) => rest)
    .sort((a, b) => b.totalQuantity - a.totalQuantity || a.itemName.localeCompare(b.itemName));
}
