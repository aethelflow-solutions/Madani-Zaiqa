import type {
  KdsStationTicketDTO,
  PackagingChecklistItem,
  PrepStation,
} from '@kitchenroof/shared-contracts';

export interface StationProgressPill {
  brandId: string;
  brandName: string;
  brandAccentHex: string;
  prepStation: PrepStation;
  state: 'HELD_SCHEDULED' | 'QUEUED' | 'IN_PREP' | 'STATION_READY' | 'PACKED';
  done: boolean;
}

export function buildStationProgress(ticket: KdsStationTicketDTO): StationProgressPill[] {
  return ticket.brandSegments.map((seg) => ({
    brandId: seg.brandId,
    brandName: seg.brandName,
    brandAccentHex: seg.brandAccentHex,
    prepStation: seg.prepStation,
    state: seg.kdsTicketState,
    done: seg.kdsTicketState === 'STATION_READY' || seg.kdsTicketState === 'PACKED',
  }));
}

export function resolvePackagingChecklist(ticket: KdsStationTicketDTO): PackagingChecklistItem[] {
  if (ticket.packagingChecklist && ticket.packagingChecklist.length > 0) {
    return ticket.packagingChecklist;
  }

  const generated: PackagingChecklistItem[] = [];
  for (const seg of ticket.brandSegments) {
    seg.items.forEach((item, idx) => {
      generated.push({
        id: `pkg_${ticket.orderId}_${seg.brandId}_${idx}`,
        orderBrandGroupId: seg.id,
        brandId: seg.brandId,
        brandName: seg.brandName,
        menuItemId: item.menuItemId,
        itemName: item.name,
        quantity: item.quantity,
        fssaiMark: item.fssaiMark,
        modifiersSummary:
          item.selectedModifiers.map((m) => m.name).join(', ') || null,
        isChecked: false,
        checkedAt: null,
        checkedByStaffId: null,
      });
    });
  }
  return generated;
}

export function toggleChecklistItem(
  list: PackagingChecklistItem[],
  itemId: string,
  staffId: string | null,
): PackagingChecklistItem[] {
  const nowIso = new Date().toISOString();
  return list.map((item) => {
    if (item.id !== itemId) {
      return item;
    }
    const nextChecked = !item.isChecked;
    return {
      ...item,
      isChecked: nextChecked,
      checkedAt: nextChecked ? nowIso : null,
      checkedByStaffId: nextChecked ? staffId : null,
    };
  });
}

export function areAllChecklistItemsVerified(list: PackagingChecklistItem[]): boolean {
  return list.length === 0 || list.every((item) => Boolean(item.isChecked));
}
