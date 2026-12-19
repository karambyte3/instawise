import { Controller, Get, NotFoundException } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@ApiTags('users')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('me')
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async me(@CurrentUserId() userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, state: true, createdAt: true, connections: { select: { remoteAccountId: true, state: true } } },
    });
    if (!user) throw new NotFoundException();
    return user;
  }
}
