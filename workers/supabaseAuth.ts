import {
  isApprovedPreviewHostname,
  isProductionHostname,
  normalizeHostname,
} from '../src/lib/mockAccess';

export interface CloudflareRateLimitBinding {
  limit(opts: { key: string; delta?: number }): Promise<{ success: boolean }>;
}

export interface CloudflareAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  ENVIRONMENT?: string;
  APP_URL?: string;
  GEMINI_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  META_PIXEL_ID?: string;
  META_CAPI_ACCESS_TOKEN?: string;
  META_TEST_EVENT_CODE?: string;
  ALLOWED_ORIGINS?: string;
  GEMINI_MODEL?: string;
  TURNSTILE_SECRET_KEY?: string;
  APPROVED_PREVIEW_HOSTS?: string;
  SSLCZ_STORE_ID?: string;
  SSLCZ_STORE_PASSWD?: string;
  SSLCZ_SANDBOX?: string;
  BKASH_APP_KEY?: string;
  BKASH_APP_SECRET?: string;
  BKASH_USERNAME?: string;
  BKASH_PASSWORD?: string;
  BKASH_SANDBOX?: string;
  NAGAD_MERCHANT_ID?: string;
  NAGAD_MERCHANT_NUMBER?: string;
  NAGAD_MERCHANT_PRIVATE_KEY?: string;
  NAGAD_PG_PUBLIC_KEY?: string;
  NAGAD_SANDBOX?: string;
  SMS_PROVIDER?: string;
  SMS_SSLW_API_TOKEN?: string;
  SMS_SSLW_SID?: string;
  SMS_SSLW_URL?: string;
  SMS_BULKSMSBD_API_KEY?: string;
  SMS_BULKSMSBD_SENDER_ID?: string;
  SMS_WEBHOOK_URL?: string;
  SMS_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  POSTMARK_SERVER_TOKEN?: string;
  EMAIL_WEBHOOK_URL?: string;
  EMAIL_FROM?: string;
  RATE_LIMITER?: CloudflareRateLimitBinding;
  ASSETS?: CloudflareAssetsBinding;
  // TODO: REMOVE BEFORE PRODUCTION
  ENABLE_MOCK_FALLBACK?: string;
}

export interface VerifiedSupabaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  accessToken: string;
}

export function resolveRequestMockHostname(request: Request): string {
  let reqHost = '';
  try {
    reqHost = normalizeHostname(new URL(request.url).hostname);
  } catch {
    return '';
  }
  if (!reqHost || isProductionHostname(reqHost)) {
    return '';
  }
  const originHeader = request.headers.get('Origin');
  if (originHeader) {
    const originHost = normalizeHostname(originHeader);
    if (!originHost || isProductionHostname(originHost)) {
      return '';
    }
  }
  return reqHost;
}

export function isMockFallbackAllowed(env: WorkerEnv, requestHost?: string): boolean {
  // Production MUST NEVER allow mock fallback under any circumstances.
  // Neither ENABLE_MOCK_FALLBACK nor any other variable may override this prohibition.
  const envName = (env.ENVIRONMENT || '').trim().toLowerCase();
  if (envName === 'production') {
    return false;
  }
  if (envName !== 'development' && envName !== 'preview' && envName !== 'staging') {
    return false;
  }
  if (env.ENABLE_MOCK_FALLBACK !== 'true') {
    return false;
  }

  // Any production hostname inside ALLOWED_ORIGINS permanently disables mock fallback
  const allowedEntries = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedEntries.some((entry) => isProductionHostname(entry))) {
    return false;
  }

  if (requestHost !== undefined) {
    if (!requestHost || isProductionHostname(requestHost)) {
      return false;
    }
    return isApprovedPreviewHostname(requestHost, env.APPROVED_PREVIEW_HOSTS);
  }

  // Without an explicit request hostname, Preview/Staging must fail closed.
  if (envName === 'preview' || envName === 'staging') {
    return false;
  }

  return true;
}

export function logWorkerEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta?: Record<string, unknown>
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta || {}),
  };
  if (level === 'error') console.error(JSON.stringify(entry));
  else if (level === 'warn') console.warn(JSON.stringify(entry));
  else console.log(JSON.stringify(entry));
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWithIdempotentRetry(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
  retries = 1
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetchWithTimeout(url, init, timeoutMs);
      if (attempt < retries && (res.status === 429 || res.status >= 502)) {
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed.');
}

export async function withPromiseTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getSupabaseConfig(env: WorkerEnv) {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (env.SUPABASE_ANON_KEY || '').trim();
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceKey };
}

