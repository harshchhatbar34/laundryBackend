import mongoose, { Types } from 'mongoose';
import User from '../user/user.model';
import WalletTransaction from './wallet.model';
import type { WalletTransactionReason } from '@/types';

export const creditWallet = async (
  userId: Types.ObjectId | string,
  amount: number,
  reason: WalletTransactionReason,
  opts: {
    fromUser?: Types.ObjectId | string | null;
    order?: Types.ObjectId | string | null;
    description: string;
  }
) => {
  if (amount <= 0) return null;

  const user = await User.findById(userId);
  if (!user) return null;

  const newBalance = (user.walletBalance || 0) + amount;
  user.walletBalance = newBalance;
  await user.save();

  const transaction = await WalletTransaction.create({
    user: user._id,
    type: 'credit',
    amount,
    reason,
    fromUser: opts.fromUser ? new Types.ObjectId(opts.fromUser) : null,
    order: opts.order ? new Types.ObjectId(opts.order) : null,
    description: opts.description,
    balanceAfter: newBalance,
  });

  return transaction;
};

export const debitWallet = async (
  userId: Types.ObjectId | string,
  amount: number,
  reason: WalletTransactionReason,
  opts: {
    order?: Types.ObjectId | string | null;
    description: string;
  }
) => {
  if (amount <= 0) return null;

  const user = await User.findById(userId);
  if (!user) return null;

  const currentBalance = user.walletBalance || 0;
  const deduction = Math.min(currentBalance, amount);
  if (deduction <= 0) return null;

  const newBalance = Math.max(0, currentBalance - deduction);
  user.walletBalance = newBalance;
  await user.save();

  const transaction = await WalletTransaction.create({
    user: user._id,
    type: 'debit',
    amount: deduction,
    reason,
    order: opts.order ? new Types.ObjectId(opts.order) : null,
    description: opts.description,
    balanceAfter: newBalance,
  });

  return { transaction, deducted: deduction };
};

export const getWalletDetails = async (userId: Types.ObjectId | string) => {
  const user = await User.findById(userId).select('walletBalance referralCode');
  if (!user) {
    throw Object.assign(new Error('User not found'), { statusCode: 404 });
  }

  const transactions = await WalletTransaction.find({ user: userId })
    .populate('fromUser', 'name email')
    .populate('order', 'orderNumber')
    .sort({ createdAt: -1 })
    .limit(50);

  return {
    walletBalance: user.walletBalance || 0,
    referralCode: user.referralCode || '',
    transactions,
  };
};
