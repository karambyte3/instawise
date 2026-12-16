import { Module, type DynamicModule } from '@nestjs/common';

import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './config/config.module.js';
import type { AppConfig } from './config/env.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { HealthModule } from './health/health.module.js';
import { InstagramModule } from './instagram/instagram.module.js';
import { MediaModule } from './media/media.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PlannerModule } from './planner/planner.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { PublishingModule } from './publishing/publishing.module.js';
import { RedisModule } from './queue/redis.module.js';
import { UsersModule } from './users/users.module.js';

/** Modular monolith (SPECS §10): one codebase, API and worker as separate processes. */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        PrismaModule,
        RedisModule,
        CryptoModule,
        HealthModule,
        AuthModule,
        UsersModule,
        InstagramModule,
        ProfilesModule,
        MediaModule,
        PlannerModule,
        PublishingModule,
        NotificationsModule,
      ],
    };
  }
}
