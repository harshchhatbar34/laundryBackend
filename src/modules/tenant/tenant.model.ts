import mongoose, { Schema } from 'mongoose';
import type { ITenant } from '@/types';

const tenantSchema = new Schema<ITenant>(
  {
    // Unique code hardcoded into each white-label app build
    tenantCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    // The Laundry Owner this tenant code belongs to
    owner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    laundryName: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: null },
    landmark: { type: String, trim: true, default: null },
    city: { type: String, trim: true, default: null },
    state: { type: String, trim: true, default: null },
    pincode: { type: String, trim: true, default: null },
    paymentAmount: { type: Number, required: true, default: 0 },
    paymentMode: {
      type: String,
      enum: ['cash', 'upi'],
      default: 'cash',
    },
    upiId: { type: String, trim: true, default: null }, // owner's UPI ID for customer payments
    referralRewardAmount: { type: Number, default: 50 }, // Flat ₹ credit on friend signup
    referralOrderCommissionPercent: { type: Number, default: 1 }, // % commission on friend order
    deliveryEnabled: { type: Boolean, default: false },
    deliveryRanges: {
      type: [
        {
          fromKm: { type: Number, required: true, min: 0 },
          toKm: { type: Number, required: true, min: 0 },
          price: { type: Number, required: true, min: 0 },
          minOrderAmount: { type: Number, default: 0, min: 0 },
        },
      ],
      default: [],
    },
    subscription: {
      type: String,
      enum: ['monthly', 'yearly', 'onetime'],
      required: true,
      default: 'monthly',
    },
    closingNotice: {
      title: { type: String, default: '' },
      description: { type: String, default: '' },
      fromDate: { type: String, default: '' },
      toDate: { type: String, default: '' },
      branchId: { type: String, default: 'ALL' },
      branchName: { type: String, default: 'All Branches' },
      imageUrl: { type: String, default: '' },
      isActive: { type: Boolean, default: false },
      updatedAt: { type: Date, default: Date.now },
    },
    supportSettings: {
      phone: { type: String, default: '' },
      whatsapp: { type: String, default: '' },
      email: { type: String, default: '' },
      faqs: { type: String, default: '' },
      aboutUs: { type: String, default: '' },
      termsAndConditions: { type: String, default: '' },
      privacyPolicy: { type: String, default: '' },
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const Tenant = mongoose.models.Tenant ?? mongoose.model<ITenant>('Tenant', tenantSchema);
export default Tenant;
