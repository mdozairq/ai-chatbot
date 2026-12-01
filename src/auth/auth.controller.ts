import { Body, Controller, Get, Inject, Post, Req, ValidationPipe } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../role/role-decorators.js';
import { Role } from '../role/role.enum.js';
import { AuthService, type GoogleUser } from './auth.service.js';
import { GoogleCredentialDto } from './dto/google-credential.dto.js';
import { UsersService } from '../users/users.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(UsersService) private readonly usersService: UsersService,
  ) {}

  @Post('google')
  @Roles(Role.PUBLIC)
  async signInWithGoogle(
    @Body(new ValidationPipe({ expectedType: GoogleCredentialDto }))
    payload: GoogleCredentialDto,
  ) {
    const verifiedUser = await this.authService.verifyGoogleIdToken(payload.credential);
    const user = await this.usersService.upsertGoogleProfile(verifiedUser);
    return this.authService.createSession(user);
  }

  @Get('me')
  @Roles(Role.USER)
  currentUser(@Req() request: Request & { user: GoogleUser }) {
    return request.user;
  }
}
