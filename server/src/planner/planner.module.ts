import { Module } from '@nestjs/common';

import { MediaModule } from '../media/media.module.js';
import { PlannerController } from './planner.controller.js';
import { PlannerService } from './planner.service.js';
import { PostsController } from './posts.controller.js';

@Module({ imports: [MediaModule], controllers: [PlannerController, PostsController], providers: [PlannerService] })
export class PlannerModule {}
