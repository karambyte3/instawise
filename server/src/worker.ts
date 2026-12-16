import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Worker } from 'bullmq';
import type { Redis } from 'ioredis';

import { AppModule } from './app.module.js';
import { loadConfig } from './config/env.js';
import { PUBLISHING_QUEUE, REDIS } from './queue/redis.module.js';

/**
 * Worker process: same codebase as the API (SPECS §10). In Phase 1 it only connects and
 * consumes nothing that publishes; the publishing processor arrives in Phase 4.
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

const shutdown = async () => {
  await worker.close();
  await ctx.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
logger.log(`Worker ready (${config.nodeEnv})`);
