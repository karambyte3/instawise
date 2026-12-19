import { randomUUID } from 'node:crypto';

import { ConflictException, Inject, Injectable, NotFoundException, PayloadTooLargeException, UnprocessableEntityException } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import type { MediaAsset } from '../generated/prisma/client.js';
import { fixtureRef, toApiAsset, type ApiMediaAsset } from '../planner/mappers.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EXTENSIONS, sniffMatches, UPLOAD_LIMITS } from './media-limits.js';
import { StorageService } from './storage.service.js';

export interface CreateUploadInput {
  kind: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSec?: number;
  /** A poster derivative of an uploaded video. */
  posterFor?: string;
  checksum?: string;
}

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async createUpload(ownerId: string, input: CreateUploadInput) {
    const limits = UPLOAD_LIMITS[input.kind];
    if (!(limits.mimeTypes as readonly string[]).includes(input.mimeType)) {
      throw new UnprocessableEntityException(`Unsupported ${input.kind} type ${input.mimeType}`);
    }
    if (input.sizeBytes > limits.maxBytes) throw new PayloadTooLargeException(`File is larger than ${limits.maxBytes} bytes`);
    if (input.kind === 'video' && (input.durationSec ?? 0) > UPLOAD_LIMITS.video.maxDurationSec) {
      throw new UnprocessableEntityException('Video is too long');
    }
    if (input.posterFor) {
      const video = await this.prisma.mediaAsset.findFirst({ where: { id: input.posterFor, ownerId, kind: 'video', role: 'source' } });
      if (!video) throw new NotFoundException('Video not found');
      if (input.kind !== 'image') throw new UnprocessableEntityException('A poster must be an image');
    }

    const used = await this.prisma.mediaAsset.aggregate({
      where: { ownerId, uploadState: { in: ['pending', 'uploaded', 'verified'] }, role: { not: 'imported_cache' } },
      _sum: { sizeBytes: true },
    });
    if (Number(used._sum.sizeBytes ?? 0) + input.sizeBytes > this.config.storageQuotaBytes) {
      throw new PayloadTooLargeException({ message: 'Storage quota exceeded', quotaBytes: this.config.storageQuotaBytes });
    }

    const id = randomUUID();
    const asset = await this.prisma.mediaAsset.create({
      data: {
        id,
        ownerId,
        kind: input.kind,
        role: input.posterFor ? 'derivative' : 'source',
        purpose: input.posterFor ? 'poster' : null,
        sourceId: input.posterFor ?? null,
        objectKey: `u/${ownerId}/${id}.${EXTENSIONS[input.mimeType]}`,
        mimeType: input.mimeType,
        width: input.width,
        height: input.height,
        durationSec: input.durationSec ?? null,
        sizeBytes: BigInt(input.sizeBytes),
        checksum: input.checksum ?? null,
      },
    });
    const uploadUrl = await this.storage.uploadUrl(asset.objectKey, asset.mimeType, input.sizeBytes, UPLOAD_LIMITS.uploadUrlTtlSec);
    return { assetId: asset.id, uploadUrl, uploadHeaders: { 'content-type': asset.mimeType }, expiresInSec: UPLOAD_LIMITS.uploadUrlTtlSec };
  }

  /** Verifies the uploaded object: it exists, has the declared size and really is that type. */
  async complete(ownerId: string, id: string): Promise<ApiMediaAsset> {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id, ownerId } });
    if (!asset) throw new NotFoundException();
    if (asset.uploadState === 'verified') return (await this.toApi(ownerId, [asset]))[0];
    if (asset.uploadState === 'failed') throw new ConflictException('Upload failed; start a new upload');

    const head = await this.storage.head(asset.objectKey);
    if (!head) throw new ConflictException('Object not uploaded yet');
    const ok = head.size === Number(asset.sizeBytes) && sniffMatches(asset.mimeType, await this.storage.firstBytes(asset.objectKey));
    if (!ok) {
      await this.storage.delete(asset.objectKey);
      await this.prisma.mediaAsset.update({ where: { id }, data: { uploadState: 'failed' } });
      throw new UnprocessableEntityException('Uploaded file does not match its declared size or type');
    }
    const verified = await this.prisma.mediaAsset.update({ where: { id }, data: { uploadState: 'verified' } });
    return (await this.toApi(ownerId, [verified]))[0];
  }

  /** Deletes an asset nobody references (e.g. media dropped in a cancelled editor session). */
  async delete(ownerId: string, id: string): Promise<void> {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id, ownerId }, include: { derivatives: true } });
    if (!asset) throw new NotFoundException();
    if (await this.isReferenced(ownerId, [id, ...asset.derivatives.map((d) => d.id)])) {
      throw new ConflictException('Media is used by a post, highlight or profile');
    }
    for (const a of [...asset.derivatives, asset]) {
      if (!a.objectKey.startsWith('fixtures/')) await this.storage.delete(a.objectKey);
    }
    await this.prisma.mediaAsset.delete({ where: { id } });
  }

  async isReferenced(ownerId: string, ids: string[]): Promise<boolean> {
    const [post, highlight, profiles] = await Promise.all([
      this.prisma.post.findFirst({
        where: { ownerId, status: { not: 'removed' }, OR: [{ mediaIds: { hasSome: ids } }, { coverAssetId: { in: ids } }] },
        select: { id: true },
      }),
      this.prisma.highlight.findFirst({ where: { ownerId, coverAssetId: { in: ids } }, select: { id: true } }),
      this.prisma.profile.findMany({ where: { ownerId }, select: { metadata: true } }),
    ]);
    const avatarUsed = profiles.some((p) => ids.includes((p.metadata as { avatarAssetId?: string }).avatarAssetId ?? ''));
    return Boolean(post || highlight || avatarUsed);
  }

  /** App-shaped assets with presigned read URLs; videos carry their poster derivative. */
  async toApi(ownerId: string, assets: MediaAsset[]): Promise<ApiMediaAsset[]> {
    const videoIds = assets.filter((a) => a.kind === 'video').map((a) => a.id);
    const posters = videoIds.length
      ? await this.prisma.mediaAsset.findMany({
          where: { ownerId, sourceId: { in: videoIds }, purpose: 'poster', uploadState: 'verified' },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const urlOf = (a: MediaAsset) => fixtureRef(a.objectKey) ?? this.storage.downloadUrl(a.objectKey);
    return Promise.all(
      assets.map(async (a) => {
        const poster = posters.find((p) => p.sourceId === a.id);
        return toApiAsset(a, await urlOf(a), poster ? { id: poster.id, url: await urlOf(poster) } : undefined);
      }),
    );
  }
}
