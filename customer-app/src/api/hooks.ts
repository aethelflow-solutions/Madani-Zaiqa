import type {
  CartQuoteRequest,
  ConfirmRazorpayBody,
  CreateAddressBody,
  CreateOrderRequest,
  CreateSupportTicketBody,
  OtpRequestBody,
  OtpVerifyBody,
  RegisterPushTokenBody,
  UpdateAddressBody,
  UpdatePreferencesBody,
} from '@kitchenroof/shared-contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../state/authStore';
import { useCartStore } from '../state/cartStore';
import { API_CONFIG } from './config';
import {
  type MenuDietaryFilters,
  type MenuSearchParams,
  cancelOrder,
  confirmRazorpayPayment,
  createAddress,
  createOrder,
  createSupportTicket,
  deleteAddress,
  fetchAddresses,
  fetchBrandMenu,
  fetchCartAddons,
  fetchCartQuote,
  fetchCurrentUser,
  fetchHomeCatalog,
  fetchOrderDetail,
  fetchOrders,
  fetchScheduledSlots,
  fetchSupportEligibility,
  fetchSupportTickets,
  fetchWalletSummary,
  previewReorder,
  registerPushToken,
  requestOtp,
  searchMenuItems,
  updateAddress,
  updatePreferences,
  uploadMedia,
  verifyOtp,
} from './endpoints';

export const queryKeys = {
  home: (kitchenId = API_CONFIG.kitchenId) => ['catalog', 'home', kitchenId] as const,
  brandMenu: (slug: string, filters: MenuDietaryFilters = {}) =>
    ['catalog', 'brand', slug, filters] as const,
  brandMenuPrefix: (slug?: string) =>
    slug ? (['catalog', 'brand', slug] as const) : (['catalog', 'brand'] as const),
  search: (params: MenuSearchParams) => ['catalog', 'search', params] as const,
  searchPrefix: ['catalog', 'search'] as const,
  cartQuote: (payload: CartQuoteRequest) => ['cart', 'quote', payload] as const,
  cartQuotePrefix: ['cart', 'quote'] as const,
  cartAddons: (brandIds: string[], itemIds: string[]) =>
    ['cart', 'addons', brandIds.join(','), itemIds.join(',')] as const,
  cartAddonsPrefix: ['cart', 'addons'] as const,
  scheduledSlots: (kitchenId = API_CONFIG.kitchenId) =>
    ['orders', 'scheduled-slots', kitchenId] as const,
  orders: (statusGroup: 'ALL' | 'ACTIVE' | 'PAST') => ['orders', 'list', statusGroup] as const,
  ordersPrefix: ['orders', 'list'] as const,
  orderDetail: (orderId: string) => ['orders', 'detail', orderId] as const,
  addresses: ['addresses'] as const,
  wallet: ['wallet'] as const,
  supportEligibility: (orderId: string) => ['support', 'eligibility', orderId] as const,
  supportTickets: (orderId?: string) => ['support', 'tickets', orderId ?? 'all'] as const,
  me: ['auth', 'me'] as const,
};

export function useHomeCatalogQuery(kitchenId = API_CONFIG.kitchenId) {
  return useQuery({
    queryKey: queryKeys.home(kitchenId),
    queryFn: () => fetchHomeCatalog(kitchenId),
    staleTime: 30_000,
  });
}

export function useBrandMenuQuery(slug: string, filters: MenuDietaryFilters = {}) {
  return useQuery({
    queryKey: queryKeys.brandMenu(slug, filters),
    queryFn: () => fetchBrandMenu(slug, filters),
    enabled: Boolean(slug),
    staleTime: 30_000,
  });
}

export function useMenuSearchQuery(params: MenuSearchParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.search(params),
    queryFn: () => searchMenuItems(params),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export function useCartQuoteQuery(overrideCoords?: { lat?: number; lng?: number }) {
  const kitchenId = useCartStore((s) => s.kitchenId);
  const items = useCartStore((s) => s.items);
  const selectedCouponCode = useCartStore((s) => s.selectedCouponCode);
  const pendingPromoCode = useCartStore((s) => s.pendingPromoCode);
  const autoApplyBestCoupon = useCartStore((s) => s.autoApplyBestCoupon);
  const applyWallet = useCartStore((s) => s.applyWallet);
  const addressId = useCartStore((s) => s.addressId);
  const deliveryTiming = useCartStore((s) => s.deliveryTiming);
  const scheduledSlotId = useCartStore((s) => s.scheduledSlotId);
  const groupSessionId = useCartStore((s) => s.groupSessionId);

  const effectiveCouponCode = selectedCouponCode ?? pendingPromoCode ?? undefined;

  const payload: CartQuoteRequest = {
    kitchenId,
    items,
    couponCode: effectiveCouponCode ?? null,
    autoApplyBestCoupon: effectiveCouponCode ? autoApplyBestCoupon : true,
    applyWallet,
    addressId: addressId ?? null,
    deliveryLat: overrideCoords?.lat,
    deliveryLng: overrideCoords?.lng,
    deliveryTiming,
    scheduledSlotId: deliveryTiming === 'SCHEDULED' ? scheduledSlotId : null,
    groupSessionId,
  };

  return useQuery({
    queryKey: queryKeys.cartQuote(payload),
    queryFn: async () => {
      const quote = await fetchCartQuote(payload);
      useCartStore.getState().setQuoteUnavailableIds(quote.unavailableItemIds);
      return quote;
    },
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });
}

export function useCartAddonsQuery(inCartBrandIds: string[], inCartItemIds: string[]) {
  const kitchenId = useCartStore((s) => s.kitchenId);
  return useQuery({
    queryKey: queryKeys.cartAddons(inCartBrandIds, inCartItemIds),
    queryFn: () =>
      fetchCartAddons({
        kitchenId,
        inCartBrandIds,
        inCartItemIds,
        limit: 8,
      }),
    staleTime: 30_000,
  });
}

export function useScheduledSlotsQuery(days = 2) {
  const kitchenId = useCartStore((s) => s.kitchenId);
  return useQuery({
    queryKey: queryKeys.scheduledSlots(kitchenId),
    queryFn: () => fetchScheduledSlots(kitchenId, days),
    staleTime: 15_000,
  });
}

export function useOrdersQuery(statusGroup: 'ALL' | 'ACTIVE' | 'PAST' = 'ALL') {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.orders(statusGroup),
    queryFn: () => fetchOrders(statusGroup),
    enabled: isAuthed,
    staleTime: 10_000,
  });
}

