import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import Tenant from '@/src/modules/tenant/tenant.model';
import { validateDeliveryRanges } from '@/lib/delivery';
import type { AuthContext } from '@/types';

// GET /api/owner/profile — fetch owner's tenant profile
export const GET = withRole('owner')(async (_req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    return sendSuccess(200, 'Profile fetched', {
      laundryName: tenant.laundryName,
      upiId: tenant.upiId ?? null,
      city: tenant.city ?? null,
      state: tenant.state ?? null,
      referralRewardAmount: tenant.referralRewardAmount ?? 50,
      referralOrderCommissionPercent: tenant.referralOrderCommissionPercent ?? 1,
      deliveryEnabled: Boolean(tenant.deliveryEnabled),
      deliveryRanges: tenant.deliveryRanges ?? [],
      supportSettings: tenant.supportSettings ?? {},
    });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// PATCH /api/owner/profile — update laundry name and/or UPI ID
export const PATCH = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const body = await req.json();

    const allowedFields: Record<string, unknown> = {};
    if (typeof body.laundryName === 'string' && body.laundryName.trim()) {
      allowedFields.laundryName = body.laundryName.trim();
    }
    if (typeof body.upiId === 'string') {
      // allow empty string to clear it
      allowedFields.upiId = body.upiId.trim() || null;
    }
    if (typeof body.city === 'string') allowedFields.city = body.city.trim() || null;
    if (typeof body.state === 'string') allowedFields.state = body.state.trim() || null;
    if (typeof body.referralRewardAmount === 'number' && body.referralRewardAmount >= 0) {
      allowedFields.referralRewardAmount = body.referralRewardAmount;
    }
    if (typeof body.referralOrderCommissionPercent === 'number' && body.referralOrderCommissionPercent >= 0) {
      allowedFields.referralOrderCommissionPercent = body.referralOrderCommissionPercent;
    }
    if (typeof body.deliveryEnabled === 'boolean') {
      allowedFields.deliveryEnabled = body.deliveryEnabled;
    }
    if (body.deliveryRanges !== undefined) {
      allowedFields.deliveryRanges = validateDeliveryRanges(body.deliveryRanges);
    }
    if (body.supportSettings && typeof body.supportSettings === 'object') {
      const s = body.supportSettings as Record<string, unknown>;
      allowedFields.supportSettings = {
        phone: typeof s.phone === 'string' ? s.phone.trim() : '',
        whatsapp: typeof s.whatsapp === 'string' ? s.whatsapp.trim() : '',
        email: typeof s.email === 'string' ? s.email.trim() : '',
        faqs: typeof s.faqs === 'string' ? s.faqs.trim() : '',
        aboutUs: typeof s.aboutUs === 'string' ? s.aboutUs.trim() : '',
        termsAndConditions: typeof s.termsAndConditions === 'string' ? s.termsAndConditions.trim() : '',
        privacyPolicy: typeof s.privacyPolicy === 'string' ? s.privacyPolicy.trim() : '',
      };
    }

    if (Object.keys(allowedFields).length === 0) {
      return sendError(400, 'No valid fields to update');
    }

    const tenant = await Tenant.findOneAndUpdate(
      { owner: ctx.user._id },
      { $set: allowedFields },
      { new: true }
    );
    if (!tenant) return sendError(404, 'Tenant not found');

    return sendSuccess(200, 'Profile updated', {
      laundryName: tenant.laundryName,
      upiId: tenant.upiId ?? null,
      city: tenant.city ?? null,
      state: tenant.state ?? null,
      referralRewardAmount: tenant.referralRewardAmount ?? 50,
      referralOrderCommissionPercent: tenant.referralOrderCommissionPercent ?? 1,
      deliveryEnabled: Boolean(tenant.deliveryEnabled),
      deliveryRanges: tenant.deliveryRanges ?? [],
      supportSettings: tenant.supportSettings ?? {},
    });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
