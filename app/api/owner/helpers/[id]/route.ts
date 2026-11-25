import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import { toggleHelperActive } from '@/src/modules/admin/admin.service';
import type { AuthContext } from '@/types';

// PATCH /api/owner/helpers/[id]
export const PATCH = withRole('owner')(
  async (req: NextRequest, ctx: AuthContext<{ id: string }>) => {
    try {
      await connectDB();
      const helperId = ctx.params.id;
      const { isActive } = await req.json();
      if (!helperId || typeof isActive !== 'boolean') {
        return sendError(400, 'isActive (boolean) is required');
      }
      const helper = await toggleHelperActive(helperId, isActive);
      return sendSuccess(200, 'Helper status updated', { helper });
    } catch (err: unknown) {
      const e = err as { message?: string; statusCode?: number };
      return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
    }
  }
);
