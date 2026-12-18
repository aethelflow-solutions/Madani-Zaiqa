import type {
  AuthSessionResponse,
  AuthUser,
  CartQuoteRequest,
  CartQuoteResponse,
  ConfirmRazorpayBody,
  CouponEvaluation,
  CreateAddressBody,
  CreateOrderRequest,
  CreateOrderResponse,
  CreateSupportTicketBody,
  KitchenPodPublic,
  LowTicketAddon,
  Menu,
  MenuItem,
  MenuSearchResponse,
  Order,
  OtpRequestBody,
  OtpRequestResponse,
  OtpVerifyBody,
  PaymentSession,
  RegisterPushTokenBody,
  ReorderPreviewResponse,
  SavedAddress,
  ScheduleSlot,
  SpiceLevel,
  SupportEligibilityResponse,
  SupportTicket,
  UpdateAddressBody,
  UpdatePreferencesBody,
  VirtualBrand,
  WalletSummary,
} from '@kitchenroof/shared-contracts';
import { MMKV_KEYS, readMmkvJson, writeMmkvJson } from '../state/storage';
import { ApiError, apiRequest } from './client';
import { API_CONFIG } from './config';

export interface HomeCatalogResponse {
  kitchenPod: KitchenPodPublic;
  brands: VirtualBrand[];
  featuredItems: MenuItem[];
  activePromos: CouponEvaluation[];
}

export interface MenuDietaryFilters {
  vegOnly?: boolean;
  veganOnly?: boolean;
  halalOnly?: boolean;
  highProteinOnly?: boolean;
  spiceLevel?: SpiceLevel | null;
  excludeAllergens?: string[];
}

export interface MenuSearchParams extends MenuDietaryFilters {
  q?: string;
  brandSlug?: string | null;
  cursor?: string | null;
  limit?: number;
}

export async function fetchHomeCatalog(
  kitchenId = API_CONFIG.kitchenId,
): Promise<HomeCatalogResponse> {
  try {
    const data = await apiRequest<HomeCatalogResponse>('/v1/catalog/home', {
      query: { kitchenId },
    });
    writeMmkvJson(MMKV_KEYS.HOME_CATALOG_CACHE, data);
    return data;
  } catch (error) {
    const cached = readMmkvJson<HomeCatalogResponse>(MMKV_KEYS.HOME_CATALOG_CACHE);
    if (cached && !(error instanceof ApiError && error.statusCode === 404)) {
      return cached;
    }
    throw error;
  }
}

export async function fetchBrandMenu(
  slug: string,
  filters: MenuDietaryFilters = {},
): Promise<Menu> {
  const hasFilters = Boolean(
    filters.vegOnly ||
      filters.veganOnly ||
      filters.halalOnly ||
      filters.highProteinOnly ||
      filters.spiceLevel ||
      (filters.excludeAllergens && filters.excludeAllergens.length > 0),
  );
  const cacheKey = `${MMKV_KEYS.BRAND_MENU_CACHE_PREFIX}${slug}`;

  try {
    const data = await apiRequest<Menu>(`/v1/brands/${encodeURIComponent(slug)}/menu`, {
      query: {
        vegOnly: filters.vegOnly ? 'true' : undefined,
        veganOnly: filters.veganOnly ? 'true' : undefined,
        halalOnly: filters.halalOnly ? 'true' : undefined,
        highProteinOnly: filters.highProteinOnly ? 'true' : undefined,
        spiceLevel: filters.spiceLevel ?? undefined,
        excludeAllergens:
          filters.excludeAllergens && filters.excludeAllergens.length > 0
            ? filters.excludeAllergens.join(',')
            : undefined,
      },
    });
    if (!hasFilters) {
      writeMmkvJson(cacheKey, data);
    }
    return data;
  } catch (error) {
    if (!hasFilters) {
      const cached = readMmkvJson<Menu>(cacheKey);
      if (cached && !(error instanceof ApiError && error.statusCode === 404)) {
        return cached;
      }
    }
    throw error;
  }
}

