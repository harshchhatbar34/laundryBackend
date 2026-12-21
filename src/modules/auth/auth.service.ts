import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import User from '../user/user.model';
import Tenant from '../tenant/tenant.model';
import { generateReferralCode } from '../user/user.service';
import type { UserRole } from '@/types';
import { sendWelcomeEmail, sendPasswordResetEmail, sendOtpEmail } from '../../lib/email';
import { creditWallet } from '../wallet/wallet.service';
import { createNotification } from '../notification/notification.service';
import { logger } from '@/lib/logger';
import { checkRateLimit } from '@/lib/security';

const generateToken = (userId: string, role: UserRole) => {
  const options: SignOptions = { expiresIn: (process.env.JWT_EXPIRES_IN || '30d') as SignOptions['expiresIn'] };
  return jwt.sign({ id: userId, role }, process.env.JWT_SECRET as string, options);
};

/** Generate a cryptographically random 6-digit OTP string */
const generateOtp = (): string => {
  return crypto.randomInt(100000, 1000000).toString();
};

/** SHA-256 hash an OTP for safe storage */
const hashOtp = (otp: string): string => {
  return crypto.createHash('sha256').update(otp).digest('hex');
};

/**
 * Register a new customer.
 * Creates user as unverified, sends OTP email.
 * Returns userId + email for the OTP screen (NO jwt token).
 */
