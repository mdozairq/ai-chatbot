import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ChatClientModule } from './chat-client/chat-client.module.js';
import { RolesGuard } from './role/role-guard.js';
import { SummarizeModule } from './summarize/summarize.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    SummarizeModule,
    ChatClientModule,
    HealthModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
