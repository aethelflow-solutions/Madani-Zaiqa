import type {
  KdsMilestoneMutation,
  KdsStationTicketDTO,
  OrderStatus,
  PackagingChecklistItem,
  PrepStation,
} from '@kitchenroof/shared-contracts';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { createMutationId } from '../config/env';
import { kdsLocalRepo } from '../db/repository';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';

let drainingPromise: Promise<Map<string, { code: string; message: string }>> | null = null;

function applyOptimisticMilestone(
  ticket: KdsStationTicketDTO,
  targetStatus: KdsMilestoneMutation['targetStatus'],
  prepStation?: PrepStation,
  segmentAction?: 'START' | 'READY',
  packagingChecklist?: PackagingChecklistItem[],
): KdsStationTicketDTO {
  const nextSegState =
    targetStatus === 'COOKING_AT_STATION'
      ? segmentAction === 'READY'
        ? 'STATION_READY'
        : 'IN_PREP'
      : 'PACKED';

  const nextSegments = ticket.brandSegments.map((seg) => {
    if (prepStation && seg.prepStation !== prepStation) {
      return seg;
    }
    return {
      ...seg,
      kdsTicketState: nextSegState as KdsStationTicketDTO['kdsTicketState'],
      readyAt: nextSegState === 'STATION_READY' || nextSegState === 'PACKED'
        ? seg.readyAt ?? new Date().toISOString()
        : seg.readyAt,
    };
  });

  let nextTicketKdsState: KdsStationTicketDTO['kdsTicketState'] =
    targetStatus === 'COOKING_AT_STATION' ? 'IN_PREP' : 'PACKED';
  if (
    targetStatus === 'COOKING_AT_STATION' &&
    segmentAction === 'READY' &&
    nextSegments.every((s) => s.kdsTicketState === 'STATION_READY' || s.kdsTicketState === 'PACKED')
  ) {
    nextTicketKdsState = 'STATION_READY';
  }

  return {
    ...ticket,
    status: targetStatus,
    kdsTicketState: nextTicketKdsState,
    ...(packagingChecklist ? { packagingChecklist } : {}),
    brandSegments: nextSegments,
  };
}

export async function optimisticBumpTicket(params: {
  ticket: KdsStationTicketDTO;
  targetStatus: KdsMilestoneMutation['targetStatus'];
  prepStation?: PrepStation;
  segmentAction?: 'START' | 'READY';
  deliveryOtp?: string;
  contactlessDropOverride?: boolean;
  overrideReason?: 'CONTACTLESS_DROP' | 'AGGREGATOR_NO_OTP';
  note?: string;
  packagingChecklist?: PackagingChecklistItem[];
}): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
  const mutationId = createMutationId();
  const body: KdsMilestoneMutation = {
    targetStatus: params.targetStatus,
    ...(params.prepStation ? { prepStation: params.prepStation } : {}),
    ...(params.segmentAction ? { segmentAction: params.segmentAction } : {}),
    ...(params.deliveryOtp ? { deliveryOtp: params.deliveryOtp } : {}),
    ...(params.contactlessDropOverride ? { contactlessDropOverride: true } : {}),
    ...(params.overrideReason ? { overrideReason: params.overrideReason } : {}),
    ...(params.note ? { note: params.note } : {}),
    ...(params.packagingChecklist ? { packagingChecklist: params.packagingChecklist } : {}),
    mutationId,
  };

  const optimistic = applyOptimisticMilestone(
    params.ticket,
    params.targetStatus,
    params.prepStation,
    params.segmentAction,
    params.packagingChecklist,
  );

  kdsLocalRepo.markTicketLocalState(optimistic, true);
  useKdsStore.getState().upsertTicket(optimistic);

  if (params.targetStatus === 'PACKED_AND_SEALED') {
    useKdsStore.getState().showUndoBanner({
      orderId: params.ticket.orderId,
      orderNumber: params.ticket.orderNumber,
      targetStatusLabel: 'PACKED & SEALED',
      expiresAtMs: Date.now() + 5_000,
    });
  }

  kdsLocalRepo.enqueueMutation({
    mutationId,
    orderId: params.ticket.orderId,
    actionType: `MILESTONE:${params.targetStatus}`,
    endpoint: `/v1/kds/orders/${encodeURIComponent(params.ticket.orderId)}/milestone`,
    method: 'POST',
    bodyJson: JSON.stringify(body),
    staffActionToken: null,
    status: 'PENDING',
    retryCount: 0,
    lastError: null,
    createdAt: new Date().toISOString(),
  });
  useKdsStore.getState().refreshLocalQueues();

  const conflicts = await drainPendingMutations();
  const conflict = conflicts.get(mutationId);
  if (conflict) {
    return {
      ok: false,
      errorCode: conflict.code,
      errorMessage: conflict.message,
    };
  }
  return { ok: true };
}

