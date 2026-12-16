import { z } from 'zod';

/**
 * Environment validation (fail fast on start). Values never logged.
 * See .env.example for every variable.
 */
const keyEntry = /^[A-Za-z0-9_-]+:[A-Za-z0-9+/]+=*$/;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    APP_ORIGIN: z.string().url(),
    COOKIE_SECURE: z.stringbool().default(true),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(720),
    TOKEN_ENCRYPTION_KEYS: z
      .string()
      .min(1)
      .refine((v) => v.split(',').every((e) => keyEntry.test(e.trim())), 'expected "<keyId>:<base64>" entries'),
    TOKEN_ENCRYPTION_ACTIVE_KEY: z.string().min(1),
    DEV_LOGIN_ENABLED: z.stringbool().default(false),
    // S3-compatible object storage: Cloudflare R2 in production, RustFS locally (SPECS §10).
    S3_ENDPOINT: z.string().url(),
    /** Host the browser uses for presigned URLs, if it differs from S3_ENDPOINT (docker compose). */
    S3_PUBLIC_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
    /** Dev/test only: create the bucket and its CORS rule on start. */
    S3_AUTO_CREATE_BUCKET: z.stringbool().default(false),
    STORAGE_QUOTA_BYTES: z.coerce.number().int().min(1).default(2 * 1024 ** 3),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.DEV_LOGIN_ENABLED) {
      ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN_ENABLED'], message: 'dev login must be off in production' });
    }
    if (env.NODE_ENV === 'production' && env.S3_AUTO_CREATE_BUCKET) {
      ctx.addIssue({ code: 'custom', path: ['S3_AUTO_CREATE_BUCKET'], message: 'bucket must be provisioned, not auto-created, in production' });
    }
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'secure cookies are required in production' });
    }
    const ids = env.TOKEN_ENCRYPTION_KEYS.split(',').map((e) => e.trim().split(':')[0]);
    if (!ids.includes(env.TOKEN_ENCRYPTION_ACTIVE_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['TOKEN_ENCRYPTION_ACTIVE_KEY'], message: 'active key id not in TOKEN_ENCRYPTION_KEYS' });
    }
  });

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  redisUrl: string;
  appOrigin: string;
  cookieSecure: boolean;
  sessionTtlHours: number;
  tokenKeys: Map<string, Buffer>;
  activeTokenKeyId: string;
  devLoginEnabled: boolean;
  s3: {
    endpoint: string;
    publicEndpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
    autoCreateBucket: boolean;
  };
  storageQuotaBytes: number;
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Report variable names and rules only, never values.
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`);
    throw new ConfigError(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
  const e = parsed.data;
  const tokenKeys = new Map<string, Buffer>();
  for (const entry of e.TOKEN_ENCRYPTION_KEYS.split(',')) {
    const [id, b64] = entry.trim().split(':');
    const key = Buffer.from(b64, 'base64');
    if (key.length !== 32) throw new ConfigError(`Invalid configuration:\n- TOKEN_ENCRYPTION_KEYS: key "${id}" must be 32 bytes`);
    tokenKeys.set(id, key);
  }
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    appOrigin: e.APP_ORIGIN,
    cookieSecure: e.COOKIE_SECURE,
    sessionTtlHours: e.SESSION_TTL_HOURS,
    tokenKeys,
    activeTokenKeyId: e.TOKEN_ENCRYPTION_ACTIVE_KEY,
    devLoginEnabled: e.DEV_LOGIN_ENABLED,
    s3: {
      endpoint: e.S3_ENDPOINT,
      publicEndpoint: e.S3_PUBLIC_ENDPOINT ?? e.S3_ENDPOINT,
      region: e.S3_REGION,
      bucket: e.S3_BUCKET,
      accessKeyId: e.S3_ACCESS_KEY_ID,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY,
      forcePathStyle: e.S3_FORCE_PATH_STYLE,
      autoCreateBucket: e.S3_AUTO_CREATE_BUCKET,
    },
    storageQuotaBytes: e.STORAGE_QUOTA_BYTES,
  };
}
