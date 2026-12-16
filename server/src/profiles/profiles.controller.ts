import { Controller, Get, NotFoundException } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { toApiProfile } from '../planner/mappers.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** One profile per user initially (SPECS §1). */
@ApiTags('profiles')
@ApiCookieAuth(SESSION_COOKIE)
@Controller('profile')
export class ProfilesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async current(@CurrentUserId() ownerId: string) {
    const profile = await this.prisma.profile.findFirst({ where: { ownerId } });
    if (!profile) throw new NotFoundException('No profile yet');
    return { ...toApiProfile(profile), ownerId: profile.ownerId };
  }
}
