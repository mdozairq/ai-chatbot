import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { GoogleUser } from '../auth/auth.service.js';
import type { UpdateUserProfileDto } from './dto/update-user-profile.dto.js';
import { User, UserStatus } from './schemas/user.schema.js';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
  status: UserStatus;
  lastLoginAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly model: Model<User>) {}

  async upsertGoogleProfile(googleUser: GoogleUser): Promise<GoogleUser> {
    const googleSub = googleUser.sub.trim();
    const email = googleUser.email.trim().toLowerCase();
    const name = googleUser.name?.trim().slice(0, 100) || email.split('@')[0];

    let user: User | null;
    try {
      user = await this.model
        .findOneAndUpdate(
          { googleSub, status: UserStatus.ACTIVE },
          {
            $set: {
              email,
              name,
              picture: googleUser.picture ?? null,
              lastLoginAt: new Date(),
            },
            $setOnInsert: { googleSub },
          },
          { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
        )
        .exec();
    } catch (error) {
      if (this.isDuplicateKeyError(error)) {
        const existing = await this.model.findOne({ googleSub }).exec();
        if (existing?.status === UserStatus.ACTIVE) {
          return this.toGoogleUser(existing);
        }
        throw new ForbiddenException('This user account is disabled');
      }
      throw error;
    }

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('This user account is disabled');
    }
    return this.toGoogleUser(user);
  }

  async getActiveIdentity(googleSub: string): Promise<GoogleUser> {
    const user = await this.model
      .findOne({ googleSub, status: UserStatus.ACTIVE })
      .exec();
    if (!user) {
      throw new UnauthorizedException('User account is not active');
    }
    return this.toGoogleUser(user);
  }

  async getProfile(googleSub: string): Promise<UserProfile> {
    const user = await this.model
      .findOne({ googleSub, status: UserStatus.ACTIVE })
      .exec();
    if (!user) {
      throw new NotFoundException('User profile not found');
    }
    return this.toProfile(user);
  }

  async updateProfile(
    googleSub: string,
    input: UpdateUserProfileDto,
  ): Promise<UserProfile> {
    const update: Record<string, unknown> = {};
    if (input.displayName !== undefined) {
      update.displayName = input.displayName?.trim() || null;
    }

    if (Object.keys(update).length === 0) {
      return this.getProfile(googleSub);
    }

    const user = await this.model
      .findOneAndUpdate(
        { googleSub, status: UserStatus.ACTIVE },
        { $set: update },
        { new: true, runValidators: true },
      )
      .exec();
    if (!user) {
      throw new NotFoundException('User profile not found');
    }
    return this.toProfile(user);
  }

  private toGoogleUser(user: User): GoogleUser {
    return {
      sub: user.googleSub,
      email: user.email,
      name: user.displayName || user.name,
      ...(user.picture ? { picture: user.picture } : {}),
    };
  }

  private toProfile(user: User): UserProfile {
    return {
      id: user._id.toString(),
      email: user.email,
      name: user.displayName || user.name,
      ...(user.picture ? { picture: user.picture } : {}),
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    );
  }
}
