import { Module } from '@nestjs/common';

import { InstagramModule } from '../instagram/instagram.module.js';
import { MediaModule } from '../media/media.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MediaPreparer } from './media-preparer.js';
import { PublishQueue } from './publish-queue.js';
import { PublishSweeper } from './publish-sweeper.js';
import { PublisherService } from './publisher.service.js';

/**
 * Publishing engine (SPECS §12, Phase 4). The API only changes posts and kicks the queue; the
 * worker process runs PublisherService and PublishSweeper.
 */
@Module({
  imports: [InstagramModule, MediaModule, NotificationsModule],
  providers: [PublishQueue, MediaPreparer, PublisherService, PublishSweeper],
  exports: [PublishQueue, PublisherService, PublishSweeper],
})
export class PublishingModule {}
