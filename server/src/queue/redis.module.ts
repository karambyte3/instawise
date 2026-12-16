import { Global, Module, type OnModuleDestroy, Inject } from '@nestjs/common';
import { Redis } from 'ioredis';

import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

export const REDIS = Symbol('REDIS');
/** Queue names. Redis is queue infrastructure only; PostgreSQL holds the record (SPECS §10). */
export const PUBLISHING_QUEUE = 'publishing';
/** Instagram import and token refresh jobs (Phase 2). */
export const INSTAGRAM_QUEUE = 'instagram';

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [APP_CONFIG],
      // BullMQ needs maxRetriesPerRequest: null on connections it uses for workers.
      useFactory: (c: AppConfig) => new Redis(c.redisUrl, { lazyConnect: true, maxRetriesPerRequest: null }),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onModuleDestroy() {
    this.redis.disconnect();
  }
}
