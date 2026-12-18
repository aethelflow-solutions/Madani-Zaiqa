import { RealtimeEventEnvelopeSchema } from '@kitchenroof/shared-contracts';
import React, { useEffect, useRef } from 'react';
import { KDS_ENV } from '../config/env';
import { kdsApiClient } from '../api/kdsClient';
import { autoPrintKotOnTicketArrival } from '../db/printSpooler';
import { kdsLocalRepo } from '../db/repository';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { drainPendingMutations, syncKdsFullOrDelta } from './syncEngine';

export function RealtimeSyncProvider({ children }: { children: React.ReactNode }) {
  const accessToken = useKdsAuthStore((s) => s.accessToken);
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const activeStation = useKdsStore((s) => s.activeStation);
  const undoBanner = useKdsStore((s) => s.undoBanner);
  const wsRef = useRef<WebSocket | null>(null);
  const wsAuthedRef = useRef(false);
  const reconnectAttempt = useRef(0);

  // Hydrate Keystore-encrypted auth + offline SQLite snapshots + hardware screen wake lock
  useEffect(() => {
    void useKdsAuthStore.getState().hydrate();
    useKdsStore.getState().hydrateFromLocal();
    void kitchenHardwareService.keepScreenOn(true);

    // Lightweight 15s clock refresh avoids 1Hz root store re-renders; TicketCard runs Reanimated UI-thread timers
    const timer = setInterval(() => {
      useKdsStore.getState().tickClock();
    }, 15_000);

    return () => {
      clearInterval(timer);
      void kitchenHardwareService.keepScreenOn(false);
    };
  }, []);

  // Deterministic auto-dismiss for 5s recall undo banner
  useEffect(() => {
    if (!undoBanner) {
      return;
    }
    const remainingMs = Math.max(0, undoBanner.expiresAtMs - Date.now());
    const t = setTimeout(() => {
      useKdsStore.getState().clearUndoBanner();
    }, remainingMs);
    return () => clearTimeout(t);
  }, [undoBanner]);

  // Dynamic WebSocket subscription does not filter kdsStation on multi-brand tablets so
  // KDS_NEW_TICKET and GEOFENCE_HOT_FIRE events from any station always arrive live (DEF-KDS-001)
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !wsAuthedRef.current) {
      return;
    }
    ws.send(
      JSON.stringify({
        type: 'SUBSCRIBE',
        kitchenId,
        lastSequence: useKdsStore.getState().lastSequence,
      }),
    );
  }, [activeStation, kitchenId]);

  // Initial sync & WebSocket subscription loop when terminal is authenticated
  useEffect(() => {
    if (!accessToken) {
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const sendSubscribeFrame = (ws: WebSocket) => {
      ws.send(
        JSON.stringify({
          type: 'SUBSCRIBE',
          kitchenId,
          lastSequence: useKdsStore.getState().lastSequence,
        }),
      );
    };

    const hydrateAll = async () => {
      await drainPendingMutations();
      await syncKdsFullOrDelta(kitchenId);
      const [catalog, printersRes] = await Promise.all([
        kdsApiClient.fetchCatalogHome(kitchenId).catch(() => null),
        kdsApiClient.fetchPrintersAndJobs(kitchenId).catch(() => null),
      ]);
      if (cancelled) return;
      if (catalog) {
        useKdsStore.getState().setMenuItems(catalog.featuredItems);
      }
      if (printersRes) {
        useKdsStore.getState().setPrintersAndJobs(printersRes.printers, printersRes.recentJobs);
      }
    };

    const triggerKotAutoPrint = (ticket: Parameters<typeof autoPrintKotOnTicketArrival>[0]['ticket']) => {
      const { printers, preferSimulatorPrinter } = useKdsStore.getState();
      const simOnly = preferSimulatorPrinter
        ? printers.filter((p) => p.isEnabled && p.transport === 'SIMULATOR')
        : [];
      void autoPrintKotOnTicketArrival({
        repo: kdsLocalRepo,
        ticket,
        printers: simOnly.length > 0 ? simOnly : printers,
        onSyncRemoteJob: async (job) => {
          await kdsApiClient.syncPrintJob(job);
          useKdsStore.getState().refreshLocalQueues();
        },
      }).then(() => {
        useKdsStore.getState().refreshLocalQueues();
      }).catch(() => undefined);
    };

    const connectWs = () => {
      if (cancelled) return;
      const ws = new WebSocket(`${KDS_ENV.wsBaseUrl}/v1/realtime/ws`);
      wsRef.current = ws;
      wsAuthedRef.current = false;

      ws.onopen = () => {
        reconnectAttempt.current = 0;
        useKdsStore.getState().setConnectionState({ wsConnected: true, isOffline: false });
        // Send AUTH first and wait strictly for AUTH_OK before subscribing (DEF-KDS-001)
        ws.send(JSON.stringify({ type: 'AUTH', token: accessToken }));
      };

      ws.onmessage = (msg) => {
        try {
          const parsedJson = JSON.parse(String(msg.data)) as { type?: string };
          if (parsedJson.type === 'AUTH_OK') {
            wsAuthedRef.current = true;
            sendSubscribeFrame(ws);
            void drainPendingMutations();
            void syncKdsFullOrDelta(kitchenId);
            return;
          }
          if (parsedJson.type === 'SUBSCRIBED' || parsedJson.type === 'PONG') {
            return;
          }

          const evtParsed = RealtimeEventEnvelopeSchema.safeParse(parsedJson);
          if (!evtParsed.success) {
            return;
          }
          const evt = evtParsed.data;
          const store = useKdsStore.getState();
          store.setLastSequence(evt.sequence);

          if (evt.eventType === 'KDS_NEW_TICKET') {
            store.upsertTicket(evt.payload.ticket);
            triggerKotAutoPrint(evt.payload.ticket);
            void kitchenHardwareService.triggerAlert({
              title: `NEW ${evt.payload.ticket.channel ?? 'D2C'} ORDER #${evt.payload.ticket.orderNumber}`,
              message: `${evt.payload.ticket.brandSegments.map((b) => b.brandName).join(' + ')}`,
              alertType: 'NEW_ORDER',
              playChime: true,
              repeatChime: false,
            });
          } else if (evt.eventType === 'KDS_SCHEDULED_FIRED') {
            for (const t of evt.payload.tickets) {
              store.upsertTicket(t);
              triggerKotAutoPrint(t);
            }
            void kitchenHardwareService.triggerAlert({
              title: `SCHEDULED FIRE (${evt.payload.firedOrderIds.length} Orders)`,
              message: 'Scheduled orders entered station prep window.',
              alertType: 'NEW_ORDER',
              playChime: true,
              repeatChime: false,
            });
          } else if (evt.eventType === 'KDS_TICKET_UPDATED' || evt.eventType === 'KDS_TICKET_RECALLED') {
            store.upsertTicket(evt.payload.ticket);
            if (evt.eventType === 'KDS_TICKET_UPDATED' && evt.payload.ticket.isGeofenceHotFired) {
              void kitchenHardwareService.triggerAlert({
                title: `HOT FIRE: #${evt.payload.ticket.orderNumber}`,
                message: 'Rider within 2-3 mins — fire fresh crispy items!',
                alertType: 'HOT_FIRE',
                playChime: true,
                repeatChime: false,
              });
            }
          } else if (evt.eventType === 'ORDER_STATUS_UPDATED') {
            if (evt.payload.newStatus === 'DELIVERED' || evt.payload.newStatus === 'CANCELLED') {
              store.removeTicket(evt.payload.orderId);
            } else {
              void syncKdsFullOrDelta(kitchenId);
            }
          } else if (evt.eventType === 'INVENTORY_86_UPDATED') {
            store.applyAuto86ToMenuItems(
              evt.payload.affectedMenuItemIds,
              evt.payload.isAvailable,
              evt.payload.reason,
            );
          } else if (evt.eventType === 'BOM_STOCK_UPDATED') {
            store.upsertBomIngredient({
              ingredientId: evt.payload.ingredientId,
              newStockMilli: evt.payload.newStockMilli,
              auto86Triggered: evt.payload.auto86Triggered,
              updatedAt: evt.payload.updatedAt,
            });
          } else if (evt.eventType === 'KITCHEN_PAUSE_UPDATED') {
            store.setPauseState(evt.payload);
          } else if (evt.eventType === 'PRINT_JOB_STATUS') {
            void kdsApiClient.fetchPrintersAndJobs(kitchenId).then((res) => {
              store.setPrintersAndJobs(res.printers, res.recentJobs);
            }).catch(() => undefined);
          }
        } catch {
          // Ignore malformed control frames
        }
      };

      ws.onerror = () => {
        useKdsStore.getState().setConnectionState({ wsConnected: false, isOffline: true });
      };

      ws.onclose = () => {
        wsAuthedRef.current = false;
        if (cancelled) return;
        useKdsStore.getState().setConnectionState({ wsConnected: false, isOffline: true });
        const delayMs = Math.min(12_000, 1000 * 2 ** reconnectAttempt.current);
        reconnectAttempt.current += 1;
        reconnectTimer = setTimeout(connectWs, delayMs);
      };
    };

    void hydrateAll();
    connectWs();

    const retryPoll = setInterval(() => {
      void drainPendingMutations();
    }, 10_000);

    return () => {
      cancelled = true;
      wsAuthedRef.current = false;
      clearInterval(retryPoll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [accessToken, kitchenId]);

  return <>{children}</>;
}
