import mongoose, { Types } from 'mongoose';
import Service from './service.model';
import Material from './material.model';
import Item from './item.model';
import { uploadBase64ToS3 } from '@/src/lib/s3';

// ─── Services ────────────────────────────────────────────────────────────────

export const getOwnerServices = async (tenantId: string | Types.ObjectId, activeOnly = true, branchId?: string) => {
  const query: any = { tenant: tenantId };
  if (activeOnly) query.isActive = true;
  if (branchId) query.branches = branchId;
  const services = await Service.find(query).populate('items.item').sort({ sortOrder: 1, name: 1 });

  if (branchId) {
    const Branch = mongoose.model('Branch');
    const branchDoc = await Branch.findById(branchId);
    if (branchDoc && branchDoc.disabledItems?.length > 0) {
      const disabledIds = new Set(branchDoc.disabledItems.map((id: any) => id.toString()));
      return services.map((svc) => {
        const doc = svc.toObject();
        if (doc.items?.length) {
          doc.items = doc.items.filter((si: any) => !si.item || !disabledIds.has((si.item._id || si.item).toString()));
        }
        return doc;
      });
    }
  }

  return services;
};

export const createService = async (
  tenantId: string | Types.ObjectId, 
  data: { 
    name: string; 
    description?: string; 
    icon?: string; 
    imageUrl?: string;
    image?: string;
    price?: number; 
    discount?: number;
    items?: { item: string; price: number }[];
    sortOrder?: number;
    isAllBranches?: boolean;
    branches?: string[];
  }
) => {
  let branchIds = data.branches || [];
  const isAll = data.isAllBranches !== false;
  if (isAll) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    branchIds = list.map((b: any) => b._id.toString());
  }

  let finalImageUrl = data.imageUrl || data.image || '';
  if (finalImageUrl && (finalImageUrl.startsWith('data:') || finalImageUrl.length > 500)) {
    finalImageUrl = await uploadBase64ToS3(finalImageUrl, 'services');
  }

  return Service.create({
    ...data,
    imageUrl: finalImageUrl,
    image: finalImageUrl,
    tenant: tenantId,
    isAllBranches: isAll,
    branches: branchIds,
  });
};

export const updateService = async (
  id: string, 
  tenantId: string | Types.ObjectId, 
  data: Partial<{ 
    name: string; 
    description: string; 
    icon: string; 
    imageUrl: string;
    image: string;
    price: number; 
    discount: number;
    items: { item: string; price: number }[];
    sortOrder: number; 
    isActive: boolean;
    isAllBranches: boolean;
    branches: string[];
  }>
) => {
  const updates: any = { ...data };
  if (data.isAllBranches === true) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    updates.branches = list.map((b: any) => b._id.toString());
  }

  const rawImage = updates.imageUrl || updates.image;
  if (rawImage && (rawImage.startsWith('data:') || rawImage.length > 500)) {
    const uploadedUrl = await uploadBase64ToS3(rawImage, 'services');
    updates.imageUrl = uploadedUrl;
    updates.image = uploadedUrl;
  }

  const svc = await Service.findOneAndUpdate({ _id: id, tenant: tenantId }, { $set: updates }, { new: true, runValidators: true }).populate('items.item');
  if (!svc) throw Object.assign(new Error('Service not found'), { statusCode: 404 });
  return svc;
};

export const deleteService = async (id: string, tenantId: string | Types.ObjectId) => {
  const svc = await Service.findOneAndDelete({ _id: id, tenant: tenantId });
  if (!svc) throw Object.assign(new Error('Service not found'), { statusCode: 404 });
};

// ─── Materials ────────────────────────────────────────────────────────────────

export const getOwnerMaterials = (tenantId: string | Types.ObjectId, activeOnly = true, branchId?: string) => {
  const query: any = { tenant: tenantId };
  if (activeOnly) query.isActive = true;
  if (branchId) query.branches = branchId;
  return Material.find(query).sort({ name: 1 });
};

export const createMaterial = async (
  tenantId: string | Types.ObjectId, 
  data: { 
    name: string; 
    price?: number;
    isAllBranches?: boolean;
    branches?: string[];
  }
) => {
  let branchIds = data.branches || [];
  const isAll = data.isAllBranches !== false;
  if (isAll) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    branchIds = list.map((b: any) => b._id.toString());
  }
  return Material.create({
    ...data,
    tenant: tenantId,
    isAllBranches: isAll,
    branches: branchIds,
  });
};

export const updateMaterial = async (
  id: string, 
  tenantId: string | Types.ObjectId, 
  data: Partial<{ 
    name: string; 
    price: number; 
    isActive: boolean;
    isAllBranches: boolean;
    branches: string[];
  }>
) => {
  const updates: any = { ...data };
  if (data.isAllBranches === true) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    updates.branches = list.map((b: any) => b._id.toString());
  }
  const m = await Material.findOneAndUpdate({ _id: id, tenant: tenantId }, { $set: updates }, { new: true, runValidators: true });
  if (!m) throw Object.assign(new Error('Material not found'), { statusCode: 404 });
  return m;
};

export const deleteMaterial = async (id: string, tenantId: string | Types.ObjectId) => {
  const m = await Material.findOneAndDelete({ _id: id, tenant: tenantId });
  if (!m) throw Object.assign(new Error('Material not found'), { statusCode: 404 });
};

// ─── Items ────────────────────────────────────────────────────────────────────

export const getOwnerItems = (tenantId: string | Types.ObjectId, activeOnly = true, branchId?: string) => {
  const query: any = { tenant: tenantId };
  if (activeOnly) query.isActive = true;
  if (branchId) query.branches = branchId;
  return Item.find(query).sort({ name: 1 });
};

export const createItem = async (
  tenantId: string | Types.ObjectId, 
  data: { 
    name: string; 
    price?: number;
    isAllBranches?: boolean;
    branches?: string[];
  }
) => {
  let branchIds = data.branches || [];
  const isAll = data.isAllBranches !== false;
  if (isAll) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    branchIds = list.map((b: any) => b._id.toString());
  }
  return Item.create({
    ...data,
    tenant: tenantId,
    isAllBranches: isAll,
    branches: branchIds,
  });
};

export const updateItem = async (
  id: string, 
  tenantId: string | Types.ObjectId, 
  data: Partial<{ 
    name: string; 
    price: number; 
    isActive: boolean;
    isAllBranches: boolean;
    branches: string[];
  }>
) => {
  const updates: any = { ...data };
  if (data.isAllBranches === true) {
    const Branch = mongoose.model('Branch');
    const list = await Branch.find({ tenant: tenantId }, '_id');
    updates.branches = list.map((b: any) => b._id.toString());
  }
  const it = await Item.findOneAndUpdate({ _id: id, tenant: tenantId }, { $set: updates }, { new: true, runValidators: true });
  if (!it) throw Object.assign(new Error('Item not found'), { statusCode: 404 });
  return it;
};

export const deleteItem = async (id: string, tenantId: string | Types.ObjectId) => {
  const it = await Item.findOneAndDelete({ _id: id, tenant: tenantId });
  if (!it) throw Object.assign(new Error('Item not found'), { statusCode: 404 });
};
