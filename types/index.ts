// ─── Shared TypeScript Interfaces & Enums ──────────────────────────────────
import { Document, Types } from 'mongoose';

// ─── Roles ──────────────────────────────────────────────────────────────────
export type UserRole = 'superadmin' | 'owner' | 'helper' | 'customer';

// ─── Order Status ────────────────────────────────────────────────────────────
export type OrderStatus =
  | 'pending'         // placed, awaiting acceptance
  | 'accepted'        // accepted by owner or helper
  | 'rejected'        // rejected by owner
  | 'pickup'          // helper on the way for pickup
  | 'picked_up'       // clothes collected, bill updated
  | 'processing'      // washing/ironing
  | 'ready'           // ready for delivery
  | 'out_for_delivery'// helper leaving for delivery
  | 'failed_delivery' // customer unavailable — awaiting reschedule
  | 'delivered'       // delivered, payment collected
  | 'completed'       // payment collected, order finished
  | 'cancelled';      // cancelled by customer

export const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'accepted',
  'rejected',
  'pickup',
  'picked_up',
  'processing',
  'ready',
  'out_for_delivery',
  'failed_delivery',
  'delivered',
  'completed',
  'cancelled',
];

// ─── Payment ─────────────────────────────────────────────────────────────────
export type PaymentMethod = 'cash' | 'upi';
export type PaymentStatus = 'pending' | 'paid';

// ─── Subscription ────────────────────────────────────────────────────────────
export type SubscriptionType = 'monthly' | 'yearly' | 'onetime';

// ─── User ────────────────────────────────────────────────────────────────────
export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  mobileNumber?: string;
  photo?: string;            // URL or file path
  password: string;
  role: UserRole;
  tenantId: Types.ObjectId | null; // set for customers — links to their Tenant
  isActive: boolean;
  pushToken?: string;
  upiId?: string;
  resetPasswordToken?: string;
  resetPasswordTokenExpiry?: Date;
  otpCode?: string;           // SHA-256 hashed OTP
  otpExpiry?: Date;           // OTP expiry time
  isEmailVerified: boolean;   // true once OTP is verified
  referralCode?: string;      // unique 6-character alphanumeric code
  referredBy?: Types.ObjectId | null; // User who referred this account
  walletBalance?: number;     // available wallet credit (₹)
  createdAt: Date;
  updatedAt: Date;
}


// ─── Address ─────────────────────────────────────────────────────────────────
export interface IAddress extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  label: string;           // e.g. "Home", "Office"
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  contactNumber?: string;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  isDefault: boolean;
}

export interface IDeliveryRange {
  fromKm: number;
  toKm: number;
  price: number;
  minOrderAmount: number;
}

