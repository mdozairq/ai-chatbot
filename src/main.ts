import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { existsSync } from 'node:fs';
import { json } from 'express';
import { AppModule } from './app.module.js';
import { GlobalResponseInterceptor } from './common/response.interceptor.js';
import { Configs } from './config/config.js';
import { GlobalExceptionFilter } from './errors/custom.errors.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(json({ limit: '12mb' }));
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new GlobalResponseInterceptor());

  const { port, env } = Configs();
  await app.listen(port);
  logger.log(
    `Application listening on port ${port} (${env}); Google OAuth configured=${Boolean(Configs().google.client_id)}`,
  );
}
if (existsSync('.env')) process.loadEnvFile('.env');
void bootstrap().catch((error: unknown) => {
  console.error('Nest application failed to start', error);
  process.exitCode = 1;
});
