import Coupon from '../coupon/coupon.model';
import Service from '../service/service.model';
import Order from '../order/order.model';
import User from '../user/user.model';
import { createNotification } from '../notification/notification.service';
import type { Types } from 'mongoose';

export interface CreateOfferInput {
  code: string;
  title?: string;
  description?: string;
  category: 'welcome' | 'cart' | 'product';
  type: 'percentage' | 'flat';
  value: number;
  maxDiscount?: number | null;
  minOrderAmount?: number;
  applicableFirstOrders?: number;
  serviceId?: string | null;
  serviceName?: string | null;
  imageUrl?: string | null;
  maxUsage?: number | null;
  expiresAt?: string | null;
  isActive?: boolean;
  isBannerOffer?: boolean;
  showInOffers?: boolean;
}

/**
 * Get all offers for a specific laundry tenant.
 */
export const getTenantOffers = async (
  tenantId: string | Types.ObjectId,
  filter?: { category?: string; activeOnly?: boolean }
) => {
  const query: any = { tenant: tenantId };
  if (filter?.activeOnly) {
    query.isActive = true;
    query.$or = [{ expiresAt: null }, { expiresAt: { $gte: new Date() } }];
  }
  if (filter?.category && filter.category !== 'all') {
    query.category = filter.category;
  }
  return Coupon.find(query).sort({ createdAt: -1 });
};

/**
 * Create a new offer for a tenant.
 */
export const createOffer = async (
  tenantId: string | Types.ObjectId,
  data: CreateOfferInput
) => {
  const normalizedCode = data.code.trim().toUpperCase();

  // Check code uniqueness within tenant
  const existing = await Coupon.findOne({ tenant: tenantId, code: normalizedCode });
  if (existing) {
    throw Object.assign(new Error(`Offer code "${normalizedCode}" already exists for your laundry`), {
      statusCode: 400,
    });
  }

  let serviceName = data.serviceName || '';
  // If product discount, verify service and automatically set discount on service
  if (data.category === 'product' && data.serviceId) {
    const serviceDoc = await Service.findById(data.serviceId);
    if (!serviceDoc) {
      throw Object.assign(new Error('Selected service not found'), { statusCode: 404 });
    }
    serviceName = serviceDoc.name;
    // Set discountPercent on the service
    await Service.findByIdAndUpdate(data.serviceId, { discount: data.value });
  }

  const offer = await Coupon.create({
    tenant: tenantId,
    code: normalizedCode,
    title: data.title?.trim() || `${data.value}${data.type === 'percentage' ? '% OFF' : '₹ OFF'}`,
    description: data.description?.trim() || '',
    category: data.category,
    type: data.type,
    value: data.value,
    maxDiscount: data.maxDiscount ?? null,
    minOrderAmount: data.minOrderAmount ?? 0,
    applicableFirstOrders: data.applicableFirstOrders ?? 1,
    serviceId: data.serviceId || null,
    serviceName,
    imageUrl: data.imageUrl || '',
    maxUsage: data.maxUsage ?? null,
    expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
    isActive: data.isActive !== false,
    isBannerOffer: Boolean(data.isBannerOffer),
    showInOffers: data.showInOffers !== false,
  });

  // Broadcast Notification: Notify all customers of this tenant
  broadcastOfferNotification(tenantId, offer).catch((err) => {
    console.error('[OFFER_BROADCAST] Failed to broadcast offer notification:', err);
  });

  return offer;
};

/**
 * Update an existing offer.
 */
