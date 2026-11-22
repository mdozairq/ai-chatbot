import { Global, Module } from '@nestjs/common';
import { Configs, type Config } from './config.js';

export const APP_CONFIG = 'APP_CONFIG';

/**
 * Import and provide app configuration related classes.
 *
 * @module
 */
@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): Config => Configs(),
    },
  ],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
