import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { registerCustomer } from '@/src/modules/auth/auth.service';
import { parseBody, registerSchema } from '@/lib/validation';

// POST /api/auth/register
export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const { name, email, password, tenantCode, mobileNumber, referralCode } = parseBody(
      registerSchema,
      await req.json()
    );

    const result = await registerCustomer({ name, email, password, tenantCode, mobileNumber, referralCode });
    return sendSuccess(201, 'Account created successfully', result);
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
}
