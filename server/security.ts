import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const API_KEY_PATTERN = /(?:AIza|AQ\.)[0-9A-Za-z._-]{20,}/g;

export function redactSecrets(input: string): string {
  return input.replace(API_KEY_PATTERN, '[REDACTED_KEY]');
}

export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()'
  );
  next();
}

export function isOriginAllowed(req: Request): boolean {
  const origin = req.header('origin');
  if (!origin) return true; // Same-origin non-CORS or server-to-server request

  const host = req.header('host');
  if (host && (origin === `http://${host}` || origin === `https://${host}`)) {
    return true;
  }

  const defaultAllowed = [
    'http://localhost:5173',
    'http://localhost:3001',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3001',
  ];

  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return [...defaultAllowed, ...envOrigins].includes(origin);
}

export function strictCorsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const origin = req.header('origin');
  if (!isOriginAllowed(req)) {
    res.status(403).json({
      error: 'Origin not allowed by API CORS security policy.',
    });
    return;
  }

  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-gemini-api-key, x-gemini-model, x-app-access-token'
    );
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  label?: string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.label || 'api'}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    // Periodic cleanup when map grows large
    if (buckets.size > 2000) {
      for (const [bKey, bVal] of buckets.entries()) {
        if (now >= bVal.resetAt) buckets.delete(bKey);
      }
    }

    const remaining = Math.max(0, options.maxRequests - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Rate limit exceeded. Try again in ${retrySec}s.`,
      });
      return;
    }

    next();
  };
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function appAccessAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const expectedToken = process.env.APP_ACCESS_TOKEN?.trim();
  if (!expectedToken) {
    next();
    return;
  }

  // Status check stays open so UI knows whether access token is required
  if (req.path === '/status' || req.path === '/health') {
    next();
    return;
  }

  const bearer = req.header('authorization')?.replace(/^Bearer\s+/i, '').trim();
  const headerToken = req.header('x-app-access-token')?.trim();
  const provided = headerToken || bearer || '';

  if (!provided || !timingSafeMatch(provided, expectedToken)) {
    res.status(401).json({
      error:
        'Unauthorized: valid App Access Token required in API Settings or Authorization header.',
    });
    return;
  }

  next();
}
