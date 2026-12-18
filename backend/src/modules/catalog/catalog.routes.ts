import { AllergenSchema, SpiceLevelSchema } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, validationError } from '../../lib/errors.js';
import { clampLimit } from '../../lib/pagination.js';
import type { CatalogFilterInput, CatalogService } from './catalog.service.js';

const MenuFiltersQuerySchema = z.object({
  vegOnly: z.enum(['true', 'false']).optional(),
  veganOnly: z.enum(['true', 'false']).optional(),
  halalOnly: z.enum(['true', 'false']).optional(),
  highProteinOnly: z.enum(['true', 'false']).optional(),
  spiceLevel: SpiceLevelSchema.optional(),
  excludeAllergens: z.string().optional(),
});

function parseCatalogFilters(raw: z.infer<typeof MenuFiltersQuerySchema>): CatalogFilterInput {
  const excludeAllergens: z.infer<typeof AllergenSchema>[] = [];
  if (raw.excludeAllergens) {
    for (const token of raw.excludeAllergens.split(',').map((s) => s.trim()).filter(Boolean)) {
      const parsed = AllergenSchema.safeParse(token);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', `Invalid allergen filter: ${token}`, 422);
      }
      excludeAllergens.push(parsed.data);
    }
  }
  return {
    vegOnly: raw.vegOnly === 'true',
    veganOnly: raw.veganOnly === 'true',
    halalOnly: raw.halalOnly === 'true',
    highProteinOnly: raw.highProteinOnly === 'true',
    spiceLevel: raw.spiceLevel,
    excludeAllergens,
  };
}

export function registerCatalogRoutes(app: FastifyInstance, catalogService: CatalogService): void {
  app.get('/v1/catalog/home', async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string };
    const data = catalogService.getHomeCatalog(query.kitchenId || 'kitchen_blr_01');
    return reply.status(200).send(data);
  });

  app.get('/v1/brands/:slug/menu', async (request, reply) => {
    const params = request.params as { slug: string };
    const parsedQuery = MenuFiltersQuerySchema.safeParse(request.query ?? {});
    if (!parsedQuery.success) {
      throw validationError('Invalid menu filter query parameters.', parsedQuery.error);
    }
    const filters = parseCatalogFilters(parsedQuery.data);
    const menu = catalogService.getBrandMenu(params.slug, filters);
    return reply.status(200).send(menu);
  });

  app.get('/v1/menu/search', async (request, reply) => {
    const SearchQuerySchema = MenuFiltersQuerySchema.extend({
      q: z.string().optional(),
      brandSlug: z.string().optional(),
      kitchenId: z.string().optional(),
      cursor: z.string().optional(),
      limit: z.coerce.number().int().optional(),
    });
    const parsedQuery = SearchQuerySchema.safeParse(request.query ?? {});
    if (!parsedQuery.success) {
      throw validationError('Invalid search query parameters.', parsedQuery.error);
    }

    const q = parsedQuery.data.q?.trim();
    const filters = parseCatalogFilters(parsedQuery.data);
    const hasFilter = Boolean(
      filters.vegOnly ||
        filters.veganOnly ||
        filters.halalOnly ||
        filters.highProteinOnly ||
        filters.spiceLevel ||
        (filters.excludeAllergens && filters.excludeAllergens.length > 0) ||
        parsedQuery.data.brandSlug,
    );

    if (q && q.length > 0 && q.length < 2 && !hasFilter) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Search query q must be at least 2 characters unless filters are active.',
        422,
      );
    }

    const limit = clampLimit(parsedQuery.data.limit, 20, 50);
    const result = catalogService.searchMenu({
      q,
      brandSlug: parsedQuery.data.brandSlug,
      kitchenId: parsedQuery.data.kitchenId,
      filters,
      cursor: parsedQuery.data.cursor,
      limit,
    });
    return reply.status(200).send(result);
  });
}
