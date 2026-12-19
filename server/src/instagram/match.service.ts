import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';

import type { Post } from '../generated/prisma/client.js';
import { StorageService } from '../media/storage.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { normalizeCaption, publishCaption } from '../publishing/publish-rules.js';

/** Signal 2: a planned date within this distance of the real publish time counts as "around the scheduled time". */
export const MATCH_WINDOW_MS = 36 * 3600_000;
/** Signal 4: perceptual hashes this close (of 64 bits) look like the same picture. */
const HASH_MAX_DISTANCE = 10;

export interface MatchResult {
  matched: number;
  pending: number;
}

/**
 * Reconciliation of posts published outside the app (SPECS §8): new imported posts are compared
 * with open planned posts by normalised caption, time window, media type and child count, and a
 * perceptual image hash, in that order. Only an unambiguous caption match with the same shape
 * and time is merged automatically; anything less asks the user (matchState "pending"), and a
 * pending post is never published automatically until the user answers.
 */
@Injectable()
export class MatchService {
  private readonly logger = new Logger(MatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  async matchNew(ownerId: string, profileId: string, importedIds: string[]): Promise<MatchResult> {
    const result: MatchResult = { matched: 0, pending: 0 };
    if (importedIds.length === 0) return result;
    const imported = await this.prisma.post.findMany({ where: { id: { in: importedIds }, ownerId, origin: 'imported' }, orderBy: { publishedAt: 'asc' } });
    let open = await this.prisma.post.findMany({
      where: { ownerId, profileId, origin: 'planned', status: { in: ['draft', 'scheduled', 'failed'] }, matchState: 'none', remoteId: null },
    });

    for (const item of imported) {
      const candidates = open.filter((p) => !p.rejectedMatchIds.includes(item.id));
      const decision = await this.decide(item, candidates);
      if (!decision) continue;
      const { post, confident } = decision;
      const ok = confident ? await this.merge(post, item) : await this.markPending(post, item);
      if (!ok) continue;
      open = open.filter((p) => p.id !== post.id);
      if (confident) result.matched++;
      else result.pending++;
    }
    return result;
  }

  /** Pure part of the decision plus the optional image hash. */
  private async decide(item: Post, candidates: Post[]): Promise<{ post: Post; confident: boolean } | null> {
    const caption = normalizeCaption(item.caption);
    const shape = (p: Post) => p.kind === item.kind && (p.kind !== 'carousel' || p.mediaIds.length === item.mediaIds.length);
    const near = (p: Post) => !p.scheduledAt || !item.publishedAt || Math.abs(p.scheduledAt.getTime() - item.publishedAt.getTime()) <= MATCH_WINDOW_MS;
    const distance = (p: Post) => (p.scheduledAt && item.publishedAt ? Math.abs(p.scheduledAt.getTime() - item.publishedAt.getTime()) : Number.MAX_SAFE_INTEGER);

    if (caption) {
      const hits = candidates.filter(
        (p) => normalizeCaption(publishCaption(p.caption, p.hashtags)) === caption || (p.caption && normalizeCaption(p.caption) === caption),
      );
      if (hits.length === 0) return null; // A different caption means a different post.
      if (hits.length === 1) return { post: hits[0]!, confident: shape(hits[0]!) && near(hits[0]!) };
      // Several planned posts with the same caption: ask about the closest plausible one.
      const ranked = [...hits].sort((a, b) => Number(shape(b) && near(b)) - Number(shape(a) && near(a)) || distance(a) - distance(b));
      return { post: ranked[0]!, confident: false };
    }

    // No caption on Instagram: only dated, uncaptioned posts of the same shape and time, confirmed by image hash.
    const plausible = candidates.filter((p) => !normalizeCaption(publishCaption(p.caption, p.hashtags)) && p.scheduledAt && shape(p) && near(p));
    if (plausible.length === 0) return null;
    const itemHash = await this.hashOf(item.mediaIds[0]);
    if (itemHash === null) return null;
    let best: { post: Post; d: number } | null = null;
    for (const p of plausible) {
      const h = await this.hashOf(p.kind === 'reel' ? (p.coverAssetId ?? undefined) : p.mediaIds[0]);
      if (h === null) continue;
      const d = hamming(itemHash, h);
      if (d <= HASH_MAX_DISTANCE && (!best || d < best.d)) best = { post: p, d };
    }
    return best ? { post: best.post, confident: false } : null;
  }

  private async merge(post: Post, item: Post): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.post.updateMany({
        where: { id: post.id, revision: post.revision, status: { in: ['draft', 'scheduled', 'failed'] }, matchState: 'none' },
        data: {
          status: 'published',
          remoteId: null,
          publishedAt: item.publishedAt ?? new Date(),
          matchState: 'confirmed',
          publishError: null,
          revision: { increment: 1 },
        },
      });
      if (r.count !== 1) return false;
      await tx.post.delete({ where: { id: item.id } });
      await tx.post.update({ where: { id: post.id }, data: { remoteId: item.remoteId } });
      const variant = await tx.gridVariant.findUnique({ where: { profileId: post.profileId } });
      if (variant) {
        await tx.gridVariant.update({
          where: { profileId: post.profileId },
          data: { unscheduledOrder: variant.unscheduledOrder.filter((x) => x !== post.id), revision: { increment: 1 } },
        });
      }
      this.logger.log(`Planned post ${post.id} matched Instagram post ${item.remoteId}`);
      return true;
    });
  }

  private async markPending(post: Post, item: Post): Promise<boolean> {
    const r = await this.prisma.post.updateMany({
      where: { id: post.id, revision: post.revision, status: { in: ['draft', 'scheduled', 'failed'] }, matchState: 'none' },
      data: { matchState: 'pending', matchCandidateId: item.id, revision: { increment: 1 } },
    });
    if (r.count !== 1) return false;
    await this.notifications
      .notify(post.ownerId, 'match.needs_confirmation', post.id, {
        message: 'A new Instagram post looks like this planned post. Confirm or reject the match; it will not be published automatically meanwhile.',
      })
      .catch(() => undefined);
    return true;
  }

  /** 64-bit difference hash of an image asset; null if unavailable. */
  private async hashOf(assetId: string | undefined): Promise<bigint | null> {
    if (!assetId) return null;
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset || asset.kind !== 'image' || asset.uploadState !== 'verified') return null;
    try {
      return dHash(await this.storage.getBytes(asset.objectKey));
    } catch {
      return null;
    }
  }
}

/** Difference hash: 9×8 greyscale, one bit per horizontal neighbour comparison. */
export async function dHash(bytes: Uint8Array): Promise<bigint> {
  const px = await sharp(bytes).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let h = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      h = (h << 1n) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1n : 0n);
    }
  }
  return h;
}

export function hamming(a: bigint, b: bigint): number {
  let v = a ^ b;
  let n = 0;
  while (v) {
    n += Number(v & 1n);
    v >>= 1n;
  }
  return n;
}
