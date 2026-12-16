import { Module } from '@nestjs/common';

/** Publishing worker and outbox dispatch (Phase 4). Empty shell in Phase 1 so module boundaries exist from the start (SPECS §10). */
@Module({})
export class PublishingModule {}
