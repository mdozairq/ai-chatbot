import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../role/role-decorators.js';
import { Role } from '../role/role.enum.js';
import { AuthService, type GoogleUser } from './auth.service.js';
import { GoogleCredentialDto } from './dto/google-credential.dto.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('google')
  @Roles(Role.PUBLIC)
  async signInWithGoogle(@Body() payload: GoogleCredentialDto) {
    const user = await this.authService.verifyGoogleIdToken(payload.credential);
    return this.authService.createSession(user);
  }

  @Get('me')
  @Roles(Role.USER)
  currentUser(@Req() request: Request & { user: GoogleUser }) {
    return request.user;
  }
}
