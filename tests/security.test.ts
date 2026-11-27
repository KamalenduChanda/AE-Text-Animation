import { describe, expect, it, vi } from 'vitest';
import {
  appAccessAuthMiddleware,
  createRateLimiter,
  isOriginAllowed,
  redactSecrets,
} from '../server/security';

function makeReq(headers: Record<string, string>, path = '/chat', ip = '127.0.0.1') {
  return {
    path,
    ip,
    socket: { remoteAddress: ip },
    header: (name: string) => headers[name.toLowerCase()],
  } as unknown as Parameters<typeof isOriginAllowed>[0];
}

function makeRes() {
  const res: Record<string, unknown> = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as unknown,
    setHeader(k: string, v: string) {
      (res.headers as Record<string, string>)[k] = v;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(data: unknown) {
      res.body = data;
      return res;
    },
    end() {
      return res;
    },
  };
  return res as unknown as Parameters<typeof appAccessAuthMiddleware>[1] & {
    statusCode: number;
    body: unknown;
    headers: Record<string, string>;
  };
}

describe('API Security Middleware', () => {
  it('redacts Gemini API keys (AIza and AQ. formats) from error text', () => {
    const leaked = 'Request failed with key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456';
    const clean = redactSecrets(leaked);
    expect(clean).not.toContain('AIzaSy');
    expect(clean).toContain('[REDACTED_KEY]');

    const leakedAq = 'Token failure AQ.FakeTestTokenValue1234567890AbCdEf';
    const cleanAq = redactSecrets(leakedAq);
    expect(cleanAq).not.toContain('AQ.FakeTestToken');
    expect(cleanAq).toContain('[REDACTED_KEY]');
  });

  it('allows localhost and same-host origins while blocking unknown cross-origins', () => {
    expect(isOriginAllowed(makeReq({ origin: 'http://localhost:5173' }))).toBe(true);
    expect(isOriginAllowed(makeReq({ origin: 'http://localhost:3001' }))).toBe(true);
    expect(
      isOriginAllowed(makeReq({ origin: 'https://my-app.example', host: 'my-app.example' }))
    ).toBe(true);
    expect(
      isOriginAllowed(makeReq({ origin: 'https://evil-site.example', host: 'localhost:3001' }))
    ).toBe(false);
  });

  it('enforces rate limiting with 429 and Retry-After', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, label: 'test' });
    const next = vi.fn();

    limiter(makeReq({}, '/chat', '10.0.0.1'), makeRes(), next);
    limiter(makeReq({}, '/chat', '10.0.0.1'), makeRes(), next);
    expect(next).toHaveBeenCalledTimes(2);

    const blockedRes = makeRes();
    limiter(makeReq({}, '/chat', '10.0.0.1'), blockedRes, next);
    expect(blockedRes.statusCode).toBe(429);
    expect(blockedRes.headers['Retry-After']).toBeDefined();
  });

  it('enforces APP_ACCESS_TOKEN when configured while leaving /status accessible', () => {
    const prev = process.env.APP_ACCESS_TOKEN;
    process.env.APP_ACCESS_TOKEN = 'super-secret-token-123';

    try {
      const next = vi.fn();
      const statusRes = makeRes();
      appAccessAuthMiddleware(makeReq({}, '/status'), statusRes, next);
      expect(next).toHaveBeenCalledTimes(1);

      const unauthRes = makeRes();
      appAccessAuthMiddleware(makeReq({}, '/chat'), unauthRes, next);
      expect(unauthRes.statusCode).toBe(401);

      const authRes = makeRes();
      appAccessAuthMiddleware(
        makeReq({ authorization: 'Bearer super-secret-token-123' }, '/chat'),
        authRes,
        next
      );
      expect(next).toHaveBeenCalledTimes(2);
    } finally {
      if (prev === undefined) delete process.env.APP_ACCESS_TOKEN;
      else process.env.APP_ACCESS_TOKEN = prev;
    }
  });
});
