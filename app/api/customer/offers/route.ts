import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import Tenant from '@/src/modules/tenant/tenant.model';
import User from '@/src/modules/user/user.model';
import Coupon from '@/src/modules/coupon/coupon.model';
import { getCustomerOffersWithEligibility } from '@/src/modules/offer/offer.service';

// GET /api/customer/offers — Fetch offers with customer eligibility
export const GET = async (req: NextRequest) => {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const tenantCode = searchParams.get('tenantCode');
    const subtotal = Number(searchParams.get('subtotal')) || 0;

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

    if (!tenant) return sendSuccess(200, 'No active tenant', { offers: [], banners: [] });

    const offers = await getCustomerOffersWithEligibility(tenant._id, userId || undefined, subtotal);

    // Fetch active banner offers (shown on home page regardless of showInOffers)
    const bannerDocs = await Coupon.find({
      tenant: tenant._id,
      isActive: true,
      isBannerOffer: true,
      imageUrl: { $nin: ['', null] },
      $or: [{ expiresAt: null }, { expiresAt: { $gte: new Date() } }],
    }).sort({ createdAt: -1 });

    const banners = bannerDocs.map((o) => ({
      _id: o._id,
      code: o.code,
      title: o.title,
      description: o.description,
      imageUrl: o.imageUrl,
      value: o.value,
      type: o.type,
    }));

    return sendSuccess(200, 'Offers fetched', { offers, banners });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
};
