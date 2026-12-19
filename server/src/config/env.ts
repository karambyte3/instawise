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
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(2160),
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
    // Instagram through Meta's Unified login (SPECS §8). Optional: without them sign-in is off.
    /** Meta App ID (App settings > Basic). */
    INSTAGRAM_APP_ID: z.string().regex(/^\d+$/).optional(),
    /** Meta App secret (App settings > Basic). */
    INSTAGRAM_APP_SECRET: z.string().min(16).optional(),
    /** Configuration ID from Facebook Login for Business > Configurations. */
    INSTAGRAM_LOGIN_CONFIG_ID: z.string().regex(/^\d+$/).optional(),
    /** Must match a redirect URI registered in the Meta app exactly. */
    INSTAGRAM_REDIRECT_URI: z.string().url().optional(),
    INSTAGRAM_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v26.0'),
    /** Overridable only so tests can point at a fake Meta server. */
    INSTAGRAM_OAUTH_BASE: z.string().url().default('https://www.facebook.com'),
    INSTAGRAM_GRAPH_BASE: z.string().url().default('https://graph.facebook.com'),
    /** Maximum media items imported per sync (pagination stops there). */
    INSTAGRAM_IMPORT_LIMIT: z.coerce.number().int().min(1).max(10000).default(500),
    // Publishing worker (SPECS §12). Defaults suit production; tests shorten them.
    /** How often the worker looks for due posts and stalled attempts in PostgreSQL. */
    PUBLISH_SWEEP_MS: z.coerce.number().int().min(100).max(600_000).default(5_000),
    /** A worker owns an attempt this long; if it dies, another worker resumes after it. */
    PUBLISH_LEASE_MS: z.coerce.number().int().min(500).max(3_600_000).default(10 * 60_000),
    /** First wait between container status checks (doubles, capped at 60 s). */
    PUBLISH_POLL_BASE_MS: z.coerce.number().int().min(10).max(60_000).default(5_000),
    /** Give up waiting for Meta to process a container after this long. */
    PUBLISH_POLL_MAX_MS: z.coerce.number().int().min(100).max(3_600_000).default(15 * 60_000),
    /** First wait before retrying a transient failure (doubles each time). */
    PUBLISH_RETRY_BASE_MS: z.coerce.number().int().min(10).max(3_600_000).default(60_000),
    PUBLISH_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    /** A scheduled post not published this long after its time raises an overdue alert. */
    PUBLISH_OVERDUE_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(10 * 60_000),
    /** Lifetime of the presigned URLs Meta downloads the media from (must cover processing). */
    PUBLISH_MEDIA_URL_TTL_SEC: z.coerce.number().int().min(300).max(7 * 86400).default(6 * 3600),
    // Web Push (optional, SPECS §7). Generate once with `npx web-push generate-vapid-keys`.
    VAPID_PUBLIC_KEY: z.string().min(20).optional(),
    VAPID_PRIVATE_KEY: z.string().min(20).optional(),
    /** mailto: or https: contact for push services. */
    VAPID_SUBJECT: z.string().regex(/^(mailto:|https:)/).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.DEV_LOGIN_ENABLED) {
      ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN_ENABLED'], message: 'dev login must be off in production' });
    }
    if (env.NODE_ENV === 'production' && env.S3_AUTO_CREATE_BUCKET) {
      ctx.addIssue({ code: 'custom', path: ['S3_AUTO_CREATE_BUCKET'], message: 'bucket must be provisioned, not auto-created, in production' });
    }
    const ig = [env.INSTAGRAM_APP_ID, env.INSTAGRAM_APP_SECRET, env.INSTAGRAM_LOGIN_CONFIG_ID, env.INSTAGRAM_REDIRECT_URI];
    if (ig.some(Boolean) && !ig.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['INSTAGRAM_APP_ID'],
        message: 'set INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, INSTAGRAM_LOGIN_CONFIG_ID and INSTAGRAM_REDIRECT_URI together',
      });
    }
    if (env.NODE_ENV === 'production') {
      for (const key of ['INSTAGRAM_OAUTH_BASE', 'INSTAGRAM_GRAPH_BASE'] as const) {
        if (!env[key].startsWith('https://')) ctx.addIssue({ code: 'custom', path: [key], message: 'must be https in production' });
      }
    }
    const vapid = [env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT];
    if (vapid.some(Boolean) && !vapid.every(Boolean)) {
      ctx.addIssue({ code: 'custom', path: ['VAPID_PUBLIC_KEY'], message: 'set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together' });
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
  instagram: {
    /** Null when the Meta app is not configured. */
    app: { appId: string; appSecret: string; configId: string; redirectUri: string } | null;
    graphVersion: string;
    oauthBase: string;
    graphBase: string;
    importLimit: number;
  };
  publishing: {
    sweepMs: number;
    leaseMs: number;
    pollBaseMs: number;
    pollMaxMs: number;
    retryBaseMs: number;
    maxAttempts: number;
    overdueMs: number;
    mediaUrlTtlSec: number;
  };
  /** Null when Web Push is not configured (in-app history still works). */
  vapid: { publicKey: string; privateKey: string; subject: string } | null;
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // An empty value (KEY= in .env or compose) means "not set", so optional settings stay optional.
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = EnvSchema.safeParse(present);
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
    instagram: {
      app:
        e.INSTAGRAM_APP_ID && e.INSTAGRAM_APP_SECRET && e.INSTAGRAM_LOGIN_CONFIG_ID && e.INSTAGRAM_REDIRECT_URI
          ? {
              appId: e.INSTAGRAM_APP_ID,
              appSecret: e.INSTAGRAM_APP_SECRET,
              configId: e.INSTAGRAM_LOGIN_CONFIG_ID,
              redirectUri: e.INSTAGRAM_REDIRECT_URI,
            }
          : null,
      graphVersion: e.INSTAGRAM_GRAPH_VERSION,
      oauthBase: e.INSTAGRAM_OAUTH_BASE,
      graphBase: e.INSTAGRAM_GRAPH_BASE,
      importLimit: e.INSTAGRAM_IMPORT_LIMIT,
    },
    publishing: {
      sweepMs: e.PUBLISH_SWEEP_MS,
      leaseMs: e.PUBLISH_LEASE_MS,
      pollBaseMs: e.PUBLISH_POLL_BASE_MS,
      pollMaxMs: e.PUBLISH_POLL_MAX_MS,
      retryBaseMs: e.PUBLISH_RETRY_BASE_MS,
      maxAttempts: e.PUBLISH_MAX_ATTEMPTS,
      overdueMs: e.PUBLISH_OVERDUE_MS,
      mediaUrlTtlSec: e.PUBLISH_MEDIA_URL_TTL_SEC,
    },
    vapid:
      e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY && e.VAPID_SUBJECT
        ? { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY, subject: e.VAPID_SUBJECT }
        : null,
  };
}
