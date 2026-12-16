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
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.DEV_LOGIN_ENABLED) {
      ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN_ENABLED'], message: 'dev login must be off in production' });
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
  };
}
