import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { MediaService } from '../media/media.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toApiHighlight, toApiPost, toApiProfile, toApiVariant } from './mappers.js';
import type {
  GridInput,
  HighlightsInput,
  PatchPostText,
  PostContent,
  ProfileFields,
  ReorderInput,
  UpdatePost,
} from './planner.schemas.js';

type Tx = Prisma.TransactionClient;

/** Statuses a planned post can be edited in (SPECS §4: reject changes to posts already publishing). */
const EDITABLE = ['draft', 'scheduled', 'failed'] as const;

/**
 * Planner use cases. Every method takes the session's ownerId and scopes every read and
 * write by it (SPECS §15). Records of other users behave as if they did not exist.
 */
/** Publishing limits from the Instagram API docs (OQ-11, OQ-12); kept in step with src/config/instagramLimits.json. */
const PUBLISH_CAROUSEL_MAX = 10;
/** Clock skew allowed between browser and server when checking that a date is in the future. */
const SCHEDULE_GRACE_MS = 60_000;

@Injectable()
export class PlannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
  ) {}

  async snapshot(ownerId: string) {
    const profile = await this.prisma.profile.findFirst({
      where: { ownerId },
      include: { gridVariant: true, highlights: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!profile) throw new NotFoundException('No profile yet');
    const [posts, assets, connection] = await Promise.all([
      this.prisma.post.findMany({ where: { ownerId, profileId: profile.id, status: { not: 'removed' } } }),
      this.prisma.mediaAsset.findMany({ where: { ownerId, uploadState: 'verified', role: { not: 'derivative' } } }),
      this.prisma.instagramConnection.findFirst({ where: { userId: ownerId }, orderBy: { updatedAt: 'desc' }, select: { state: true } }),
    ]);
    const variant = profile.gridVariant ?? (await this.ensureVariant(this.prisma, ownerId, profile.id));
    return {
      profile: toApiProfile(profile),
      highlights: profile.highlights.map(toApiHighlight),
      posts: posts.map(toApiPost),
      assets: await this.media.toApi(ownerId, assets),
      gridVariant: toApiVariant(variant),
      /** "none" for dev fixture users; "needs_reconnect" blocks publishing until reconnect (§8). */
      connection: { state: connection?.state ?? 'none' },
      serverTime: new Date().toISOString(),
    };
  }

  // ---- Posts --------------------------------------------------------------------------

  async createPost(ownerId: string, input: PostContent) {
    const profile = await this.currentProfile(ownerId);
    const kind = await this.validateContent(ownerId, input);
    return this.prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: { ownerId, profileId: profile.id, origin: 'planned', kind, ...this.contentData(input) },
      });
      await this.updateVariant(tx, ownerId, profile.id, (v) => ({
        unscheduledOrder: post.status === 'draft' ? [post.id, ...v.unscheduledOrder] : v.unscheduledOrder,
      }));
      return toApiPost(post);
    });
  }

  async updatePost(ownerId: string, id: string, input: UpdatePost) {
    const { revision, ...content } = input;
    const kind = await this.validateContent(ownerId, content);
    return this.prisma.$transaction(async (tx) => {
      const post = await this.guardedUpdate(tx, ownerId, id, revision, { kind, ...this.contentData(content) });
      await this.updateVariant(tx, ownerId, post.profileId, (v) => ({
        unscheduledOrder:
          post.status === 'draft'
            ? v.unscheduledOrder.includes(post.id)
              ? v.unscheduledOrder
              : [post.id, ...v.unscheduledOrder]
            : v.unscheduledOrder.filter((x) => x !== post.id),
      }));
      return toApiPost(post);
    });
  }

  async patchText(ownerId: string, id: string, input: PatchPostText) {
    const { revision, ...fields } = input;
    return this.prisma.$transaction(async (tx) => toApiPost(await this.guardedUpdate(tx, ownerId, id, revision, fields)));
  }

  /** Cancel a schedule (OQ-19): the client confirms first; the post becomes an undated draft on top. */
  async cancelSchedule(ownerId: string, id: string, revision: number) {
    return this.prisma.$transaction(async (tx) => {
      const post = await this.guardedUpdate(tx, ownerId, id, revision, { scheduledAt: null, timezone: null, status: 'draft' }, ['scheduled', 'failed']);
      await this.updateVariant(tx, ownerId, post.profileId, (v) => ({
        unscheduledOrder: [post.id, ...v.unscheduledOrder.filter((x) => x !== post.id)],
      }));
      return toApiPost(post);
    });
  }

  /** "Remove from plan" (SPECS §4): status removed, media kept; leaves pins and manual order. */
  async removePost(ownerId: string, id: string, revision: number) {
    return this.prisma.$transaction(async (tx) => {
      const post = await this.guardedUpdate(tx, ownerId, id, revision, { status: 'removed' });
      await this.updateVariant(tx, ownerId, post.profileId, (v) => ({
        unscheduledOrder: v.unscheduledOrder.filter((x) => x !== post.id),
        pinnedPostIds: v.pinnedPostIds.filter((x) => x !== post.id),
      }));
      return toApiPost(post);
    });
  }

  /**
   * Manual completion (SPECS §8): the post was published outside the app. Any pending job is
   * cancelled by the status change (the worker skips non-scheduled posts, Phase 4).
   */
  async markPublished(ownerId: string, id: string, revision: number) {
    return this.prisma.$transaction(async (tx) => {
      const post = await this.guardedUpdate(tx, ownerId, id, revision, { status: 'published', publishedAt: new Date() });
      await this.updateVariant(tx, ownerId, post.profileId, (v) => ({
        unscheduledOrder: v.unscheduledOrder.filter((x) => x !== post.id),
      }));
      return toApiPost(post);
    });
  }

  // ---- Grid, highlights, profile --------------------------------------------------------

  /**
   * Reorder mode "Done" (SPECS §4): date swaps and grid order in one transaction, so calendar,
   * grid and jobs cannot disagree. Swaps may only exchange the posts' existing date slots;
   * posts that are publishing (or changed elsewhere) reject the whole reorder.
   */
  async reorder(ownerId: string, input: ReorderInput) {
    const profile = await this.currentProfile(ownerId);
    const ids = [...new Set([...input.unscheduledOrder, ...(input.simulatedOrder ?? [])])];
    const found = await this.prisma.post.count({ where: { ownerId, profileId: profile.id, id: { in: ids } } });
    if (found !== ids.length) throw new UnprocessableEntityException('Unknown post in grid');
    const changeIds = input.scheduleChanges.map((c) => c.postId);
    if (new Set(changeIds).size !== changeIds.length) throw new UnprocessableEntityException('Duplicate schedule change');

    return this.prisma.$transaction(async (tx) => {
      await this.ensureVariant(tx, ownerId, profile.id);
      await tx.$queryRaw`SELECT id FROM grid_variants WHERE "profileId" = ${profile.id}::uuid FOR UPDATE`;
      const variant = await tx.gridVariant.findUniqueOrThrow({ where: { profileId: profile.id } });
      if (variant.revision !== input.revision) {
        throw new ConflictException({ message: 'Grid was changed elsewhere', revision: variant.revision });
      }

      const current = await tx.post.findMany({ where: { ownerId, profileId: profile.id, id: { in: changeIds } } });
      if (current.length !== changeIds.length) throw new UnprocessableEntityException('Unknown post in schedule change');
      const slotKey = (at: Date | string | number, tz: string | null) => `${new Date(at).toISOString()}|${tz}`;
      const before = current.map((p) => slotKey(p.scheduledAt ?? 0, p.timezone)).sort();
      const after = input.scheduleChanges.map((c) => slotKey(c.at, c.timezone)).sort();
      if (current.some((p) => !p.scheduledAt) || before.join() !== after.join()) {
        throw new UnprocessableEntityException('Reorder can only swap existing dates');
      }
      for (const change of input.scheduleChanges) {
        await this.guardedUpdate(tx, ownerId, change.postId, change.revision, { scheduledAt: new Date(change.at), timezone: change.timezone }, ['scheduled']);
      }

      const updated = await tx.gridVariant.update({
        where: { profileId: profile.id },
        data: {
          unscheduledOrder: input.unscheduledOrder,
          simulatedOrder: input.simulatedOrder ?? Prisma.DbNull,
          revision: { increment: 1 },
        },
      });
      return toApiVariant(updated);
    });
  }

  async updateGrid(ownerId: string, input: GridInput) {
    const profile = await this.currentProfile(ownerId);
    const all = [
      ...input.pinnedPostIds,
      ...input.archivedPostIds,
      ...input.unscheduledOrder,
      ...(input.originalImportedOrder ?? []),
      ...(input.simulatedOrder ?? []),
    ];
    const unique = [...new Set(all)];
    const found = await this.prisma.post.count({ where: { ownerId, profileId: profile.id, id: { in: unique } } });
    if (found !== unique.length) throw new UnprocessableEntityException('Unknown post in grid');
    if (new Set(input.pinnedPostIds).size !== input.pinnedPostIds.length) throw new UnprocessableEntityException('Duplicate pin');

    return this.prisma.$transaction(async (tx) => {
      await this.ensureVariant(tx, ownerId, profile.id);
      const result = await tx.gridVariant.updateMany({
        where: { profileId: profile.id, ownerId, revision: input.revision },
        data: {
          pinnedPostIds: input.pinnedPostIds,
          archivedPostIds: input.archivedPostIds,
          unscheduledOrder: input.unscheduledOrder,
          originalImportedOrder: input.originalImportedOrder ?? [],
          hasCorrectedOrder: input.originalImportedOrder !== null,
          ...(input.simulatedOrder !== undefined ? { simulatedOrder: input.simulatedOrder ?? Prisma.DbNull } : {}),
          revision: { increment: 1 },
        },
      });
      const current = await tx.gridVariant.findUniqueOrThrow({ where: { profileId: profile.id } });
      if (result.count !== 1) throw new ConflictException({ message: 'Grid was changed elsewhere', revision: current.revision });
      return toApiVariant(current);
    });
  }

  async replaceHighlights(ownerId: string, input: HighlightsInput) {
    const profile = await this.currentProfile(ownerId);
    const covers = input.items.map((i) => i.coverAssetId).filter((x): x is string => !!x);
    await this.assertOwnedAssets(ownerId, covers, 'image');
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.highlight.findMany({ where: { ownerId, profileId: profile.id }, select: { id: true } });
      const existingIds = new Set(existing.map((h) => h.id));
      if (input.items.some((i) => i.id && !existingIds.has(i.id))) throw new NotFoundException('Unknown highlight');
      const keep = new Set(input.items.map((i) => i.id).filter(Boolean));
      await tx.highlight.deleteMany({ where: { ownerId, profileId: profile.id, id: { notIn: [...keep] as string[] } } });
      for (const [sortOrder, item] of input.items.entries()) {
        const data = { title: item.title, coverAssetId: item.coverAssetId, sortOrder };
        if (item.id) await tx.highlight.update({ where: { id: item.id }, data });
        else await tx.highlight.create({ data: { ...data, ownerId, profileId: profile.id } });
      }
      const all = await tx.highlight.findMany({ where: { ownerId, profileId: profile.id }, orderBy: { sortOrder: 'asc' } });
      return all.map(toApiHighlight);
    });
  }

  /** Manual overrides for fields the API does not provide (SPECS §3). */
  async updateProfileFields(ownerId: string, input: ProfileFields) {
    const profile = await this.currentProfile(ownerId);
    const metadata = { ...(profile.metadata as Record<string, unknown>), ...input };
    const sources = { ...(profile.fieldSources as Record<string, string>) };
    for (const key of Object.keys(input)) sources[key] = 'manual';
    const updated = await this.prisma.profile.update({ where: { id: profile.id }, data: { metadata, fieldSources: sources } });
    return toApiProfile(updated);
  }

  // ---- Helpers --------------------------------------------------------------------------

  private async currentProfile(ownerId: string) {
    const profile = await this.prisma.profile.findFirst({ where: { ownerId } });
    if (!profile) throw new NotFoundException('No profile yet');
    return profile;
  }

  private contentData(c: PostContent) {
    return {
      mediaIds: c.mediaIds,
      coverAssetId: c.coverAssetId ?? null,
      coverFrameMs: c.coverFrameMs ?? null,
      caption: c.caption ?? null,
      hashtags: c.hashtags ?? [],
      location: c.location ?? null,
      scheduledAt: c.schedule ? new Date(c.schedule.at) : null,
      timezone: c.schedule?.timezone ?? null,
      status: c.schedule ? ('scheduled' as const) : ('draft' as const),
      feedCrop: c.feedCrop ?? undefined,
      gridCrop: c.gridCrop ?? undefined,
    };
  }

  /** Media must be the owner's verified uploads; kind follows the app rule (deriveKind). */
  private async validateContent(ownerId: string, c: PostContent): Promise<'photo' | 'carousel' | 'reel'> {
    if (new Set(c.mediaIds).size !== c.mediaIds.length) throw new UnprocessableEntityException('Duplicate media item');
    const assets = await this.assertOwnedAssets(ownerId, c.mediaIds);
    if (c.coverAssetId) await this.assertOwnedAssets(ownerId, [c.coverAssetId], 'image', true);
    const kind = c.mediaIds.length > 1 ? 'carousel' : assets.get(c.mediaIds[0])!.kind === 'video' ? 'reel' : 'photo';
    if (c.coverAssetId && kind !== 'reel') throw new UnprocessableEntityException('Only Reels have a cover');
    if (c.feedCrop && Object.keys(c.feedCrop.rects).some((id) => !c.mediaIds.includes(id))) {
      throw new UnprocessableEntityException('Crop for media not in the post');
    }
    if (c.schedule) {
      // A date means automatic publishing (OQ-20); preview-only content cannot be scheduled.
      if (kind !== 'reel' && c.feedCrop?.aspect === '3:4') {
        throw new UnprocessableEntityException('3:4 posts are preview only and cannot be scheduled');
      }
      if (kind === 'carousel' && c.mediaIds.length > PUBLISH_CAROUSEL_MAX) {
        throw new UnprocessableEntityException(`Carousels over ${PUBLISH_CAROUSEL_MAX} items cannot be scheduled`);
      }
      if (new Date(c.schedule.at).getTime() < Date.now() - SCHEDULE_GRACE_MS) {
        throw new UnprocessableEntityException('Scheduled time is in the past');
      }
    }
    return kind;
  }

  private async assertOwnedAssets(ownerId: string, ids: string[], kind?: 'image' | 'video', allowDerivative = false) {
    if (ids.length === 0) return new Map();
    const assets = await this.prisma.mediaAsset.findMany({
      where: {
        ownerId,
        id: { in: ids },
        uploadState: 'verified',
        ...(kind ? { kind } : {}),
        ...(allowDerivative ? {} : { role: { not: 'derivative' } }),
      },
      select: { id: true, kind: true },
    });
    if (assets.length !== new Set(ids).size) throw new UnprocessableEntityException('Unknown or unverified media');
    return new Map(assets.map((a) => [a.id, a]));
  }

  /** Applies an update only if the revision matches and the status allows it. */
  private async guardedUpdate(
    tx: Tx,
    ownerId: string,
    id: string,
    revision: number,
    data: Prisma.PostUpdateManyMutationInput,
    allowed: readonly string[] = EDITABLE,
  ) {
    const result = await tx.post.updateMany({
      where: { id, ownerId, origin: 'planned', revision, status: { in: allowed as Prisma.EnumPostStatusFilter['in'] } },
      data: { ...data, revision: { increment: 1 } },
    });
    const post = await tx.post.findFirst({ where: { id, ownerId } });
    if (!post) throw new NotFoundException();
    if (result.count === 1) return post;
    if (post.origin !== 'planned') throw new ConflictException({ message: 'Imported posts cannot be edited' });
    if (post.revision !== revision) throw new ConflictException({ message: 'Post was changed elsewhere', revision: post.revision });
    throw new ConflictException({ message: `Post cannot be changed while ${post.status}`, status: post.status });
  }

  private async ensureVariant(tx: Tx | PrismaService, ownerId: string, profileId: string) {
    return tx.gridVariant.upsert({ where: { profileId }, create: { ownerId, profileId }, update: {} });
  }

  /** Row-locked read-modify-write of the grid variant inside the caller's transaction. */
  private async updateVariant(
    tx: Tx,
    ownerId: string,
    profileId: string,
    change: (v: { unscheduledOrder: string[]; pinnedPostIds: string[] }) => Partial<{ unscheduledOrder: string[]; pinnedPostIds: string[] }>,
  ) {
    await this.ensureVariant(tx, ownerId, profileId);
    await tx.$queryRaw`SELECT id FROM grid_variants WHERE "profileId" = ${profileId}::uuid FOR UPDATE`;
    const v = await tx.gridVariant.findUniqueOrThrow({ where: { profileId } });
    await tx.gridVariant.update({ where: { profileId }, data: { ...change(v), revision: { increment: 1 } } });
  }
}
