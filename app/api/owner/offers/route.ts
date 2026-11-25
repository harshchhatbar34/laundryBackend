import { NextRequest } from 'next/server';
import { connectDB } from '@/lib/db';
import { sendSuccess, sendError } from '@/lib/apiResponse';
import { withRole } from '@/lib/auth';
import Tenant from '@/src/modules/tenant/tenant.model';
import {
  getTenantOffers,
  createOffer,
  updateOffer,
  deleteOffer,
  toggleOffer,
} from '@/src/modules/offer/offer.service';
import type { AuthContext } from '@/types';

// GET /api/owner/offers — Fetch all offers for owner's tenant
export const GET = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category') || undefined;

    const offers = await getTenantOffers(tenant._id, { category });
    return sendSuccess(200, 'Offers fetched', { offers });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// POST /api/owner/offers — Create new offer
export const POST = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    const body = await req.json();
    if (!body.code || !body.type || body.value == null || !body.category) {
      return sendError(400, 'Code, category, type, and value are required');
    }

    const offer = await createOffer(tenant._id, body);
    return sendSuccess(201, 'Offer created successfully', { offer });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// PATCH /api/owner/offers — Update or toggle offer
export const PATCH = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    const body = await req.json();
    const { id, ...data } = body;
    if (!id) return sendError(400, 'Offer id is required');

    let offer;
    if (data.toggle !== undefined) {
      offer = await toggleOffer(id, tenant._id, Boolean(data.isActive));
    } else {
      offer = await updateOffer(id, tenant._id, data);
    }

    return sendSuccess(200, 'Offer updated successfully', { offer });
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});

// DELETE /api/owner/offers?id=... — Delete offer
export const DELETE = withRole('owner')(async (req: NextRequest, ctx: AuthContext) => {
  try {
    await connectDB();
    const tenant = await Tenant.findOne({ owner: ctx.user._id });
    if (!tenant) return sendError(404, 'Tenant not found');

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return sendError(400, 'Offer id is required');

    await deleteOffer(id, tenant._id);
    return sendSuccess(200, 'Offer deleted successfully');
  } catch (err: unknown) {
    const e = err as { message?: string; statusCode?: number };
    return sendError(e.statusCode ?? 500, e.message ?? 'Internal Server Error');
  }
});
