import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_CONFIG, AppConfigModule } from '../config/config.module.js';
import type { Config } from '../config/config.js';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [APP_CONFIG],
      useFactory: (config: Config) => ({
        uri: config.databases.mongo_db.url,
        autoIndex: config.env !== 'prod',
        serverSelectionTimeoutMS: 10_000,
      }),
    }),
  ],
})
export class DatabaseModule {}
