import { z } from 'zod';
import { PrepStationSchema } from './common.js';

export const UserRoleSchema = z.enum(['CUSTOMER', 'KDS_OPERATOR', 'SUPPORT_ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const IndianPhoneSchema = z
  .string()
  .regex(/^\+91[6-9]\d{9}$/, 'Must be normalized Indian mobile (+91XXXXXXXXXX)');
export type IndianPhone = z.infer<typeof IndianPhoneSchema>;

export const OtpRequestBodySchema = z.object({
  phone: z.string().min(10).max(18),
});
export type OtpRequestBody = z.infer<typeof OtpRequestBodySchema>;

export const OtpRequestResponseSchema = z.object({
  challengeId: z.string().min(1),
  phoneE164: IndianPhoneSchema,
  expiresInSeconds: z.number().int().positive(),
  resendAfterSeconds: z.number().int().nonnegative(),
  /** Strictly omitted when NODE_ENV=production or EXPOSE_DEV_OTP_PREVIEW=false. */
  devOtpPreview: z.string().length(6).optional(),
});
export type OtpRequestResponse = z.infer<typeof OtpRequestResponseSchema>;

export const OtpVerifyBodySchema = z.object({
  challengeId: z.string().min(1),
  phone: z.string().min(10).max(18),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  deviceInfo: z.string().max(120).optional(),
});
export type OtpVerifyBody = z.infer<typeof OtpVerifyBodySchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  phoneE164: IndianPhoneSchema,
  name: z.string().nullable(),
  email: z.string().email().nullable(),
  role: UserRoleSchema,
  assignedKitchenId: z.string().nullable(),
  assignedPrepStation: PrepStationSchema.nullable(),
  whatsappOptIn: z.boolean(),
  pushOptIn: z.boolean(),
  createdAt: z.string().datetime(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresInSeconds: z.number().int().positive(),
  refreshExpiresInSeconds: z.number().int().positive(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const AuthSessionResponseSchema = z.object({
  user: AuthUserSchema,
  tokens: AuthTokensSchema,
  isNewUser: z.boolean(),
});
export type AuthSessionResponse = z.infer<typeof AuthSessionResponseSchema>;

export const RefreshTokenBodySchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenBody = z.infer<typeof RefreshTokenBodySchema>;

export const UpdatePreferencesBodySchema = z.object({
  name: z.string().trim().min(1).max(80).nullable().optional(),
  email: z.string().trim().email().nullable().optional(),
  whatsappOptIn: z.boolean().optional(),
  pushOptIn: z.boolean().optional(),
});
export type UpdatePreferencesBody = z.infer<typeof UpdatePreferencesBodySchema>;

export const RegisterPushTokenBodySchema = z.object({
  expoPushToken: z.string().min(8).max(256),
  platform: z.enum(['ios', 'android', 'web']),
});
export type RegisterPushTokenBody = z.infer<typeof RegisterPushTokenBodySchema>;
