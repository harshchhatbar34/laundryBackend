import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import { getWalletDetails } from '@/src/modules/wallet/wallet.service';
import type { AuthContext } from '@/types';

// GET /api/customer/wallet — get current wallet balance and credit logs
export const GET = withRole('customer')(async (_req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const wallet = await getWalletDetails(ctx.user._id);
    return sendSuccess(200, 'Wallet details fetched', wallet);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
