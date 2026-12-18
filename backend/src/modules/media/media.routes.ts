import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MediaAdapter } from '../../adapters/media.js';
import { AppError, validationError } from '../../lib/errors.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';

const UploadMediaBodySchema = z.object({
  filename: z.string().min(1).max(120),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64Data: z.string().min(8).max(7_500_000),
});

export function registerMediaRoutes(
  app: FastifyInstance,
  mediaAdapter: MediaAdapter,
  authService: AuthService,
): void {
  const requireAnyAuth = createRequireAuthHook(authService);

  app.post(
    '/v1/media/upload',
    { preHandler: requireAnyAuth, bodyLimit: 8 * 1024 * 1024 },
    async (request, reply) => {
    const parsed = UploadMediaBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid media upload payload.', parsed.error);
    }
    const saved = mediaAdapter.saveBase64Image(parsed.data);
    return reply.status(201).send({
      mediaId: saved.mediaId,
      url: saved.url,
    });
  });

  app.get('/uploads/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    const file = mediaAdapter.readLocalFile(filename);
    if (!file) {
      throw new AppError('NOT_FOUND', 'Media file not found.', 404);
    }
    return reply
      .header('Content-Type', file.mimeType)
      .header('Cache-Control', 'private, max-age=3600')
      .header('Content-Security-Policy', "default-src 'none'")
      .header('X-Content-Type-Options', 'nosniff')
      .status(200)
      .send(file.buffer);
  });
}
