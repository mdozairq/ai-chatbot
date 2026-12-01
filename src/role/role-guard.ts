import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Configs } from '../config/config.js';
import { HttpError } from '../errors/custom.errors.js';
import { AuthService, type GoogleUser } from '../auth/auth.service.js';
import { ROLES_KEY } from './role-decorators.js';
import { Role } from './role.enum.js';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(UsersService) private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    return this.checkRoleBasedAuthorization(requiredRoles, request);
  }

  checkRoleBasedAuthorization = async (
    roles: Role[],
    request: Request,
  ): Promise<boolean> => {
    const userRole = roles[0];

    switch (userRole) {
      case Role.PUBLIC:
        this.logger.debug('Public route authorized');
        return true;
      case Role.ADMIN:
        return this.authorizeAdmin(request);
      case Role.USER:
        return this.authorizeUser(request);
      default:
        this.logger.warn(`Rejected request with unknown role ${String(userRole)}`);
        return false;
    }
  };

  private authorizeAdmin(request: Request): boolean {
    const token = this.readBearerToken(request);
    if (!token) {
      this.logger.warn('Admin request missing Authorization header');
      throw HttpError(HttpStatus.UNAUTHORIZED, 'Unauthorized admin!');
    }
    if (!Configs().admin_secret_key) {
      this.logger.error('Admin secret is not configured');
      throw HttpError(HttpStatus.UNAUTHORIZED, 'environment config errors!');
    }

    const authorized = Configs().admin_secret_key.toString() === token;
    if (!authorized) {
      this.logger.warn('Admin token rejected');
    }
    return authorized;
  }

  private async authorizeUser(request: Request): Promise<boolean> {
    const token = this.readBearerToken(request);
    if (!token) {
      this.logger.warn('User request missing Authorization header');
      throw HttpError(HttpStatus.UNAUTHORIZED, 'Google sign-in required');
    }

    let user: GoogleUser;
    try {
      user = this.authService.verifySessionToken(token);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`User token rejected: ${message}`);
      throw HttpError(HttpStatus.UNAUTHORIZED, 'Invalid or expired sign-in session');
    }

    const activeUser = await this.usersService.getActiveIdentity(user.sub);
    (request as Request & { user?: GoogleUser }).user = activeUser;
    return true;
  }

  private readBearerToken(request: Request): string | undefined {
    const header =
      request.headers.authorization ?? request.headers['Authorization'];
    const value = Array.isArray(header) ? header[0] : header;
    return value?.replace(/^Bearer\s+/i, '');
  }
}
