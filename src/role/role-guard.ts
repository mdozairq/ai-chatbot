import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Configs } from '../config/config.js';
import { HttpError } from '../errors/custom.errors.js';
import { ROLES_KEY } from './role-decorators.js';
import { Role } from './role.enum.js';

@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(private reflector: Reflector) {}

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

  private authorizeUser(request: Request): boolean {
    this.logger.debug('Validating role if USER');
    const token = this.readBearerToken(request);
    if (!token) {
      this.logger.warn('User request missing Authorization header');
      throw HttpError(HttpStatus.UNAUTHORIZED, 'Unauthorized user!');
    }

    try {
      this.verifyJwt(token, Configs().jwt.secret);
      this.logger.log('User token accepted');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`User token rejected: ${message}`);
      throw HttpError(HttpStatus.UNAUTHORIZED, 'Unauthorized user!');
    }
  }

  private readBearerToken(request: Request): string | undefined {
    const header =
      request.headers.authorization ?? request.headers['Authorization'];
    const value = Array.isArray(header) ? header[0] : header;
    return value?.replace(/^Bearer\s+/i, '');
  }

  private verifyJwt(token: string, secret: string): void {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed token');
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = JSON.parse(
      Buffer.from(encodedHeader, 'base64url').toString(),
    ) as { alg?: string };
    if (header.alg !== 'HS256') {
      throw new Error('Unsupported token algorithm');
    }

    const expected = createHmac('sha256', secret)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest();
    const actual = Buffer.from(encodedSignature, 'base64url');
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new Error('Invalid token signature');
    }

    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString(),
    ) as { exp?: number };
    if (typeof payload.exp === 'number' && payload.exp < Date.now() / 1000) {
      throw new Error('Token expired');
    }
  }
}