export const registerCustomer = async (body: {
  name: string;
  email: string;
  password: string;
  tenantCode?: string;
  mobileNumber?: string;
  referralCode?: string;
}) => {
  const { name, password, tenantCode, mobileNumber, referralCode } = body;
  if (typeof body.email !== 'string' || typeof password !== 'string') {
    throw Object.assign(new Error('Valid email and password are required.'), { statusCode: 400 });
  }
  const email = body.email.toLowerCase().trim();

  // Validate tenant code if provided
  let tenant = null;
  if (tenantCode) {
    tenant = await Tenant.findOne({ tenantCode: tenantCode.toUpperCase(), isActive: true });
    if (!tenant) {
      throw Object.assign(new Error('Invalid shop code. Please check and try again.'), { statusCode: 400 });
    }
  }

  // Validate referral code if provided
  let referrer = null;
  if (referralCode && referralCode.trim()) {
    referrer = await User.findOne({ referralCode: referralCode.trim().toUpperCase() });
    if (!referrer) {
      throw Object.assign(new Error('Invalid referral code. Please check and try again.'), { statusCode: 400 });
    }
  }

  const existing = await User.findOne({ email });
  if (existing) {
    if (!existing.isEmailVerified) {
      // Do not overwrite existing unverified account's password/phone; only issue a fresh OTP
      const otp = generateOtp();
      existing.otpCode = hashOtp(otp);
      existing.otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 min
      await existing.save();

      logger.info(`[AUTH_REG] ♻️ Re-issuing OTP for unverified account → to=${email}`);
      try {
        const sent = await sendOtpEmail(existing.email, existing.name, otp);
        if (sent) {
          logger.info(`[AUTH_REG] ✅ OTP email delivered successfully → to=${email}`);
        } else {
          logger.warn(`[AUTH_REG] ⚠️ OTP email failed to deliver → to=${email}`);
        }
      } catch (err) {
        logger.error(`[AUTH_REG] ❌ OTP email error → to=${email}`, err);
      }

      return { userId: String(existing._id), email: existing.email };
    }
    throw Object.assign(new Error('Email is already in use.'), { statusCode: 409 });
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const otp = generateOtp();
  const myReferralCode = await generateReferralCode();

  const user = await User.create({
    name,
    email,
    password: hashedPassword,
    mobileNumber: mobileNumber || null,
    role: 'customer',
    tenantId: tenant ? tenant._id : null,
    referralCode: myReferralCode,
    referredBy: referrer ? referrer._id : null,
    isEmailVerified: false,
    otpCode: hashOtp(otp),
    otpExpiry: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
  });

  logger.info(`[AUTH_REG] ✉️ Sending OTP → to=${email}`);
  try {
    const sent = await sendOtpEmail(email, name, otp);
    if (sent) {
      logger.info(`[AUTH_REG] ✅ OTP email delivered successfully → to=${email}`);
    } else {
      logger.warn(`[AUTH_REG] ⚠️ OTP email returned false → to=${email}`);
    }
  } catch (err) {
    logger.error(`[AUTH_REG] ❌ OTP email FAILED → to=${email}`, err);
  }

  return { userId: String(user._id), email };
};

/**
 * Verify OTP and complete registration.
 * On success: marks user verified, sends welcome email, returns JWT.
 */
export const verifyOtpService = async (userId: string, otp: string) => {
  if (!checkRateLimit(`otp:${userId}`, 5, 10 * 60 * 1000)) {
    throw Object.assign(new Error('Too many OTP attempts. Please request a new OTP later.'), { statusCode: 429 });
  }
  const user = await User.findById(userId);
  if (!user) {
    throw Object.assign(new Error('User not found.'), { statusCode: 404 });
  }
  if (user.isEmailVerified) {
    throw Object.assign(new Error('Email already verified. Please login.'), { statusCode: 400 });
  }
  if (!user.otpCode || !user.otpExpiry) {
    throw Object.assign(new Error('No OTP found. Please register again.'), { statusCode: 400 });
  }
  if (new Date() > user.otpExpiry) {
    throw Object.assign(new Error('OTP has expired. Please request a new one.'), { statusCode: 400 });
  }
  if (hashOtp(otp.trim()) !== user.otpCode) {
    throw Object.assign(new Error('Invalid OTP. Please check and try again.'), { statusCode: 400 });
  }

  // Mark verified and clear OTP
  user.isEmailVerified = true;
  user.otpCode = undefined;
  user.otpExpiry = undefined;
  if (!user.referralCode) {
    user.referralCode = await generateReferralCode();
  }
  await user.save();

  // Fetch tenant name for welcome email
  const tenant = user.tenantId ? await Tenant.findById(user.tenantId) : null;
  const shopName = tenant?.laundryName || process.env.APP_NAME || 'Qwasho';

  logger.info(`[AUTH_OTP] ✅ OTP verified → userId=${userId} email=${user.email}`);

  // Send welcome email now that registration is complete
  logger.info(`[AUTH_OTP] ✉️ Sending welcome email → to=${user.email}`);
  try {
    const sent = await sendWelcomeEmail(user.email, user.name, shopName);
    if (sent) {
      logger.info(`[AUTH_OTP] ✅ Welcome email delivered successfully → to=${user.email}`);
    } else {
      logger.warn(`[AUTH_OTP] ⚠️ Welcome email returned false → to=${user.email}`);
    }
  } catch (err) {
    logger.error(`[AUTH_OTP] ❌ Welcome email FAILED → to=${user.email}`, err);
  }

  // Referral Reward on verified signup
  if (user.referredBy) {
    try {
      const reward = tenant?.referralRewardAmount != null ? tenant.referralRewardAmount : 50;
      if (reward > 0) {
        await creditWallet(user.referredBy, reward, 'referral_signup', {
          fromUser: user._id,
          description: `Referral reward of ₹${reward} for inviting ${user.name}`,
        });
        await createNotification(user.referredBy, {
          title: '🎁 Referral Bonus Received!',
          body: `You received ₹${reward} wallet credit because ${user.name} joined using your referral code!`,
          type: 'system',
        });
        logger.info(`[REFERRAL_SIGNUP] 🎁 Credited ₹${reward} to referrer ${user.referredBy} from new user ${user._id}`);
      }
    } catch (refErr) {
      logger.error('[REFERRAL_SIGNUP] ❌ Failed to credit referrer:', refErr);
    }
  }

  const token = generateToken(String(user._id), 'customer');
  return { token, user };
};

/**
 * Resend OTP to a user who has not yet verified their email.
 */
export const resendOtpService = async (userId: string) => {
  if (!checkRateLimit(`resend:${userId}`, 3, 10 * 60 * 1000)) {
    throw Object.assign(new Error('Too many OTP requests. Please wait before trying again.'), { statusCode: 429 });
  }
  const user = await User.findById(userId);
  if (!user) {
    throw Object.assign(new Error('User not found.'), { statusCode: 404 });
  }
  if (user.isEmailVerified) {
    throw Object.assign(new Error('Email already verified.'), { statusCode: 400 });
  }

  const otp = generateOtp();
  user.otpCode = hashOtp(otp);
  user.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
  await user.save();

  logger.info(`[AUTH_OTP] ♻️ Resend OTP → to=${user.email}`);
  try {
    const sent = await sendOtpEmail(user.email, user.name, otp);
    if (sent) {
      logger.info(`[AUTH_OTP] ✅ OTP resent successfully → to=${user.email}`);
    } else {
      logger.warn(`[AUTH_OTP] ⚠️ OTP resend failed → to=${user.email}`);
    }
  } catch (err) {
    logger.error(`[AUTH_OTP] ❌ OTP resend FAILED → to=${user.email}`, err);
  }

  return { message: 'OTP resent successfully.' };
};

/**
 * Login for all roles.
 */
export const loginService = async (email: string, password: string) => {
  if (typeof email !== 'string' || typeof password !== 'string') {
    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 400 });
  }
  const normalizedEmail = email.toLowerCase().trim();
  if (!checkRateLimit(`login:${normalizedEmail}`, 10, 15 * 60 * 1000)) {
    throw Object.assign(new Error('Too many login attempts. Please try again later.'), { statusCode: 429 });
  }
  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
  }
  if (!user.isActive) {
    throw Object.assign(new Error('Account has been deactivated.'), { statusCode: 403 });
  }
  if (user.role === 'customer' && !user.isEmailVerified) {
    throw Object.assign(new Error('Please verify your email before logging in.'), { statusCode: 403 });
  }
  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
  }
  if (!user.referralCode) {
    user.referralCode = await generateReferralCode();
    await user.save();
  }
  const token = generateToken(String(user._id), user.role);
  return { token, user };
};

