import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import Tenant from '@/src/modules/tenant/tenant.model';
import type { AuthContext } from '@/types';

// GET /api/owner/closing-notice — Fetch owner's closing notice settings
export const GET = withRole('owner')(async (_req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    const defaultNotice = {
      title: '',
      description: '',
      fromDate: '',
      toDate: '',
      branchId: 'ALL',
      branchName: 'All Branches',
      imageUrl: '',
      isActive: false,
    };

    return sendSuccess(200, 'Closing notice fetched', tenant.closingNotice || defaultNotice);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// PUT /api/owner/closing-notice — Save owner's closing notice settings
export const PUT = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const body = await req.json();

    const updatePayload: Record<string, unknown> = {
      'closingNotice.title': typeof body.title === 'string' ? body.title.trim() : '',
      'closingNotice.description': typeof body.description === 'string' ? body.description.trim() : '',
      'closingNotice.fromDate': typeof body.fromDate === 'string' ? body.fromDate.trim() : '',
      'closingNotice.toDate': typeof body.toDate === 'string' ? body.toDate.trim() : '',
      'closingNotice.branchId': typeof body.branchId === 'string' && body.branchId ? body.branchId : 'ALL',
      'closingNotice.branchName': typeof body.branchName === 'string' && body.branchName ? body.branchName : 'All Branches',
      'closingNotice.imageUrl': typeof body.imageUrl === 'string' ? body.imageUrl : '',
      'closingNotice.isActive': Boolean(body.isActive),
      'closingNotice.updatedAt': new Date(),
    };

    const tenant = await Tenant.findOneAndUpdate(
      { owner: ctx.user._id },
      { $set: updatePayload },
      { new: true }
    );
    if (!tenant) return sendError(404, 'Tenant not found');

    return sendSuccess(200, 'Closing notice updated successfully', tenant.closingNotice);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

export const POST = PUT;
