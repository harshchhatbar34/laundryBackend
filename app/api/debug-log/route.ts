import { NextRequest, NextResponse } from 'next/server';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import fs from 'fs';
import path from 'path';

const logFile = path.join(process.cwd(), 'client-debug.log');

export const POST = withRole('superadmin')(async (req: NextRequest) => {
  if (process.env.NODE_ENV === 'production') {
    return sendError(403, 'Debug logging is disabled in production');
  }
  try {
    const body = await req.json();
    const entry = `[${new Date().toISOString()}] ${JSON.stringify(body)}\n`;
    console.log('[CLIENT_LOG]', JSON.stringify(body));
    fs.appendFileSync(logFile, entry);
    return sendSuccess(200, 'logged', { ok: true });
  } catch (err: any) {
    return sendSuccess(200, 'error logging', { error: err.message });
  }
});

export const GET = withRole('superadmin')(async () => {
  if (process.env.NODE_ENV === 'production') {
    return sendError(403, 'Debug logging is disabled in production');
  }
  if (fs.existsSync(logFile)) {
    const content = fs.readFileSync(logFile, 'utf8');
    return new NextResponse(content, { headers: { 'Content-Type': 'text/plain' } });
  }
  return new NextResponse('No logs yet', { headers: { 'Content-Type': 'text/plain' } });
});
