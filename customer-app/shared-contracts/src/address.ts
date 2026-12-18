import { z } from 'zod';
import { AddressTagSchema } from './common.js';

export const SavedAddressSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  tag: AddressTagSchema,
  label: z.string().min(1).max(60),
  flatRoomFloor: z.string().min(1).max(120),
  buildingHostelName: z.string().min(1).max(120),
  streetLandmark: z.string().min(1).max(160),
  pinCode: z.string().regex(/^\d{6}$/, 'Indian PIN code must be 6 digits'),
  city: z.string().min(1).max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  contactlessInstruction: z.string().max(180).nullable(),
  distanceKm: z.number().nonnegative(),
  isServiceable: z.boolean(),
  isDefault: z.boolean(),
  createdAt: z.string().datetime(),
});
export type SavedAddress = z.infer<typeof SavedAddressSchema>;

export const CreateAddressBodySchema = SavedAddressSchema.omit({
  id: true,
  userId: true,
  distanceKm: true,
  isServiceable: true,
  createdAt: true,
});
export type CreateAddressBody = z.infer<typeof CreateAddressBodySchema>;

export const UpdateAddressBodySchema = CreateAddressBodySchema.partial();
export type UpdateAddressBody = z.infer<typeof UpdateAddressBodySchema>;
