import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { MediaModule } from '../media/media.module.js';
import { ConnectionService } from './connection.service.js';
import { ImportService } from './import.service.js';
import { InstagramApi } from './instagram-api.js';
import { InstagramController } from './instagram.controller.js';
import { OAuthController } from './oauth.controller.js';
import { SyncQueue } from './sync-queue.service.js';

/** Instagram sign-in (Meta Unified login), token lifecycle and import (SPECS §8, Phase 2). */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [OAuthController, InstagramController],
  providers: [InstagramApi, ConnectionService, ImportService, SyncQueue],
  exports: [InstagramApi, ConnectionService, ImportService, SyncQueue],
})
export class InstagramModule {}
