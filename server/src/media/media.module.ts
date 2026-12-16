import { Module } from '@nestjs/common';

import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { StorageService } from './storage.service.js';

/** Uploads to private object storage (R2), verification, presigned URLs (SPECS §10). */
@Module({ controllers: [MediaController], providers: [StorageService, MediaService], exports: [MediaService, StorageService] })
export class MediaModule {}
