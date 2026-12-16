import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ConnectionService } from './connection.service.js';
import { SyncQueue } from './sync-queue.service.js';

@ApiTags('instagram')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('instagram')
export class InstagramController {
  constructor(
    private readonly connections: ConnectionService,
    private readonly syncQueue: SyncQueue,
  ) {}

  /** Connection state for Settings: connected, needs_reconnect, disconnected or none. */
  @Get('connection')
  connection(@CurrentUserId() userId: string) {
    return this.connections.status(userId);
  }

  /** "Refresh" (SPECS §9): re-import profile and media in the background. */
  @Post('sync')
  @HttpCode(202)
  async sync(@CurrentUserId() userId: string) {
    await this.syncQueue.requestSync(userId);
    return { queued: true };
  }

  /** Disconnect (SPECS §9): removes the token; plans and media stay. */
  @Post('disconnect')
  @HttpCode(204)
  async disconnect(@CurrentUserId() userId: string) {
    await this.connections.disconnect(userId);
  }
}
