import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export enum UserStatus {
  ACTIVE = 'active',
  DISABLED = 'disabled',
}

@Schema({
  collection: 'users',
  timestamps: true,
  versionKey: false,
  strict: 'throw',
})
export class User {
  declare _id: Types.ObjectId;
  declare createdAt: Date;
  declare updatedAt: Date;

  @Prop({ type: String, required: true, trim: true })
  googleSub: string;

  @Prop({ type: String, required: true, trim: true, lowercase: true, maxlength: 254 })
  email: string;

  @Prop({ type: String, required: true, trim: true, maxlength: 100 })
  name: string;

  @Prop({ type: String, trim: true, maxlength: 80, default: null })
  displayName?: string | null;

  @Prop({ type: String, trim: true, maxlength: 2048, default: null })
  picture?: string | null;

  @Prop({
    type: String,
    enum: Object.values(UserStatus),
    default: UserStatus.ACTIVE,
    required: true,
  })
  status: UserStatus;

  @Prop({ type: Date, required: true })
  lastLoginAt: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ googleSub: 1 }, { unique: true, name: 'user_google_sub_unique' });
UserSchema.index({ email: 1 }, { name: 'user_email_lookup' });
UserSchema.index({ status: 1, lastLoginAt: -1 }, { name: 'user_status_last_login' });
