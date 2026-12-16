import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';

import { createApp } from '../app.factory.js';
import { loadConfig } from '../config/env.js';

/** Test environment: real PostgreSQL, Redis and S3-compatible storage (RustFS locally/CI). */
export const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://feedplanner:feedplanner@localhost:5432/feedplanner',
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  APP_ORIGIN: 'http://localhost:8081',
  COOKIE_SECURE: 'false',
  TOKEN_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  TOKEN_ENCRYPTION_ACTIVE_KEY: 'k1',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
  S3_BUCKET: process.env.S3_BUCKET ?? 'feedplanner-test',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'devaccesskey',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'devsecretkey123',
  S3_REGION: process.env.S3_REGION ?? 'us-east-1',
  S3_FORCE_PATH_STYLE: 'true',
  S3_AUTO_CREATE_BUCKET: 'true',
  STORAGE_QUOTA_BYTES: String(5 * 1024 ** 2),
};

export interface Client {
  cookie: string;
  csrf: string;
  userId: string;
}

export type CallInit = RequestInit & { as?: Client; csrf?: string | null; json?: unknown };

export async function startTestApi(extra: Record<string, string> = {}) {
  const app: INestApplication = await createApp(loadConfig({ ...testEnv, ...extra }), process.env.TEST_LOG ? {} : { logger: false });
  await app.listen(0);
  const url = (await app.getUrl()).replace('[::1]', 'localhost');

  const call = (path: string, init: CallInit = {}) => {
    const headers = new Headers(init.headers);
    if (init.as) headers.set('cookie', init.as.cookie);
    const csrf = init.csrf === undefined ? init.as?.csrf : init.csrf;
    if (csrf) headers.set('x-csrf-token', csrf);
    let body = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers.set('content-type', 'application/json');
    } else if (body) headers.set('content-type', 'application/json');
    return fetch(url + path, { ...init, body, headers });
  };

  const json = async <T = any>(path: string, init: CallInit = {}, expected = 200): Promise<T> => {
    const res = await call(path, init);
    const text = await res.text();
    assert.equal(res.status, expected, `${init.method ?? 'GET'} ${path}: ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };

  const login = async (fixture: string): Promise<Client> => {
    const res = await call('/auth/dev-login', { method: 'POST', json: { fixture } });
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    const body = (await res.json()) as { csrfToken: string; userId: string };
    return { cookie: setCookie.split(';')[0], csrf: body.csrfToken, userId: body.userId };
  };

  return { app, url, call, json, login };
}

export const runId = () => randomBytes(4).toString('hex');

/** Smallest valid JPEG header bytes followed by padding: enough for type sniffing. */
export function fakeJpeg(size = 64): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
}
