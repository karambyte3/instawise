import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Redis } from 'ioredis';

import { Public } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../queue/redis.module.js';

async function check(fn: () => Promise<unknown>, timeoutMs = 2000): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([fn(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)))]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Liveness: the process answers. */
  @Public()
  @Get('live')
  live() {
    return { status: 'up' };
  }

  /** Readiness: database and Redis reachable. Details are component states only. */
  @Public()
  @Get()
  async ready() {
    const [database, redis] = await Promise.all([
      check(() => this.prisma.$queryRaw`SELECT 1`),
      check(async () => {
        if (this.redis.status === 'wait') await this.redis.connect();
        return this.redis.ping();
      }),
    ]);
    const body = { status: database === 'up' && redis === 'up' ? 'up' : 'down', database, redis };
    if (body.status !== 'up') throw new ServiceUnavailableException(body);
    return body;
  }
}
