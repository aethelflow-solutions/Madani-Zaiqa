import { z } from 'zod';

const DEV_DEFAULT_ACCESS_SECRET = 'dev-only-access-secret-replace-in-production-32bytes';
const DEV_DEFAULT_REFRESH_SECRET = 'dev-only-refresh-secret-replace-in-production-32bytes';
const DEV_DEFAULT_OTP_PEPPER = 'dev-only-otp-pepper-replace-in-production-32bytes';
const DEV_DEFAULT_WEBHOOK_SECRET = 'dev-only-razorpay-webhook-secret-replace-in-prod';
const DEV_DEFAULT_AGGREGATOR_SECRET = 'dev-only-aggregator-secret-replace-in-prod-32bytes';

function parseEnvBoolean(defaultVal: boolean) {
  return z.preprocess((val) => {
    if (val === undefined || val === null || val === '') {
      return defaultVal;
    }
    if (typeof val === 'boolean') {
      return val;
    }
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
        return true;
      }
      if (normalized === 'false' || normalized === '0' || normalized === 'no') {
        return false;
      }
    }
    return val;
  }, z.boolean());
}

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  HOST: z.string().min(1).default('0.0.0.0'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:8081,exp://127.0.0.1:8081,http://localhost:3000'),

  DB_DRIVER: z.enum(['sqlite', 'postgres']).default('sqlite'),
  SQLITE_DB_PATH: z.string().min(1).default('./data/kitchenroof.db'),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),

  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  OTP_PEPPER_SECRET: z.string().optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),

  ENABLE_DEV_SIMULATOR: parseEnvBoolean(true),
  EXPOSE_DEV_OTP_PREVIEW: parseEnvBoolean(true),

  RAZORPAY_KEY_ID: z.string().min(1).default('rzp_test_sandbox_key'),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_ZOMATO: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_SWIGGY: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_UBER_EATS: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_DOORDASH: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_ONDC: z.string().optional(),
  AGGREGATOR_WEBHOOK_SECRET_URBANPIPER: z.string().optional(),

  SMS_PROVIDER: z.enum(['sandbox', 'msg91', 'twilio']).default('sandbox'),
  MSG91_AUTH_KEY: z.string().default(''),
  MSG91_DLT_TEMPLATE_ID: z.string().default(''),

  WHATSAPP_PROVIDER: z.enum(['sandbox', 'meta']).default('sandbox'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().default(''),

  PUSH_PROVIDER: z.enum(['sandbox', 'expo']).default('sandbox'),
  EXPO_ACCESS_TOKEN: z.string().default(''),

  MEDIA_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  MEDIA_PUBLIC_BASE_URL: z.string().url().default('http://localhost:4000/uploads'),
  MEDIA_LOCAL_DIR: z.string().min(1).default('./data/uploads'),

  SUPPORT_AUTO_CREDIT_MAX_PAISE: z.coerce.number().int().min(0).default(25_000),
  SUPPORT_AUTO_CREDIT_MAX_PER_30D: z.coerce.number().int().min(0).default(2),
  LOYALTY_EARN_BPS: z.coerce.number().int().min(0).max(5000).default(500),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  HOST: string;
  LOG_LEVEL: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  CORS_ORIGIN: string;
  DB_DRIVER: 'sqlite' | 'postgres';
  SQLITE_DB_PATH: string;
  DATABASE_URL?: string;
  REDIS_URL?: string;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  OTP_PEPPER_SECRET: string;
  ACCESS_TOKEN_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_SECONDS: number;
  ENABLE_DEV_SIMULATOR: boolean;
  EXPOSE_DEV_OTP_PREVIEW: boolean;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
  AGGREGATOR_WEBHOOK_SECRET: string;
  AGGREGATOR_WEBHOOK_SECRET_ZOMATO?: string;
  AGGREGATOR_WEBHOOK_SECRET_SWIGGY?: string;
  AGGREGATOR_WEBHOOK_SECRET_UBER_EATS?: string;
  AGGREGATOR_WEBHOOK_SECRET_DOORDASH?: string;
  AGGREGATOR_WEBHOOK_SECRET_ONDC?: string;
  AGGREGATOR_WEBHOOK_SECRET_URBANPIPER?: string;
  SMS_PROVIDER: 'sandbox' | 'msg91' | 'twilio';
  MSG91_AUTH_KEY: string;
  MSG91_DLT_TEMPLATE_ID: string;
  WHATSAPP_PROVIDER: 'sandbox' | 'meta';
  WHATSAPP_PHONE_NUMBER_ID: string;
  WHATSAPP_ACCESS_TOKEN: string;
  PUSH_PROVIDER: 'sandbox' | 'expo';
  EXPO_ACCESS_TOKEN: string;
  MEDIA_STORAGE_PROVIDER: 'local' | 's3';
  MEDIA_PUBLIC_BASE_URL: string;
  MEDIA_LOCAL_DIR: string;
  SUPPORT_AUTO_CREDIT_MAX_PAISE: number;
  SUPPORT_AUTO_CREDIT_MAX_PER_30D: number;
  LOYALTY_EARN_BPS: number;
}

