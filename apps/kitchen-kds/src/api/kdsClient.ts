import type {
  AuthSessionResponse,
  BomReceiveBody,
  BomStockMovement,
  BomWastageBody,
  BomIngredient,
  CreatePrintJobBody,
  KdsAnalyticsSummary,
  KdsAuditLog,
  KdsHotFireBody,
  KdsKitchenPauseBody,
  KdsMilestoneMutation,
  KdsPrintJob,
  KdsPrinterConfig,
  KdsRackAssignBody,
  KdsRackSlot,
  KdsRecallBody,
  KdsStationTicketDTO,
  KdsSyncDeltaResponse,
  KitchenPauseState,
  ManualPosOrderBody,
  MenuItem,
  MenuItemRecipeLine,
  OtpRequestResponse,
  PrepStation,
  StaffPinAuthResponse,
  TamperSealProof,
  VirtualBrand,
} from '@kitchenroof/shared-contracts';
import { KDS_ENV, createCorrelationId } from '../config/env';

export class KdsApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface KdsClientAuthHooks {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  getStaffActionToken: () => string | null;
  onTokensRefreshed: (tokens: { accessToken: string; refreshToken: string }) => void;
  onAuthInvalid: () => void;
}

class KdsApiClient {
  private hooks: KdsClientAuthHooks | null = null;
  private refreshingPromise: Promise<string | null> | null = null;

  public bindAuthHooks(hooks: KdsClientAuthHooks): void {
    this.hooks = hooks;
  }