export async function optimisticRecallOrder(
  orderId: string,
  reason: string,
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string }> {
  const store = useKdsStore.getState();
  const existing = store.tickets.find((t) => t.orderId === orderId);
  const nowIso = new Date().toISOString();
  if (existing) {
    const reverted: KdsStationTicketDTO = {
      ...existing,
      status: 'COOKING_AT_STATION' as OrderStatus,
      kdsTicketState: 'IN_PREP',
      rackSlot: null,
      ...(existing.status === 'PACKED_AND_SEALED' ? { sealCode: null, sealPhotoUrl: null } : {}),
      recalledAt: nowIso,
      recallReason: reason,
    };
    kdsLocalRepo.markTicketLocalState(reverted, true);
    store.upsertTicket(reverted);
    store.appendRecallHistory({
      orderId,
      orderNumber: existing.orderNumber,
      reason,
      recalledAt: nowIso,
    });
  }
  store.clearUndoBanner();

  const mutationId = createMutationId();
  kdsLocalRepo.enqueueMutation({
    mutationId,
    orderId,
    actionType: 'RECALL',
    endpoint: `/v1/kds/orders/${encodeURIComponent(orderId)}/recall`,
    method: 'POST',
    bodyJson: JSON.stringify({ reason, mutationId }),
    staffActionToken: null,
    status: 'PENDING',
    retryCount: 0,
    lastError: null,
    createdAt: nowIso,
  });
  store.refreshLocalQueues();

  const conflicts = await drainPendingMutations();
  const conflict = conflicts.get(mutationId);
  if (conflict) {
    return { ok: false, errorCode: conflict.code, errorMessage: conflict.message };
  }
  return { ok: true };
}

export async function drainPendingMutations(): Promise<Map<string, { code: string; message: string }>> {
  if (drainingPromise) {
    return drainingPromise;
  }

  drainingPromise = (async () => {
    const store = useKdsStore.getState();
    const conflictMap = new Map<string, { code: string; message: string }>();
    if (!useKdsAuthStore.getState().accessToken) {
      return conflictMap;
    }

    const queue = kdsLocalRepo.listPendingMutations();
    let hadConflict = false;

    for (const mut of queue) {
      try {
        const payload = JSON.parse(mut.bodyJson) as unknown;
        const activeStaff = useKdsAuthStore.getState().staffSession;
        const liveStaffToken =
          activeStaff && activeStaff.expiresAtMs > Date.now() && activeStaff.staffActionToken
            ? activeStaff.staffActionToken
            : null;
        await kdsApiClient.request(mut.endpoint, {
          method: mut.method,
          body: payload,
          idempotencyKey: mut.mutationId,
          staffTokenOverride: liveStaffToken,
        });
        kdsLocalRepo.removeMutation(mut.mutationId);
        if (mut.orderId) {
          kdsLocalRepo.clearPendingTicketFlags(mut.orderId);
          if (mut.actionType === 'MILESTONE:DELIVERED' || mut.actionType === 'MILESTONE:CANCELLED') {
            kdsLocalRepo.removeDeliveredOrCancelledTickets(mut.orderId);
            store.removeTicket(mut.orderId);
          }
        }
        store.setConnectionState({ wsConnected: store.wsConnected, isOffline: false });
      } catch (err) {
        if (err instanceof KdsApiError) {
          if (err.statusCode === 409 || err.statusCode === 404 || err.statusCode === 422 || err.statusCode === 403) {
            kdsLocalRepo.markMutationFailed(mut.mutationId, err.message, true);
            if (mut.orderId) {
              kdsLocalRepo.clearPendingTicketFlags(mut.orderId);
            }
            conflictMap.set(mut.mutationId, { code: err.code, message: err.message });
            hadConflict = true;
            continue;
          }
        }
        kdsLocalRepo.markMutationFailed(
          mut.mutationId,
          err instanceof Error ? err.message : 'Network unavailable',
          false,
        );
        store.setConnectionState({ wsConnected: false, isOffline: true });
        break;
      }
    }

    store.refreshLocalQueues();
    if (hadConflict) {
      await syncKdsFullOrDelta(store.kitchenId);
    }
    return conflictMap;
  })().finally(() => {
    drainingPromise = null;
  });

  return drainingPromise;
}

export async function syncKdsFullOrDelta(kitchenId: string): Promise<void> {
  const store = useKdsStore.getState();
  if (!useKdsAuthStore.getState().accessToken) {
    return;
  }
  try {
    const delta = await kdsApiClient.fetchSyncDelta(kitchenId, store.lastSequence);
    kdsLocalRepo.upsertTickets(delta.tickets, true);
    kdsLocalRepo.pruneTicketsNotIn(
      kitchenId,
      delta.tickets.map((t) => t.orderId),
    );
    store.setTickets(kdsLocalRepo.getTickets(kitchenId));
    store.setBomIngredients(delta.bomIngredients);
    store.setRackSlots(delta.rackSlots);
    store.setPauseState(delta.pauseState);
    for (const evt of delta.events) {
      if (evt.eventType === 'INVENTORY_86_UPDATED') {
        store.applyAuto86ToMenuItems(
          evt.payload.affectedMenuItemIds,
          evt.payload.isAvailable,
          evt.payload.reason,
        );
      }
    }
    store.setLastSequence(delta.currentSequence);
    store.setConnectionState({ wsConnected: store.wsConnected, isOffline: false });
  } catch {
    store.setConnectionState({ wsConnected: false, isOffline: true });
  }
}
