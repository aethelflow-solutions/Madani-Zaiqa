import {
  type Menu,
  type MenuItem,
  type Order,
  type RealtimeEventEnvelope,
  RealtimeEventEnvelopeSchema,
} from '@kitchenroof/shared-contracts';
import { useQueryClient } from '@tanstack/react-query';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { API_CONFIG } from '../api/config';
import type { HomeCatalogResponse } from '../api/endpoints';
import { queryKeys } from '../api/hooks';
import { useAuthStore } from '../state/authStore';
import { useCartStore } from '../state/cartStore';

export type RealtimeConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

interface RealtimeContextValue {
  connectionState: RealtimeConnectionState;
  lastSequence: number;
  subscribeToOrder: (orderId: string | null) => void;
  reconnectNow: () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  connectionState: 'disconnected',
  lastSequence: 0,
  subscribeToOrder: () => undefined,
  reconnectNow: () => undefined,
});

function patchMenuItemAvailability(
  item: MenuItem,
  affectedMenuSet: Set<string>,
  affectedModSet: Set<string>,
  affectedComboSet: Set<string>,
  isAvailable: boolean,
  reason: string | null,
  updatedAt: string,
): MenuItem {
  const itemAffected = affectedMenuSet.has(item.id);
  const modifierGroups = item.modifierGroups.map((group) => ({
    ...group,
    options: group.options.map((opt) =>
      affectedModSet.has(opt.id)
        ? {
            ...opt,
            isAvailable,
            auto86Reason: isAvailable ? null : reason,
            auto86UpdatedAt: updatedAt,
          }
        : opt,
    ),
  }));

  const comboDirectlyAffected = item.comboOffer ? affectedComboSet.has(item.comboOffer.id) : false;
  const comboOffer =
    item.comboOffer && (comboDirectlyAffected || itemAffected)
      ? {
          ...item.comboOffer,
          isAvailable: comboDirectlyAffected
            ? isAvailable
            : isAvailable
              ? item.comboOffer.isAvailable
              : false,
          auto86Reason: isAvailable ? null : reason,
          auto86UpdatedAt: updatedAt,
        }
      : item.comboOffer;

  return {
    ...item,
    isAvailable: itemAffected ? isAvailable : item.isAvailable,
    auto86Reason: itemAffected ? (isAvailable ? null : reason) : item.auto86Reason,
    auto86UpdatedAt: itemAffected ? updatedAt : item.auto86UpdatedAt,
    modifierGroups,
    comboOffer,
  };
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const kitchenId = useCartStore((s) => s.kitchenId);

  const [connectionState, setConnectionState] =
    useState<RealtimeConnectionState>('connecting');
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [lastSequence, setLastSequence] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const lastSequenceRef = useRef(0);
  const activeOrderIdRef = useRef<string | null>(null);
  const isUnmountedRef = useRef(false);

  const sendSubscribeFrame = useCallback(
    (ws: WebSocket) => {
      if (ws.readyState !== WebSocket.OPEN) {
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'SUBSCRIBE',
          kitchenId,
          userId,
          orderId: activeOrderIdRef.current,
          kdsStation: null,
          lastSequence: lastSequenceRef.current,
        }),
      );
    },
    [kitchenId, userId],
  );

  const handleEvent = useCallback(
    (event: RealtimeEventEnvelope) => {
      if (event.sequence > lastSequenceRef.current) {
        lastSequenceRef.current = event.sequence;
        setLastSequence(event.sequence);
      }

      if (event.eventType === 'INVENTORY_86_UPDATED') {
        const {
          affectedMenuItemIds,
          affectedModifierOptionIds,
          affectedComboIds,
          isAvailable,
          reason,
          auto86UpdatedAt,
        } = event.payload;
        const menuSet = new Set(affectedMenuItemIds);
        const modSet = new Set(affectedModifierOptionIds);
        const comboSet = new Set(affectedComboIds ?? []);

        if (affectedMenuItemIds.length > 0) {
          useCartStore.getState().markMenuItemsAvailability(affectedMenuItemIds, isAvailable);
        }

        queryClient.setQueryData<HomeCatalogResponse>(
          queryKeys.home(kitchenId),
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              featuredItems: prev.featuredItems.map((item) =>
                patchMenuItemAvailability(
                  item,
                  menuSet,
                  modSet,
                  comboSet,
                  isAvailable,
                  reason,
                  auto86UpdatedAt,
                ),
              ),
            };
          },
        );

        queryClient.setQueriesData<Menu>(
          { queryKey: queryKeys.brandMenuPrefix() },
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              categories: prev.categories.map((cat) => ({
                ...cat,
                items: cat.items.map((item) =>
                  patchMenuItemAvailability(
                    item,
                    menuSet,
                    modSet,
                    comboSet,
                    isAvailable,
                    reason,
                    auto86UpdatedAt,
                  ),
                ),
              })),
            };
          },
        );

        void queryClient.invalidateQueries({ queryKey: queryKeys.searchPrefix });
        void queryClient.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
        void queryClient.invalidateQueries({ queryKey: queryKeys.cartAddonsPrefix });
        return;
      }

      if (event.eventType === 'KITCHEN_ETA_UPDATED') {
        const {
          affectedBrandIds,
          dynamicEtaMinutes,
          etaRangeMinutes,
          stationLoadLevel,
          isHighLoad,
          highLoadExtraMinutes,
        } = event.payload;
        const brandSet = new Set(affectedBrandIds);

        queryClient.setQueryData<HomeCatalogResponse>(
          queryKeys.home(kitchenId),
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              brands: prev.brands.map((b) =>
                brandSet.has(b.id)
                  ? {
                      ...b,
                      dynamicEtaMinutes,
                      etaRangeMinutes,
                      stationLoadLevel,
                      isHighLoad,
                      highLoadExtraMinutes,
                    }
                  : b,
              ),
            };
          },
        );

        queryClient.setQueriesData<Menu>(
          { queryKey: queryKeys.brandMenuPrefix() },
          (prev) => {
            if (!prev || !brandSet.has(prev.brand.id)) return prev;
            return {
              ...prev,
              brand: {
                ...prev.brand,
                dynamicEtaMinutes,
                etaRangeMinutes,
                stationLoadLevel,
                isHighLoad,
                highLoadExtraMinutes,
              },
            };
          },
        );

        void queryClient.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
        return;
      }

      if (event.eventType === 'ORDER_STATUS_UPDATED') {
        const payload = event.payload;
        queryClient.setQueryData<Order>(queryKeys.orderDetail(payload.orderId), (prev) => {
          if (!prev) return prev;
          const existingIdx = prev.milestones.findIndex(
            (m) => m.status === payload.milestone.status,
          );
          const updatedMilestones = prev.milestones.map((m) => ({
            ...m,
            isCurrent: false,
          }));
          if (existingIdx >= 0) {
            updatedMilestones[existingIdx] = payload.milestone;
          } else {
            updatedMilestones.push(payload.milestone);
          }

          return {
            ...prev,
            status: payload.newStatus,
            kdsTicketState: payload.kdsTicketState,
            holdStatus: payload.holdStatus,
            fireAt: payload.fireAt,
            tamperSeal: payload.tamperSeal ?? prev.tamperSeal,
            sealPhotoUrl: payload.tamperSeal?.sealPhotoUrl ?? prev.sealPhotoUrl,
            estimatedDeliveryAt: payload.estimatedDeliveryAt ?? prev.estimatedDeliveryAt,
            milestones: updatedMilestones,
            brandSegments: prev.brandSegments.map((seg) =>
              payload.brandSegmentId && seg.id === payload.brandSegmentId
                ? { ...seg, kdsTicketState: payload.kdsTicketState }
                : payload.prepStation && seg.prepStation === payload.prepStation
                  ? { ...seg, kdsTicketState: payload.kdsTicketState }
                  : seg,
            ),
          };
        });

        if (payload.deliveryOtpRevealed || payload.newStatus === 'DELIVERED') {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.orderDetail(payload.orderId),
          });
        }
        void queryClient.invalidateQueries({ queryKey: queryKeys.ordersPrefix });
        if (payload.newStatus === 'DELIVERED') {
          void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
        }
        return;
      }

      if (event.eventType === 'RIDER_LOCATION_UPDATED') {
        const { orderId, riderSnapshot } = event.payload;
        queryClient.setQueryData<Order>(queryKeys.orderDetail(orderId), (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            riderSnapshot,
          };
        });
      }
    },
    [kitchenId, queryClient],
  );

  const connect = useCallback(() => {
    if (isUnmountedRef.current || typeof WebSocket === 'undefined') {
      return;
    }

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close race
      }
      wsRef.current = null;
    }

    setConnectionState(retryAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

    try {
      const ws = new WebSocket(`${API_CONFIG.wsBaseUrl}/v1/realtime/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (isUnmountedRef.current) {
          ws.close();
          return;
        }
        retryAttemptRef.current = 0;
        setConnectionState('connected');
        if (accessToken) {
          ws.send(JSON.stringify({ type: 'AUTH', token: accessToken }));
        }
        sendSubscribeFrame(ws);
      };

      ws.onmessage = (msg) => {
        try {
          const parsedJson = JSON.parse(String(msg.data)) as unknown;
          const envelope = RealtimeEventEnvelopeSchema.safeParse(parsedJson);
          if (envelope.success) {
            handleEvent(envelope.data);
          }
        } catch {
          // Ignore non-event control frames (e.g. AUTH_OK, SUBSCRIBED, PONG)
        }
      };

      ws.onerror = () => {
        if (!isUnmountedRef.current) {
          setConnectionState('reconnecting');
        }
      };

      ws.onclose = () => {
        if (isUnmountedRef.current) {
          return;
        }
        setConnectionState('reconnecting');
        const attempt = retryAttemptRef.current;
        retryAttemptRef.current = attempt + 1;
        const baseDelay = Math.min(30_000, 1_000 * 2 ** attempt);
        const jitter = Math.floor(Math.random() * 600);
        reconnectTimerRef.current = setTimeout(() => {
          connect();
        }, baseDelay + jitter);
      };
    } catch {
      setConnectionState('disconnected');
    }
  }, [accessToken, handleEvent, sendSubscribeFrame]);

  useEffect(() => {
    isUnmountedRef.current = false;
    connect();

    return () => {
      isUnmountedRef.current = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.home(kitchenId) });
        if (useCartStore.getState().items.length > 0) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
        }
        if (activeOrderIdRef.current) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.orderDetail(activeOrderIdRef.current),
          });
        }
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          retryAttemptRef.current = 0;
          connect();
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [connect, kitchenId, queryClient]);

  const subscribeToOrder = useCallback(
    (orderId: string | null) => {
      activeOrderIdRef.current = orderId;
      setActiveOrderId(orderId);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        sendSubscribeFrame(wsRef.current);
      }
    },
    [sendSubscribeFrame],
  );

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendSubscribeFrame(wsRef.current);
    }
  }, [activeOrderId, sendSubscribeFrame]);

  const reconnectNow = useCallback(() => {
    retryAttemptRef.current = 0;
    connect();
  }, [connect]);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      connectionState,
      lastSequence,
      subscribeToOrder,
      reconnectNow,
    }),
    [connectionState, lastSequence, reconnectNow, subscribeToOrder],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