export const updateOffer = async (
  id: string,
  tenantId: string | Types.ObjectId,
  data: Partial<CreateOfferInput>
) => {
  const offer = await Coupon.findOne({ _id: id, tenant: tenantId });
  if (!offer) {
    throw Object.assign(new Error('Offer not found'), { statusCode: 404 });
  }

  // If product offer changed status or value, sync service discount
  if (offer.category === 'product' && offer.serviceId) {
    if (data.isActive === false) {
      await Service.findByIdAndUpdate(offer.serviceId, { discount: 0 });
    } else if (data.value != null || data.isActive === true) {
      const discountVal = data.value != null ? data.value : offer.value;
      await Service.findByIdAndUpdate(offer.serviceId, { discount: discountVal });
    }
  }

  const updateFields: any = { ...data };
  if (data.code) updateFields.code = data.code.trim().toUpperCase();
  if (data.expiresAt) updateFields.expiresAt = new Date(data.expiresAt);

  const updated = await Coupon.findByIdAndUpdate(id, { $set: updateFields }, { new: true });
  return updated;
};

/**
 * Delete an offer. If it was a product offer, restore service discount to 0.
 */
export const deleteOffer = async (id: string, tenantId: string | Types.ObjectId) => {
  const offer = await Coupon.findOne({ _id: id, tenant: tenantId });
  if (!offer) {
    throw Object.assign(new Error('Offer not found'), { statusCode: 404 });
  }

  // Restore original service discount
  if (offer.category === 'product' && offer.serviceId) {
    await Service.findByIdAndUpdate(offer.serviceId, { discount: 0 });
  }

  await Coupon.findByIdAndDelete(id);
  return { success: true };
};

/**
 * Toggle an offer's active status.
 */
export const toggleOffer = async (
  id: string,
  tenantId: string | Types.ObjectId,
  isActive: boolean
) => {
  return updateOffer(id, tenantId, { isActive });
};

/**
 * Broadcast in-app & push notifications to all customers of the tenant.
 */
const broadcastOfferNotification = async (
  tenantId: string | Types.ObjectId,
  offer: any
) => {
  try {
    const customers = await User.find({
      role: 'customer',
      tenantId: tenantId,
      isActive: true,
    }).select('_id pushToken name');

    const discountText =
      offer.type === 'percentage'
        ? `${offer.value}% OFF${offer.maxDiscount ? ` up to ₹${offer.maxDiscount}` : ''}`
        : `Flat ₹${offer.value} OFF`;

    const title = `🎁 New Offer: ${offer.code} — ${discountText}!`;
    const body = offer.description
      ? offer.description
      : `Use code ${offer.code} on your next order. Tap to browse services & save!`;

    // Send notifications in parallel batches
    const promises = customers.map((c) =>
      createNotification(c._id, {
        title,
        body,
        type: 'system',
      }).catch((e) => console.log(`[OFFER_BROADCAST] Notification error for ${c._id}:`, e))
    );

    await Promise.all(promises);
    console.log(`[OFFER_BROADCAST] ✅ Broadcasted offer ${offer.code} to ${customers.length} customers`);
  } catch (err) {
    console.error('[OFFER_BROADCAST] Error during broadcast:', err);
  }
};

/**
 * Returns active offers for customer, annotated with dynamic eligibility information.
 */
