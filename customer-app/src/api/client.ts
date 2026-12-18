import { type ApiErrorCode, ApiErrorEnvelopeSchema } from '@kitchenroof/shared-contracts';
import { useAuthStore } from '../state/authStore';
import { useCartStore } from '../state/cartStore';
import { API_CONFIG, generateCorrelationId, generateUuidV4 } from './config';

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly correlationId: string;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number | null;

  constructor(params: {
    message: string;
    statusCode: number;
    code: ApiErrorCode;
    correlationId: string;
    details?: Record<string, unknown>;
    retryAfterSeconds?: number | null;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.correlationId = params.correlationId;
    this.details = params.details;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export class NetworkOfflineError extends Error {
  constructor(message = 'Unable to reach KitchenRoof servers. Check your internet connection.') {
    super(message);
    this.name = 'NetworkOfflineError';
  }
}

export function isOfflineError(error: unknown): boolean {
  if (error instanceof NetworkOfflineError) {
    return true;
  }
  if (error instanceof TypeError) {
    return true;
  }
  return false;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  requireIdempotency?: boolean;
  authMode?: 'optional' | 'required' | 'none';
  retryOn401?: boolean;
  signal?: AbortSignal;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = `${API_CONFIG.apiBaseUrl}${normalizedPath}`;
  if (!query) {
    return base;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      params.append(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function parseErrorResponse(
  response: Response,
  fallbackCorrelationId: string,
): Promise<ApiError> {
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    rawText = '';
  }

  let parsedJson: unknown = null;
  if (rawText) {
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      parsedJson = null;
    }
  }

  const envelope = ApiErrorEnvelopeSchema.safeParse(parsedJson);
  if (envelope.success) {
    const err = envelope.data.error;
    return new ApiError({
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
      correlationId: err.correlationId,
      details: err.details,
      retryAfterSeconds: err.retryAfterSeconds,
    });
  }

  const retryAfterHeader = response.headers.get('Retry-After');
  const retryAfterSeconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : null;

  return new ApiError({
    message:
      typeof (parsedJson as { message?: unknown } | null)?.message === 'string'
        ? ((parsedJson as { message: string }).message)
        : `Request failed with status ${response.status}`,
    statusCode: response.status,
    code: response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
    correlationId: response.headers.get('X-Correlation-ID') ?? fallbackCorrelationId,
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
  });
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    query,
    headers = {},
    idempotencyKey,
    requireIdempotency = false,
    authMode = 'optional',
    retryOn401 = true,
    signal,
  } = options;

  const url = buildUrl(path, query);
  const correlationId = generateCorrelationId();
  const resolvedIdempotencyKey =
    idempotencyKey ?? (requireIdempotency ? generateUuidV4() : undefined);

  const executeFetch = async (token: string | null): Promise<Response> => {
    const reqHeaders: Record<string, string> = {
      Accept: 'application/json',
      'X-Correlation-ID': correlationId,
      ...headers,
    };

    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (token && authMode !== 'none') {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
    if (resolvedIdempotencyKey) {
      reqHeaders['Idempotency-Key'] = resolvedIdempotencyKey;
    }

    return fetch(url, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  };

  let accessToken = useAuthStore.getState().accessToken;
  if (authMode === 'required' && !accessToken && useAuthStore.getState().refreshToken) {
    accessToken = await useAuthStore.getState().refreshSession();
  }

  let response: Response;
  try {
    response = await executeFetch(accessToken);
    useCartStore.getState().setOffline(false);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    useCartStore.getState().setOffline(true);
    throw new NetworkOfflineError();
  }

  if (
    response.status === 401 &&
    retryOn401 &&
    authMode !== 'none' &&
    !path.includes('/auth/')
  ) {
    const refreshedToken = await useAuthStore.getState().refreshSession();
    if (refreshedToken) {
      try {
        response = await executeFetch(refreshedToken);
        useCartStore.getState().setOffline(false);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        useCartStore.getState().setOffline(true);
        throw new NetworkOfflineError();
      }
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response, correlationId);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
