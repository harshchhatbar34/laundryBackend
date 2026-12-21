import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import { getHelpersByOwner, createHelper, toggleHelperActive } from '@/src/modules/admin/admin.service';
import { parseBody, createHelperSchema, toggleHelperSchema } from '@/lib/validation';
import type { AuthContext } from '@/types';

// GET /api/owner/helpers
export const GET = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const url = new URL(req.url);
    const result = await getHelpersByOwner(
      ctx.user._id,
      Number(url.searchParams.get('page')) || 1,
      Number(url.searchParams.get('limit')) || 20
    );
    return sendSuccess(200, 'Helpers fetched', result);
  } catch (err: unknown) {
    console.error("GET /api/owner/helpers ERROR:", err);
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// POST /api/owner/helpers — create a helper account
export const POST = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const body = parseBody(createHelperSchema, await req.json());

    const helper = await createHelper(ctx.user._id, body);
    return sendSuccess(201, 'Helper account created', { helper });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// PATCH /api/owner/helpers — toggle helper active status
export const PATCH = withRole('owner')(async (req: NextRequest, _ctx: AuthContext) => {
  try {
    await connectDB();
    const { helperId, isActive } = parseBody(toggleHelperSchema, await req.json());
    const helper = await toggleHelperActive(helperId, isActive);
    return sendSuccess(200, 'Helper status updated', { helper });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
