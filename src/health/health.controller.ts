import { Controller, Get, Logger } from '@nestjs/common';
import { Roles } from '../role/role-decorators.js';
import { Role } from '../role/role.enum.js';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  @Get()
  @Roles(Role.PUBLIC)
  healthStatus() {
    this.logger.log('Health check ok');
    return {
      status: 'ok',
    };
  }
}
