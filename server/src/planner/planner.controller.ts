import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUserId } from '../auth/decorators.js';
import { SESSION_COOKIE } from '../auth/session.service.js';
import { ZodPipe } from '../common/zod-pipe.js';
import {
  GridSchema,
  HighlightsSchema,
  ProfileFieldsSchema,
  ReorderSchema,
  type GridInput,
  type ReorderInput,
  type HighlightsInput,
  type ProfileFields,
} from './planner.schemas.js';
import { PlannerService } from './planner.service.js';

@ApiTags('planner')
@ApiCookieAuth(SESSION_COOKIE)
@Controller()
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  /** Everything the profile screen needs, in the app's domain shapes. */
  @Get('planner')
  snapshot(@CurrentUserId() ownerId: string) {
    return this.planner.snapshot(ownerId);
  }

  /** Virtual pins (max 3), archive, manual draft order, corrected imported order. */
  @Put('grid')
  grid(@CurrentUserId() ownerId: string, @Body(new ZodPipe(GridSchema)) body: GridInput) {
    return this.planner.updateGrid(ownerId, body);
  }

  /** Reorder mode "Done": grid order and date swaps in one transaction (SPECS §4). */
  @Put('grid/reorder')
  reorder(@CurrentUserId() ownerId: string, @Body(new ZodPipe(ReorderSchema)) body: ReorderInput) {
    return this.planner.reorder(ownerId, body);
  }

  @Put('highlights')
  highlights(@CurrentUserId() ownerId: string, @Body(new ZodPipe(HighlightsSchema)) body: HighlightsInput) {
    return this.planner.replaceHighlights(ownerId, body);
  }

  @Patch('profile')
  profile(@CurrentUserId() ownerId: string, @Body(new ZodPipe(ProfileFieldsSchema)) body: ProfileFields) {
    return this.planner.updateProfileFields(ownerId, body);
  }
}
