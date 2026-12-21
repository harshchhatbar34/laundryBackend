import Order from './order.model';
import Service from '../service/service.model';
import Material from '../service/material.model';
import Item from '../service/item.model';
import Coupon from '../coupon/coupon.model';
import Address from '../user/address.model';
import User from '../user/user.model';
import Tenant from '../tenant/tenant.model';
import Branch from '../branch/branch.model';
import { calculateDeliveryCharge, haversineKm } from '@/lib/delivery';
import { creditWallet, debitWallet } from '../wallet/wallet.service';
import { createNotification } from '../notification/notification.service';
import { uploadBase64ToS3 } from '../../lib/s3';
import mongoose, { type Types } from 'mongoose';
import type { OrderStatus } from '@/types';

// ─── Status → Timestamp Field Map ────────────────────────────────────────────
const STATUS_TIMESTAMP_FIELD: Partial<Record<OrderStatus, string>> = {
  pending:          'pendingAt',
  accepted:         'acceptedAt',
  rejected:         'rejectedAt',
  pickup:           'pickupAt',
  picked_up:        'pickedUpAt',
  processing:       'processingAt',
  ready:            'readyAt',
  out_for_delivery: 'outForDeliveryAt',
  delivered:        'deliveredAt',
  completed:        'completedAt',
  cancelled:        'cancelledAt',
  failed_delivery:  'failedDeliveryAt',
};

/** Sets the dedicated per-status timestamp field — only once (won't overwrite). */
const stampStatusTime = (order: any, status: OrderStatus, at = new Date()) => {
  const field = STATUS_TIMESTAMP_FIELD[status];
  if (field && !order[field]) order[field] = at;
};


// ─── Status Filter Mapper ─────────────────────────────────────────────────────

