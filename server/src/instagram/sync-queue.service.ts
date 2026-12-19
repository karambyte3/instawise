import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

import { INSTAGRAM_QUEUE, REDIS } from '../queue/redis.module.js';

export type InstagramJob = { type: 'sync'; userId: string } | { type: 'refresh-tokens' };

/** Enqueues Instagram work for the worker process. PostgreSQL keeps the state; jobs are retriable. */
@Injectable()
export class SyncQueue implements OnModuleDestroy {
  private queue: Queue<InstagramJob> | null = null;
  private connection: Redis | null = null;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private get q() {
    if (!this.queue) {
      this.connection = this.redis.duplicate();
      this.queue = new Queue<InstagramJob>(INSTAGRAM_QUEUE, { connection: this.connection });
    }
    return this.queue;
  }

  /** One pending sync per user: repeated requests while one waits are merged. */
  async requestSync(userId: string) {
    await this.q.add('sync', { type: 'sync', userId }, {
      jobId: `sync-${userId}-${Math.floor(Date.now() / 60_000)}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: 100,
      removeOnFail: 500,
    });
  }

  /** Twice-daily token expiry check (expired connections ask the user to reconnect). */
  async scheduleTokenRefresh() {
    await this.q.upsertJobScheduler('refresh-tokens', { every: 12 * 3600_000 }, { name: 'refresh-tokens', data: { type: 'refresh-tokens' } });
  }

  async onModuleDestroy() {
    await this.queue?.close();
    // BullMQ does not close connections it was given.
    this.connection?.disconnect();
  }
}
