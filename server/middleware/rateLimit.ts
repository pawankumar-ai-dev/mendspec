import type { NextFunction, Request, Response } from 'express';

interface BucketEntry {
  timestamps: number[];
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;
const buckets = new Map<string, BucketEntry>();

export function scanRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  const entry = buckets.get(clientIp) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  if (entry.timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({
      error: 'Too many scan requests from this IP. Please wait a minute and try again.',
    });
    return;
  }

  entry.timestamps.push(now);
  buckets.set(clientIp, entry);

  // Periodic cleanup to prevent unbounded memory growth
  if (buckets.size > 500) {
    for (const [key, value] of buckets.entries()) {
      const fresh = value.timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, { timestamps: fresh });
      }
    }
  }

  next();
}
