// Shared lightweight security helpers (zero extra dependencies)

const rateBuckets = new Map();

/**
 * In-memory fixed-window rate limiter.
 * Returns true if allowed, false if limit exceeded.
 */
// ponytail: in-memory Map rate limiter; swap for Redis if running multiple server instances
export function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  const entry = rateBuckets.get(key);

  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (entry.count >= maxRequests) {
    return false;
  }

  entry.count += 1;
  return true;
}

/** Escape HTML special characters to prevent injection in email templates */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) in CSV/XLSX cells */
export function sanitizeCsvCell(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Whitelist object keys to prevent mass assignment */
export function pickFields(source, allowedKeys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}
