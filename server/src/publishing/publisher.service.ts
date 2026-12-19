import { Inject, Injectable, Logger } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { Prisma, type MediaAsset, type Post, type PublishAttempt } from '../generated/prisma/client.js';
import { ConnectionService } from '../instagram/connection.service.js';
import { InstagramApi, MetaApiError, type ContainerParams } from '../instagram/instagram-api.js';
import { SyncQueue } from '../instagram/sync-queue.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MediaPrepError, MediaPreparer } from './media-preparer.js';
import { PublishQueue } from './publish-queue.js';
import {
  backoffMs,
  classifyError,
  normalizeCaption,
  pollDelayMs,
  publishBlocker,
  publishCaption,
  userMessage,
  type ErrorKind,
} from './publish-rules.js';

/** Attempt states that still need work. */
export const ACTIVE_STATES = ['queued', 'creating_container', 'processing', 'publishing'] as const;
/** Status checks allowed while verifying an unclear publish before asking the user. */
const MAX_OUTCOME_CHECKS = 6;
/** Recent media looked at when searching for a post Meta may have published. */
const RECENT_MEDIA = 25;
/** A published media's timestamp may be this much earlier than our request (clock skew). */
const CLOCK_SKEW_MS = 5 * 60_000;

type Access = { token: string; igUserId: string; connectionId: string };

/** Thrown inside a step to stop the run without touching the attempt (lease lost). */
class LeaseLost extends Error {}

/**
 * Publishing pipeline (SPECS §12). One attempt per claimed post revision; every external step is
 * written to PostgreSQL before and after it happens, so any worker can resume an attempt after a
 * crash. media_publish is never repeated without first checking with Meta what happened.
 */
