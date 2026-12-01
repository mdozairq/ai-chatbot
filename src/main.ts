import 'reflect-metadata';
import { Logger, ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { existsSync } from 'node:fs';
import express, { json } from 'express';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { GlobalResponseInterceptor } from './common/response.interceptor.js';
import { Configs } from './config/config.js';
import { GlobalExceptionFilter } from './errors/custom.errors.js';

const server = express();
let appReady: Promise<INestApplication> | undefined;

server.use((_request, _response, next) => {
  if (!appReady) {
    next(new Error('Nest application initialization has not started'));
    return;
  }
  void appReady.then(() => next()).catch(next);
});

async function bootstrap(): Promise<INestApplication> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(server),
    { bodyParser: false },
  );
  app.use(json({ limit: '12mb' }));
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new GlobalResponseInterceptor());

  await app.init();
  const { env } = Configs();
  logger.log(
    `Application initialized for ${env}; Google OAuth configured=${Boolean(Configs().google.client_id)}`,
  );
  return app;
}
if (existsSync('.env')) process.loadEnvFile('.env');
appReady = bootstrap();

const isVercelRuntime = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL,
);

if (!isVercelRuntime) {
  const localAppReady = appReady;
  void localAppReady
    .then(async (app) => {
      const { port, env } = Configs();
      await app.listen(port);
      new Logger('Bootstrap').log(`Application listening on port ${port} (${env})`);
    })
    .catch((error: unknown) => {
      console.error('Nest application failed to start', error);
      process.exitCode = 1;
    });
}

export default server;