export function hasSupabaseServiceRole(env: WorkerEnv): boolean {
  const { url, serviceKey } = getSupabaseConfig(env);
  return Boolean(url && serviceKey);
}

export interface TurnstileVerificationResult {
  ok: boolean;
  status?: 403 | 503;
  reason?: string;
}

export async function verifyTurnstileToken(
  token: string | undefined,
  ip: string,
  env: WorkerEnv,
  expectedHostname?: string
): Promise<TurnstileVerificationResult> {
  const secret = (env.TURNSTILE_SECRET_KEY || '').trim();
  const isProd = (env.ENVIRONMENT || '').trim().toLowerCase() === 'production';

  if (!secret) {
    if (isProd) {
      logWorkerEvent('error', 'turnstile_secret_missing_in_production');
      return { ok: false, status: 503, reason: 'missing_turnstile_secret' };
    }
    return { ok: true, reason: 'secret_not_configured_non_prod' };
  }

  const cleanToken = (token || '').trim();
  if (!cleanToken || cleanToken.length > 4096) {
    return { ok: false, status: 403, reason: 'missing_turnstile_token' };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', cleanToken);
    if (ip && ip !== 'local') form.set('remoteip', ip);
    const res = await fetchWithTimeout(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      { method: 'POST', body: form },
      4000
    );
    if (!res.ok) {
      return { ok: false, status: 403, reason: 'siteverify_http_error' };
    }
    const data = (await res.json()) as {
      success?: boolean;
      hostname?: string;
      'error-codes'?: string[];
    };
    if (!data || data.success !== true) {
      logWorkerEvent('warn', 'turnstile_verification_rejected', {
        errorCodes: Array.isArray(data?.['error-codes']) ? data['error-codes'] : undefined,
      });
      return { ok: false, status: 403, reason: 'turnstile_rejected' };
    }

    const expectedHost = normalizeHostname(expectedHostname);
    const returnedHost = normalizeHostname(data.hostname);
    if (expectedHost) {
      if (isProd) {
        if (!returnedHost || returnedHost !== expectedHost) {
          logWorkerEvent('warn', 'turnstile_hostname_mismatch', {
            expectedHost,
            returnedHost: returnedHost || 'missing',
          });
          return { ok: false, status: 403, reason: 'turnstile_hostname_mismatch' };
        }
      } else if (
        returnedHost &&
        expectedHost !== 'localhost' &&
        expectedHost !== '127.0.0.1' &&
        returnedHost !== expectedHost
      ) {
        logWorkerEvent('warn', 'turnstile_hostname_mismatch', {
          expectedHost,
          returnedHost,
        });
        return { ok: false, status: 403, reason: 'turnstile_hostname_mismatch' };
      }
    }

    return { ok: true };
  } catch {
    return { ok: false, status: 403, reason: 'siteverify_network_error' };
  }
}

export async function verifyTurnstileIfConfigured(
  token: string | undefined,
  ip: string,
  env: WorkerEnv,
  expectedHostname?: string
): Promise<boolean> {
  const result = await verifyTurnstileToken(token, ip, env, expectedHostname);
  return result.ok;
}

export async function verifySupabaseToken(
  authHeader: string | null,
  env: WorkerEnv,
  requestHost?: string
): Promise<VerifiedSupabaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const accessToken = authHeader.slice(7).trim();
  if (!accessToken || accessToken.length > 8192) return null;

  // TODO: REMOVE BEFORE PRODUCTION — Allow Test Mode Admin token ONLY on approved Preview/Dev hosts
  if (isMockFallbackAllowed(env, requestHost) && accessToken === 'mock-admin-token') {
    return {
      uid: 'demo-admin-1',
      email: 'admin@fuglucollection.test',
      emailVerified: true,
      accessToken: 'mock-admin-token',
    };
  }

  // Explicitly reject mock token whenever production or mock fallback is disabled
  if (accessToken === 'mock-admin-token' || accessToken === 'mock-customer-token') {
    return null;
  }

  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  if (!url || !apiKey) return null;

  const res = await fetchWithIdempotentRetry(
    `${url}/auth/v1/user`,
    {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${accessToken}`,
      },
    },
    6000,
    1
  ).catch(() => null);

  if (!res || !res.ok) return null;

  const user = (await res.json()) as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    confirmed_at?: string | null;
    app_metadata?: { provider?: string };
  };
  const emailVerified = Boolean(
    user.email_confirmed_at || user.confirmed_at || user.app_metadata?.provider === 'google'
  );
  if (!user.id || !user.email || !emailVerified) return null;

  return {
    uid: user.id,
    email: user.email,
    emailVerified,
    accessToken,
  };
}

/**
 * Strictly database-backed admin RBAC verification.
 * Never bypasses public.admins via hardcoded email literals.
 */
export async function verifyAdminAccess(
  user: VerifiedSupabaseUser,
  env: WorkerEnv,
  requestHost?: string
): Promise<boolean> {
  if (!user.emailVerified) return false;

  if (isMockFallbackAllowed(env, requestHost) && user.accessToken === 'mock-admin-token') {
    return true;
  }

  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || user.accessToken;
  if (!url || !apiKey) return false;

  const res = await fetchWithIdempotentRetry(
    `${url}/rest/v1/admins?uid=eq.${encodeURIComponent(user.uid)}&select=uid,role&limit=1`,
    {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${bearer}`,
      },
    },
    6000,
    1
  ).catch(() => null);

  if (!res || !res.ok) return false;
  const rows = (await res.json().catch(() => [])) as Array<{ uid?: string }>;
  return Array.isArray(rows) && rows.length > 0;
}

