import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import type { MediaAsset, Post } from '../generated/prisma/client.js';
import { StorageService } from '../media/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PUBLISH_LIMITS } from './publish-rules.js';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ASPECTS: Record<string, number> = { '4:5': 4 / 5, '1:1': 1, '1.91:1': 1.91 };

/** One item Meta should fetch: a publish-ready JPEG or the source video. */
export interface PreparedItem {
  kind: 'image' | 'video';
  url: string;
}

export interface PreparedMedia {
  items: PreparedItem[];
  /** Reels: custom cover image, or a frame offset in ms. */
  coverUrl?: string;
  thumbOffsetMs?: number;
}

/** A source file is broken or unreadable: the user must replace it (permanent failure). */
export class MediaPrepError extends Error {}

/**
 * Publish-ready media (SPECS §12 step 3, §10 media storage). Photos are cropped to the planned
 * feed crop and encoded as JPEG (Instagram accepts JPEG only); videos are sent as uploaded.
 * Derivatives are stored next to the originals (role "derivative", purpose "publish") and reused
 * by retries; originals are never changed. Meta gets presigned URLs that expire after
 * PUBLISH_MEDIA_URL_TTL_SEC.
 */
@Injectable()
export class MediaPreparer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async prepare(post: Post, assets: Map<string, MediaAsset>): Promise<PreparedMedia> {
    const ttl = this.config.publishing.mediaUrlTtlSec;
    const url = (key: string) => this.storage.externalFetchUrl(key, ttl);

    if (post.kind === 'reel') {
      const video = assets.get(post.mediaIds[0]!)!;
      const out: PreparedMedia = { items: [{ kind: 'video', url: await url(video.objectKey) }] };
      if (post.coverAssetId) {
        const cover = await this.prisma.mediaAsset.findFirst({ where: { id: post.coverAssetId, ownerId: post.ownerId, uploadState: 'verified' } });
        if (!cover) throw new MediaPrepError('The Reel cover image is missing');
        out.coverUrl = await url((await this.jpegDerivative(cover, null, null)).objectKey);
      } else if (post.coverFrameMs !== null) {
        out.thumbOffsetMs = post.coverFrameMs;
      }
      return out;
    }

    const crop = (post.feedCrop ?? null) as { aspect?: string; rects?: Record<string, Rect> } | null;
    const first = assets.get(post.mediaIds[0]!)!;
    // Without a stored crop: the publishable aspect closest to the first item (centred), as the editor does.
    const aspect = ASPECTS[crop?.aspect ?? ''] ?? closestAspect(first.width / first.height);
    const items: PreparedItem[] = [];
    for (const id of post.mediaIds) {
      const a = assets.get(id)!;
      if (a.kind === 'video') {
        items.push({ kind: 'video', url: await url(a.objectKey) });
        continue;
      }
      const derived = await this.jpegDerivative(a, crop?.rects?.[id] ?? null, aspect);
      items.push({ kind: 'image', url: await url(derived.objectKey) });
    }
    return { items };
  }

  /** JPEG of `source`, cropped to `rect` (normalised) or centred to `aspect`; null both = whole image. */
  private async jpegDerivative(source: MediaAsset, rect: Rect | null, aspect: number | null): Promise<MediaAsset> {
    const spec = JSON.stringify({ v: 1, rect, aspect });
    const objectKey = `derived/${source.ownerId}/${source.id}-${createHash('sha256').update(spec).digest('hex').slice(0, 16)}.jpg`;
    const existing = await this.prisma.mediaAsset.findUnique({ where: { objectKey } });
    if (existing?.uploadState === 'verified') return existing;

    const bytes = await this.storage.getBytes(source.objectKey);
    let out: { data: Buffer; info: { width: number; height: number } };
    try {
      // Auto-orient first: crop rectangles are relative to the image as the browser displays it.
      const oriented = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
      const W = oriented.info.width;
      const H = oriented.info.height;
      let r = rect ?? (aspect ? centered(W, H, aspect) : { x: 0, y: 0, w: 1, h: 1 });
      r = clampRect(r);
      const left = Math.round(r.x * W);
      const top = Math.round(r.y * H);
      const width = Math.max(1, Math.min(W - left, Math.round(r.w * W)));
      const height = Math.max(1, Math.min(H - top, Math.round(r.h * H)));
      out = await sharp(oriented.data)
        .extract({ left, top, width, height })
        .resize({ width: Math.min(width, PUBLISH_LIMITS.maxPublishWidth), withoutEnlargement: true })
        .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
        .toBuffer({ resolveWithObject: true });
    } catch (e) {
      throw new MediaPrepError(`An image could not be prepared for Instagram: ${(e as Error).message}`);
    }
    await this.storage.put(objectKey, out.data, 'image/jpeg');
    const fields = {
      kind: 'image' as const,
      role: 'derivative' as const,
      purpose: 'publish',
      sourceId: source.id,
      mimeType: 'image/jpeg',
      width: out.info.width,
      height: out.info.height,
      sizeBytes: BigInt(out.data.length),
      checksum: createHash('sha256').update(out.data).digest('hex'),
      uploadState: 'verified' as const,
    };
    return existing
      ? this.prisma.mediaAsset.update({ where: { id: existing.id }, data: fields })
      : this.prisma.mediaAsset.create({ data: { ...fields, ownerId: source.ownerId, objectKey } });
  }
}

function closestAspect(ratio: number): number {
  return Object.values(ASPECTS).reduce((best, a) => (Math.abs(Math.log(a / ratio)) < Math.abs(Math.log(best / ratio)) ? a : best), 4 / 5);
}

function centered(W: number, H: number, aspect: number): Rect {
  const base = W / H;
  if (base > aspect) {
    const w = aspect / base;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = base / aspect;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

function clampRect(r: Rect): Rect {
  const w = Math.min(1, Math.max(1e-3, r.w));
  const h = Math.min(1, Math.max(1e-3, r.h));
  return { x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)), w, h };
}