const INSECURE_DEFAULTS = new Set([
  DEV_DEFAULT_ACCESS_SECRET,
  DEV_DEFAULT_REFRESH_SECRET,
  DEV_DEFAULT_OTP_PEPPER,
  DEV_DEFAULT_WEBHOOK_SECRET,
]);

function isWeakOrDevSecret(secret: string | undefined): boolean {
  if (!secret || secret.trim().length < 32) {
    return true;
  }
  const lower = secret.toLowerCase();
  if (
    INSECURE_DEFAULTS.has(secret) ||
    lower.includes('dev-only') ||
    lower.includes('changeme') ||
    lower.includes('replace-in-prod')
  ) {
    return true;
  }
  return false;
}

/** Validates runtime environment variables and enforces strict production security guards. */
export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = RawEnvSchema.parse(source);
  const isProd = parsed.NODE_ENV === 'production';

  if (isProd) {
    if (isWeakOrDevSecret(parsed.JWT_ACCESS_SECRET)) {
      throw new Error(
        'Production security error: JWT_ACCESS_SECRET must be at least 32 characters and not a dev default.',
      );
    }
    if (isWeakOrDevSecret(parsed.JWT_REFRESH_SECRET)) {
      throw new Error(
        'Production security error: JWT_REFRESH_SECRET must be at least 32 characters and not a dev default.',
      );
    }
    if (isWeakOrDevSecret(parsed.OTP_PEPPER_SECRET)) {
      throw new Error(
        'Production security error: OTP_PEPPER_SECRET must be at least 32 characters and not a dev default.',
      );
    }
    if (isWeakOrDevSecret(parsed.RAZORPAY_WEBHOOK_SECRET)) {
      throw new Error(
        'Production security error: RAZORPAY_WEBHOOK_SECRET must be at least 32 characters and not a dev default.',
      );
    }
    if (parsed.EXPOSE_DEV_OTP_PREVIEW) {
      throw new Error(
        'Production security error: EXPOSE_DEV_OTP_PREVIEW must be false when NODE_ENV=production.',
      );
    }
    if (parsed.ENABLE_DEV_SIMULATOR) {
      throw new Error(
        'Production security error: ENABLE_DEV_SIMULATOR must be false when NODE_ENV=production.',
      );
    }
    if (!parsed.RAZORPAY_KEY_SECRET || parsed.RAZORPAY_KEY_SECRET.trim().length < 16) {
      throw new Error(
        'Production security error: RAZORPAY_KEY_SECRET is required in production (min 16 chars) so checkout cannot silently fall back to sandbox mode.',
      );
    }
    if (!parsed.CORS_ORIGIN.trim()) {
      throw new Error('Production security error: CORS_ORIGIN must be explicitly configured.');
    }
    if (parsed.AGGREGATOR_WEBHOOK_SECRET && isWeakOrDevSecret(parsed.AGGREGATOR_WEBHOOK_SECRET)) {
      throw new Error(
        'Production security error: AGGREGATOR_WEBHOOK_SECRET must be at least 32 characters and not a dev default.',
      );
    }
    if (parsed.DB_DRIVER === 'postgres' && !parsed.DATABASE_URL) {
      throw new Error('Production error: DATABASE_URL is required when DB_DRIVER=postgres.');
    }
  }

  return {
    ...parsed,
    JWT_ACCESS_SECRET: parsed.JWT_ACCESS_SECRET || DEV_DEFAULT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: parsed.JWT_REFRESH_SECRET || DEV_DEFAULT_REFRESH_SECRET,
    OTP_PEPPER_SECRET: parsed.OTP_PEPPER_SECRET || DEV_DEFAULT_OTP_PEPPER,
    RAZORPAY_WEBHOOK_SECRET: parsed.RAZORPAY_WEBHOOK_SECRET || DEV_DEFAULT_WEBHOOK_SECRET,
    AGGREGATOR_WEBHOOK_SECRET: isProd
      ? (parsed.AGGREGATOR_WEBHOOK_SECRET ?? '')
      : (parsed.AGGREGATOR_WEBHOOK_SECRET || DEV_DEFAULT_AGGREGATOR_SECRET),
  };
}
