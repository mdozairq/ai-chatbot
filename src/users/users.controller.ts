import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Req,
  ValidationPipe,
} from '@nestjs/common';
import type { Request } from 'express';
import type { GoogleUser } from '../auth/auth.service.js';
import { Role } from '../role/role.enum.js';
import { Roles } from '../role/role-decorators.js';
import { UpdateUserProfileDto } from './dto/update-user-profile.dto.js';
import { UsersService } from './users.service.js';

@Controller('users')
@Roles(Role.USER)
export class UsersController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get('me')
  getMyProfile(@Req() request: Request & { user: GoogleUser }) {
    return this.usersService.getProfile(request.user.sub);
  }

  @Patch('me')
  updateMyProfile(
    @Body(new ValidationPipe({ expectedType: UpdateUserProfileDto }))
    input: UpdateUserProfileDto,
    @Req() request: Request & { user: GoogleUser },
  ) {
    return this.usersService.updateProfile(request.user.sub, input);
  }
}
