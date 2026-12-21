import mongoose, { Schema } from 'mongoose';
import type { IService } from '@/types';

const serviceSchema = new Schema<IService>(
  {
    tenant: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, trim: true, default: 'General' },
    description: { type: String, trim: true, default: '' },
    icon: { type: String, default: '👕' },
    imageUrl: { type: String, default: '' },
    image: { type: String, default: '' },
    price: { type: Number, default: 0 },
    discount: { type: Number, default: 0, min: 0 },
    items: [
      {
        item: { type: Schema.Types.ObjectId, ref: 'Item', required: true },
        price: { type: Number, required: true, default: 0 },
        isActive: { type: Boolean, default: true },
      },
    ],
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    branches: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
    isAllBranches: { type: Boolean, default: true },
  },
  { timestamps: true }
);

serviceSchema.index({ tenant: 1, name: 1 });

const Service = mongoose.models.Service ?? mongoose.model<IService>('Service', serviceSchema);
export default Service;
