import mongoose, { Schema } from 'mongoose';
import type { IUser } from '@/types';

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    mobileNumber: { type: String, trim: true, default: null },
    upiId: { type: String, trim: true, default: null },
    photo: { type: String, default: null },       // URL or file path
    password: { type: String, required: true },
    role: {
      type: String,
      enum: ['superadmin', 'owner', 'helper', 'customer'],
      default: 'customer',
    },
    // Only set for customers — permanently binds them to a Tenant/Owner
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
    },
    isActive: { type: Boolean, default: true },
    pushToken: { type: String, default: null },
    resetPasswordToken: { type: String, default: null },
    resetPasswordTokenExpiry: { type: Date, default: null },
    otpCode: { type: String, default: null },
    otpExpiry: { type: Date, default: null },
    isEmailVerified: { type: Boolean, default: false },
    referralCode: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    referredBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    walletBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {

    timestamps: true,
    toJSON: {
      transform: (_, ret: Record<string, unknown>) => {
        delete ret.password;
        delete ret.resetPasswordToken;
        delete ret.resetPasswordTokenExpiry;
        delete ret.otpCode;
        delete ret.otpExpiry;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Prevent model re-registration during hot reload
const User = mongoose.models.User ?? mongoose.model<IUser>('User', userSchema);
export default User;
