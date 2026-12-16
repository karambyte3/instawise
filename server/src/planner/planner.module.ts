import { Module } from '@nestjs/common';

import { PostsController } from './posts.controller.js';

@Module({ controllers: [PostsController] })
export class PlannerModule {}
