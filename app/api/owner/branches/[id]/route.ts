import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import { updateBranch } from '@/src/modules/branch/branch.service';
import { parseBody, branchUpdateSchema } from '@/lib/validation';
import type { AuthContext } from '@/types';

// GET /api/owner/branches/[id] — get single branch
export const GET = withRole('owner')(async (req: NextRequest, ctx: AuthContext & { params: { id: string } }) => {
  try {
    await connectDB();
    const branchId = (await Promise.resolve(ctx.params))?.id || req.nextUrl?.pathname?.split('/')?.filter(Boolean)?.pop() || ctx.params?.id;
    const Branch = (await import('@/src/modules/branch/branch.model')).default;
    const branch = await Branch.findOne({ _id: branchId, owner: ctx.user._id });
    if (!branch) return sendError(404, 'Branch not found');
    return sendSuccess(200, 'Branch fetched', { branch });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// PATCH /api/owner/branches/[id] — update branch details or disabledItems
export const PATCH = withRole('owner')(async (req: NextRequest, ctx: AuthContext & { params: { id: string } }) => {
  try {
    await connectDB();
    const branchId = (await Promise.resolve(ctx.params))?.id || req.nextUrl?.pathname?.split('/')?.filter(Boolean)?.pop() || ctx.params?.id;
    const body = parseBody(branchUpdateSchema, await req.json());
    let branch;
    if (Array.isArray(body.disabledItems)) {
      const { updateBranchDisabledItems } = await import('@/src/modules/branch/branch.service');
      branch = await updateBranchDisabledItems(branchId, ctx.user._id, body.disabledItems);
    } else {
      branch = await updateBranch(branchId, ctx.user._id, body);
    }
    return sendSuccess(200, 'Branch updated', { branch });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
