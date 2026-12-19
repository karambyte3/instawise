import { Module } from '@nestjs/common';

import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PushSender } from './push-sender.js';

/** Notification history and optional Web Push (SPECS §7, Phase 4). */
@Module({ controllers: [NotificationsController], providers: [NotificationsService, PushSender], exports: [NotificationsService, PushSender] })
export class NotificationsModule {}
