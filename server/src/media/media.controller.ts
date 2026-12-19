import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { UPLOAD_LIMITS } from './media-limits.js';
import { MediaService } from './media.service.js';

const CreateUploadSchema = z.strictObject({
  kind: z.enum(['image', 'video']),
  mimeType: z.string().max(100),
  sizeBytes: z.number().int().min(1),
  width: z.number().int().min(1).max(UPLOAD_LIMITS.maxDimension),
  height: z.number().int().min(1).max(UPLOAD_LIMITS.maxDimension),
  durationSec: z.number().min(0).optional(),
  posterFor: z.uuid().optional(),
  checksum: z.string().max(128).optional(),
});

@ApiTags('media')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /** Step 1: reserve an asset and get a short-lived presigned PUT URL. */
  @Post('uploads')
  createUpload(@CurrentUserId() ownerId: string, @Body(new ZodPipe(CreateUploadSchema)) body: z.infer<typeof CreateUploadSchema>) {
    return this.media.createUpload(ownerId, body);
  }

  /** Step 2: after the PUT, the server verifies size and content type. */
  @Post(':id/complete')
  @HttpCode(200)
  complete(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.media.complete(ownerId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async delete(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.media.delete(ownerId, id);
  }
}
