import { Inject, Injectable, Logger } from '@nestjs/common';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PublishQueue } from './publish-queue.js';
import { ACTIVE_STATES } from './publisher.service.js';

/**
 * Recovery loop (SPECS §12 step 6). PostgreSQL is the record; this sweep turns it into queue
 * kicks, so nothing is lost when Redis is flushed or restarted, or when a worker dies:
 * - due scheduled posts (the oldest per account) are kicked;
 * - attempts whose wait is over, or whose worker's lease expired, are kicked;
 * - posts still unpublished well after their time raise one overdue alert.
 */
@Injectable()
export class PublishSweeper {
  private readonly logger = new Logger(PublishSweeper.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: PublishQueue,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.config.publishing.sweepMs);
    void this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.sweep();
    } catch (e) {
      this.logger.error(`Sweep failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  async sweep(now = new Date()) {
    // Oldest due post per account (same order as the claim's tie-breaking).
    const due = await this.prisma.$queryRaw<Array<{ id: string; revision: number }>>`
      SELECT DISTINCT ON ("profileId") id, revision FROM posts
      WHERE origin = 'planned' AND status = 'scheduled' AND "scheduledAt" <= ${now} AND "matchState" <> 'pending'
      ORDER BY "profileId", "scheduledAt" ASC, "createdAt" ASC, id ASC
      LIMIT 500`;
    for (const p of due) await this.queue.kickPost(p.id, p.revision);

    const resumable = await this.prisma.publishAttempt.findMany({
      where: {
        state: { in: [...ACTIVE_STATES] },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
        AND: [{ OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }],
      },
      select: { id: true, leaseUntil: true },
      take: 500,
    });
    for (const a of resumable) {
      if (a.leaseUntil) this.logger.warn(`Attempt ${a.id}: worker lease expired, resuming`);
      await this.queue.kickAttempt(a.id, now);
    }

    const overdue = await this.prisma.post.findMany({
      where: {
        origin: 'planned',
        status: { in: ['scheduled', 'publishing'] },
        scheduledAt: { lt: new Date(now.getTime() - this.config.publishing.overdueMs) },
        overdueNotifiedAt: null,
      },
      select: { id: true, ownerId: true, scheduledAt: true, matchState: true },
      take: 100,
    });
    for (const p of overdue) {
      const r = await this.prisma.post.updateMany({ where: { id: p.id, overdueNotifiedAt: null }, data: { overdueNotifiedAt: now } });
      if (r.count !== 1) continue;
      this.logger.error(`Post ${p.id} is overdue (scheduled ${p.scheduledAt?.toISOString()})`);
      const message =
        p.matchState === 'pending'
          ? 'Waiting for you to confirm whether this post was already published.'
          : 'This post was not published on time. It will go out as soon as possible.';
      await this.notifications.notify(p.ownerId, 'publish.delayed', p.id, { message }).catch(() => undefined);
    }
    return { due: due.length, resumed: resumable.length, overdue: overdue.length };
  }
}
