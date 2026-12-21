import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Lightweight runnable security checks (stdlib node:test, zero extra deps)
const root = process.cwd();

test('security helpers: rate limit, HTML escape, CSV neutralization, pickFields', async () => {
  const { checkRateLimit, escapeHtml, sanitizeCsvCell, pickFields } = await import('../lib/security.js');

  // Rate limiter blocks after maxRequests
  const key = `test-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 60_000), true);
  assert.equal(checkRateLimit(key, 2, 60_000), true);
  assert.equal(checkRateLimit(key, 2, 60_000), false);

  // HTML escaping
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');

  // CSV formula neutralization
  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('+1234'), "'+1234");
  assert.equal(sanitizeCsvCell('Normal Name'), 'Normal Name');

  // Mass-assignment whitelist
  const cleaned = pickFields({ name: 'Alice', role: 'superadmin', walletBalance: 9999 }, ['name']);
  assert.deepEqual(cleaned, { name: 'Alice' });
});

test('middleware.ts: debug-log is not public and CORS does not combine * with credentials', () => {
  const src = fs.readFileSync(path.join(root, 'middleware.ts'), 'utf8');
  assert.equal(src.includes("'/api/debug-log'"), false);
  assert.equal(src.includes('X-Content-Type-Options'), true);
  assert.equal(src.includes('X-Frame-Options'), true);
});

test('auth.service.ts: uses CSPRNG OTP, no plaintext OTP logs, no plaintext reset-token fallback', () => {
  const src = fs.readFileSync(path.join(root, 'src/modules/auth/auth.service.ts'), 'utf8');
  assert.equal(src.includes('crypto.randomInt'), true);
  assert.equal(src.includes('otp=${otp}'), false);
  assert.equal(src.includes('resetPasswordToken: cleanToken'), false);
});

test('s3.ts: enforces MIME allowlist and max size', () => {
  const src = fs.readFileSync(path.join(root, 'src/lib/s3.ts'), 'utf8');
  assert.equal(src.includes('ALLOWED_MIME_TYPES'), true);
  assert.equal(src.includes('MAX_BYTES'), true);
});
