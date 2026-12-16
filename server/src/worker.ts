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
import { INSTAGRAM_QUEUE, PUBLISHING_QUEUE, REDIS } from './queue/redis.module.js';

/**
 * Worker process: same codebase as the API (SPECS §10). Runs Instagram import and token
 * refresh jobs; the publishing processor arrives in Phase 4.
 */
const config = loadConfig();
const logger = new Logger('Worker');
const ctx = await NestFactory.createApplicationContext(AppModule.forRoot(config));
ctx.enableShutdownHooks();
const redis = ctx.get<Redis>(REDIS);

const worker = new Worker(
  PUBLISHING_QUEUE,
  async (job) => {
    logger.warn(`Job ${job.id} ignored: publishing is not implemented yet (Phase 4)`);
  },
  { connection: redis.duplicate(), concurrency: 1 },
);
worker.on('error', (err) => logger.error(err.message));

// Instagram import and token refresh (Phase 2). Errors carry Meta's message only, never tokens.
const importer = ctx.get(ImportService);
const connections = ctx.get(ConnectionService);
const instagramWorker = new Worker<InstagramJob>(
  INSTAGRAM_QUEUE,
  async (job) => {
    if (job.data.type === 'refresh-tokens') {
      const r = await connections.refreshDueTokens();
      logger.log(`Token refresh: ${r.refreshed} refreshed, ${r.failed} failed`);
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
instagramWorker.on('error', (err) => logger.error(err.message));
instagramWorker.on('failed', (job, err) => logger.warn(`Instagram job ${job?.name} failed: ${err.message}`));
await ctx.get(SyncQueue).scheduleTokenRefresh();

const shutdown = async () => {
  await worker.close();
  await instagramWorker.close();
  await ctx.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
logger.log(`Worker ready (${config.nodeEnv})`);