export async function searchMenuItems(params: MenuSearchParams): Promise<MenuSearchResponse> {
  return apiRequest<MenuSearchResponse>('/v1/menu/search', {
    query: {
      q: params.q?.trim() || undefined,
      brandSlug: params.brandSlug ?? undefined,
      vegOnly: params.vegOnly ? 'true' : undefined,
      veganOnly: params.veganOnly ? 'true' : undefined,
      halalOnly: params.halalOnly ? 'true' : undefined,
      highProteinOnly: params.highProteinOnly ? 'true' : undefined,
      spiceLevel: params.spiceLevel ?? undefined,
      excludeAllergens:
        params.excludeAllergens && params.excludeAllergens.length > 0
          ? params.excludeAllergens.join(',')
          : undefined,
      cursor: params.cursor ?? undefined,
      limit: params.limit ?? 30,
    },
  });
}

export async function fetchCartQuote(body: CartQuoteRequest): Promise<CartQuoteResponse> {
  return apiRequest<CartQuoteResponse>('/v1/cart/quote', {
    method: 'POST',
    body,
  });
}

export async function fetchCartAddons(params: {
  kitchenId?: string;
  inCartBrandIds?: string[];
  inCartItemIds?: string[];
  limit?: number;
}): Promise<{ addons: LowTicketAddon[] }> {
  return apiRequest<{ addons: LowTicketAddon[] }>('/v1/cart/addons', {
    query: {
      kitchenId: params.kitchenId ?? API_CONFIG.kitchenId,
      inCartBrandIds: params.inCartBrandIds?.length
        ? params.inCartBrandIds.join(',')
        : undefined,
      inCartItemIds: params.inCartItemIds?.length
        ? params.inCartItemIds.join(',')
        : undefined,
      limit: params.limit ?? 8,
    },
  });
}

export async function fetchScheduledSlots(
  kitchenId = API_CONFIG.kitchenId,
  days = 2,
): Promise<{ slots: ScheduleSlot[] }> {
  return apiRequest<{ slots: ScheduleSlot[] }>('/v1/orders/scheduled-slots', {
    query: { kitchenId, days },
  });
}

export async function createOrder(
  body: CreateOrderRequest,
  idempotencyKey: string,
): Promise<{ order: Order; paymentSession: PaymentSession }> {
  return apiRequest<CreateOrderResponse>('/v1/orders', {
    method: 'POST',
    body,
    idempotencyKey,
    authMode: 'required',
  });
}

export async function confirmRazorpayPayment(
  body: ConfirmRazorpayBody,
  idempotencyKey?: string,
): Promise<{ order: Order }> {
  return apiRequest<{ order: Order }>('/v1/payments/razorpay/confirm', {
    method: 'POST',
    body,
    idempotencyKey,
    requireIdempotency: true,
    authMode: 'required',
  });
}

export async function fetchOrders(
  statusGroup: 'ALL' | 'ACTIVE' | 'PAST' = 'ALL',
  cursor?: string,
  limit = 20,
): Promise<{ items: Order[]; nextCursor: string | null }> {
  return apiRequest<{ items: Order[]; nextCursor: string | null }>('/v1/orders', {
    query: { statusGroup, cursor, limit },
    authMode: 'required',
  });
}

export async function fetchOrderDetail(orderId: string): Promise<Order> {
  return apiRequest<Order>(`/v1/orders/${encodeURIComponent(orderId)}`, {
    authMode: 'required',
  });
}

export async function previewReorder(orderId: string): Promise<ReorderPreviewResponse> {
  return apiRequest<ReorderPreviewResponse>(
    `/v1/orders/${encodeURIComponent(orderId)}/reorder`,
    {
      method: 'POST',
      authMode: 'required',
    },
  );
}

export async function cancelOrder(orderId: string, reason?: string): Promise<{ order: Order }> {
  return apiRequest<{ order: Order }>(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: reason ? { reason } : {},
    authMode: 'required',
  });
}

export async function fetchAddresses(): Promise<{ addresses: SavedAddress[] }> {
  return apiRequest<{ addresses: SavedAddress[] }>('/v1/addresses', {
    authMode: 'required',
  });
}

