import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ChatClientModule } from './chat-client/chat-client.module.js';
import { RolesGuard } from './role/role-guard.js';
import { SummarizeModule } from './summarize/summarize.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AppConfigModule,
    AuthModule,
    UsersModule,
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
