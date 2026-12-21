import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { verifyOtpService } from '@/src/modules/auth/auth.service';
import { parseBody, verifyOtpSchema } from '@/lib/validation';

// POST /api/auth/verify-otp
export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const { userId, otp } = parseBody(verifyOtpSchema, await req.json());
    const result = await verifyOtpService(userId, otp);
    return sendSuccess(200, 'Email verified successfully', result);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
}
