import { z, type ZodSchema } from 'zod';

export function parseBody<T>(schema: ZodSchema<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const msg = result.error.issues?.[0]?.message || 'Invalid request payload';
    throw Object.assign(new Error(msg), { statusCode: 400 });
  }
  return result.data;
}

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
  tenantCode: z.string().trim().max(32).optional(),
  mobileNumber: z.string().trim().max(24).optional(),
  referralCode: z.string().trim().max(32).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(128),
});

export const verifyOtpSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const createHelperSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
  mobileNumber: z.string().trim().max(24).optional(),
});

export const toggleHelperSchema = z.object({
  helperId: z.string().trim().min(1).max(64),
  isActive: z.boolean(),
});

export const addressSchema = z.object({
  label: z.string().trim().max(40).optional(),
  addressLine1: z.string().trim().min(1).max(250),
  addressLine2: z.string().trim().max(250).optional(),
  landmark: z.string().trim().max(150).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  pincode: z.string().trim().min(3).max(20),
  isDefault: z.boolean().optional(),
  location: z.object({
    type: z.literal('Point').optional(),
    coordinates: z.tuple([z.number(), z.number()]),
  }),
});

export const couponCreateSchema = z.object({
  code: z.string().trim().min(2).max(40),
  title: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).optional(),
  category: z.enum(['welcome', 'cart', 'product']).optional(),
  type: z.enum(['percentage', 'flat']),
  value: z.number().min(0),
  maxDiscount: z.number().min(0).optional(),
  minOrderAmount: z.number().min(0).optional(),
  applicableFirstOrders: z.number().int().min(1).optional(),
  serviceId: z.string().trim().optional(),
  serviceName: z.string().trim().max(120).optional(),
  imageUrl: z.string().trim().max(1000).optional(),
  maxUsage: z.number().int().min(1).optional(),
  isActive: z.boolean().optional(),
  expiresAt: z.string().optional(),
});

export const couponUpdateSchema = z.object({
  id: z.string().trim().min(1).max(64),
  data: couponCreateSchema.partial(),
});

export const branchUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(24).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(20).optional(),
  isActive: z.boolean().optional(),
  isOpen: z.boolean().optional(),
  disabledItems: z.array(z.string()).optional(),
  location: z
    .object({
      type: z.literal('Point').optional(),
      coordinates: z.tuple([z.number(), z.number()]),
    })
    .optional(),
});
