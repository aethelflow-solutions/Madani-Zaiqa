import type { UserRole } from '@kitchenroof/shared-contracts';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { AccessTokenClaims, AuthService } from './auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AccessTokenClaims;
  }
}

export function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

export function createOptionalAuthHook(authService: AuthService): preHandlerHookHandler {
  return async (request) => {
    const token = extractBearerToken(request);
    if (!token) {
      return;
    }
    request.authUser = await authService.verifyAccessToken(token);
  };
}

export function createRequireAuthHook(
  authService: AuthService,
  allowedRoles?: UserRole[],
): preHandlerHookHandler {
  return async (request) => {
    const token = extractBearerToken(request);
    if (!token) {
      throw new AppError('UNAUTHORIZED', 'Authentication bearer token required.', 401);
    }
    const claims = await authService.verifyAccessToken(token);
    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(claims.role)) {
      throw new AppError(
        'FORBIDDEN',
        `Role ${claims.role} is not authorized to access this resource.`,
        403,
      );
    }
    request.authUser = claims;
  };
}
