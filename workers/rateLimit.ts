import type { WorkerEnv } from './supabaseAuth';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
  source: 'cf_binding' | 'cf_cache' | 'memory';
}

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

function getCfDefaultCache(): Cache | null {
  try {
    if (typeof caches !== 'undefined' && caches && 'default' in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Running inside Node / unit tests
  }
  return null;
}

export async function checkDistributedRateLimit(params: {
  ip: string;
  bucket: string;
  max: number;
  windowSeconds: number;
  env: WorkerEnv;
  ctx?: { waitUntil?: (p: Promise<unknown>) => void };
}): Promise<RateLimitDecision> {
  const { ip, bucket, max, windowSeconds, env, ctx } = params;
  const cleanIp = (ip || 'unknown').replace(/[^a-zA-Z0-9.:_-]/g, '_').slice(0, 80);
  const key = `${bucket}:${cleanIp}`;

  // 1. Prefer native Cloudflare Workers RateLimit binding when configured
  if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === 'function') {
    try {
      const outcome = await env.RATE_LIMITER.limit({ key });
      return {
        allowed: outcome.success,
        remaining: outcome.success ? Math.max(0, max - 1) : 0,
        limit: max,
        retryAfterSeconds: outcome.success ? 0 : windowSeconds,
        source: 'cf_binding',
      };
    } catch {
      // Fall through cleanly if binding throws
    }
  }

  const windowMs = Math.max(1000, windowSeconds * 1000);
  const now = Date.now();
  const windowSlot = Math.floor(now / windowMs);
  const retryAfterSeconds = Math.max(1, Math.ceil(((windowSlot + 1) * windowMs - now) / 1000));

  // 2. Cloudflare Edge Cache API counter across Worker isolates within POP
  const cfCache = getCfDefaultCache();
  if (cfCache) {
    const cacheKey = new Request(
      `https://ratelimit.fuglucollection.internal/${encodeURIComponent(key)}/${windowSlot}`
    );
    try {
      const hit = await cfCache.match(cacheKey);
      let count = 0;
      if (hit) {
        const parsed = (await hit.json().catch(() => ({ count: 0 }))) as { count?: number };
        count = Math.max(0, Number(parsed.count || 0));
      }
      if (count >= max) {
        return {
          allowed: false,
          remaining: 0,
          limit: max,
          retryAfterSeconds,
          source: 'cf_cache',
        };
      }
      const nextCount = count + 1;
      const putPromise = cfCache
        .put(
          cacheKey,
          new Response(JSON.stringify({ count: nextCount }), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': `public, max-age=${windowSeconds}`,
            },
          })
        )
        .catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(putPromise);
      else await putPromise;
      return {
        allowed: true,
        remaining: Math.max(0, max - nextCount),
        limit: max,
        retryAfterSeconds: 0,
        source: 'cf_cache',
      };
    } catch {
      // Fall through to memory bucket
    }
  }

  // 3. Node / local fallback (bounded memory map)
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