  public async request<T>(
    path: string,
    opts: {
      method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      body?: unknown;
      idempotencyKey?: string;
      includeStaffToken?: boolean;
      staffTokenOverride?: string | null;
      skipAuthRefresh?: boolean;
    } = {},
  ): Promise<T> {
    const method = opts.method ?? 'GET';
    const headers: Record<string, string> = {
      'X-Correlation-ID': createCorrelationId(),
    };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const token = this.hooks?.getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const staffToken =
      opts.staffTokenOverride ?? (opts.includeStaffToken !== false ? this.hooks?.getStaffActionToken() : null);
    if (staffToken) {
      headers['X-Staff-Action-Token'] = staffToken;
    }
    if (opts.idempotencyKey) {
      headers['Idempotency-Key'] = opts.idempotencyKey;
    }

    const url = `${KDS_ENV.apiBaseUrl}${path}`;
    let res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

    if (res.status === 401 && !opts.skipAuthRefresh && this.hooks?.getRefreshToken()) {
      const nextToken = await this.refreshAccessToken();
      if (nextToken) {
        headers.Authorization = `Bearer ${nextToken}`;
        res = await fetch(url, {
          method,
          headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });
      }
    }

    const json = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string; statusCode?: number; details?: Record<string, unknown> };
    };
    if (!res.ok) {
      throw new KdsApiError(
        json.error?.code ?? 'INTERNAL_ERROR',
        json.error?.message ?? `Request failed (${res.status})`,
        res.status,
        json.error?.details,
      );
    }
    return json as T;
  }

  private async refreshAccessToken(): Promise<string | null> {
    if (this.refreshingPromise) return this.refreshingPromise;
    this.refreshingPromise = (async () => {
      try {
        const refreshToken = this.hooks?.getRefreshToken();
        if (!refreshToken) return null;
        const res = await fetch(`${KDS_ENV.apiBaseUrl}/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) {
          this.hooks?.onAuthInvalid();
          return null;
        }
        const data = (await res.json()) as {
          tokens: { accessToken: string; refreshToken: string };
        };
        this.hooks?.onTokensRefreshed(data.tokens);
        return data.tokens.accessToken;
      } catch {
        return null;
      } finally {
        this.refreshingPromise = null;
      }
    })();
    return this.refreshingPromise;
  }

  // ── Endpoints ────────────────────────────────────────────────────────────────

  public requestOtp(phone: string) {
    return this.request<OtpRequestResponse>('/v1/auth/otp/request', {
      method: 'POST',
      body: { phone },
      skipAuthRefresh: true,
    });
  }

  public verifyOtp(challengeId: string, phone: string, otp: string) {
    return this.request<AuthSessionResponse>('/v1/auth/otp/verify', {
      method: 'POST',
      body: { challengeId, phone, otp, deviceInfo: KDS_ENV.defaultDeviceId },
      skipAuthRefresh: true,
    });
  }

  public verifyStaffPin(kitchenId: string, pin: string, staffId?: string) {
    return this.request<StaffPinAuthResponse>('/v1/kds/staff/verify-pin', {
      method: 'POST',
      body: { kitchenId, pin, ...(staffId ? { staffId } : {}), deviceId: KDS_ENV.defaultDeviceId },
      includeStaffToken: false,
    });
  }

  public fetchTickets(kitchenId = KDS_ENV.kitchenId, prepStation?: PrepStation) {
    const q = new URLSearchParams({ kitchenId, includeHeld: 'true' });
    if (prepStation) q.set('prepStation', prepStation);
    return this.request<{ tickets: KdsStationTicketDTO[] }>(`/v1/kds/tickets?${q.toString()}`);
  }

  public fetchSyncDelta(kitchenId: string, sinceSequence: number) {
    return this.request<KdsSyncDeltaResponse>(
      `/v1/kds/sync/delta?kitchenId=${encodeURIComponent(kitchenId)}&sinceSequence=${sinceSequence}`,
    );
  }

  public mutateMilestone(orderId: string, body: KdsMilestoneMutation, staffToken?: string | null) {
    return this.request<{ order: KdsStationTicketDTO }>(
      `/v1/kds/orders/${encodeURIComponent(orderId)}/milestone`,
      { method: 'POST', body, staffTokenOverride: staffToken },
    );
  }

  public recallOrder(orderId: string, body: KdsRecallBody, staffToken?: string | null) {
    return this.request<{ ticket: KdsStationTicketDTO; auditLogId: string }>(
      `/v1/kds/orders/${encodeURIComponent(orderId)}/recall`,
      { method: 'POST', body, staffTokenOverride: staffToken },
    );
  }

  public uploadSealPhoto(orderId: string, sealCode: string, sealPhotoUrl: string, notes?: string) {
    return this.request<{ orderId: string; tamperSeal: TamperSealProof }>(
      `/v1/kds/orders/${encodeURIComponent(orderId)}/seal-photo`,
      { method: 'POST', body: { sealCode, sealPhotoUrl, notes: notes ?? null } },
    );
  }

  public uploadMediaBase64(filename: string, mimeType: 'image/jpeg' | 'image/png', base64Data: string) {
    return this.request<{ mediaId: string; url: string }>('/v1/media/upload', {
      method: 'POST',
      body: { filename, mimeType, base64Data },
    });
  }

  public assignRackSlot(orderId: string, body: KdsRackAssignBody) {
    return this.request<{ orderId: string; rackSlot: string | null; slot: KdsRackSlot }>(
      `/v1/kds/orders/${encodeURIComponent(orderId)}/rack`,
      { method: 'POST', body },
    );
  }

  public fetchRackSlots(kitchenId = KDS_ENV.kitchenId) {
    return this.request<{ slots: KdsRackSlot[] }>(`/v1/kds/rack?kitchenId=${encodeURIComponent(kitchenId)}`);
  }

  public triggerHotFire(orderId: string, body: KdsHotFireBody) {
    return this.request<{ ticket: KdsStationTicketDTO; newlyFired: boolean }>(
      `/v1/kds/orders/${encodeURIComponent(orderId)}/hot-fire`,
      { method: 'POST', body },
    );
  }

  public fireScheduledOrders(kitchenId = KDS_ENV.kitchenId, forceOrderId?: string) {
    return this.request<{ firedCount: number; firedOrderIds: string[] }>(
      '/v1/kds/orders/fire-scheduled',
      { method: 'POST', body: { kitchenId, ...(forceOrderId ? { forceOrderId } : {}) } },
    );
  }

  public createManualPosOrder(body: ManualPosOrderBody, idempotencyKey: string) {
    return this.request<{ order: unknown; ticket: KdsStationTicketDTO; idempotentReplay: boolean }>(
      '/v1/kds/orders/manual',
      { method: 'POST', body, idempotencyKey },
    );
  }

  public fetchCatalogHome(kitchenId = KDS_ENV.kitchenId) {
    return this.request<{ brands: VirtualBrand[]; featuredItems: MenuItem[] }>(
      `/v1/catalog/home?kitchenId=${encodeURIComponent(kitchenId)}`,
    );
  }

  public toggleAuto86(body: {
    kitchenId: string;
    targetType: 'MENU_ITEM' | 'MODIFIER_OPTION' | 'COMBO_OFFER' | 'INGREDIENT_KEY';
    targetId: string;
    isAvailable: boolean;
    reason: string | null;
  }) {
    return this.request<{
      affectedMenuItemIds: string[];
      affectedModifierOptionIds: string[];
      isAvailable: boolean;
    }>('/v1/kds/inventory/86', { method: 'POST', body });
  }

  public fetchBom(kitchenId = KDS_ENV.kitchenId) {
    return this.request<{
      ingredients: BomIngredient[];
      recipes: MenuItemRecipeLine[];
      recentMovements: BomStockMovement[];
    }>(`/v1/kds/bom?kitchenId=${encodeURIComponent(kitchenId)}`);
  }

  public receiveBomStock(body: BomReceiveBody) {
    return this.request<{ ingredient: BomIngredient; restoredMenuItemIds: string[] }>(
      '/v1/kds/bom/receive',
      { method: 'POST', body },
    );
  }

  public recordBomWastage(body: BomWastageBody) {
    return this.request<{
      ingredient: BomIngredient;
      auto86Triggered: boolean;
      affectedMenuItemIds: string[];
    }>('/v1/kds/bom/wastage', { method: 'POST', body });
  }

  public fetchPauseState(kitchenId = KDS_ENV.kitchenId) {
    return this.request<KitchenPauseState>(`/v1/kds/pause?kitchenId=${encodeURIComponent(kitchenId)}`);
  }

  public toggleKitchenPause(body: KdsKitchenPauseBody) {
    return this.request<KitchenPauseState>('/v1/kds/pause', { method: 'POST', body });
  }

  public fetchPrintersAndJobs(kitchenId = KDS_ENV.kitchenId) {
    return this.request<{ printers: KdsPrinterConfig[]; recentJobs: KdsPrintJob[] }>(
      `/v1/kds/printers?kitchenId=${encodeURIComponent(kitchenId)}`,
    );
  }

  public syncPrintJob(body: CreatePrintJobBody) {
    return this.request<{ job: KdsPrintJob; idempotentReplay: boolean }>('/v1/kds/printers/jobs', {
      method: 'POST',
      body,
    });
  }

  public fetchAnalytics(kitchenId = KDS_ENV.kitchenId, windowLabel: 'TODAY' | '7D' | '30D' = 'TODAY') {
    return this.request<KdsAnalyticsSummary>(
      `/v1/kds/analytics?kitchenId=${encodeURIComponent(kitchenId)}&window=${windowLabel}`,
    );
  }

  public fetchAuditLogs(kitchenId = KDS_ENV.kitchenId) {
    return this.request<{ items: KdsAuditLog[]; nextCursor: string | null }>(
      `/v1/kds/audit-logs?kitchenId=${encodeURIComponent(kitchenId)}&limit=50`,
    );
  }
}

export const kdsApiClient = new KdsApiClient();