@Injectable()
export class PublisherService {
  private readonly logger = new Logger(PublisherService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: InstagramApi,
    private readonly connections: ConnectionService,
    private readonly preparer: MediaPreparer,
    private readonly queue: PublishQueue,
    private readonly notifications: NotificationsService,
    private readonly sync: SyncQueue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get cfg() {
    return this.config.publishing;
  }

  // ---- Claim -------------------------------------------------------------------------------

  /**
   * Atomically turns a due scheduled post into an attempt (SPECS §12 step 2). No-op (null) when
   * the post is not due, was changed, cancelled or published, waits for a match confirmation, or
   * when the account already has an attempt running or an earlier post is due first: one attempt
   * per account at a time, oldest schedule first (ties: created first, then ID).
   */
  async claim(postId: string): Promise<string | null> {
    return this.prisma.$transaction(async (tx) => {
      const head = await tx.post.findUnique({ where: { id: postId }, select: { profileId: true } });
      if (!head) return null;
      // Serializes claims per account: concurrent workers wait here for each other.
      await tx.$queryRaw`SELECT id FROM profiles WHERE id = ${head.profileId}::uuid FOR UPDATE`;
      const post = await tx.post.findUnique({ where: { id: postId } });
      const now = new Date();
      if (!post || post.origin !== 'planned' || post.status !== 'scheduled' || !post.scheduledAt || post.scheduledAt > now) return null;
      if (post.matchState === 'pending') return null;
      const earlier = await tx.post.findFirst({
        where: {
          profileId: post.profileId,
          origin: 'planned',
          status: 'scheduled',
          matchState: { not: 'pending' },
          id: { not: post.id },
          OR: [
            { scheduledAt: { lt: post.scheduledAt } },
            { scheduledAt: post.scheduledAt, createdAt: { lt: post.createdAt } },
            { scheduledAt: post.scheduledAt, createdAt: post.createdAt, id: { lt: post.id } },
          ],
        },
        select: { id: true },
      });
      if (earlier) return null;
      const running = await tx.publishAttempt.findFirst({
        where: { ownerId: post.ownerId, state: { in: [...ACTIVE_STATES] } },
        select: { id: true },
      });
      if (running) return null;

      const claimed = await tx.post.updateMany({
        where: { id: post.id, revision: post.revision, status: 'scheduled' },
        data: { status: 'publishing', publishError: null, revision: { increment: 1 } },
      });
      if (claimed.count !== 1) return null;
      const attempt = await tx.publishAttempt.create({
        data: {
          ownerId: post.ownerId,
          postId: post.id,
          postRevision: post.revision + 1,
          idempotencyKey: `${post.id}:${post.revision}`,
          state: 'queued',
        },
      });
      return attempt.id;
    });
  }

  /** Handles a queue kick for a post: claim, then run the attempt in this worker. */
  async handlePostKick(postId: string) {
    const attemptId = await this.claim(postId);
    if (attemptId) await this.run(attemptId);
  }

  // ---- Run -----------------------------------------------------------------------------------

  /**
   * Runs an attempt until it finishes or has to wait. Takes a lease first: if another worker
   * holds it, or the attempt is waiting for a later time, nothing happens.
   */
  async run(attemptId: string): Promise<void> {
    const lease = new Date(Date.now() + this.cfg.leaseMs);
    const now = new Date();
    const got = await this.prisma.publishAttempt.updateMany({
      where: {
        id: attemptId,
        state: { in: [...ACTIVE_STATES] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
        AND: [{ OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }],
      },
      data: { leaseUntil: lease },
    });
    if (got.count !== 1) return;
    const ctx = { attemptId, lease };
    try {
      // A bounded number of steps per run; waits end the run and schedule a kick.
      for (let i = 0; i < 20; i++) {
        const done = await this.step(ctx);
        if (done) return;
        await this.renewLease(ctx);
      }
      await this.waitFor(ctx, 0, false);
    } catch (e) {
      if (e instanceof LeaseLost) {
        this.logger.warn(`Attempt ${attemptId}: lease lost, another worker continues`);
        return;
      }
      // Unexpected (database, storage...): give the lease back and retry later.
      this.logger.error(`Attempt ${attemptId}: ${(e as Error).message}`);
      await this.transientFailure(ctx, e).catch((err) => this.logger.error(`Attempt ${attemptId}: ${(err as Error).message}`));
    }
  }

  /** Executes the next step. Returns true when the run should stop (finished or waiting). */
  private async step(ctx: { attemptId: string; lease: Date }): Promise<boolean> {
    const attempt = await this.prisma.publishAttempt.findUniqueOrThrow({ where: { id: ctx.attemptId } });
    if (attempt.leaseUntil?.getTime() !== ctx.lease.getTime()) throw new LeaseLost();
    const post = await this.prisma.post.findUniqueOrThrow({ where: { id: attempt.postId } });
    if (post.status !== 'publishing' || post.revision !== attempt.postRevision) {
      // The post changed under us (e.g. account disconnected): this attempt is void.
      await this.finishAttempt(ctx, { state: 'failed', errorKind: 'permanent', lastError: 'Post changed while publishing' });
      return true;
    }
    const access = await this.connections.tokenFor(post.ownerId);
    if (!access) {
      await this.fail(ctx, attempt, post, 'auth', 'Instagram is not connected. Reconnect, then retry.');
      return true;
    }

    try {
      switch (attempt.state) {
        case 'queued':
          return await this.validate(ctx, attempt, post, access);
        case 'creating_container':
          return await this.createContainers(ctx, attempt, post, access);
        case 'processing':
          return await this.awaitProcessing(ctx, attempt, post, access);
        case 'publishing':
          return attempt.publishRequestedAt ? await this.verifyOutcome(ctx, attempt, post, access) : await this.publish(ctx, attempt, post, access);
        default:
          return true;
      }
    } catch (e) {
      if (e instanceof LeaseLost) throw e;
      return this.handleStepError(ctx, attempt, post, access, e);
    }
  }

  private async handleStepError(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access, e: unknown) {
    if (e instanceof MediaPrepError) {
      await this.fail(ctx, attempt, post, 'permanent', e.message);
      return true;
    }
    const kind = classifyError(e);
    if (kind === 'auth') {
      await this.connections.markNeedsReconnect(access.connectionId);
      await this.notifications.notify(post.ownerId, 'connection.needs_reconnect', null, { message: 'Instagram access expired or was removed.' });
      await this.fail(ctx, attempt, post, 'auth', 'Instagram access expired or was removed. Reconnect, then retry.');
      return true;
    }
    if (kind === 'permanent') {
      await this.fail(ctx, attempt, post, 'permanent', userMessage(e));
      return true;
    }
    if (kind === 'quota') {
      await this.waitFor(ctx, 60 * 60_000, false, 'quota', 'Instagram publishing limit reached; trying again later');
      return true;
    }
    await this.transientFailure(ctx, e);
    return true;
  }

  // ---- Steps ---------------------------------------------------------------------------------

  /** Step 1: ownership, connection, media, format, caption and quota (SPECS §12 step 1). */
  private async validate(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access) {
    // A previous attempt of this post ended unverified: never publish again before checking (§12 step 5).
    const unresolved = await this.prisma.publishAttempt.findFirst({
      where: { postId: post.id, state: 'needs_manual_resolution', parentContainerId: { not: null }, id: { not: attempt.id } },
      orderBy: { createdAt: 'desc' },
    });
    if (unresolved?.parentContainerId) {
      const st = await this.api.containerStatus(access.token, unresolved.parentContainerId);
      if (st.statusCode === 'PUBLISHED') {
        const mediaId = await this.findPublishedMedia(access, post, unresolved.publishRequestedAt ?? unresolved.createdAt);
        if (mediaId) {
          await this.succeed(ctx, post, mediaId);
          await this.prisma.publishAttempt.update({ where: { id: unresolved.id }, data: { state: 'succeeded', remoteMediaId: mediaId } });
          return true;
        }
        await this.fail(ctx, attempt, post, 'ambiguous', 'Instagram reports this post as published but it could not be found. Check your profile, then use Mark as published.');
        return true;
      }
      // Not published: the earlier attempt is resolved; continue normally.
      await this.prisma.publishAttempt.update({ where: { id: unresolved.id }, data: { state: 'failed', lastError: `Checked: not published (${st.statusCode})` } });
    }

    const assets = await this.loadAssets(post);
    const blocker = publishBlocker(post, assets);
    if (blocker) {
      await this.fail(ctx, attempt, post, 'permanent', blocker);
      return true;
    }
    const limit = await this.api.publishingLimit(access.token, access.igUserId).catch((e) => {
      if (e instanceof MetaApiError && (e.isAuthError || e.isTransient)) throw e;
      return null; // Endpoint not available for this account: Meta still enforces the limit at publish.
    });
    if (limit && limit.used >= limit.total) {
      await this.waitFor(ctx, 60 * 60_000, false, 'quota', `Instagram publishing limit reached (${limit.used}/${limit.total} in 24 h); trying again later`);
      return true;
    }
    await this.update(ctx, { state: 'creating_container', pollCount: 0, waitStartedAt: null, errorKind: null, lastError: null });
    return false;
  }

  /** Step 2: publish-ready media and containers; carousel children first, then the parent (§12 step 3). */
  private async createContainers(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access) {
    const assets = await this.loadAssets(post);
    const media = await this.preparer.prepare(post, assets);
    const caption = publishCaption(post.caption, post.hashtags);

    if (post.kind !== 'carousel') {
      const params: ContainerParams =
        post.kind === 'reel'
          ? {
              media_type: 'REELS',
              video_url: media.items[0]!.url,
              caption,
              share_to_feed: post.isSharedToFeed ?? true,
              cover_url: media.coverUrl,
              thumb_offset: media.thumbOffsetMs,
            }
          : { image_url: media.items[0]!.url, caption };
      await this.renewLease(ctx);
      const id = await this.api.createContainer(access.token, access.igUserId, params);
      await this.update(ctx, { parentContainerId: id, state: 'processing', pollCount: 0, waitStartedAt: new Date() });
      return false;
    }

    // Carousel: create the missing children, one by one, persisting each ID at once.
    const children = [...attempt.containerIds];
    for (let i = children.length; i < media.items.length; i++) {
      const item = media.items[i]!;
      await this.renewLease(ctx);
      const id = await this.api.createContainer(
        access.token,
        access.igUserId,
        item.kind === 'video' ? { media_type: 'VIDEO', video_url: item.url, is_carousel_item: true } : { image_url: item.url, is_carousel_item: true },
      );
      children.push(id);
      await this.update(ctx, { containerIds: children });
    }
    // Children (videos especially) must be processed before the parent is created.
    const states = await Promise.all(children.map((c) => this.api.containerStatus(access.token, c)));
    const bad = states.find((s) => s.statusCode === 'ERROR' || s.statusCode === 'EXPIRED');
    if (bad) {
      if (bad.statusCode === 'EXPIRED') {
        await this.update(ctx, { containerIds: [], state: 'creating_container' });
        return false;
      }
      await this.fail(ctx, attempt, post, 'permanent', `Instagram could not process a carousel item${bad.status ? ` (${bad.status})` : ''}`);
      return true;
    }
    if (states.some((s) => s.statusCode !== 'FINISHED')) return this.pollLater(ctx, attempt, post);
    await this.renewLease(ctx);
    const parent = await this.api.createContainer(access.token, access.igUserId, { media_type: 'CAROUSEL', children, caption });
    await this.update(ctx, { parentContainerId: parent, state: 'processing', pollCount: 0, waitStartedAt: new Date() });
    return false;
  }

  /** Step 3: wait until Meta finished processing the container. */
  private async awaitProcessing(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access) {
    const st = await this.api.containerStatus(access.token, attempt.parentContainerId!);
    switch (st.statusCode) {
      case 'FINISHED':
        await this.update(ctx, { state: 'publishing', pollCount: 0, waitStartedAt: null });
        return false;
      case 'PUBLISHED':
        // Only possible if a publish happened that we have no record of: verify, never publish again.
        await this.update(ctx, { state: 'publishing', publishRequestedAt: attempt.waitStartedAt ?? attempt.createdAt, pollCount: 0, waitStartedAt: new Date() });
        return false;
      case 'EXPIRED':
        await this.update(ctx, { state: 'creating_container', containerIds: [], parentContainerId: null, pollCount: 0, waitStartedAt: null });
        return false;
      case 'ERROR':
        await this.fail(ctx, attempt, post, 'permanent', `Instagram could not process the media${st.status ? ` (${st.status})` : ''}`);
        return true;
      default:
        return this.pollLater(ctx, attempt, post);
    }
  }

  /** Step 4: media_publish. The request time is saved first; from then on the outcome is verified, not repeated. */
  private async publish(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access) {
    await this.renewLease(ctx);
    await this.update(ctx, { publishRequestedAt: new Date(), pollCount: 0, waitStartedAt: null });
    try {
      const mediaId = await this.api.publishContainer(access.token, access.igUserId, attempt.parentContainerId!);
      await this.succeed(ctx, post, mediaId);
      return true;
    } catch (e) {
      if (e instanceof MetaApiError && e.isAmbiguous) {
        this.logger.warn(`Attempt ${attempt.id}: unclear publish response (${e.message}); checking with Meta`);
        await this.update(ctx, { errorKind: 'ambiguous', lastError: userMessage(e), waitStartedAt: new Date() });
        return false; // next step: verifyOutcome
      }
      // Meta answered and refused: nothing was published, so a later retry is safe.
      await this.update(ctx, { publishRequestedAt: null });
      throw e;
    }
  }

  /**
   * After an unclear publish or a crash during it: ask Meta. PUBLISHED → find the media and
   * finish; FINISHED → it was not published, so publishing again is safe; unknown after
   * several checks → manual resolution (SPECS §12 step 5).
   */
  private async verifyOutcome(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, access: Access) {
    let st: Awaited<ReturnType<InstagramApi['containerStatus']>>;
    try {
      st = await this.api.containerStatus(access.token, attempt.parentContainerId!);
    } catch (e) {
      if (classifyError(e) === 'auth') throw e;
      return this.outcomeLater(ctx, attempt, post, `Could not check the result with Instagram: ${userMessage(e)}`);
    }
    switch (st.statusCode) {
      case 'PUBLISHED': {
        const mediaId = await this.findPublishedMedia(access, post, attempt.publishRequestedAt!);
        if (mediaId) {
          await this.succeed(ctx, post, mediaId);
          return true;
        }
        return this.outcomeLater(ctx, attempt, post, 'Instagram reports the post as published but it is not visible yet');
      }
      case 'FINISHED':
        this.logger.warn(`Attempt ${attempt.id}: verified not published; publishing again`);
        await this.update(ctx, { publishRequestedAt: null, errorKind: null, pollCount: 0, waitStartedAt: null });
        return false;
      case 'IN_PROGRESS':
        return this.outcomeLater(ctx, attempt, post, 'Instagram is still processing the post');
      case 'EXPIRED':
        await this.update(ctx, { state: 'creating_container', containerIds: [], parentContainerId: null, publishRequestedAt: null, pollCount: 0, waitStartedAt: null });
        return false;
      case 'ERROR':
      default:
        await this.fail(ctx, attempt, post, 'permanent', `Instagram could not publish the post${st.status ? ` (${st.status})` : ''}`);
        return true;
    }
  }

  // ---- Outcomes ------------------------------------------------------------------------------

  /** The newest of our recent media whose caption matches the post and that is not older than the request. */
  private async findPublishedMedia(access: Access, post: Post, requestedAt: Date): Promise<string | null> {
    const page = await this.api.mediaPage(access.token, access.igUserId, null, RECENT_MEDIA);
    const want = normalizeCaption(publishCaption(post.caption, post.hashtags));
    const known = new Set(
      (await this.prisma.post.findMany({ where: { profileId: post.profileId, remoteId: { not: null }, origin: 'planned' }, select: { remoteId: true } })).map((p) => p.remoteId!),
    );
    const candidates = page.data.filter((m) => {
      if (known.has(m.id)) return false;
      if (m.timestamp && Date.parse(m.timestamp) < requestedAt.getTime() - CLOCK_SKEW_MS) return false;
      return normalizeCaption(m.caption) === want;
    });
    return candidates.length === 1 ? candidates[0]!.id : null;
  }

  private async succeed(ctx: { attemptId: string; lease: Date }, post: Post, mediaId: string) {
    await this.prisma.$transaction(async (tx) => {
      // An import may already have added this media as an imported post: the planned post replaces it.
      await tx.post.deleteMany({ where: { profileId: post.profileId, remoteId: mediaId, origin: 'imported' } });
      await tx.post.update({
        where: { id: post.id },
        data: { status: 'published', remoteId: mediaId, publishedAt: new Date(), publishError: null, revision: { increment: 1 } },
      });
      await tx.publishAttempt.update({
        where: { id: ctx.attemptId },
        data: { state: 'succeeded', remoteMediaId: mediaId, completedAt: new Date(), leaseUntil: null, nextRetryAt: null, errorKind: null, lastError: null },
      });
    });
    this.logger.log(`Attempt ${ctx.attemptId}: published as ${mediaId}`);
    await this.notifications.notify(post.ownerId, 'publish.succeeded', post.id, { message: 'Your post is live on Instagram.' }).catch(() => undefined);
    await this.sync.requestSync(post.ownerId).catch(() => undefined);
  }

  /** Ends the attempt; the post becomes failed with a visible reason (retry, reschedule or cancel). */
  private async fail(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, kind: ErrorKind, message: string) {
    const manual = kind === 'ambiguous';
    await this.prisma.$transaction(async (tx) => {
      await tx.publishAttempt.update({
        where: { id: ctx.attemptId },
        data: {
          state: manual ? 'needs_manual_resolution' : 'failed',
          errorKind: kind,
          lastError: message,
          completedAt: new Date(),
          leaseUntil: null,
          nextRetryAt: null,
        },
      });
      await tx.post.updateMany({
        where: { id: post.id, status: 'publishing' },
        data: { status: 'failed', publishError: message, revision: { increment: 1 } },
      });
    });
    this.logger.warn(`Attempt ${attempt.id}: ${manual ? 'needs manual resolution' : 'failed'} (${kind}): ${message}`);
    await this.notifications
      .notify(post.ownerId, manual ? 'publish.needs_attention' : 'publish.failed', post.id, { message })
      .catch(() => undefined);
  }

  private async finishAttempt(ctx: { attemptId: string }, data: Prisma.PublishAttemptUpdateInput) {
    await this.prisma.publishAttempt.update({ where: { id: ctx.attemptId }, data: { ...data, completedAt: new Date(), leaseUntil: null, nextRetryAt: null } });
  }

  // ---- Waiting and retries -------------------------------------------------------------------

  /** Container still processing: check again later, up to PUBLISH_POLL_MAX_MS. */
  private async pollLater(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post) {
    const started = attempt.waitStartedAt ?? new Date();
    if (Date.now() - started.getTime() > this.cfg.pollMaxMs) {
      // Treated as transient: containers stay valid for 24 h, so a later run continues polling.
      await this.update(ctx, { waitStartedAt: null, pollCount: 0 });
      await this.transientFailure(ctx, new Error('Instagram is taking unusually long to process the media'));
      return true;
    }
    await this.update(ctx, { waitStartedAt: started });
    await this.waitFor(ctx, pollDelayMs(this.cfg.pollBaseMs, attempt.pollCount), true);
    return true;
  }

  /** Outcome unknown: check again a few times, then ask the user. */
  private async outcomeLater(ctx: { attemptId: string; lease: Date }, attempt: PublishAttempt, post: Post, reason: string) {
    if (attempt.pollCount + 1 >= MAX_OUTCOME_CHECKS) {
      await this.fail(ctx, attempt, post, 'ambiguous', `${reason}. Check your Instagram profile: if the post is there, use Mark as published; otherwise retry.`);
      return true;
    }
    await this.update(ctx, { errorKind: 'ambiguous', lastError: reason });
    await this.waitFor(ctx, pollDelayMs(this.cfg.pollBaseMs, attempt.pollCount), true);
    return true;
  }

  /** Transient failure: bounded exponential backoff, then failed (SPECS §12 step 5). */
  private async transientFailure(ctx: { attemptId: string; lease: Date }, e: unknown) {
    const attempt = await this.prisma.publishAttempt.findUniqueOrThrow({ where: { id: ctx.attemptId } });
    if (attempt.leaseUntil?.getTime() !== ctx.lease.getTime()) return;
    const count = attempt.attemptCount + 1;
    if (count >= this.cfg.maxAttempts) {
      const post = await this.prisma.post.findUniqueOrThrow({ where: { id: attempt.postId } });
      if (attempt.publishRequestedAt) {
        await this.fail(ctx, attempt, post, 'ambiguous', `Publishing could not be confirmed: ${userMessage(e)}. Check your Instagram profile.`);
      } else {
        await this.fail(ctx, attempt, post, 'transient', `Instagram did not respond after ${count} tries: ${userMessage(e)}`);
      }
      return;
    }
    await this.update(ctx, { attemptCount: count });
    await this.waitFor(ctx, backoffMs(this.cfg.retryBaseMs, count), false, 'transient', userMessage(e));
  }

  /** Ends this run: the attempt continues at now + ms in whichever worker picks the kick up. */
  private async waitFor(ctx: { attemptId: string; lease: Date }, ms: number, isPoll: boolean, kind?: ErrorKind, message?: string) {
    const at = new Date(Date.now() + ms);
    const r = await this.prisma.publishAttempt.updateMany({
      where: { id: ctx.attemptId, leaseUntil: ctx.lease },
      data: {
        nextRetryAt: at,
        leaseUntil: null,
        ...(isPoll ? { pollCount: { increment: 1 } } : {}),
        ...(kind ? { errorKind: kind, lastError: message ?? null } : {}),
      },
    });
    if (r.count !== 1) throw new LeaseLost();
    // If Redis is down the sweep finds the attempt once nextRetryAt has passed.
    await this.queue.kickAttempt(ctx.attemptId, at);
  }

  private async renewLease(ctx: { attemptId: string; lease: Date }) {
    const next = new Date(Date.now() + this.cfg.leaseMs);
    const r = await this.prisma.publishAttempt.updateMany({ where: { id: ctx.attemptId, leaseUntil: ctx.lease }, data: { leaseUntil: next } });
    if (r.count !== 1) throw new LeaseLost();
    ctx.lease = next;
  }

  /** Fenced update: only while this run still holds the lease. */
  private async update(ctx: { attemptId: string; lease: Date }, data: Prisma.PublishAttemptUpdateManyMutationInput) {
    const r = await this.prisma.publishAttempt.updateMany({ where: { id: ctx.attemptId, leaseUntil: ctx.lease }, data });
    if (r.count !== 1) throw new LeaseLost();
  }

  private async loadAssets(post: Post): Promise<Map<string, MediaAsset>> {
    const assets = await this.prisma.mediaAsset.findMany({ where: { ownerId: post.ownerId, id: { in: post.mediaIds } } });
    return new Map(assets.map((a) => [a.id, a]));
  }
}
