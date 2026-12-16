import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import { ConfigError, loadConfig } from './env.js';

const base = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  APP_ORIGIN: 'http://localhost:8081',
  TOKEN_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  TOKEN_ENCRYPTION_ACTIVE_KEY: 'k1',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET: 'media',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
};

test('loads a valid configuration with safe defaults', () => {
  const c = loadConfig(base);
  assert.equal(c.port, 3000);
  assert.equal(c.cookieSecure, true);
  assert.equal(c.devLoginEnabled, false);
  assert.equal(c.tokenKeys.get('k1')?.length, 32);
});

test('fails fast on missing variables without echoing values', () => {
  const { DATABASE_URL: _, ...rest } = base;
  assert.throws(() => loadConfig(rest), (e: unknown) => e instanceof ConfigError && /DATABASE_URL/.test(e.message));
  try {
    loadConfig({ ...base, TOKEN_ENCRYPTION_ACTIVE_KEY: 'missing' });
  } catch (e) {
    assert.ok(!(e as Error).message.includes(base.TOKEN_ENCRYPTION_KEYS.split(':')[1]));
  }
});

test('refuses dev login and insecure cookies in production', () => {
  assert.throws(() => loadConfig({ ...base, NODE_ENV: 'production', DEV_LOGIN_ENABLED: 'true' }), /DEV_LOGIN_ENABLED/);
  assert.throws(() => loadConfig({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' }), /COOKIE_SECURE/);
  assert.throws(() => loadConfig({ ...base, NODE_ENV: 'production', S3_AUTO_CREATE_BUCKET: 'true' }), /S3_AUTO_CREATE_BUCKET/);
  assert.doesNotThrow(() => loadConfig({ ...base, NODE_ENV: 'production' }));
});

test('rejects encryption keys that are not 32 bytes', () => {
  assert.throws(() => loadConfig({ ...base, TOKEN_ENCRYPTION_KEYS: `k1:${randomBytes(16).toString('base64')}` }), /32 bytes/);
});

test('treats empty values as unset (Instagram stays disabled)', () => {
  const c = loadConfig({ ...base, INSTAGRAM_APP_ID: '', INSTAGRAM_APP_SECRET: '', INSTAGRAM_REDIRECT_URI: '', S3_PUBLIC_ENDPOINT: '' });
  assert.equal(c.instagram.app, null);
});
