import mongoose, { Schema } from 'mongoose';
import type { IWalletTransaction } from '@/types';

const walletTransactionSchema = new Schema<IWalletTransaction>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['credit', 'debit'], required: true },
    amount: { type: Number, required: true },
    reason: {
      type: String,
      enum: ['referral_signup', 'referral_order_commission', 'order_payment', 'admin_adjustment'],
      required: true,
    },
    fromUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    order: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    description: { type: String, required: true },
    balanceAfter: { type: Number, required: true },
  },
  { timestamps: true }
);

const WalletTransaction =
  mongoose.models.WalletTransaction ??
  mongoose.model<IWalletTransaction>('WalletTransaction', walletTransactionSchema);

export default WalletTransaction;
