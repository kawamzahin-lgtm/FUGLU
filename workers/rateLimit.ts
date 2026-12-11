import { logWorkerEvent, type WorkerEnv } from './supabaseAuth';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
  source: 'cf_binding' | 'memory' | 'unavailable';
  unavailable?: boolean;
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

/**
 * Base threshold configured in wrangler.toml [[ratelimits]] binding.
 * Each route consumes a weighted delta = Math.ceil(BASE_THRESHOLD / routeLimit),
 * allowing a single 120-unit binding to enforce isolated approximate per-route limits.
 */
export const CF_RATE_LIMITER_BASE_THRESHOLD = 120;

export async function checkDistributedRateLimit(params: {
  ip: string;
  bucket: string;
  max: number;
  windowSeconds: number;
  env: WorkerEnv;
  delta?: number;
  ctx?: { waitUntil?: (p: Promise<unknown>) => void };
}): Promise<RateLimitDecision> {
  const { ip, bucket, max, windowSeconds, env } = params;
  const cleanIp = (ip || 'unknown').replace(/[^a-zA-Z0-9.:_-]/g, '_').slice(0, 80);
  const key = `${bucket}:${cleanIp}`;
  const isProd = (env.ENVIRONMENT || '').trim().toLowerCase() === 'production';

  const routeLimit = Math.max(1, max);
  // Calculate weighted delta: delta = Math.ceil(120 / routeLimit)
  const delta =
    params.delta && params.delta > 0
      ? params.delta
      : Math.max(1, Math.ceil(CF_RATE_LIMITER_BASE_THRESHOLD / routeLimit));

  // 1. Cloudflare native Rate Limiting binding
  if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === 'function') {
    try {
      const outcome = await env.RATE_LIMITER.limit({ key, delta });
      return {
        allowed: outcome.success,
        remaining: outcome.success ? Math.max(0, max - 1) : 0,
        limit: max,
        retryAfterSeconds: outcome.success ? 0 : windowSeconds || 60,
        source: 'cf_binding',
      };
    } catch (err) {
      if (isProd) {
        logWorkerEvent('error', 'rate_limiter_binding_exception', {
          bucket,
          message: err instanceof Error ? err.message : 'Rate limiter exception',
        });
        return {
          allowed: false,
          remaining: 0,
          limit: max,
          retryAfterSeconds: windowSeconds || 60,
          source: 'unavailable',
          unavailable: true,
        };
      }
      // In development / test, fall through to in-memory fallback if binding throws
    }
  } else if (isProd) {
    // In production, missing native binding must fail closed (HTTP 503)
    logWorkerEvent('error', 'rate_limiter_missing_in_production', {
      bucket,
    });
    return {
      allowed: false,
      remaining: 0,
      limit: max,
      retryAfterSeconds: windowSeconds || 60,
      source: 'unavailable',
      unavailable: true,
    };
  }

  // 2. Bounded in-memory fallback for local development and automated tests ONLY
  const windowMs = Math.max(1000, windowSeconds * 1000);
  const now = Date.now();
  const windowSlot = Math.floor(now / windowMs);
  const retryAfterSeconds = Math.max(1, Math.ceil(((windowSlot + 1) * windowMs - now) / 1000));

  if (memoryBuckets.size >= 2000) {
    for (const [k, v] of memoryBuckets.entries()) {
      if (now > v.resetAt) memoryBuckets.delete(k);
    }
    if (memoryBuckets.size >= 5000) {
      memoryBuckets.clear();
    }
  }

  const slotKey = `${key}:${windowSlot}`;
  const entry = memoryBuckets.get(slotKey);
  if (!entry || now > entry.resetAt) {
    memoryBuckets.set(slotKey, { count: 1, resetAt: (windowSlot + 1) * windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, max - 1),
      limit: max,
      retryAfterSeconds: 0,
      source: 'memory',
    };
  }

  if (entry.count >= max) {
    return {
      allowed: false,
      remaining: 0,
      limit: max,
      retryAfterSeconds,
      source: 'memory',
    };
  }

  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, max - entry.count),
    limit: max,
    retryAfterSeconds: 0,
    source: 'memory',
  };
}

export function resetInMemoryRateLimitsForTest(): void {
  memoryBuckets.clear();
}

export function rateLimitExceededResponse(
  decision: RateLimitDecision,
  message: string,
  extraHeaders: Record<string, string> = {}
): Response {
  if (decision.unavailable || decision.source === 'unavailable') {
    return Response.json(
      {
        error: 'Rate limiting service is temporarily unavailable. Please retry shortly.',
        retryAfterSeconds: decision.retryAfterSeconds || 60,
      },
      {
        status: 503,
        headers: {
          ...extraHeaders,
          'Retry-After': String(decision.retryAfterSeconds || 60),
        },
      }
    );
  }

  return Response.json(
    { error: message, retryAfterSeconds: decision.retryAfterSeconds },
    {
      status: 429,
      headers: {
        ...extraHeaders,
        'Retry-After': String(decision.retryAfterSeconds),
        'X-RateLimit-Limit': String(decision.limit),
        'X-RateLimit-Remaining': String(decision.remaining),
      },
    }
  );
}

export function rateLimitUnavailableResponse(
  decision?: Partial<RateLimitDecision>,
  extraHeaders: Record<string, string> = {}
): Response {
  const retryAfter = decision?.retryAfterSeconds || 60;
  return Response.json(
    {
      error: 'Rate limiting service is temporarily unavailable. Please retry shortly.',
      retryAfterSeconds: retryAfter,
    },
    {
      status: 503,
      headers: {
        ...extraHeaders,
        'Retry-After': String(retryAfter),
      },
    }
  );
}

