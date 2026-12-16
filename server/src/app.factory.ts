import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';

import { AppModule } from './app.module.js';
import { SESSION_COOKIE } from './auth/session.service.js';
import type { AppConfig } from './config/env.js';

export async function createApp(config: AppConfig, options: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    logger: options.logger,
  });
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind the reverse proxy (SPECS §16)
  app.use(cookieParser());
  app.enableCors({ origin: config.appOrigin, credentials: true });
  app.enableShutdownHooks();

  if (config.nodeEnv !== 'production') {
    const doc = new DocumentBuilder()
      .setTitle('Feed planner API')
      .setVersion('0.1.0')
      .addCookieAuth(SESSION_COOKIE)
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, doc));
  }
  return app;
}
