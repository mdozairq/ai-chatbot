import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { GlobalResponseInterceptor } from './common/response.interceptor.js';
import { Configs } from './config/config.js';
import { GlobalExceptionFilter } from './errors/custom.errors.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new GlobalResponseInterceptor());

  const { port, env } = Configs();
  await app.listen(port);
  logger.log(`Application listening on port ${port} (${env})`);
}
await bootstrap();
