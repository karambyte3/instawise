import { createHash } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import type { PostKind } from '../generated/prisma/client.js';
import { imageSize } from '../media/media-limits.js';
import { StorageService } from '../media/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { profileMetadata } from './connection.service.js';
import { ConnectionService } from './connection.service.js';
import { InstagramApi, MetaApiError, type IgMedia } from './instagram-api.js';
import { MatchService } from './match.service.js';

/** Largest image cached from Instagram's CDN. */
const MAX_CACHE_BYTES = 15 * 1024 ** 2;
const PAGE_SIZE = 50;

export interface SyncResult {
  imported: number;
  updated: number;
  cached: number;
  cacheFailures: number;
  pages: number;
  complete: boolean;
  /** New imported posts merged with planned posts / waiting for confirmation (SPECS §8). */
  matched: number;
  pendingMatches: number;
}

export class NotConnectedError extends Error {}

/**
 * Profile and media import (SPECS §8): paginates the user's media, upserts posts by remote ID
 * within the profile and caches thumbnails in private storage promptly, because Instagram's CDN
 * URLs expire. Manual profile fields, plans, pins, archive and order overrides are never touched.
 */
@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: InstagramApi,
    private readonly connections: ConnectionService,
    private readonly storage: StorageService,
    private readonly matcher: MatchService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async sync(userId: string): Promise<SyncResult> {
    const access = await this.connections.tokenFor(userId);
    if (!access) throw new NotConnectedError('Instagram is not connected');
    const profile = await this.prisma.profile.findFirst({ where: { ownerId: userId } });
    if (!profile) throw new NotConnectedError('No profile');
    await this.prisma.profile.update({ where: { id: profile.id }, data: { syncState: 'syncing' } });

    const result: SyncResult = { imported: 0, updated: 0, cached: 0, cacheFailures: 0, pages: 0, complete: false, matched: 0, pendingMatches: 0 };
    const created: string[] = [];
    try {
      // Profile fields; manual ones are kept.
      const me = await this.api.profile(access.token, access.igUserId);
      const metadata = profileMetadata(
        me,
        (profile.metadata as Record<string, unknown>) ?? {},
        (profile.fieldSources as Record<string, string>) ?? {},
      ) as Record<string, unknown>;
      if (me.profile_picture_url) {
        const avatar = await this.cacheImage(userId, `avatar-${hashOf(me.profile_picture_url)}`, me.profile_picture_url, result);
        if (avatar) metadata.avatarAssetId = avatar;
      }
      delete metadata.profilePictureUrl;
      await this.prisma.profile.update({ where: { id: profile.id }, data: { metadata: metadata as object } });

      // Media, newest first, page by page.
      let after: string | null = null;
      let seen = 0;
      do {
        const page = await this.api.mediaPage(access.token, access.igUserId, after, PAGE_SIZE);
        result.pages++;
        for (const item of page.data) {
          if (seen >= this.config.instagram.importLimit) break;
          seen++;
          const id = await this.upsertMedia(userId, profile.id, access.token, item, result);
          if (id) created.push(id);
        }
        after = page.after;
      } while (after && seen < this.config.instagram.importLimit);
      result.complete = after === null;

      // Posts published outside the app (SPECS §8): match new imports against open plans.
      const m = await this.matcher.matchNew(userId, profile.id, created);
      result.matched = m.matched;
      result.pendingMatches = m.pending;

      await this.prisma.profile.update({
        where: { id: profile.id },
        data: { syncState: 'ok', lastSyncedAt: new Date() },
      });
      return result;
    } catch (e) {
      await this.connections.handleApiError(access.connectionId, e);
      await this.prisma.profile.update({ where: { id: profile.id }, data: { syncState: 'failed' } });
      throw e;
    }
  }

  /** Returns the ID of a newly created imported post, or null. */
  private async upsertMedia(userId: string, profileId: string, token: string, item: IgMedia, result: SyncResult): Promise<string | null> {
    const kind = kindOf(item);
    let mediaIds: string[] = [];
    let coverAssetId: string | null = null;

    if (kind === 'carousel') {
      const children = await this.api.children(token, item.id);
      for (const child of children) {
        const id = await this.cacheImage(userId, child.id, imageUrlOf(child), result);
        if (id) mediaIds.push(id);
      }
    } else {
      const id = await this.cacheImage(userId, item.id, imageUrlOf(item), result);
      if (id) mediaIds = [id];
      // For Reels the cached still is the cover; the video itself is not copied.
      if (kind === 'reel') coverAssetId = id;
    }

    const data = {
      kind,
      mediaIds,
      coverAssetId,
      caption: item.caption ?? null,
      hashtags: hashtagsOf(item.caption),
      publishedAt: item.timestamp ? new Date(item.timestamp) : null,
      // Non-feed Reels appear only in the Reels tab (SPECS §8).
      isSharedToFeed: kind === 'reel' ? (item.is_shared_to_feed ?? true) : true,
    };
    const existing = await this.prisma.post.findUnique({ where: { profileId_remoteId: { profileId, remoteId: item.id } } });
    if (existing) {
      // A planned post published by the app already owns this remote ID (Phase 4 reconciliation).
      if (existing.origin === 'planned') return null;
      await this.prisma.post.update({ where: { id: existing.id }, data: { ...data, revision: { increment: 1 } } });
      result.updated++;
      return null;
    }
    const post = await this.prisma.post.create({
      data: { ...data, ownerId: userId, profileId, origin: 'imported', status: 'published', remoteId: item.id },
    });
    result.imported++;
    return post.id;
  }

  /**
   * Copies one image from Instagram's CDN into private storage, once per remote ID. Returns the
   * asset ID, or null if there is no image (a failed download keeps the post without media).
   */
  private async cacheImage(userId: string, remoteKey: string, url: string | undefined, result: SyncResult): Promise<string | null> {
    const objectKey = `imported/${userId}/${safeKey(remoteKey)}`;
    const existing = await this.prisma.mediaAsset.findUnique({ where: { objectKey } });
    if (existing?.uploadState === 'verified') return existing.id;
    if (!url) return null;
    try {
      const { bytes } = await this.api.download(url, MAX_CACHE_BYTES);
      const size = imageSize(bytes);
      if (!size) throw new MetaApiError(415, undefined, undefined, 'Not a JPEG or PNG image');
      await this.storage.put(objectKey, bytes, size.mimeType);
      const fields = {
        kind: 'image' as const,
        role: 'imported_cache' as const,
        mimeType: size.mimeType,
        width: size.width,
        height: size.height,
        sizeBytes: BigInt(bytes.length),
        checksum: createHash('sha256').update(bytes).digest('hex'),
        uploadState: 'verified' as const,
        remoteUrl: null,
      };
      const asset = existing
        ? await this.prisma.mediaAsset.update({ where: { id: existing.id }, data: fields })
        : await this.prisma.mediaAsset.create({ data: { ...fields, ownerId: userId, objectKey } });
      result.cached++;
      return asset.id;
    } catch (e) {
      result.cacheFailures++;
      this.logger.warn(`Could not cache an imported image: ${(e as Error).message}`);
      return null;
    }
  }
}

/** VIDEO without media_product_type defaults to Reel (SPECS §8); FEED videos are shown as Reels too. */
export function kindOf(item: IgMedia): PostKind {
  if (item.media_type === 'CAROUSEL_ALBUM') return 'carousel';
  if (item.media_type === 'VIDEO' || item.media_product_type === 'REELS') return 'reel';
  return 'photo';
}

/** Missing media_url falls back to thumbnail_url; a permalink is a link, never an image (§8). */
export function imageUrlOf(item: IgMedia): string | undefined {
  if (item.media_type === 'VIDEO') return item.thumbnail_url;
  return item.media_url ?? item.thumbnail_url;
}

export function hashtagsOf(caption: string | undefined): string[] {
  if (!caption) return [];
  return [...new Set([...caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]!))];
}

const hashOf = (s: string) => createHash('sha256').update(s.split('?')[0]!).digest('hex').slice(0, 16);
const safeKey = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
