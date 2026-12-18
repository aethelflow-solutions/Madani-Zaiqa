import type { ApiErrorCode, ApiErrorEnvelope } from '@kitchenroof/shared-contracts';
import { z, type ZodError } from 'zod';

export class AppError extends Error {
  public readonly code: ApiErrorCode;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;
  public readonly retryAfterSeconds?: number | null;

  constructor(
    code: ApiErrorCode,
    message: string,
    statusCode: number,
    options?: {
      details?: Record<string, unknown>;
      retryAfterSeconds?: number | null;
    },
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function validationError(message: string, error: ZodError): AppError {
  return new AppError('VALIDATION_ERROR', message, 422, {
    details: { issues: z.flattenError(error) },
  });
}

export function buildErrorEnvelope(
  error: {
    code: ApiErrorCode;
    message: string;
    statusCode: number;
    details?: Record<string, unknown>;
    retryAfterSeconds?: number | null;
  },
  correlationId: string,
): ApiErrorEnvelope {
  return {
    error: {
      code: error.code,
      message: error.message,
      statusCode: error.statusCode,
      correlationId,
      ...(error.details !== undefined ? { details: error.details } : {}),
      ...(error.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : {}),
    },
  };
}