export async function createAddress(
  body: CreateAddressBody,
): Promise<{ address: SavedAddress }> {
  return apiRequest<{ address: SavedAddress }>('/v1/addresses', {
    method: 'POST',
    body,
    authMode: 'required',
  });
}

export async function updateAddress(
  id: string,
  body: UpdateAddressBody,
): Promise<{ address: SavedAddress }> {
  return apiRequest<{ address: SavedAddress }>(`/v1/addresses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
    authMode: 'required',
  });
}

export async function deleteAddress(id: string): Promise<{ deleted: true }> {
  return apiRequest<{ deleted: true }>(`/v1/addresses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    authMode: 'required',
  });
}

export async function fetchWalletSummary(
  cursor?: string,
  limit = 20,
): Promise<WalletSummary> {
  return apiRequest<WalletSummary>('/v1/wallet', {
    query: { cursor, limit },
    authMode: 'required',
  });
}

export async function fetchSupportEligibility(
  orderId: string,
): Promise<SupportEligibilityResponse> {
  try {
    return await apiRequest<SupportEligibilityResponse>(
      `/v1/orders/${encodeURIComponent(orderId)}/support-eligibility`,
      { authMode: 'required' },
    );
  } catch (err) {
    // Graceful fallback if staging server hasn't exposed support-eligibility sub-route yet
    if (err instanceof ApiError && err.statusCode === 404) {
      const order = await fetchOrderDetail(orderId);
      const claimableItems = order.brandSegments.flatMap((seg) =>
        seg.items.map((item) => ({
          orderItemId: item.id,
          menuItemId: item.menuItemId,
          name: item.name,
          quantity: item.quantity,
          claimableAmountPaise: item.lineTotalPaise,
        })),
      );
      const isDelivered = order.status === 'DELIVERED';
      return {
        orderId: order.id,
        isEligible: isDelivered,
        ineligibleReason: isDelivered
          ? null
          : 'Instant self-service claims unlock once the order is delivered.',
        remainingAutoCredits30d: 2,
        autoCreditMaxPaise: 25_000,
        claimableItems,
        lateDeliveryCompensationPaise: 7_500,
      };
    }
    throw err;
  }
}

export async function fetchSupportTickets(
  orderId?: string,
  cursor?: string,
): Promise<{ items: SupportTicket[]; nextCursor: string | null }> {
  return apiRequest<{ items: SupportTicket[]; nextCursor: string | null }>(
    '/v1/support/tickets',
    {
      query: { orderId, cursor, limit: 20 },
      authMode: 'required',
    },
  );
}

export async function createSupportTicket(
  body: CreateSupportTicketBody,
  idempotencyKey?: string,
): Promise<{ ticket: SupportTicket }> {
  return apiRequest<{ ticket: SupportTicket }>('/v1/support/tickets', {
    method: 'POST',
    body,
    idempotencyKey,
    requireIdempotency: true,
    authMode: 'required',
  });
}

export async function uploadMedia(body: {
  filename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}): Promise<{ mediaId: string; url: string }> {
  return apiRequest<{ mediaId: string; url: string }>('/v1/media/upload', {
    method: 'POST',
    body,
    authMode: 'required',
  });
}

export async function requestOtp(body: OtpRequestBody): Promise<OtpRequestResponse> {
  return apiRequest<OtpRequestResponse>('/v1/auth/otp/request', {
    method: 'POST',
    body,
    authMode: 'none',
  });
}

export async function verifyOtp(body: OtpVerifyBody): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/v1/auth/otp/verify', {
    method: 'POST',
    body,
    authMode: 'none',
  });
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  return apiRequest<AuthUser>('/v1/me', { authMode: 'required' });
}

export async function updatePreferences(body: UpdatePreferencesBody): Promise<AuthUser> {
  return apiRequest<AuthUser>('/v1/me/preferences', {
    method: 'PATCH',
    body,
    authMode: 'required',
  });
}

export async function registerPushToken(
  body: RegisterPushTokenBody,
): Promise<{ registered: true }> {
  return apiRequest<{ registered: true }>('/v1/me/push-tokens', {
    method: 'POST',
    body,
    authMode: 'required',
  });
}
