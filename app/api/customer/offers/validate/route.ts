import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import Tenant from '@/src/modules/tenant/tenant.model';
import User from '@/src/modules/user/user.model';
import { validateAndApplyOffer } from '@/src/modules/offer/offer.service';

// POST /api/customer/offers/validate — Validate and calculate coupon discount
export const POST = async (req: NextRequest) => {
  try {
    await connectDB();
    const body = await req.json();
    const { code, subtotal, tenantCode } = body;

    if (!code) {
      return sendError(400, 'Coupon code is required');
    }

    let tenant = null;
    const userId = req.headers.get('x-user-id');

    if (userId) {
      const user = await User.findById(userId).select('tenantId');
      if (user?.tenantId) {
        tenant = await Tenant.findById(user.tenantId);
      }
    }

    if (!tenant && tenantCode) {
      tenant = await Tenant.findOne({ tenantCode: tenantCode.toUpperCase() });
    }

    if (!tenant) {
      tenant = await Tenant.findOne({ isActive: true });
    }

    if (!tenant) return sendError(404, 'Tenant not found');

    const result = await validateAndApplyOffer(
      code,
      tenant._id,
      userId || undefined,
      Number(subtotal) || 0
    );

    return sendSuccess(200, 'Coupon applied successfully', result);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
};
