import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withAuth } from '@/lib/auth';
import Branch from '@/src/modules/branch/branch.model';
import Tenant from '@/src/modules/tenant/tenant.model';
import type { AuthContext } from '@/types';

/**
 * GET /api/branches/nearest?lat=xx&lng=xx&tenantCode=XXXX
 * Returns the nearest branch for the customer's tenant, and all branches sorted by distance.
 */
export const GET = withAuth(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();

    const url = new URL(req.url);
    const lat = parseFloat(url.searchParams.get('lat') ?? '');
    const lng = parseFloat(url.searchParams.get('lng') ?? '');
    const tenantCode = url.searchParams.get('tenantCode');

    if (isNaN(lat) || isNaN(lng)) {
      return sendError(400, 'lat and lng are required query parameters');
    }

    // Resolve tenant: prefer query param, fall back to user's tenantId
    let tenantId = null;

    if (ctx.user.role === 'customer') {
      const UserModel = (await import('@/src/modules/user/user.model')).default;
      const userDoc = await UserModel.findById(ctx.user._id);
      tenantId = userDoc?.tenantId ?? null;
    }

    if (!tenantId && tenantCode) {
      const tenant = await Tenant.findOne({ tenantCode: tenantCode.toUpperCase() });
      if (!tenant) return sendError(404, 'Invalid tenant code');
      tenantId = tenant._id;
    }

    const branchFilter: Record<string, any> = { isLive: true };
    if (tenantId) branchFilter.tenant = tenantId;

    // Fetch all live branches (optionally scoped by tenant) sorted near to far
    const branches = await Branch.find({
      ...branchFilter,
      location: {
        $near: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
        },
      },
    }).populate('owner', 'name email');

    let tenantInfo = null;
    const resolvedTenantId = tenantId || branches[0]?.tenant;
    if (resolvedTenantId) {
      const tenantDoc = await Tenant.findById(resolvedTenantId).select(
        'laundryName tenantCode upiId deliveryEnabled deliveryRanges'
      );
      if (tenantDoc) {
        tenantInfo = {
          laundryName: tenantDoc.laundryName,
          tenantCode: tenantDoc.tenantCode,
          upiId: tenantDoc.upiId ?? null,
          deliveryEnabled: Boolean(
            tenantDoc.deliveryEnabled && (tenantDoc.deliveryRanges?.length ?? 0) > 0
          ),
          deliveryRanges: tenantDoc.deliveryRanges ?? [],
        };
      }
    }

    return sendSuccess(200, 'Branches resolved', {
      branch: branches[0] || null,
      branches: branches,
      tenant: tenantInfo,
    });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