// ─── Tenant ──────────────────────────────────────────────────────────────────
export interface ITenant extends Document {
  _id: Types.ObjectId;
  tenantCode: string;        // hardcoded in each white-label app
  owner: Types.ObjectId;     // ref User (role: owner)
  laundryName: string;       // business/brand name
  address?: string;          // laundry business address
  landmark?: string;         // optional landmark / line 2
  city?: string;
  state?: string;
  pincode?: string;
  paymentAmount: number;     // subscription fee amount
  paymentMode: PaymentMethod;// cash or upi
  subscription: SubscriptionType; // monthly, yearly, onetime
  upiId?: string;            // owner's UPI ID for receiving customer payments
  referralRewardAmount?: number;           // ₹ credited to referrer on friend signup (default: 50)
  referralOrderCommissionPercent?: number;// % credited to referrer on friend orders (default: 1)
  deliveryEnabled?: boolean;
  deliveryRanges?: IDeliveryRange[];
  closingNotice?: IClosingNotice;
  supportSettings?: {
    phone?: string;
    whatsapp?: string;
    email?: string;
    faqs?: string;
    aboutUs?: string;
    termsAndConditions?: string;
    privacyPolicy?: string;
  };
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IClosingNotice {
  title?: string;
  description?: string;
  fromDate?: string;
  toDate?: string;
  branchId?: string;
  branchName?: string;
  imageUrl?: string;
  isActive?: boolean;
  updatedAt?: Date;
}

// ─── Branch ──────────────────────────────────────────────────────────────────
export interface IBranch extends Document {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;  // ref Tenant
  owner: Types.ObjectId;   // ref User (role: owner) — denormalized for fast queries
  name: string;
  addressLine: string;
  landmark?: string;
  city: string;
  state?: string;
  pincode?: string;
  phone: string;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  isLive: boolean;         // LIVE or CLOSED toggle
  disabledItems?: Types.ObjectId[]; // Items disabled for this specific branch
  createdAt: Date;
}

export interface IServiceItemConfig {
  item: Types.ObjectId;
  price: number;
  isActive?: boolean;
}

// ─── Service ─────────────────────────────────────────────────────────────────
export interface IService extends Document {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;  // ref Tenant
  name: string;            // e.g. "Wash", "Dry Clean", "Iron"
  category?: string;       // e.g. "Wash & Fold", "Dry Clean"
  description: string;
  icon: string;            // emoji or icon key
  imageUrl?: string;       // S3 hosted service image URL
  image?: string;
  price: number;
  discount?: number;
  items?: IServiceItemConfig[];
  isActive: boolean;
  sortOrder: number;
  branches?: Types.ObjectId[];
  isAllBranches?: boolean;
}

// ─── Material ────────────────────────────────────────────────────────────────
export interface IMaterial extends Document {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  name: string;            // e.g. "Cotton", "Silk", "Wool"
  price: number;
  isActive: boolean;
  branches?: Types.ObjectId[];
  isAllBranches?: boolean;
}

// ─── Item ────────────────────────────────────────────────────────────────────
export interface IItem extends Document {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  name: string;            // e.g. "Shirt", "Trouser", "Saree"
  price: number;
  isActive: boolean;
  branches?: Types.ObjectId[];
  isAllBranches?: boolean;
}

// ─── Coupon / Offer ─────────────────────────────────────────────────────────
export type OfferCategory = 'welcome' | 'cart' | 'product';

export interface ICoupon extends Document {
  _id: Types.ObjectId;
  tenant?: Types.ObjectId;
  code: string;
  title?: string;
  description?: string;
  category: OfferCategory;
  type: 'percentage' | 'flat';
  value: number;
  maxDiscount: number | null;
  minOrderAmount: number;
  applicableFirstOrders?: number; // for welcome offers
  serviceId?: Types.ObjectId | null; // for product offers
  serviceName?: string | null;
  imageUrl?: string | null; // for cart discount banner
  maxUsage: number | null;
  usageCount: number;
  isActive: boolean;
  isBannerOffer?: boolean;
  showInOffers?: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Order Item ───────────────────────────────────────────────────────────────
export interface IOrderItem {
  material?: Types.ObjectId | null;
  item: Types.ObjectId;
  service: Types.ObjectId;
  quantity: number;
  price: number;           // price per unit at time of order
}

// ─── Order Timeline Entry ─────────────────────────────────────────────────────
export interface ITimelineEntry {
  status: OrderStatus;
  note: string;
  updatedBy: Types.ObjectId;
  updatedAt: Date;
}

// ─── Order ───────────────────────────────────────────────────────────────────
export interface IOrder extends Document {
  _id: Types.ObjectId;
  orderNumber: string;
  tenant: Types.ObjectId;
  branch: Types.ObjectId;
  customer: Types.ObjectId;
  helper: Types.ObjectId | null;
  pickedUpBy?: Types.ObjectId | null;
  preparedBy?: Types.ObjectId | null;
  deliveredBy?: Types.ObjectId | null;
  items: IOrderItem[];
  address: Types.ObjectId;
  scheduledPickup: {
    date: Date;
    slot: string;
  };
  scheduledDelivery: Date | null;   // set after pickup; updated on reschedule
  status: OrderStatus;
  timeline: ITimelineEntry[];
  // ── Per-status timestamps (one dedicated column per status) ──────────────
  pendingAt?: Date;
  acceptedAt?: Date;
  rejectedAt?: Date;
  pickupAt?: Date;
  pickedUpAt?: Date;
  processingAt?: Date;
  readyAt?: Date;
  outForDeliveryAt?: Date;
  deliveredAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
  failedDeliveryAt?: Date;
  // ─────────────────────────────────────────────────────────────────────────
  coupon: Types.ObjectId | null;
  deliveryDistanceKm?: number | null;
  pricing: {
    subtotal: number;
    discount: number;
    walletDiscount?: number;
    deliveryFee?: number;
    total: number;
  };
  billUpdated: boolean;             // true after helper updates bill at pickup
  billConfirmed: boolean;           // true after customer confirms updated bill
  pickupRemark?: string;
  pickupImages?: string[];
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Rating ──────────────────────────────────────────────────────────────────
export interface IRating extends Document {
  _id: Types.ObjectId;
  order: Types.ObjectId;
  customer: Types.ObjectId;
  branch: Types.ObjectId;
  rating: number;          // 1–5
  review: string;
  createdAt: Date;
}

// ─── Notification ─────────────────────────────────────────────────────────────
export interface INotification extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  title: string;
  body: string;
  type: 'order' | 'system' | 'payment';
  refId: Types.ObjectId | null;
  isRead: boolean;
  // Push delivery tracking
  pushStatus: 'sent' | 'failed' | 'skipped' | 'pending';
  pushError: string | null;
  pushChannel: 'fcm' | 'expo' | null;
  createdAt: Date;
}

// ─── JWT Payload ──────────────────────────────────────────────────────────────
export interface JwtPayload {
  id: string;
  role: UserRole;
}

// ─── Auth Context (injected by withAuth) ─────────────────────────────────────
export interface AuthContext<P extends Record<string, string> = Record<string, string>> {
  params: P;
  user: {
    _id: Types.ObjectId;
    role: UserRole;
  };
}

// ─── Subscription Record ─────────────────────────────────────────────────────
export interface ISubscriptionRecord extends Document {
  _id: Types.ObjectId;
  tenant: Types.ObjectId;
  owner: Types.ObjectId;
  subscriptionType: 'monthly' | 'yearly';
  amount: number;
  startDate: Date;
  dueDate: Date;
  status: 'pending' | 'paid' | 'overdue';
  paidMethod?: 'cash' | 'upi';
  paidDate?: Date;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Payment Record ───────────────────────────────────────────────────────────
export interface IPaymentRecord extends Document {
  _id: Types.ObjectId;
  subscription: Types.ObjectId;
  tenant: Types.ObjectId;
  owner: Types.ObjectId;
  amount: number;
  paidDate: Date;
  paymentMethod: 'cash' | 'upi';
  notes?: string;
  recordedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Wallet Transaction ───────────────────────────────────────────────────────
export type WalletTransactionType = 'credit' | 'debit';
export type WalletTransactionReason =
  | 'referral_signup'
  | 'referral_order_commission'
  | 'order_payment'
  | 'admin_adjustment';

export interface IWalletTransaction extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: WalletTransactionType;
  amount: number;
  reason: WalletTransactionReason;
  fromUser?: Types.ObjectId | null;
  order?: Types.ObjectId | null;
  description: string;
  balanceAfter: number;
  createdAt: Date;
  updatedAt: Date;
}