export async function supabaseRestSelect(
  table: string,
  queryString: string,
  env: WorkerEnv,
  userAccessToken?: string
): Promise<Record<string, unknown>[]> {
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || userAccessToken || anonKey;
  if (!url || !apiKey) return [];

  const sep = queryString ? `?${queryString}` : '';
  const res = await fetchWithIdempotentRetry(
    `${url}/rest/v1/${encodeURIComponent(table)}${sep}`,
    {
      headers: {
        apikey: apiKey,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
    },
    8000,
    1
  ).catch(() => null);

  if (!res || !res.ok) return [];
  const data = await res.json().catch(() => []);
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

export async function supabaseRestSelectPaged(
  table: string,
  queryString: string,
  env: WorkerEnv,
  userAccessToken?: string
): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || userAccessToken || anonKey;
  if (!url || !apiKey) return { rows: [], total: 0 };

  const sep = queryString ? `?${queryString}` : '';
  const res = await fetchWithIdempotentRetry(
    `${url}/rest/v1/${encodeURIComponent(table)}${sep}`,
    {
      headers: {
        apikey: apiKey,
        Prefer: 'count=exact',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
    },
    8000,
    1
  ).catch(() => null);

  if (!res || !res.ok) return { rows: [], total: 0 };
  const rangeHeader = res.headers.get('content-range') || '';
  const totalMatch = /\/(\d+)$/.exec(rangeHeader);
  const data = await res.json().catch(() => []);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  const total = totalMatch ? Number(totalMatch[1]) : rows.length;
  return { rows, total };
}

export async function supabaseRestGetOne(
  table: string,
  filterQuery: string,
  env: WorkerEnv,
  userAccessToken?: string
): Promise<Record<string, unknown> | null> {
  const rows = await supabaseRestSelect(table, `${filterQuery}&limit=1`, env, userAccessToken);
  return rows[0] || null;
}

export async function supabaseRestUpsert(params: {
  table: string;
  row: Record<string, unknown>;
  env: WorkerEnv;
  userAccessToken?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { url, anonKey, serviceKey } = getSupabaseConfig(params.env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || params.userAccessToken || anonKey;
  if (!url || !apiKey) {
    return { ok: false, error: 'Supabase Worker credentials are not configured.' };
  }

  const res = await fetchWithTimeout(
    `${url}/rest/v1/${encodeURIComponent(params.table)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
        apikey: apiKey,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(params.row),
    },
    8000
  );
  if (!res.ok) {
    return { ok: false, error: await res.text() };
  }
  return { ok: true };
}

export async function supabaseRestUpdate(params: {
  table: string;
  filterQuery: string;
  patch: Record<string, unknown>;
  env: WorkerEnv;
  userAccessToken?: string;
  returnRepresentation?: boolean;
}): Promise<{ ok: boolean; error?: string; affectedRows?: number; rows?: Record<string, unknown>[] }> {
  const { url, anonKey, serviceKey } = getSupabaseConfig(params.env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || params.userAccessToken || anonKey;
  if (!url || !apiKey) {
    return { ok: false, error: 'Supabase Worker credentials are not configured.' };
  }

  const prefer = params.returnRepresentation ? 'return=representation' : 'return=minimal';

  const res = await fetchWithTimeout(
    `${url}/rest/v1/${encodeURIComponent(params.table)}?${params.filterQuery}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Prefer: prefer,
        apikey: apiKey,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(params.patch),
    },
    8000
  );
  if (!res.ok) {
    return { ok: false, error: await res.text() };
  }
  let rows: Record<string, unknown>[] | undefined;
  let affectedRows: number | undefined;
  if (params.returnRepresentation) {
    const raw = await res.json().catch(() => []);
    if (Array.isArray(raw)) {
      rows = raw as Record<string, unknown>[];
      affectedRows = rows.length;
    }
  }
  return { ok: true, rows, affectedRows };
}

export async function supabaseRestDelete(params: {
  table: string;
  filterQuery: string;
  env: WorkerEnv;
  userAccessToken?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { url, anonKey, serviceKey } = getSupabaseConfig(params.env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || params.userAccessToken || anonKey;
  if (!url || !apiKey) {
    return { ok: false, error: 'Supabase Worker credentials are not configured.' };
  }

  const res = await fetchWithTimeout(
    `${url}/rest/v1/${encodeURIComponent(params.table)}?${params.filterQuery}`,
    {
      method: 'DELETE',
      headers: {
        apikey: apiKey,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
    },
    8000
  );
  if (!res.ok) {
    return { ok: false, error: await res.text() };
  }
  return { ok: true };
}

export async function supabaseServiceRpc<T>(
  fnName: string,
  params: Record<string, unknown>,
  env: WorkerEnv,
  timeoutMs = 10000
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const { url, serviceKey } = getSupabaseConfig(env);
  if (!url || !serviceKey) {
    return {
      ok: false,
      status: 503,
      error: 'Server checkout/analytics requires SUPABASE_SERVICE_ROLE_KEY in Worker secrets.',
    };
  }

  try {
    const res = await fetchWithTimeout(
      `${url}/rest/v1/rpc/${encodeURIComponent(fnName)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify(params),
      },
      timeoutMs
    );
    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
      parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
      parsed = bodyText;
    }

    if (!res.ok) {
      const msg =
        (parsed && typeof parsed === 'object' && 'message' in parsed
          ? String((parsed as { message: unknown }).message)
          : bodyText) || `RPC ${fnName} failed.`;
      return { ok: false, status: res.status, error: msg };
    }
    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      error: err instanceof Error ? err.message : `RPC ${fnName} timed out.`,
    };
  }
}

export async function verifyAdminRole(
  user: VerifiedSupabaseUser,
  env: WorkerEnv,
  requestHost?: string
): Promise<'super_admin' | 'admin' | 'manager' | null> {
  if (!user.emailVerified) return null;
  if (isMockFallbackAllowed(env, requestHost) && user.accessToken === 'mock-admin-token') {
    return 'super_admin';
  }
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const apiKey = serviceKey || anonKey;
  const bearer = serviceKey || user.accessToken;
  if (!url || !apiKey) return null;

  const res = await fetchWithIdempotentRetry(
    `${url}/rest/v1/admins?uid=eq.${encodeURIComponent(user.uid)}&select=uid,role&limit=1`,
    {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${bearer}`,
      },
    },
    6000,
    1
  ).catch(() => null);
  if (!res || !res.ok) return null;
  const rows = (await res.json().catch(() => [])) as Array<{ role?: string }>;
  const role = rows[0]?.role;
  return role === 'super_admin' || role === 'admin' || role === 'manager' ? role : null;
}

export async function uploadBinaryToSupabaseStorage(params: {
  bucket: string;
  objectPath: string;
  bytes: Uint8Array;
  contentType: string;
  env: WorkerEnv;
}): Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }> {
  const { url, serviceKey } = getSupabaseConfig(params.env);
  if (!url || !serviceKey) {
    return {
      ok: false,
      error: 'Media uploads require SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on server.',
    };
  }
  const cleanPath = params.objectPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const res = await fetchWithTimeout(
    `${url}/storage/v1/object/${encodeURIComponent(params.bucket)}/${cleanPath}`,
    {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': params.contentType,
        'x-upsert': 'false',
        'cache-control': '31536000',
      },
      body: params.bytes as unknown as BodyInit,
    },
    15000
  ).catch(() => null);

  if (!res || !res.ok) {
    const txt = res ? await res.text().catch(() => '') : '';
    return { ok: false, error: txt || 'Failed to store uploaded file in storage bucket.' };
  }
  return {
    ok: true,
    publicUrl: `${url}/storage/v1/object/public/${encodeURIComponent(params.bucket)}/${cleanPath}`,
  };
}

