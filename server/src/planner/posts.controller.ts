import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ZodPipe } from '../common/zod-pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Phase 1 subset: text fields only. Media, crops and schedule follow in Phase 3. */
const UpdatePostSchema = z.strictObject({
  revision: z.number().int().min(1),
  caption: z.string().max(2200).nullable().optional(),
  hashtags: z.array(z.string().min(1).max(100)).max(30).optional(),
  location: z.string().max(200).nullable().optional(),
});
type UpdatePostBody = z.infer<typeof UpdatePostSchema>;

/**
 * Every query is scoped by ownerId from the session (SPECS §15). Another user's post
 * returns 404, never 403, so IDs cannot be probed.
 */
@ApiTags('planner')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('posts')
export class PostsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@CurrentUserId() ownerId: string) {
    return this.prisma.post.findMany({ where: { ownerId, status: { not: 'removed' } }, orderBy: { createdAt: 'asc' } });
  }

  @Get(':id')
  async get(@CurrentUserId() ownerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    const post = await this.prisma.post.findFirst({ where: { id, ownerId } });
    if (!post) throw new NotFoundException();
    return post;
  }

  /** Optimistic concurrency: the update applies only if the stored revision still matches. */
  @Patch(':id')
  async update(
    @CurrentUserId() ownerId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(UpdatePostSchema)) body: UpdatePostBody,
  ) {
    const { revision, ...fields } = body;
    const result = await this.prisma.post.updateMany({
      where: { id, ownerId, revision, status: { notIn: ['publishing', 'removed'] } },
      data: { ...fields, revision: { increment: 1 } },
    });
    if (result.count === 1) return this.prisma.post.findFirstOrThrow({ where: { id, ownerId } });

    const current = await this.prisma.post.findFirst({ where: { id, ownerId }, select: { revision: true, status: true } });
    if (!current) throw new NotFoundException();
    if (current.status === 'publishing') throw new ConflictException({ message: 'Post is being published', status: current.status });
    throw new ConflictException({ message: 'Post was changed elsewhere', revision: current.revision });
  }
}
