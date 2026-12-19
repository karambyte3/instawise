import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

import { PUBLISHING_QUEUE, REDIS } from '../queue/redis.module.js';

export type PublishJob = { type: 'post'; postId: string } | { type: 'attempt'; attemptId: string };

/** A kick that cannot reach Redis gives up after this long; the database sweep repeats it. */
const KICK_TIMEOUT_MS = 2_000;

/**
 * BullMQ jobs are only "kicks": a reminder to look at a post or attempt now. The state lives in
 * PostgreSQL (SPECS §10, §12), the worker re-reads it and does nothing if the kick is stale, and
 * the sweep re-sends kicks after a Redis loss. Job IDs are deterministic, so duplicate kicks merge.
 */
@Injectable()
export class PublishQueue implements OnModuleDestroy {
  private readonly logger = new Logger(PublishQueue.name);
  private queue: Queue<PublishJob> | null = null;
  private connection: Redis | null = null;
  private lastWarnAt = 0;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private get q() {
    if (!this.queue) {
      // Fail fast while Redis is down instead of queueing commands in memory.
      this.connection = this.redis.duplicate({ enableOfflineQueue: false, maxRetriesPerRequest: 1 });
      this.connection.on('error', () => undefined);
      this.queue = new Queue<PublishJob>(PUBLISHING_QUEUE, { connection: this.connection });
      this.queue.on('error', () => undefined);
    }
    return this.queue;
  }

  /** Look at this post now (due, publish now, retry). */
  kickPost(postId: string, revision: number): Promise<boolean> {
    return this.add({ type: 'post', postId }, `post-${postId}-${revision}`, 0);
  }

  /** Continue this attempt at `at` (after a wait, or when a dead worker's lease expired). */
  kickAttempt(attemptId: string, at: Date): Promise<boolean> {
    return this.add({ type: 'attempt', attemptId }, `attempt-${attemptId}-${at.getTime()}`, Math.max(0, at.getTime() - Date.now()));
  }

  /** Best effort: returns false when Redis is unreachable (the sweep will retry). */
  private async add(data: PublishJob, jobId: string, delay: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.q.add(data.type, data, { jobId, delay, removeOnComplete: true, removeOnFail: true, attempts: 1 }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Redis did not answer')), KICK_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch (e) {
      // A connection that gave up (e.g. Redis was down when it first connected) is rebuilt next time.
      if (this.connection && this.connection.status !== 'ready') this.reset();
      if (Date.now() - this.lastWarnAt > 30_000) {
        this.lastWarnAt = Date.now();
        this.logger.warn(`Queue unavailable, the sweep will retry: ${(e as Error).message}`);
      }
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private reset() {
    const q = this.queue;
    const c = this.connection;
    this.queue = null;
    this.connection = null;
    void q?.close().catch(() => undefined);
    c?.disconnect();
  }

  async onModuleDestroy() {
    await this.queue?.close().catch(() => undefined);
    this.connection?.disconnect();
  }
}