/**
 * Forgot password.
 */
export const forgotPasswordService = async (email: string) => {
  if (typeof email !== 'string') {
    throw Object.assign(new Error('Valid email is required.'), { statusCode: 400 });
  }
  const lowercaseEmail = email.toLowerCase().trim();
  if (!checkRateLimit(`forgot:${lowercaseEmail}`, 5, 15 * 60 * 1000)) {
    throw Object.assign(new Error('Too many password reset requests. Please try again later.'), { statusCode: 429 });
  }
  const user = await User.findOne({ email: lowercaseEmail });
  if (!user) {
    logger.warn(`[FORGOT_PASSWORD] Non-existent email request: email=${lowercaseEmail}`);
    // Return generic success to prevent email enumeration
    return { message: 'If that email is registered, a password reset link has been sent.' };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
  const tokenExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes validity
  user.resetPasswordToken = hashedToken;
  user.resetPasswordTokenExpiry = tokenExpiry;
  await user.save();

  try {
    await sendPasswordResetEmail(user.email, user.name, rawToken);
    logger.info(`[FORGOT_PASSWORD] ✅ Password reset email sent → to=${user.email}`);
  } catch (err) {
    logger.error(`[FORGOT_PASSWORD] ❌ Failed to send email to=${user.email}:`, err);
  }

  return { message: 'Password reset link has been sent to your email address.' };
};

/**
 * Reset password.
 */
export const resetPasswordService = async (rawToken: string, newPassword: string) => {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw Object.assign(new Error('Token is required.'), { statusCode: 400 });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw Object.assign(new Error('Password must be at least 8 characters long.'), { statusCode: 400 });
  }
  const cleanToken = rawToken.trim();
  const hashedToken = crypto.createHash('sha256').update(cleanToken).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordTokenExpiry: { $gt: new Date() },
  });

  if (!user) {
    throw Object.assign(new Error('Invalid or expired password reset link. Please request a new link.'), { statusCode: 400 });
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  user.password = hashedPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordTokenExpiry = undefined;
  await user.save();

  logger.info(`[RESET_PASSWORD] Password reset successful: userId=${user._id}`);
  return { message: 'Password reset successfully.' };
};
