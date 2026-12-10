// Shared delivery range validation and fee calculation utilities
// ponytail: uses Haversine straight-line km for zero-dependency parity between client & server; swap for OSRM/Google Distance Matrix if road-km precision is needed

export interface DeliveryRangeInput {
  fromKm: number;
  toKm: number;
  price: number;
  minOrderAmount: number;
}

export interface DeliveryCalculationResult {
  deliverable: boolean;
  distanceKm: number;
  matchedRange: DeliveryRangeInput | null;
  deliveryFee: number;
}

/** Haversine distance in km, rounded to 2 decimal places */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

/** Validates, normalizes, and sorts delivery ranges; throws 400 on invalid or overlapping slabs */
export function validateDeliveryRanges(raw: unknown): DeliveryRangeInput[] {
  if (!Array.isArray(raw)) {
    throw Object.assign(new Error('deliveryRanges must be an array'), { statusCode: 400 });
  }

  const normalized: DeliveryRangeInput[] = raw.map((item: any, idx: number) => {
    const fromKm = Number(item?.fromKm);
    const toKm = Number(item?.toKm);
    const price = Number(item?.price);
    const minOrderAmount = Number(item?.minOrderAmount ?? 0);

    if (!Number.isFinite(fromKm) || !Number.isFinite(toKm) || !Number.isFinite(price) || !Number.isFinite(minOrderAmount)) {
      throw Object.assign(new Error(`Range #${idx + 1}: all fields must be valid numbers`), { statusCode: 400 });
    }
    if (fromKm < 0 || price < 0 || minOrderAmount < 0) {
      throw Object.assign(new Error(`Range #${idx + 1}: values cannot be negative`), { statusCode: 400 });
    }
    if (toKm <= fromKm) {
      throw Object.assign(new Error(`Range #${idx + 1}: "To km" must be greater than "From km"`), { statusCode: 400 });
    }
    return { fromKm, toKm, price, minOrderAmount };
  });

  normalized.sort((a, b) => a.fromKm - b.fromKm);

  if (normalized.length > 0 && normalized[0].fromKm > 0) {
    normalized[0].fromKm = 0;
  }

  for (let i = 1; i < normalized.length; i++) {
    if (normalized[i].fromKm < normalized[i - 1].toKm) {
      throw Object.assign(
        new Error(
          `Delivery ranges overlap (${normalized[i - 1].fromKm}–${normalized[i - 1].toKm} km and ${normalized[i].fromKm}–${normalized[i].toKm} km)`
        ),
        { statusCode: 400 }
      );
    }
  }

  return normalized;
}

/** Matches distance against configured slabs and computes delivery fee */
export function calculateDeliveryCharge(
  distanceKm: number,
  subtotal: number,
  ranges: DeliveryRangeInput[] = []
): DeliveryCalculationResult {
  const sorted = [...ranges].sort((a, b) => a.fromKm - b.fromKm);
  if (sorted.length === 0) {
    return { deliverable: false, distanceKm, matchedRange: null, deliveryFee: 0 };
  }

  const matched =
    distanceKm <= sorted[0].toKm
      ? sorted[0]
      : sorted.find((r) => distanceKm > r.fromKm && distanceKm <= r.toKm) ??
        sorted.find((r) => distanceKm >= r.fromKm && distanceKm <= r.toKm) ??
        null;

  if (!matched) {
    return { deliverable: false, distanceKm, matchedRange: null, deliveryFee: 0 };
  }

  const deliveryFee =
    matched.minOrderAmount > 0 && subtotal >= matched.minOrderAmount ? 0 : matched.price;

  return { deliverable: true, distanceKm, matchedRange: matched, deliveryFee };
}
