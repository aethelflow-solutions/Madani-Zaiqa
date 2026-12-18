import {
  OtpRequestBodySchema,
  OtpVerifyBodySchema,
  RefreshTokenBodySchema,
  RegisterPushTokenBodySchema,
  UpdatePreferencesBodySchema,
} from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validationError } from '../../lib/errors.js';
import { createRequireAuthHook } from './auth.middleware.js';
import type { AuthService } from './auth.service.js';

const LogoutBodySchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export function registerAuthRoutes(app: FastifyInstance, authService: AuthService): void {
  const requireAnyUser = createRequireAuthHook(authService);

  app.post('/v1/auth/otp/request', async (request, reply) => {
    const parsed = OtpRequestBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid mobile number payload.', parsed.error);
    }
    const res = await authService.requestOtp(parsed.data.phone, request.ip);
    return reply.status(200).send(res);
  });

  app.post('/v1/auth/otp/verify', async (request, reply) => {
    const parsed = OtpVerifyBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid OTP verification payload.', parsed.error);
    }
    const session = await authService.verifyOtp(parsed.data);
    return reply.status(200).send(session);
  });

  app.post('/v1/auth/refresh', async (request, reply) => {
    const parsed = RefreshTokenBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid refresh token payload.', parsed.error);
    }
    const result = await authService.refreshTokens(parsed.data.refreshToken);
    return reply.status(200).send(result);
  });

  app.post('/v1/auth/logout', { preHandler: requireAnyUser }, async (request, reply) => {
    const parsed = LogoutBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw validationError('Invalid logout payload.', parsed.error);
    }
    authService.logout(request.authUser!.sub, parsed.data.refreshToken);
    return reply.status(200).send({ revoked: true });
  });

  app.get('/v1/me', { preHandler: requireAnyUser }, async (request, reply) => {
    const user = authService.getUserById(request.authUser!.sub);
    return reply.status(200).send(user);
  });

  app.patch('/v1/me/preferences', { preHandler: requireAnyUser }, async (request, reply) => {
    const parsed = UpdatePreferencesBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid preferences update payload.', parsed.error);
    }
    const updated = authService.updatePreferences(request.authUser!.sub, parsed.data);
    return reply.status(200).send(updated);
  });

  app.post('/v1/me/push-tokens', { preHandler: requireAnyUser }, async (request, reply) => {
    const parsed = RegisterPushTokenBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid push token payload.', parsed.error);
    }
    authService.registerPushToken(
      request.authUser!.sub,
      parsed.data.expoPushToken,
      parsed.data.platform,
    );
    return reply.status(201).send({ registered: true });
  });
}
