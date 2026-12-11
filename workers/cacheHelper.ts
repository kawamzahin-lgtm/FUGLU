export const STOREFRONT_CACHE_URL = 'https://cache.fuglucollection.internal/api/storefront';
export const AGENT_B_CATALOG_CACHE_URL = 'https://cache.fuglucollection.internal/api/agent-b/catalog';

interface MemoryCacheEntry {
  body: string;
  headers: Record<string, string>;
  expiresAt: number;
}

const localDevCache = new Map<string, MemoryCacheEntry>();

function getCloudflareDefaultCache(): Cache | null {
  try {
    if (typeof caches !== 'undefined' && caches && 'default' in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Node / test environment without Cloudflare Cache API
  }
  return null;
}

export async function readCachedJson<T>(cacheUrl: string): Promise<T | null> {
  const cfCache = getCloudflareDefaultCache();
  if (cfCache) {
    try {
      const hit = await cfCache.match(new Request(cacheUrl));
      if (hit) {
        return (await hit.json()) as T;
      }
    } catch {
      return null;
    }
    return null;
  }

  const mem = localDevCache.get(cacheUrl);
  if (!mem) return null;
  if (Date.now() > mem.expiresAt) {
    localDevCache.delete(cacheUrl);
    return null;
  }
  try {
    return JSON.parse(mem.body) as T;
  } catch {
    return null;
  }
}

export async function writeCachedJson(
  cacheUrl: string,
  data: unknown,
  ttlSeconds: number,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<void> {
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': `public, max-age=${ttlSeconds}`,
  };

  const cfCache = getCloudflareDefaultCache();
  if (cfCache) {
    const putPromise = cfCache
      .put(new Request(cacheUrl), new Response(body, { status: 200, headers }))
      .catch(() => undefined);
    if (ctx?.waitUntil) {
      ctx.waitUntil(putPromise);
    } else {
      await putPromise;
    }
    return;
  }

  if (localDevCache.size > 50) {
    localDevCache.clear();
  }
  localDevCache.set(cacheUrl, {
    body,
    headers,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function purgeStorefrontCaches(
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<void> {
  localDevCache.delete(STOREFRONT_CACHE_URL);
  localDevCache.delete(AGENT_B_CATALOG_CACHE_URL);

  const cfCache = getCloudflareDefaultCache();
  if (!cfCache) return;

  const purgePromise = Promise.all([
    cfCache.delete(new Request(STOREFRONT_CACHE_URL)).catch(() => false),
    cfCache.delete(new Request(AGENT_B_CATALOG_CACHE_URL)).catch(() => false),
  ]);

  if (ctx?.waitUntil) {
    ctx.waitUntil(purgePromise);
  } else {
    await purgePromise;
  }
}
