// In-memory sliding-window rate limiter per authenticated user and IP.
// Zero paid dependencies; protects Gemini and Maps endpoints from runaway loops.

const buckets = new Map();
const MAX_TRACKED_KEYS = 2000;

function cleanupExpired(now) {
  if (buckets.size < MAX_TRACKED_KEYS) return;
  for (const [key, entry] of buckets.entries()) {
    if (now >= entry.resetAt) buckets.delete(key);
  }
}

export function getClientIp(req) {
  const fwd = String(req?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || req?.socket?.remoteAddress || "unknown";
}

export function enforceRateLimit({ bucket, key, limit, windowMs }) {
  const now = Date.now();
  cleanupExpired(now);

  const compositeKey = `${bucket}:${key}`;
  let entry = buckets.get(compositeKey);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(compositeKey, entry);
  }

  entry.count += 1;
  if (entry.count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    const err = new Error(
      `Too many requests. Please wait ${retryAfterSec} seconds and try again.`
    );
    err.statusCode = 429;
    err.retryAfterSec = retryAfterSec;
    throw err;
  }

  return {
    remaining: Math.max(0, limit - entry.count),
    resetAt: entry.resetAt,
  };
}
