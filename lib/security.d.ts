export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean;
export function escapeHtml(value: unknown): string;
export function sanitizeCsvCell(value: unknown): unknown;
export function pickFields<T extends Record<string, unknown>>(
  source: T,
  allowedKeys: readonly string[]
): Record<string, unknown>;