export const getCustomerOffersWithEligibility = async (
  tenantId: string | Types.ObjectId,
  customerId?: string,
  subtotal = 0
) => {
  const offers = await Coupon.find({
    tenant: tenantId,
    isActive: true,
    showInOffers: { $ne: false },
    $or: [{ expiresAt: null }, { expiresAt: { $gte: new Date() } }],
  }).sort({ createdAt: -1 });

  // Get customer's completed/delivered order count for Welcome Offer checks
  let pastOrdersCount = 0;
  if (customerId) {
    pastOrdersCount = await Order.countDocuments({
      customer: customerId,
      status: { $in: ['completed', 'delivered'] },
    });
  }

  return offers.map((offer) => {
    let isEligible = true;
    let message = '';
    let ordersLeft = 0;
    let amountNeeded = 0;

    if (offer.category === 'welcome') {
      const allowedFirst = offer.applicableFirstOrders || 1;
      ordersLeft = Math.max(0, allowedFirst - pastOrdersCount);
      if (ordersLeft > 0) {
        isEligible = true;
        message = `Valid for your first ${allowedFirst} order(s) (${ordersLeft} left)`;
      } else {
        isEligible = false;
        message = `Valid only for first ${allowedFirst} orders (You have ${pastOrdersCount} orders)`;
      }
    } else if (offer.category === 'cart') {
      const min = offer.minOrderAmount || 0;
      if (subtotal >= min) {
        isEligible = true;
        message = `Unlocked! Tap Apply to save`;
      } else {
        isEligible = false;
        amountNeeded = min - subtotal;
        message = `Add ₹${amountNeeded} more to unlock`;
      }
    } else if (offer.category === 'product') {
      isEligible = true;
      message = `${offer.value}% OFF on ${offer.serviceName || 'selected service'}`;
    }

    // Expected discount estimate
    let discountAmount = 0;
    if (isEligible && subtotal > 0) {
      if (offer.type === 'percentage') {
        discountAmount = Math.min((subtotal * offer.value) / 100, offer.maxDiscount ?? Infinity);
      } else {
        discountAmount = Math.min(offer.value, subtotal);
      }
    }

    return {
      _id: offer._id,
      code: offer.code,
      title: offer.title,
      description: offer.description,
      category: offer.category,
      type: offer.type,
      value: offer.value,
      maxDiscount: offer.maxDiscount,
      minOrderAmount: offer.minOrderAmount,
      applicableFirstOrders: offer.applicableFirstOrders,
      serviceId: offer.serviceId,
      serviceName: offer.serviceName,
      imageUrl: offer.imageUrl,
      isEligible,
      ordersLeft,
      amountNeeded,
      message,
      estimatedDiscount: Math.round(discountAmount),
    };
  });
};

/**
 * Validate and calculate discount for an offer code applied in Cart.
 */
export const validateAndApplyOffer = async (
  code: string,
  tenantId: string | Types.ObjectId,
  customerId?: string,
  subtotal = 0
) => {
  const normalizedCode = code.trim().toUpperCase();
  const offer = await Coupon.findOne({
    code: normalizedCode,
    tenant: tenantId,
    isActive: true,
  });

  if (!offer) {
    throw Object.assign(new Error('Invalid or inactive coupon code'), { statusCode: 400 });
  }

  if (offer.expiresAt && offer.expiresAt < new Date()) {
    throw Object.assign(new Error('Coupon code has expired'), { statusCode: 400 });
  }

  // 1. Welcome Offer Check
  if (offer.category === 'welcome' && customerId) {
    const pastOrders = await Order.countDocuments({
      customer: customerId,
      status: { $in: ['completed', 'delivered'] },
    });
    const allowed = offer.applicableFirstOrders || 1;
    if (pastOrders >= allowed) {
      throw Object.assign(
        new Error(`This welcome offer is only valid for first ${allowed} order(s)`),
        { statusCode: 400 }
      );
    }
  }

  // 2. Minimum Order Amount Check
  if (subtotal < offer.minOrderAmount) {
    const diff = offer.minOrderAmount - subtotal;
    throw Object.assign(
      new Error(`Add ₹${diff} more to cart to use coupon ${offer.code} (Min order ₹${offer.minOrderAmount})`),
      { statusCode: 400 }
    );
  }

  // 3. Calculate Discount
  let discount = 0;
  if (offer.type === 'percentage') {
    discount = Math.min((subtotal * offer.value) / 100, offer.maxDiscount ?? Infinity);
  } else {
    discount = Math.min(offer.value, subtotal);
  }
  discount = Math.round(discount);

  const finalTotal = Math.max(0, subtotal - discount);

  return {
    valid: true,
    discount,
    finalTotal,
    offer: {
      _id: offer._id,
      code: offer.code,
      title: offer.title,
      category: offer.category,
      type: offer.type,
      value: offer.value,
      maxDiscount: offer.maxDiscount,
      minOrderAmount: offer.minOrderAmount,
    },
  };
};