export function useOrderDetailQuery(orderId: string, refetchIntervalMs: number | false = false) {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.orderDetail(orderId),
    queryFn: () => fetchOrderDetail(orderId),
    enabled: Boolean(orderId) && isAuthed,
    refetchInterval: refetchIntervalMs,
    staleTime: 5_000,
  });
}

export function useAddressesQuery() {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.addresses,
    queryFn: fetchAddresses,
    enabled: isAuthed,
    staleTime: 30_000,
  });
}

export function useWalletQuery() {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.wallet,
    queryFn: () => fetchWalletSummary(),
    enabled: isAuthed,
    staleTime: 15_000,
  });
}

export function useMeQuery() {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: fetchCurrentUser,
    enabled: isAuthed,
    staleTime: 60_000,
  });
}

export function useSupportEligibilityQuery(orderId: string) {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.supportEligibility(orderId),
    queryFn: () => fetchSupportEligibility(orderId),
    enabled: Boolean(orderId) && isAuthed,
    staleTime: 15_000,
  });
}

export function useSupportTicketsQuery(orderId?: string) {
  const isAuthed = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: queryKeys.supportTickets(orderId),
    queryFn: () => fetchSupportTickets(orderId),
    enabled: isAuthed,
    staleTime: 15_000,
  });
}

export function useCreateOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      body,
      idempotencyKey,
    }: {
      body: CreateOrderRequest;
      idempotencyKey: string;
    }) => createOrder(body, idempotencyKey),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.orderDetail(data.order.id), data.order);
      void qc.invalidateQueries({ queryKey: queryKeys.ordersPrefix });
      void qc.invalidateQueries({ queryKey: queryKeys.wallet });
    },
  });
}

export function useConfirmPaymentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      body,
      idempotencyKey,
    }: {
      body: ConfirmRazorpayBody;
      idempotencyKey?: string;
    }) => confirmRazorpayPayment(body, idempotencyKey),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.orderDetail(data.order.id), data.order);
      void qc.invalidateQueries({ queryKey: queryKeys.ordersPrefix });
      void qc.invalidateQueries({ queryKey: queryKeys.wallet });
    },
  });
}

export function useCancelOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason?: string }) =>
      cancelOrder(orderId, reason),
    onSuccess: (data) => {
      qc.setQueryData(queryKeys.orderDetail(data.order.id), data.order);
      void qc.invalidateQueries({ queryKey: queryKeys.ordersPrefix });
      void qc.invalidateQueries({ queryKey: queryKeys.wallet });
    },
  });
}

export function useReorderMutation() {
  return useMutation({
    mutationFn: (orderId: string) => previewReorder(orderId),
  });
}

export function useCreateAddressMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAddressBody) => createAddress(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.addresses });
      void qc.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
    },
  });
}

export function useUpdateAddressMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAddressBody }) =>
      updateAddress(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.addresses });
      void qc.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
    },
  });
}

export function useDeleteAddressMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAddress(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.addresses });
      void qc.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
    },
  });
}

export function useCreateSupportTicketMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      body,
      idempotencyKey,
    }: {
      body: CreateSupportTicketBody;
      idempotencyKey?: string;
    }) => createSupportTicket(body, idempotencyKey),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: queryKeys.supportTickets(data.ticket.orderId) });
      void qc.invalidateQueries({
        queryKey: queryKeys.supportEligibility(data.ticket.orderId),
      });
      void qc.invalidateQueries({ queryKey: queryKeys.wallet });
    },
  });
}

export function useUploadMediaMutation() {
  return useMutation({
    mutationFn: uploadMedia,
  });
}

export function useRequestOtpMutation() {
  return useMutation({
    mutationFn: (body: OtpRequestBody) => requestOtp(body),
  });
}

export function useVerifyOtpMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OtpVerifyBody) => verifyOtp(body),
    onSuccess: async (session) => {
      await useAuthStore.getState().setSession(session);
      void qc.invalidateQueries({ queryKey: queryKeys.addresses });
      void qc.invalidateQueries({ queryKey: queryKeys.wallet });
      void qc.invalidateQueries({ queryKey: queryKeys.ordersPrefix });
      void qc.invalidateQueries({ queryKey: queryKeys.cartQuotePrefix });
    },
  });
}

export function useUpdatePreferencesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdatePreferencesBody) => updatePreferences(body),
    onSuccess: async (updatedUser) => {
      await useAuthStore.getState().updateUser(updatedUser);
      qc.setQueryData(queryKeys.me, updatedUser);
    },
  });
}

export function useRegisterPushTokenMutation() {
  return useMutation({
    mutationFn: (body: RegisterPushTokenBody) => registerPushToken(body),
  });
}
