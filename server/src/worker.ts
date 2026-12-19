import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import type { Redis } from 'ioredis';

import { AppModule } from './app.module.js';
import { loadConfig } from './config/env.js';
import { ConnectionService } from './instagram/connection.service.js';
import { ImportService, NotConnectedError } from './instagram/import.service.js';
import { SyncQueue, type InstagramJob } from './instagram/sync-queue.service.js';
import type { PublishJob } from './publishing/publish-queue.js';
import { PublishSweeper } from './publishing/publish-sweeper.js';
import { PublisherService } from './publishing/publisher.service.js';
import { INSTAGRAM_QUEUE, PUBLISHING_QUEUE, REDIS } from './queue/redis.module.js';

/**
 * Worker process: same codebase as the API (SPECS §10). Runs publishing (SPECS §12), Instagram
 * import and token refresh jobs. Publishing state lives in PostgreSQL; queue jobs only wake the
 * worker, and the sweep re-creates them after a Redis loss or a worker crash.
 */
const config = loadConfig();
const logger = new Logger('Worker');
/** Redis outages produce an error per reconnect attempt; log each distinct message at most every 30 s. */
const lastLogged = new Map<string, number>();
const logError = (message: string) => {
  const now = Date.now();
  if ((lastLogged.get(message) ?? 0) > now - 30_000) return;
  lastLogged.set(message, now);
  logger.error(message);
};
const ctx = await NestFactory.createApplicationContext(AppModule.forRoot(config));
ctx.enableShutdownHooks();
const redis = ctx.get<Redis>(REDIS);

const publisher = ctx.get(PublisherService);
const worker = new Worker<PublishJob>(
  PUBLISHING_QUEUE,
  async (job) => {
    if (job.data.type === 'post') await publisher.handlePostKick(job.data.postId);
    else await publisher.run(job.data.attemptId);
  },
  // Attempts of different accounts run in parallel; one account is serialized by the claim.
  { connection: redis.duplicate(), concurrency: 4 },
);
worker.on('error', (err) => logError(err.message));
const sweeper = ctx.get(PublishSweeper);
sweeper.start();

// Instagram import and token refresh (Phase 2). Errors carry Meta's message only, never tokens.
const importer = ctx.get(ImportService);
const connections = ctx.get(ConnectionService);
const instagramWorker = new Worker<InstagramJob>(
  INSTAGRAM_QUEUE,
  async (job) => {
    if (job.data.type === 'refresh-tokens') {
      const r = await connections.expireTokens();
      logger.log(`Token check: ${r.expired} expired`);
      return r;
    }
    try {
      const r = await importer.sync(job.data.userId);
      logger.log(`Import for ${job.data.userId}: ${r.imported} new, ${r.updated} updated, ${r.cached} images cached`);
      return r;
    } catch (e) {
      // No connection: nothing to retry.
      if (e instanceof NotConnectedError) return { skipped: true };
      throw e;
    }
  },
  { connection: redis.duplicate(), concurrency: 2 },
);
instagramWorker.on('error', (err) => logError(err.message));
instagramWorker.on('failed', (job, err) => logger.warn(`Instagram job ${job?.name} failed: ${err.message}`));
await ctx.get(SyncQueue).scheduleTokenRefresh();

const shutdown = async () => {
  sweeper.stop();
  await worker.close();
  await instagramWorker.close();
  await ctx.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
logger.log(`Worker ready (${config.nodeEnv})`);
