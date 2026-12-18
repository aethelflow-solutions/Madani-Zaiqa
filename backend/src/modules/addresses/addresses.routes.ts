import { randomUUID } from 'node:crypto';
import {
  type AddressTag,
  CreateAddressBodySchema,
  type SavedAddress,
  UpdateAddressBodySchema,
} from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../../db/client.js';
import { AppError, validationError } from '../../lib/errors.js';
import { haversineDistanceKm } from '../../lib/geo.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { CatalogService } from '../catalog/catalog.service.js';

interface AddressRow {
  id: string;
  user_id: string;
  tag: AddressTag;
  label: string;
  flat_room_floor: string;
  building_hostel_name: string;
  street_landmark: string;
  pin_code: string;
  city: string;
  lat: number;
  lng: number;
  contactless_instruction: string | null;
  distance_km: number;
  is_serviceable: number;
  is_default: number;
  created_at: string;
  updated_at: string;
}

function mapAddressRow(row: AddressRow): SavedAddress {
  return {
    id: row.id,
    userId: row.user_id,
    tag: row.tag,
    label: row.label,
    flatRoomFloor: row.flat_room_floor,
    buildingHostelName: row.building_hostel_name,
    streetLandmark: row.street_landmark,
    pinCode: row.pin_code,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    contactlessInstruction: row.contactless_instruction,
    distanceKm: row.distance_km,
    isServiceable: row.is_serviceable === 1,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
  };
}

export function registerAddressRoutes(
  app: FastifyInstance,
  db: DbClient,
  catalogService: CatalogService,
  authService: AuthService,
): void {
  const requireCustomer = createRequireAuthHook(authService, ['CUSTOMER']);

  app.get('/v1/addresses', { preHandler: requireCustomer }, async (request, reply) => {
    const rows = db.queryAll<AddressRow>(
      `SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC`,
      [request.authUser!.sub],
    );
    return reply.status(200).send({ addresses: rows.map(mapAddressRow) });
  });

  app.post('/v1/addresses', { preHandler: requireCustomer }, async (request, reply) => {
    const parsed = CreateAddressBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid address payload.', parsed.error);
    }

    const pod = catalogService.getKitchenPod('kitchen_blr_01');
    const distanceKm = haversineDistanceKm(pod.lat, pod.lng, parsed.data.lat, parsed.data.lng);
    const isServiceable = distanceKm <= pod.service_radius_km ? 1 : 0;
    const nowIso = new Date().toISOString();
    const id = `addr_${randomUUID()}`;

    db.withTransaction((tx) => {
      if (parsed.data.isDefault) {
        tx.execute(`UPDATE addresses SET is_default = 0 WHERE user_id = ?`, [
          request.authUser!.sub,
        ]);
      }
      tx.execute(
        `INSERT INTO addresses (
          id, user_id, tag, label, flat_room_floor, building_hostel_name, street_landmark,
          pin_code, city, lat, lng, contactless_instruction, distance_km, is_serviceable,
          is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          request.authUser!.sub,
          parsed.data.tag,
          parsed.data.label,
          parsed.data.flatRoomFloor,
          parsed.data.buildingHostelName,
          parsed.data.streetLandmark,
          parsed.data.pinCode,
          parsed.data.city,
          parsed.data.lat,
          parsed.data.lng,
          parsed.data.contactlessInstruction,
          distanceKm,
          isServiceable,
          parsed.data.isDefault ? 1 : 0,
          nowIso,
          nowIso,
        ],
      );
    });

    const created = db.queryOne<AddressRow>(`SELECT * FROM addresses WHERE id = ?`, [id])!;
    return reply.status(201).send({ address: mapAddressRow(created) });
  });

  app.patch('/v1/addresses/:id', { preHandler: requireCustomer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = db.queryOne<AddressRow>(`SELECT * FROM addresses WHERE id = ?`, [id]);
    if (!existing) {
      throw new AppError('ADDRESS_NOT_FOUND', 'Address not found.', 404);
    }
    if (existing.user_id !== request.authUser!.sub) {
      throw new AppError('FORBIDDEN', 'Cannot edit another user address.', 403);
    }

    const parsed = UpdateAddressBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid address update payload.', parsed.error);
    }

    const nextLat = parsed.data.lat ?? existing.lat;
    const nextLng = parsed.data.lng ?? existing.lng;
    const pod = catalogService.getKitchenPod('kitchen_blr_01');
    const distanceKm = haversineDistanceKm(pod.lat, pod.lng, nextLat, nextLng);
    const isServiceable = distanceKm <= pod.service_radius_km ? 1 : 0;
    const nowIso = new Date().toISOString();

    db.withTransaction((tx) => {
      if (parsed.data.isDefault) {
        tx.execute(`UPDATE addresses SET is_default = 0 WHERE user_id = ?`, [
          request.authUser!.sub,
        ]);
      }
      tx.execute(
        `UPDATE addresses SET
          tag = ?, label = ?, flat_room_floor = ?, building_hostel_name = ?,
          street_landmark = ?, pin_code = ?, city = ?, lat = ?, lng = ?,
          contactless_instruction = ?, distance_km = ?, is_serviceable = ?,
          is_default = ?, updated_at = ?
         WHERE id = ?`,
        [
          parsed.data.tag ?? existing.tag,
          parsed.data.label ?? existing.label,
          parsed.data.flatRoomFloor ?? existing.flat_room_floor,
          parsed.data.buildingHostelName ?? existing.building_hostel_name,
          parsed.data.streetLandmark ?? existing.street_landmark,
          parsed.data.pinCode ?? existing.pin_code,
          parsed.data.city ?? existing.city,
          nextLat,
          nextLng,
          parsed.data.contactlessInstruction !== undefined
            ? parsed.data.contactlessInstruction
            : existing.contactless_instruction,
          distanceKm,
          isServiceable,
          parsed.data.isDefault !== undefined
            ? parsed.data.isDefault
              ? 1
              : 0
            : existing.is_default,
          nowIso,
          id,
        ],
      );
    });

    const updated = db.queryOne<AddressRow>(`SELECT * FROM addresses WHERE id = ?`, [id])!;
    return reply.status(200).send({ address: mapAddressRow(updated) });
  });

  app.delete('/v1/addresses/:id', { preHandler: requireCustomer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = db.queryOne<AddressRow>(`SELECT * FROM addresses WHERE id = ?`, [id]);
    if (!existing) {
      throw new AppError('ADDRESS_NOT_FOUND', 'Address not found.', 404);
    }
    if (existing.user_id !== request.authUser!.sub) {
      throw new AppError('FORBIDDEN', 'Cannot delete another user address.', 403);
    }
    db.execute(`DELETE FROM addresses WHERE id = ?`, [id]);
    return reply.status(200).send({ deleted: true });
  });
}
