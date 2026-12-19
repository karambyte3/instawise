import { randomBytes } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import sharp from 'sharp';

import { TokenCipher } from '../crypto/token-cipher.js';
import { StorageService } from '../media/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { APP_SECRET, type FakeMeta } from './fake-meta-publish.js';

/** Environment for publishing tests: Meta app pointed at the fake, short waits and leases. */
export function publishEnv(fake: FakeMeta, extra: Record<string, string> = {}): Record<string, string> {
  return {
    INSTAGRAM_APP_ID: '123456',
    INSTAGRAM_APP_SECRET: APP_SECRET,
    INSTAGRAM_LOGIN_CONFIG_ID: '987654321',
    INSTAGRAM_REDIRECT_URI: 'https://api.example.test/auth/instagram/callback',
    INSTAGRAM_OAUTH_BASE: fake.base,
    INSTAGRAM_GRAPH_BASE: fake.base,
    DEV_LOGIN_ENABLED: 'true',
    PUBLISH_POLL_BASE_MS: '20',
    PUBLISH_RETRY_BASE_MS: '20',
    PUBLISH_LEASE_MS: '3000',
    PUBLISH_SWEEP_MS: '300',
    PUBLISH_MEDIA_URL_TTL_SEC: '600',
    ...extra,
  };
}

/** Gives a user an Instagram connection with an encrypted token (as a real login would). */
export async function connectInstagram(app: INestApplication, userId: string): Promise<string> {
  const prisma = app.get(PrismaService);
  const cipher = app.get(TokenCipher);
  const igId = `1784${Date.now()}${randomBytes(2).toString('hex')}`;
  const c = await prisma.instagramConnection.create({ data: { userId, remoteAccountId: igId, encryptedToken: 'pending', scopes: [] } });
  await prisma.instagramConnection.update({ where: { id: c.id }, data: { encryptedToken: cipher.encrypt(`tok-${igId}`, c.id) } });
  await prisma.profile.updateMany({ where: { ownerId: userId }, data: { remoteAccountId: igId } });
  return igId;
}

/** A real JPEG uploaded to storage and registered as a verified asset. */
export async function uploadImage(app: INestApplication, ownerId: string, width = 1200, height = 1200): Promise<string> {
  const bytes = await sharp({ create: { width, height, channels: 3, background: { r: (width * 7) % 255, g: 120, b: (height * 3) % 255 } } })
    .jpeg()
    .toBuffer();
  const key = `uploads/${ownerId}/${randomBytes(6).toString('hex')}.jpg`;
  await app.get(StorageService).put(key, bytes, 'image/jpeg');
  const a = await app.get(PrismaService).mediaAsset.create({
    data: { ownerId, kind: 'image', objectKey: key, mimeType: 'image/jpeg', width, height, sizeBytes: BigInt(bytes.length), uploadState: 'verified' },
  });
  return a.id;
}

/** An MP4-looking file (the fake only checks that it can be downloaded). */
export async function uploadVideo(app: INestApplication, ownerId: string, durationSec = 12): Promise<string> {
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), randomBytes(256)]);
  const key = `uploads/${ownerId}/${randomBytes(6).toString('hex')}.mp4`;
  await app.get(StorageService).put(key, bytes, 'video/mp4');
  const a = await app.get(PrismaService).mediaAsset.create({
    data: { ownerId, kind: 'video', objectKey: key, mimeType: 'video/mp4', width: 1080, height: 1920, durationSec, sizeBytes: BigInt(bytes.length), uploadState: 'verified' },
  });
  return a.id;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `check` until it returns a truthy value or the time runs out. */
export async function waitFor<T>(check: () => Promise<T | null | undefined | false>, timeoutMs = 15_000, stepMs = 100): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out waiting');
    await sleep(stepMs);
  }
}