const mapStatusFilter = (status?: string): any => {
  if (!status || status === 'all') return undefined;
  if (status === 'active') {
    return { $in: ['accepted', 'pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'failed_delivery'] };
  }
  if (status === 'in_progress') {
    return { $in: ['pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'failed_delivery'] };
  }
  if (status === 'completed') {
    return { $in: ['delivered', 'completed'] };
  }
  return status;
};

// ─── Pricing Calculator ───────────────────────────────────────────────────────

const calculatePricing = async (
  items: { material?: string; item: string; service: string; quantity: number }[],
  couponCode?: string,
  customerId?: Types.ObjectId | string
) => {
  let subtotal = 0;
  const processedItems = [];

  for (const orderItem of items) {
    // Handle both populated objects (if frontend sends them back) and raw string IDs
    const serviceId = typeof orderItem.service === 'object' ? (orderItem.service as any)._id : orderItem.service;
    const materialId = typeof orderItem.material === 'object' ? (orderItem.material as any)._id : orderItem.material;
    const itemId = typeof orderItem.item === 'object' ? (orderItem.item as any)._id : orderItem.item;

    const [serviceDoc, materialDoc, itemDoc] = await Promise.all([
      Service.findById(serviceId),
      materialId ? Material.findById(materialId) : null,
      Item.findById(itemId),
    ]);

    if (!serviceDoc || !itemDoc) {
      throw Object.assign(new Error('Invalid service or item in cart.'), { statusCode: 400 });
    }

    // Look up per-item price configuration inside serviceDoc.items
    let unitPrice = 0;
    const serviceItemConfig = serviceDoc.items?.find(
      (si: any) => (si.item?._id || si.item).toString() === itemId.toString()
    );

    if (serviceItemConfig && serviceItemConfig.price != null) {
      unitPrice = serviceItemConfig.price;
    } else {
      unitPrice = itemDoc.price || 0;
    }

    if ((serviceDoc as any).discount && (serviceDoc as any).discount > 0) {
      unitPrice = Math.max(0, Math.round(unitPrice * (1 - (serviceDoc as any).discount / 100)));
    }

    const lineTotal = unitPrice * orderItem.quantity;
    
    subtotal += lineTotal;
    const processedItem: any = {
      service: serviceId,
      item: itemId,
      quantity: orderItem.quantity,
      price: unitPrice,
    };
    if (materialId) {
      processedItem.material = materialId;
    }
    processedItems.push(processedItem);
  }

  let discount = 0;
  let couponDoc = null;

  if (couponCode) {
    couponDoc = await Coupon.findOne({ code: couponCode.toUpperCase(), isActive: true });
    if (!couponDoc) throw Object.assign(new Error('Invalid or expired coupon'), { statusCode: 400 });
    if (couponDoc.expiresAt && couponDoc.expiresAt < new Date()) {
      throw Object.assign(new Error('Coupon has expired'), { statusCode: 400 });
    }
    if (subtotal < couponDoc.minOrderAmount) {
      throw Object.assign(
        new Error(`Minimum order amount for this coupon is ₹${couponDoc.minOrderAmount}`),
        { statusCode: 400 }
      );
    }
    if (couponDoc.category === 'welcome' && customerId) {
      const pastOrders = await Order.countDocuments({
        customer: customerId,
        status: { $in: ['completed', 'delivered'] },
      });
      const allowed = couponDoc.applicableFirstOrders || 1;
      if (pastOrders >= allowed) {
        throw Object.assign(
          new Error(`This welcome offer is only valid for your first ${allowed} order(s)`),
          { statusCode: 400 }
        );
      }
    }
    if (couponDoc.maxUsage !== null && couponDoc.usageCount >= couponDoc.maxUsage) {
      throw Object.assign(new Error('Coupon usage limit reached'), { statusCode: 400 });
    }
    discount =
      couponDoc.type === 'percentage'
        ? Math.min((subtotal * couponDoc.value) / 100, couponDoc.maxDiscount ?? Infinity)
        : couponDoc.value;
  }

  return {
    subtotal,
    discount,
    total: Math.max(subtotal - discount, 0),
    couponDoc,
    processedItems,
  };
};

// ─── Create Order (Customer) ──────────────────────────────────────────────────

export const createOrder = async (
  customerId: Types.ObjectId | string,
  tenantId: Types.ObjectId | string,
  body: {
    branchId: string;
    items: { material?: string; item: string; service: string; quantity: number }[];
    addressId: string;
    scheduledPickup: { date: string; slot: string };
    couponCode?: string;
    paymentMethod?: 'cash' | 'upi';
    notes?: string;
    useWallet?: boolean;
  }
) => {
  const { branchId, items, addressId, scheduledPickup, couponCode, paymentMethod, notes, useWallet } = body;

  const address = await Address.findOne({ _id: addressId, user: customerId });
  if (!address) throw Object.assign(new Error('Address not found'), { statusCode: 404 });

  const { subtotal, discount, total, couponDoc, processedItems } = await calculatePricing(items, couponCode, customerId);

  const tenantDoc = await Tenant.findById(tenantId);
  let deliveryFee = 0;
  let deliveryDistanceKm: number | null = null;

  if (tenantDoc?.deliveryEnabled && (tenantDoc.deliveryRanges?.length ?? 0) > 0) {
    const branchDoc = await Branch.findById(branchId);
    const branchCoords = branchDoc?.location?.coordinates; // [lng, lat]
    const addrCoords = address.location?.coordinates; // [lng, lat]

    if (!branchCoords || branchCoords.length < 2 || !addrCoords || addrCoords.length < 2) {
      throw Object.assign(new Error('Unable to determine delivery distance for your location.'), { statusCode: 400 });
    }

    const distanceKm = haversineKm(branchCoords[1], branchCoords[0], addrCoords[1], addrCoords[0]);
    const calc = calculateDeliveryCharge(distanceKm, subtotal, tenantDoc.deliveryRanges);
    if (!calc.deliverable) {
      const maxKm = Math.max(...tenantDoc.deliveryRanges!.map((r: { toKm: number }) => r.toKm));
      throw Object.assign(
        new Error(
          `Your location (${distanceKm.toFixed(1)} km) is outside this branch's delivery range (up to ${maxKm} km).`
        ),
        { statusCode: 400 }
      );
    }
    deliveryFee = calc.deliveryFee;
    deliveryDistanceKm = calc.distanceKm;
  }

  let walletDiscount = 0;
  const totalWithDelivery = total + deliveryFee;
  let finalTotal = totalWithDelivery;

  if (useWallet) {
    const customer = await User.findById(customerId);
    if (customer && (customer.walletBalance || 0) > 0) {
      walletDiscount = Math.min(customer.walletBalance || 0, totalWithDelivery);
      finalTotal = Math.max(0, totalWithDelivery - walletDiscount);
    }
  }

  const order = await Order.create({
    tenant: tenantId,
    branch: branchId,
    customer: customerId,
    items: processedItems,
    address: addressId,
    scheduledPickup: { date: new Date(scheduledPickup.date), slot: scheduledPickup.slot },
    coupon: couponDoc?._id ?? null,
    deliveryDistanceKm,
    pricing: { subtotal, discount, walletDiscount, deliveryFee, total: finalTotal },
    paymentMethod: paymentMethod ?? 'cash',
    notes: notes ?? '',
    timeline: [{ status: 'pending', note: 'Order placed by customer', updatedBy: customerId }],
    pendingAt: new Date(),
  });

  if (walletDiscount > 0) {
    const debited = await debitWallet(customerId, walletDiscount, 'order_payment', {
      order: order._id,
      description: `Applied ₹${walletDiscount} wallet credit to order #${order.orderNumber}`,
    });
    if (!debited) {
      await Order.findByIdAndDelete(order._id);
      throw Object.assign(new Error('Insufficient wallet balance. Please try again.'), { statusCode: 409 });
    }
  }

  if (couponDoc) {
    const updatedCoupon = await Coupon.findOneAndUpdate(
      {
        _id: couponDoc._id,
        $or: [
          { maxUsage: null },
          { maxUsage: { $exists: false } },
          { $expr: { $lt: ['$usageCount', '$maxUsage'] } },
        ],
      },
      { $inc: { usageCount: 1 } },
      { new: true }
    );
    if (!updatedCoupon) {
      await Order.findByIdAndDelete(order._id);
      throw Object.assign(new Error('Coupon usage limit reached.'), { statusCode: 400 });
    }
  }

  // Notify Customer
  await createNotification(customerId, {
    title: '🎉 Order Placed!',
    body: `Your order ${order.orderNumber} has been placed. Waiting for confirmation.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  // Notify Owner
  if (tenantDoc && tenantDoc.owner) {
    await createNotification(tenantDoc.owner, {
      title: '📦 New Order Received!',
      body: `A new order ${order.orderNumber} has been placed. Please review and confirm it.`,
      type: 'order',
      refId: order._id as Types.ObjectId,
    });
  }

  // Referral Order Commission (1% to referrer)
  try {
    const customerDoc = await User.findById(customerId);
    if (customerDoc && customerDoc.referredBy && finalTotal > 0) {
      const commissionPercent = tenantDoc?.referralOrderCommissionPercent != null ? tenantDoc.referralOrderCommissionPercent : 1;
      if (commissionPercent > 0) {
        const commissionAmount = Math.max(1, Math.round((finalTotal * commissionPercent) / 100));
        await creditWallet(customerDoc.referredBy, commissionAmount, 'referral_order_commission', {
          fromUser: customerId,
          order: order._id,
          description: `Received ${commissionPercent}% referral cashback (₹${commissionAmount}) from ${customerDoc.name}'s order #${order.orderNumber}`,
        });
        await createNotification(customerDoc.referredBy, {
          title: '💰 Referral Cashback Received!',
          body: `You received ₹${commissionAmount} (${commissionPercent}% cashback) from ${customerDoc.name}'s order #${order.orderNumber}!`,
          type: 'order',
          refId: order._id as Types.ObjectId,
        });
      }
    }
  } catch (err) {
    console.error('[REFERRAL_ORDER_COMMISSION] Failed to credit commission:', err);
  }

  return order.populate(['address', 'items.material', 'items.item', 'items.service']);
};

// ─── Get Customer Orders ──────────────────────────────────────────────────────

export const getCustomerOrders = async (
  customerId: Types.ObjectId | string,
  { page = 1, limit = 10, status }: { page?: number; limit?: number; status?: string }
) => {
  const query: Record<string, unknown> = { customer: customerId };
  const statusQuery = mapStatusFilter(status);
  if (statusQuery !== undefined) {
    query.status = statusQuery;
  }
  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(query)
      .populate('items.material items.item items.service')
      .populate('address')
      .populate('branch', 'name city')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(query),
  ]);

  return { orders, total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ─── Get Single Order ─────────────────────────────────────────────────────────

export const getOrderById = async (orderId: string, customerId?: Types.ObjectId | string) => {
  const query: Record<string, unknown> = { _id: orderId };
  if (customerId) query.customer = customerId;

  const order = await Order.findOne(query)
    .populate('items.material items.item items.service')
    .populate('address')
    .populate('customer', 'name email mobileNumber')
    .populate('helper', 'name email mobileNumber')
    .populate('pickedUpBy', 'name email mobileNumber')
    .populate('preparedBy', 'name email mobileNumber')
    .populate('deliveredBy', 'name email mobileNumber')
    .populate('branch', 'name city phone')
    .populate('coupon', 'code type value')
    .populate({
      path: 'tenant',
      select: 'laundryName tenantCode owner',
      populate: {
        path: 'owner',
        select: 'name email mobileNumber',
      },
    });

  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  // Check if order is already rated (lazy load Rating model to avoid circular deps)
  const Rating = (await import('../rating/rating.model')).default;
  const ratingExists = await Rating.exists({ order: orderId });

  const orderObj = order.toJSON();
  return { ...orderObj, isRated: !!ratingExists };
};

// ─── Cancel Order (Customer) ──────────────────────────────────────────────────

export const cancelOrder = async (orderId: string, customerId: Types.ObjectId | string) => {
  const order = await Order.findOne({ _id: orderId, customer: customerId });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (!['pending', 'accepted'].includes(order.status)) {
    throw Object.assign(new Error('Order cannot be cancelled at this stage.'), { statusCode: 400 });
  }

  order.status = 'cancelled';
  stampStatusTime(order, 'cancelled');
  order.timeline.push({ status: 'cancelled', note: 'Cancelled by customer', updatedBy: customerId as Types.ObjectId, updatedAt: new Date() });
  await order.save();

  await createNotification(customerId, {
    title: 'Order Cancelled',
    body: `Your order ${order.orderNumber} has been cancelled.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order;
};

// ─── Reschedule Delivery (Customer) ───────────────────────────────────────────

export const rescheduleDelivery = async (
  orderId: string,
  customerId: Types.ObjectId | string,
  newDeliveryDate: string
) => {
  const order = await Order.findOne({ _id: orderId, customer: customerId });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (order.status !== 'failed_delivery') {
    throw Object.assign(new Error('Delivery rescheduling is only allowed after a failed delivery attempt.'), { statusCode: 400 });
  }

  order.scheduledDelivery = new Date(newDeliveryDate);
  order.status = 'ready'; // revert to ready so helper can re-attempt delivery
  stampStatusTime(order, 'ready');
  order.timeline.push({
    status: 'ready',
    note: `Customer rescheduled delivery to ${newDeliveryDate}`,
    updatedBy: customerId as Types.ObjectId,
    updatedAt: new Date(),
  });
  await order.save();

  // Notify helper if assigned
  if (order.helper) {
    await createNotification(order.helper, {
      title: 'Delivery Rescheduled',
      body: `Customer rescheduled delivery for order ${order.orderNumber}.`,
      type: 'order',
      refId: order._id as Types.ObjectId,
    });
  }

  return order;
};

// ─── Owner: Get Tenant Orders (General orders lookup for owner) ────────────────
export const getTenantOrders = async (
  tenantId: string,
  {
    page = 1,
    limit = 20,
    status,
    customerId,
    search,
    branchId,
    paymentMode,
    startDate,
    endDate,
  }: {
    page?: number;
    limit?: number;
    status?: string;
    customerId?: string;
    search?: string;
    branchId?: string;
    paymentMode?: string;
    startDate?: string;
    endDate?: string;
  }
) => {
  const query: Record<string, any> = { tenant: tenantId };
  const statusQuery = mapStatusFilter(status);
  if (statusQuery !== undefined) {
    query.status = statusQuery;
  }
  if (customerId) query.customer = customerId;
  if (branchId && branchId !== 'all') query.branch = branchId;
  if (paymentMode && paymentMode !== 'all') {
    query.paymentMethod = paymentMode;
  }
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) {
      query.createdAt.$gte = new Date(startDate);
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt.$lte = end;
    }
  }
  if (search) {
    const escaped = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.orderNumber = regex;
  }
  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(query)
      .populate('customer', 'name email mobileNumber')
      .populate('items.material items.item items.service')
      .populate('address')
      .populate('branch', 'name city phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(query),
  ]);

  return { orders, total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ─── Owner: Get Branch Orders ─────────────────────────────────────────────────

export const getBranchOrders = async (
  branchId: string,
  { page = 1, limit = 20, status }: { page?: number; limit?: number; status?: string }
) => {
  const query: Record<string, unknown> = { branch: branchId };
  const statusQuery = mapStatusFilter(status);
  if (statusQuery !== undefined) {
    query.status = statusQuery;
  }
  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(query)
      .populate('customer', 'name email')
      .populate('items.material items.item items.service')
      .populate('address')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(query),
  ]);

  return { orders, total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ─── Owner: Accept / Reject Order ────────────────────────────────────────────

export const ownerRespondToOrder = async (
  orderId: string,
  ownerId: Types.ObjectId | string,
  action: 'accept' | 'reject',
  note?: string
) => {
  const tenant = await Tenant.findOne({ owner: ownerId });
  if (!tenant) throw Object.assign(new Error('Tenant not found for owner'), { statusCode: 403 });

  const order = await Order.findOne({ _id: orderId, tenant: tenant._id }).populate('branch');
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (order.status !== 'pending') {
    throw Object.assign(new Error('Only pending orders can be accepted or rejected.'), { statusCode: 400 });
  }

  const newStatus: OrderStatus = action === 'accept' ? 'accepted' : 'rejected';
  order.status = newStatus;
  stampStatusTime(order, newStatus);
  order.timeline.push({ status: newStatus, note: note ?? '', updatedBy: ownerId as Types.ObjectId, updatedAt: new Date() });
  await order.save();

  await createNotification(order.customer, {
    title: action === 'accept' ? '✅ Order Accepted' : '❌ Order Rejected',
    body:
      action === 'accept'
        ? `Your order ${order.orderNumber} has been accepted. A helper will pick it up soon.`
        : `Your order ${order.orderNumber} was rejected. ${note ?? ''}`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order;
};

// ─── Helper: Accept Order ─────────────────────────────────────────────────────

export const helperAcceptOrder = async (
  orderId: string,
  helperId: Types.ObjectId | string
) => {
  const existing = await Order.findById(orderId);
  if (!existing) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (!['pending', 'accepted', 'ready'].includes(existing.status)) {
    throw Object.assign(new Error('This order cannot be accepted at this stage.'), { statusCode: 400 });
  }

  const nextStatus = existing.status === 'pending' ? 'accepted' : existing.status;
  const note = existing.status === 'ready' ? 'Accepted for delivery by helper' : 'Accepted by helper';

  // Atomic claim so two helpers cannot simultaneously accept the same unassigned order
  const order = await Order.findOneAndUpdate(
    {
      _id: orderId,
      status: { $in: ['pending', 'accepted', 'ready'] },
      $or: [{ helper: null }, { helper: helperId }],
    },
    {
      $set: {
        helper: helperId as Types.ObjectId,
        status: nextStatus,
        ...(nextStatus === 'accepted' && !existing.acceptedAt ? { acceptedAt: new Date() } : {}),
      },
      $push: {
        timeline: {
          status: nextStatus,
          note,
          updatedBy: helperId as Types.ObjectId,
          updatedAt: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!order) {
    throw Object.assign(new Error('This order has already been accepted by another helper.'), { statusCode: 409 });
  }

  await createNotification(order.customer, {
    title: order.status === 'ready' ? '🛵 Delivery Partner Assigned' : '🧺 Helper Assigned',
    body: order.status === 'ready'
      ? `A helper has been assigned to deliver your order ${order.orderNumber}.`
      : `A helper has been assigned to your order ${order.orderNumber}.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order;
};

// ─── Helper: Update Order Status ──────────────────────────────────────────────

const HELPER_ALLOWED_STATUSES: OrderStatus[] = [
  'pickup', 'picked_up', 'processing', 'ready', 'out_for_delivery', 'failed_delivery', 'delivered', 'completed',
];

export const helperUpdateOrderStatus = async (
  orderId: string,
  helperId: Types.ObjectId | string,
  status: OrderStatus,
  note?: string,
  userRole?: string,
  pickupData?: { pickupRemark?: string; pickupImages?: string[] }
) => {
  if (!HELPER_ALLOWED_STATUSES.includes(status)) {
    throw Object.assign(new Error('Invalid status transition'), { statusCode: 400 });
  }

  const order = await Order.findById(orderId);
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  // If calling user is a helper, enforce that they are the assigned helper for this order
  if (userRole === 'helper' && (!order.helper || order.helper.toString() !== helperId.toString())) {
    throw Object.assign(new Error('Unauthorized: You must accept this order before updating its status.'), { statusCode: 403 });
  }

  if (status === 'picked_up') {
    if (order.billUpdated && !order.billConfirmed) {
      throw Object.assign(new Error('Customer must confirm the updated bill before marking the order as picked up.'), { statusCode: 400 });
    }
  }

  order.status = status;
  stampStatusTime(order, status);
  order.timeline.push({ status, note: note ?? '', updatedBy: helperId as Types.ObjectId, updatedAt: new Date() });

  if (status === 'picked_up') {
    order.pickedUpBy = helperId as Types.ObjectId;
    if (pickupData?.pickupRemark !== undefined) {
      order.pickupRemark = String(pickupData.pickupRemark).trim().slice(0, 500);
    }
    if (Array.isArray(pickupData?.pickupImages) && pickupData.pickupImages.length > 0) {
      const uploaded = await Promise.all(
        pickupData.pickupImages.slice(0, 5).map(async (img) => {
          if (typeof img !== 'string' || !img) return '';
          if (img.startsWith('http://') || img.startsWith('https://')) return img;
          return uploadBase64ToS3(img, 'pickups');
        })
      );
      order.pickupImages = uploaded.filter(Boolean);
    }
  }

  if (status === 'ready') {
    order.preparedBy = helperId as Types.ObjectId;
    // Clear helper when laundry is ready so any helper can pick up for delivery
    order.helper = null;
  }

  if (status === 'delivered') {
    order.paymentStatus = 'paid';
    order.deliveredBy = helperId as Types.ObjectId;
  }

  if (status === 'completed') {
    order.deliveredBy = helperId as Types.ObjectId;
  }

  await order.save();

  const statusMessages: Partial<Record<OrderStatus, string>> = {
    pickup: 'Helper is on the way to pick up your order.',
    picked_up: 'Your order has been picked up. Processing will begin shortly.',
    processing: 'Your order is being processed.',
    ready: 'Your order is ready for delivery.',
    out_for_delivery: '🚚 Your order is out for delivery!',
    failed_delivery: 'Delivery attempt failed. Please reschedule your delivery.',
    delivered: '✅ Your order has been delivered. Thank you!',
  };

  // Send notification for delivered status, but do NOT send notification after delivered (on completed status)
  if (status !== 'completed') {
    await createNotification(order.customer, {
      title: `Order ${order.orderNumber} Update`,
      body: note ?? statusMessages[status] ?? `Your order is now: ${status}`,
      type: 'order',
      refId: order._id as Types.ObjectId,
    });
  }

  return order.populate(['address', 'items.material', 'items.item', 'items.service', 'customer']);
};

// ─── Helper: Update Bill at Pickup ───────────────────────────────────────────

export const helperUpdateBill = async (
  orderId: string,
  helperId: Types.ObjectId | string,
  items: { material?: string; item: string; service: string; quantity: number }[],
  userRole?: string
) => {
  let order;
  if (userRole === 'owner') {
    order = await Order.findById(orderId);
    if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });
    const tenantDoc = await Tenant.findById(order.tenant);
    if (!tenantDoc || tenantDoc.owner.toString() !== helperId.toString()) {
      throw Object.assign(new Error('Unauthorized: You do not own this laundry tenant'), { statusCode: 403 });
    }
  } else {
    order = await Order.findOne({ _id: orderId, helper: helperId });
    if (!order) throw Object.assign(new Error('Order not found or not assigned to you'), { statusCode: 404 });
  }

  if (!['accepted', 'pickup', 'picked_up'].includes(order.status)) {
    throw Object.assign(new Error('Order cannot be updated once processing has started.'), { statusCode: 400 });
  }

  // Recalculate pricing based on actual items
  const { subtotal, discount, total, processedItems } = await calculatePricing(items);

  const existingDeliveryFee = order.pricing?.deliveryFee ?? 0;
  const existingWalletDiscount = order.pricing?.walletDiscount ?? 0;
  const updatedTotal = Math.max(0, total + existingDeliveryFee - existingWalletDiscount);

  order.items = processedItems as typeof order.items;
  order.pricing = {
    subtotal,
    discount,
    walletDiscount: existingWalletDiscount,
    deliveryFee: existingDeliveryFee,
    total: updatedTotal,
  };
  order.billUpdated = true;
  order.billConfirmed = false; // reset confirmation when bill is modified
  await order.save();

  // CRITICAL: Notify customer about updated bill
  await createNotification(order.customer, {
    title: '📋 Order Bill Updated - Action Required',
    body: `The items or bill for your order ${order.orderNumber} have been updated to ₹${updatedTotal} by the shop. Please review and confirm.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order.populate(['items.material', 'items.item', 'items.service']);
};

// ─── Customer: Confirm Order Bill & Items ────────────────────────────────────

export const confirmOrderBill = async (orderId: string, customerId: Types.ObjectId | string) => {
  const order = await Order.findOne({ _id: orderId, customer: customerId });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (!order.billUpdated) {
    throw Object.assign(new Error('Bill has not been updated yet.'), { statusCode: 400 });
  }

  order.billConfirmed = true;
  order.timeline.push({
    status: order.status,
    note: 'Customer confirmed the updated bill & items.',
    updatedBy: customerId as Types.ObjectId,
    updatedAt: new Date(),
  });
  await order.save();

  // Notify helper/owner
  if (order.helper) {
    await createNotification(order.helper, {
      title: '✅ Bill Confirmed!',
      body: `Customer has confirmed the updated bill for order ${order.orderNumber}. You can now pick up the order.`,
      type: 'order',
      refId: order._id as Types.ObjectId,
    });
  }

  return order;
};

// ─── Helper: Fail Delivery ────────────────────────────────────────────────────

export const helperFailDelivery = async (orderId: string, helperId: Types.ObjectId | string) => {
  const order = await Order.findOne({ _id: orderId, helper: helperId });
  if (!order) throw Object.assign(new Error('Order not found or not assigned to you'), { statusCode: 404 });

  if (order.status !== 'out_for_delivery') {
    throw Object.assign(new Error('Order must be out for delivery to mark as failed.'), { statusCode: 400 });
  }

  order.status = 'failed_delivery';
  stampStatusTime(order, 'failed_delivery');
  order.timeline.push({ status: 'failed_delivery', note: 'Customer unavailable at delivery', updatedBy: helperId as Types.ObjectId, updatedAt: new Date() });
  await order.save();

  await createNotification(order.customer, {
    title: '⚠️ Delivery Attempt Failed',
    body: `We couldn't deliver order ${order.orderNumber}. Please reschedule your delivery.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order;
};

// ─── Helper: Get My Orders ────────────────────────────────────────────────────

export const getHelperOrders = async (
  helperId: Types.ObjectId | string,
  { page = 1, limit = 20, status }: { page?: number; limit?: number; status?: string }
) => {
  const query: Record<string, any> = {};

  if (status === 'pending') {
    // Fetch unassigned orders belonging to helper's tenant (pending, accepted, or ready)
    const User = mongoose.model('User');
    const helperUser = (await User.findById(helperId).select('tenantId').lean()) as any;
    query.tenant = helperUser?.tenantId;
    query.helper = null;
    query.status = { $in: ['pending', 'accepted', 'ready'] };
  } else {
    // Fetch orders assigned to this helper
    query.helper = helperId;
    const statusQuery = mapStatusFilter(status);
    if (statusQuery !== undefined) {
      query.status = statusQuery;
    }
  }

  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find(query)
      .populate('customer', 'name email')
      .populate('items.material items.item items.service')
      .populate('address')
      .populate('branch', 'name city')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(query),
  ]);

  return { orders, total, page, limit, totalPages: Math.ceil(total / limit) };
};

// ─── Owner: Analytics / Stats ─────────────────────────────────────────────────

export const getBranchStats = async (branchId: string) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const branchObjectId = new mongoose.Types.ObjectId(branchId);

  const [totalOrders, pendingOrders, todayOrders, revenueAgg, last7Days, avgRatingAgg, activeHelpers] =
    await Promise.all([
      Order.countDocuments({ branch: branchId }),
      Order.countDocuments({ branch: branchId, status: 'pending' }),
      Order.countDocuments({ branch: branchId, createdAt: { $gte: today } }),
      Order.aggregate([
        { $match: { branch: branchObjectId, status: { $in: ['delivered', 'completed'] } } },
        { $group: { _id: null, total: { $sum: '$pricing.total' } } },
      ]),
      Order.aggregate([
        {
          $match: {
            branch: branchObjectId,
            createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
            status: { $in: ['delivered', 'completed'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            revenue: { $sum: '$pricing.total' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      // Average rating from Rating collection — imported lazily to avoid circular deps
      (async () => {
        const Rating = (await import('../rating/rating.model')).default;
        return Rating.aggregate([
          { $match: { branch: branchObjectId } },
          { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
        ]);
      })(),
      (async () => {
        const branchObj = await mongoose.model('Branch').findById(branchObjectId);
        return branchObj
          ? mongoose.model('User').countDocuments({ role: 'helper', tenantId: branchObj.tenant, isActive: true })
          : 0;
      })(),
    ]);


  return {
    totalOrders,
    pendingOrders,
    todayOrders,
    totalRevenue: revenueAgg[0]?.total ?? 0,
    last7Days,
    avgRating: avgRatingAgg[0]?.avg ?? 0,
    totalRatings: avgRatingAgg[0]?.count ?? 0,
    activeHelpers,
  };
};

// ─── Owner: Tenant-wide Analytics / Stats ─────────────────────────────────────

export const getTenantStats = async (tenantId: string) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const tenantObjectId = new mongoose.Types.ObjectId(tenantId);
  const BranchModel = mongoose.model('Branch');
  const branches = await BranchModel.find({ tenant: tenantObjectId });
  const branchIds = branches.map(b => b._id);

  const [totalOrders, pendingOrders, todayOrders, revenueAgg, last7Days, avgRatingAgg, activeHelpers] =
    await Promise.all([
      Order.countDocuments({ tenant: tenantObjectId }),
      Order.countDocuments({ tenant: tenantObjectId, status: 'pending' }),
      Order.countDocuments({ tenant: tenantObjectId, createdAt: { $gte: today } }),
      Order.aggregate([
        { $match: { tenant: tenantObjectId, status: { $in: ['delivered', 'completed'] } } },
        { $group: { _id: null, total: { $sum: '$pricing.total' } } },
      ]),
      Order.aggregate([
        {
          $match: {
            tenant: tenantObjectId,
            createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
            status: { $in: ['delivered', 'completed'] },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            revenue: { $sum: '$pricing.total' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      // Average rating across all branches of the tenant
      (async () => {
        const Rating = (await import('../rating/rating.model')).default;
        return Rating.aggregate([
          { $match: { branch: { $in: branchIds } } },
          { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
        ]);
      })(),
      mongoose.model('User').countDocuments({ role: 'helper', tenantId: tenantObjectId, isActive: true }),
    ]);


  return {
    totalOrders,
    pendingOrders,
    todayOrders,
    totalRevenue: revenueAgg[0]?.total ?? 0,
    last7Days,
    avgRating: avgRatingAgg[0]?.avg ?? 0,
    totalRatings: avgRatingAgg[0]?.count ?? 0,
    activeHelpers,
  };
};

export const getHelperStats = async (helperId: Types.ObjectId | string) => {
  const helperObjectId = new mongoose.Types.ObjectId(helperId);

  const stats = await Order.aggregate([
    { $match: { helper: helperObjectId, status: { $in: ['delivered', 'completed'] } } },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalRevenue: { $sum: '$pricing.total' },
        cashCollected: {
          $sum: {
            $cond: [
              { $eq: ['$paymentMethod', 'cash'] },
              '$pricing.total',
              0
            ]
          }
        },
        upiCollected: {
          $sum: {
            $cond: [
              { $eq: ['$paymentMethod', 'upi'] },
              '$pricing.total',
              0
            ]
          }
        }
      }
    }
  ]);

  const defaultStats = {
    totalOrders: 0,
    totalRevenue: 0,
    cashCollected: 0,
    upiCollected: 0,
  };

  return stats[0] ?? defaultStats;
};

export const ownerAssignHelperToOrder = async (
  orderId: string,
  ownerId: Types.ObjectId | string,
  helperId: string
) => {
  const Tenant = mongoose.model('Tenant');
  const tenant = await Tenant.findOne({ owner: ownerId });
  if (!tenant) throw Object.assign(new Error('Tenant not found for owner'), { statusCode: 403 });

  const order = await Order.findOne({ _id: orderId, tenant: tenant._id });
  if (!order) throw Object.assign(new Error('Order not found'), { statusCode: 404 });

  if (!['pending', 'accepted', 'ready'].includes(order.status)) {
    throw Object.assign(new Error('This order cannot be assigned at this stage.'), { statusCode: 400 });
  }

  const User = mongoose.model('User');
  const helperUser = await User.findOne({ _id: helperId, role: 'helper', tenantId: tenant._id });
  if (!helperUser) throw Object.assign(new Error('Helper not found or not registered under your shop'), { statusCode: 404 });

  order.helper = helperUser._id as Types.ObjectId;
  if (order.status === 'pending') {
    order.status = 'accepted';
    stampStatusTime(order, 'accepted');
  }
  order.timeline.push({
    status: order.status,
    note: order.status === 'ready' ? `Assigned to delivery helper: ${helperUser.name}` : `Assigned to helper: ${helperUser.name}`,
    updatedBy: ownerId as Types.ObjectId,
    updatedAt: new Date(),
  });
  await order.save();

  // Notify customer
  await createNotification(order.customer, {
    title: order.status === 'ready' ? '🛵 Delivery Partner Assigned' : '🛵 Helper Assigned',
    body: order.status === 'ready'
      ? `Helper ${helperUser.name} has been assigned to deliver your order ${order.orderNumber}.`
      : `Helper ${helperUser.name} has been assigned to pick up your order ${order.orderNumber}.`,
    type: 'order',
    refId: order._id as Types.ObjectId,
  });

  return order.populate('helper', 'name email mobileNumber');
};

