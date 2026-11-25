import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import Tenant from '@/src/modules/tenant/tenant.model';
import User from '@/src/modules/user/user.model';

// GET /api/closing-notice — Get active closing notice for customer / public display
export const GET = async (req: NextRequest) => {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const tenantCode = searchParams.get('tenantCode');

    let tenant = null;

    // 1. Try resolving user identity injected by middleware headers
    const userId = req.headers.get('x-user-id');
    const userRole = req.headers.get('x-user-role');

    if (userId) {
      if (userRole === 'owner') {
        tenant = await Tenant.findOne({ owner: userId });
      } else {
        const user = await User.findById(userId).select('tenantId');
        if (user?.tenantId) {
          tenant = await Tenant.findById(user.tenantId);
        }
      }
    }

    // 2. If not found by user, try tenantCode query param
    if (!tenant && tenantCode) {
      tenant = await Tenant.findOne({ tenantCode: tenantCode.toUpperCase() });
    }

    // 3. Fallback: find first active tenant in system
    if (!tenant) {
      tenant = await Tenant.findOne({ isActive: true });
    }

    if (!tenant || !tenant.closingNotice || !tenant.closingNotice.isActive) {
      return sendSuccess(200, 'No active closing notice', { active: false, notice: null });
    }

    const notice = tenant.closingNotice;
    const toDate = notice.toDate;

    // Check if toDate is defined and valid
    if (toDate) {
      const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
      // If toDate is strictly before today, notice is expired!
      if (toDate < today) {
        return sendSuccess(200, 'Closing notice expired', { active: false, notice: null });
      }
    }

    return sendSuccess(200, 'Active closing notice found', {
      active: true,
      notice: {
        title: notice.title || 'Prior Laundry Closing Notice',
        description: notice.description || '',
        fromDate: notice.fromDate || '',
        toDate: notice.toDate || '',
        branchId: notice.branchId || 'ALL',
        branchName: notice.branchName || 'All Branches',
        imageUrl: notice.imageUrl || '',
        isActive: true,
      },
    });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
};
