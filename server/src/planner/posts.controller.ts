import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toApiPost } from './mappers.js';
import {
  PatchPostTextSchema,
  PostContentSchema,
  PublishNowSchema,
  RevisionSchema,
  UpdatePostSchema,
  type PatchPostText,
  type PostContent,
  type UpdatePost,
} from './planner.schemas.js';
import { PlannerService } from './planner.service.js';

/**
 * Planned posts. Another user's post returns 404, never 403, so IDs cannot be probed.
 * Every change sends the revision it read (optimistic concurrency, SPECS §10).
 */
@ApiTags('planner')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('posts')
export class PostsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planner: PlannerService,
  ) {}

  @Get()
  async list(@CurrentUserId() ownerId: string) {
    const posts = await this.prisma.post.findMany({ where: { ownerId, status: { not: 'removed' } }, orderBy: { createdAt: 'asc' } });
    return posts.map(toApiPost);
  }

  @Get(':id')
  async get(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    const post = await this.prisma.post.findFirst({ where: { id, ownerId } });
    if (!post) throw new NotFoundException();
    return toApiPost(post);
  }

  @Post()
  create(@CurrentUserId() ownerId: string, @Body(new ZodPipe(PostContentSchema)) body: PostContent) {
    return this.planner.createPost(ownerId, body);
  }

  /** Full update from the post editor. */
  @Put(':id')
  update(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(UpdatePostSchema)) body: UpdatePost) {
    return this.planner.updatePost(ownerId, id, body);
  }

  /** Text-only change (caption, hashtags, location). */
  @Patch(':id')
  patch(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(PatchPostTextSchema)) body: PatchPostText) {
    return this.planner.patchText(ownerId, id, body);
  }

  /** Mark as published (SPECS §4, §8): the post was published outside the app. */
  @Post(':id/mark-published')
  markPublished(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.markPublished(ownerId, id, body.revision);
  }

  @Post(':id/cancel-schedule')
  cancelSchedule(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.cancelSchedule(ownerId, id, body.revision);
  }

  /** Publish now (SPECS §7). The client confirms first; `timezone` is used if the post has none. */
  @Post(':id/publish-now')
  @HttpCode(200)
  publishNow(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(PublishNowSchema)) body: z.infer<typeof PublishNowSchema>,
  ) {
    return this.planner.publishNow(ownerId, id, body.revision, body.timezone);
  }

  /** Retry a failed post (SPECS §7, §12). */
  @Post(':id/retry')
  @HttpCode(200)
  retry(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.retry(ownerId, id, body.revision);
  }

  @Get(':id/attempts')
  attempts(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.planner.attempts(ownerId, id);
  }

  /** Posts published outside the app (SPECS §8): confirm or reject a suggested match. */
  @Post(':id/match/confirm')
  @HttpCode(200)
  confirmMatch(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.confirmMatch(ownerId, id, body.revision);
  }

  @Post(':id/match/reject')
  @HttpCode(200)
  rejectMatch(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.rejectMatch(ownerId, id, body.revision);
  }

  @Post(':id/remove')
  remove(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RevisionSchema)) body: z.infer<typeof RevisionSchema>,
  ) {
    return this.planner.removePost(ownerId, id, body.revision);
  }
}
