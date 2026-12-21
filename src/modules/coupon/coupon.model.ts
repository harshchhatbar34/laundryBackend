import mongoose, { Schema } from 'mongoose';
import type { ICoupon } from '@/types';

const couponSchema = new Schema<ICoupon>(
  {
    tenant: { type: Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    title: { type: String, default: '' },
    description: { type: String, default: '' },
    category: {
      type: String,
      enum: ['welcome', 'cart', 'product'],
      default: 'cart',
      required: true,
      index: true,
    },
    type: { type: String, enum: ['percentage', 'flat'], required: true },
    value: { type: Number, required: true, min: 0 },
    maxDiscount: { type: Number, default: null },      // cap for percentage coupons
    minOrderAmount: { type: Number, default: 0 },       // minimum order subtotal to apply
    applicableFirstOrders: { type: Number, default: 1 },// for welcome offers
    serviceId: { type: Schema.Types.ObjectId, ref: 'Service', default: null }, // for product offers
    serviceName: { type: String, default: '' },
    imageUrl: { type: String, default: '' },            // banner image for cart discounts
    maxUsage: { type: Number, default: null },           // null = unlimited
    usageCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
    isBannerOffer: { type: Boolean, default: false },
    showInOffers: { type: Boolean, default: true },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

couponSchema.index({ tenant: 1, code: 1 });

const Coupon = mongoose.models.Coupon ?? mongoose.model<ICoupon>('Coupon', couponSchema);
export default Coupon;
