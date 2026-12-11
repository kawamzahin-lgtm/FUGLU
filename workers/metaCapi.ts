import type { Order } from '../src/lib/commerce';
import {
  fetchWithIdempotentRetry,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestUpdate,
  type WorkerEnv,
} from './supabaseAuth';

const ALLOWED_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Search',
  'Lead',
]);

// Bounded in-memory deduplication guard alongside database capi_purchase_sent_at column
const sentPurchaseOrderCache = new Set<string>();

export function resetMetaCapiPurchaseDedupeForTest(): void {
  sentPurchaseOrderCache.clear();
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input.trim().toLowerCase());
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeEventSourceUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // ignore malformed source url
  }
  return '';
}

async function resolvePixelId(env: WorkerEnv): Promise<string> {
  let pixelId = (env.META_PIXEL_ID || '').trim();
  if (!pixelId && env.SUPABASE_URL && (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY)) {
    const pubRow = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const pubValue = (pubRow?.value as Record<string, unknown> | undefined) || {};
    const tracking = (pubValue.tracking as Record<string, unknown> | undefined) || {};
    if (typeof tracking.metaPixelId === 'string') {
      pixelId = tracking.metaPixelId.trim();
    }
  }
  return pixelId;
}

export async function dispatchAuthoritativePurchaseCapi(params: {
  order: Pick<
    Order,
    'orderNumber' | 'totalBDT' | 'customerEmail' | 'customerPhone' | 'customerUid' | 'items'
  >;
  eventSourceUrl?: string;
  clientIp?: string;
  userAgent?: string;
  env: WorkerEnv;
}): Promise<{ ok: boolean; mode: string; eventId: string; deduplicated?: boolean }> {
  const orderNum = params.order.orderNumber.trim().toUpperCase();
  const eventId = `fc-purchase-${orderNum}`;

  if (sentPurchaseOrderCache.has(orderNum)) {
    return { ok: true, mode: 'deduplicated', eventId, deduplicated: true };
  }

  // Missing database configuration -> fail closed for Purchase verification; never trust client-supplied data as proof.
  if (!hasSupabaseServiceRole(params.env)) {
    logWorkerEvent('warn', 'meta_capi_purchase_blocked_missing_db_config', { orderNumber: orderNum });
    return { ok: false, mode: 'db_not_configured', eventId };
  }

  const dbRow = await supabaseRestGetOne(
    'orders',
    `order_number=eq.${encodeURIComponent(orderNum)}&select=order_number,total_bdt,status,payment_method,payment_verification_status,items,customer_email,customer_phone,customer_uid,capi_purchase_sent_at`,
    params.env
  );

  if (!dbRow) {
    logWorkerEvent('warn', 'meta_capi_purchase_blocked_order_not_found', { orderNumber: orderNum });
    return { ok: false, mode: 'order_not_found', eventId };
  }

  if (dbRow.capi_purchase_sent_at) {
    sentPurchaseOrderCache.add(orderNum);
    return { ok: true, mode: 'deduplicated', eventId, deduplicated: true };
  }

  // Explicit Purchase eligibility policy enforcement
  const status = String(dbRow.status || '').trim().toLowerCase();
  const payMethod = String(dbRow.payment_method || '').trim().toLowerCase();
  const verifStatus = String(dbRow.payment_verification_status || '').trim().toLowerCase();

  if (status === 'cancelled') {
    logWorkerEvent('warn', 'meta_capi_purchase_blocked_cancelled_order', { orderNumber: orderNum });
    return { ok: false, mode: 'order_cancelled', eventId };
  }

  if (verifStatus === 'failed' || verifStatus === 'refunded' || verifStatus === 'manual_unverified' || verifStatus === 'awaiting_gateway') {
    logWorkerEvent('warn', 'meta_capi_purchase_blocked_ineligible_payment_status', { orderNumber: orderNum, verifStatus });
    return { ok: false, mode: 'payment_ineligible', eventId };
  }

  const isOnlinePrepaid = payMethod === 'card' || payMethod === 'bkash' || payMethod === 'nagad' || payMethod === 'rocket';
  if (isOnlinePrepaid && verifStatus !== 'verified') {
    logWorkerEvent('warn', 'meta_capi_purchase_blocked_unverified_prepaid', { orderNumber: orderNum, payMethod, verifStatus });
    return { ok: false, mode: 'prepaid_not_verified', eventId };
  }

  if (payMethod === 'cod') {
    if (verifStatus !== 'pending_cod' && verifStatus !== 'verified') {
      logWorkerEvent('warn', 'meta_capi_purchase_blocked_invalid_cod_status', { orderNumber: orderNum, verifStatus });
      return { ok: false, mode: 'invalid_cod_status', eventId };
    }
  }

  const authoritativeTotalBDT = Math.round(Number(dbRow.total_bdt || 0) * 100) / 100;
  const authoritativeItems = Array.isArray(dbRow.items)
    ? (dbRow.items as Array<{ productId?: string }>).map((it) => ({
        productId: String(it.productId || ''),
        variantId: '',
        titleBn: '',
        titleEn: '',
        variantLabel: '',
        sku: '',
        unitPriceBDT: 0,
        quantity: 1,
      })).filter((i) => i.productId)
    : [];

  const verifiedEmail = typeof dbRow.customer_email === 'string' ? dbRow.customer_email : params.order.customerEmail;
  const verifiedPhone = typeof dbRow.customer_phone === 'string' ? dbRow.customer_phone : params.order.customerPhone;
  const verifiedUid = typeof dbRow.customer_uid === 'string' ? dbRow.customer_uid : params.order.customerUid;

  const pixelId = await resolvePixelId(params.env);
  const accessToken = (params.env.META_CAPI_ACCESS_TOKEN || '').trim();
  if (!pixelId || !accessToken) {
    return { ok: true, mode: 'queued_without_token', eventId };
  }

  const hashedUserData: Record<string, unknown> = {
    client_user_agent: params.userAgent || '',
  };
  if (params.clientIp) hashedUserData.client_ip_address = params.clientIp;
  if (verifiedEmail) hashedUserData.em = [await sha256Hex(verifiedEmail)];
  if (verifiedPhone) {
    const normalizedPhone = verifiedPhone.replace(/\D/g, '');
    if (normalizedPhone) hashedUserData.ph = [await sha256Hex(normalizedPhone)];
  }
  if (verifiedUid) {
    hashedUserData.external_id = [await sha256Hex(verifiedUid)];
  }

  const capiPayload = {
    data: [
      {
        event_name: 'Purchase',
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: 'website',
        event_source_url: sanitizeEventSourceUrl(params.eventSourceUrl),
        user_data: hashedUserData,
        custom_data: {
          currency: 'BDT',
          value: authoritativeTotalBDT,
          order_id: orderNum,
          content_ids: authoritativeItems.map((i) => i.productId).slice(0, 50),
          content_type: 'product',
        },
      },
    ],
    ...(params.env.META_TEST_EVENT_CODE ? { test_event_code: params.env.META_TEST_EVENT_CODE } : {}),
  };

  const graphRes = await fetchWithIdempotentRetry(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(capiPayload),
    },
    6000,
    1
  );

  if (graphRes.ok) {
    sentPurchaseOrderCache.add(orderNum);
    if (sentPurchaseOrderCache.size > 2000) sentPurchaseOrderCache.clear();
    if (hasSupabaseServiceRole(params.env)) {
      await supabaseRestUpdate({
        table: 'orders',
        filterQuery: `order_number=eq.${encodeURIComponent(orderNum)}`,
        patch: { capi_purchase_sent_at: new Date().toISOString() },
        env: params.env,
      }).catch(() => undefined);
    }
    return { ok: true, mode: 'dispatched', eventId };
  }

  logWorkerEvent('warn', 'meta_capi_purchase_http_error', {
    status: graphRes.status,
    orderNumber: orderNum,
  });
  return { ok: false, mode: 'error', eventId };
}

export async function handleMetaCapi(request: Request, env: WorkerEnv): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    eventName?: string;
    eventId?: string;
    eventSourceUrl?: string;
    valueBDT?: number;
    currency?: string;
    orderNumber?: string;
    contentIds?: string[];
    userData?: {
      email?: string;
      phone?: string;
      externalId?: string;
    };
  };

  if (!body.eventName || !ALLOWED_EVENTS.has(body.eventName)) {
    return Response.json({ error: 'Invalid tracking eventName.' }, { status: 400 });
  }

  const cfIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For');
  const clientIp = cfIp ? cfIp.split(',')[0].trim() : '';

  // Server-authoritative Purchase verification & idempotent deduplication
  if (body.eventName === 'Purchase') {
    const orderNumber = (body.orderNumber || '').trim().toUpperCase();
    if (!/^FC-[0-9]{4}-[0-9]{4,8}$/.test(orderNumber)) {
      return Response.json(
        { error: 'Valid orderNumber is required for server-side Purchase conversion verification.' },
        { status: 400 }
      );
    }

    if (!hasSupabaseServiceRole(env)) {
      logWorkerEvent('error', 'meta_capi_purchase_failed_missing_db_config');
      return Response.json(
        { error: 'Server-side Purchase verification requires database service configuration (fail closed).' },
        { status: 503 }
      );
    }

    if (sentPurchaseOrderCache.has(orderNumber)) {
      return Response.json({
        ok: true,
        mode: 'deduplicated',
        deduplicated: true,
        eventName: 'Purchase',
        eventId: `fc-purchase-${orderNumber}`,
      });
    }

    let verifiedTotalBDT =
      typeof body.valueBDT === 'number' && Number.isFinite(body.valueBDT) && body.valueBDT >= 0
        ? Math.round(body.valueBDT * 100) / 100
        : 0;
    let verifiedContentIds = Array.isArray(body.contentIds)
      ? body.contentIds.map((id) => String(id).slice(0, 80)).slice(0, 50)
      : [];
    let verifiedEmail = body.userData?.email;
    let verifiedPhone = body.userData?.phone;
    let verifiedUid = body.userData?.externalId;

    if (hasSupabaseServiceRole(env)) {
      const dbOrder = await supabaseRestGetOne(
        'orders',
        `order_number=eq.${encodeURIComponent(orderNumber)}&select=order_number,total_bdt,items,customer_email,customer_phone,customer_uid,capi_purchase_sent_at`,
        env
      );
      if (!dbOrder) {
        logWorkerEvent('warn', 'meta_capi_unverified_order_rejected', { orderNumber });
        return Response.json(
          { error: 'Purchase conversion blocked: orderNumber was not found in database.' },
          { status: 404 }
        );
      }
      if (dbOrder.capi_purchase_sent_at) {
        sentPurchaseOrderCache.add(orderNumber);
        return Response.json({
          ok: true,
          mode: 'deduplicated',
          deduplicated: true,
          eventName: 'Purchase',
          eventId: `fc-purchase-${orderNumber}`,
        });
      }
      // Override any client-submitted revenue with authoritative DB total_bdt
      verifiedTotalBDT = Math.round(Number(dbOrder.total_bdt || 0) * 100) / 100;
      if (Array.isArray(dbOrder.items)) {
        verifiedContentIds = (dbOrder.items as Array<{ productId?: string }>)
          .map((it) => String(it.productId || '').slice(0, 80))
          .filter(Boolean)
          .slice(0, 50);
      }
      if (typeof dbOrder.customer_email === 'string' && dbOrder.customer_email) {
        verifiedEmail = dbOrder.customer_email;
      }
      if (typeof dbOrder.customer_phone === 'string' && dbOrder.customer_phone) {
        verifiedPhone = dbOrder.customer_phone;
      }
      if (typeof dbOrder.customer_uid === 'string' && dbOrder.customer_uid) {
        verifiedUid = dbOrder.customer_uid;
      }
    }

    const result = await dispatchAuthoritativePurchaseCapi({
      order: {
        orderNumber,
        totalBDT: verifiedTotalBDT,
        customerEmail: verifiedEmail,
        customerPhone: verifiedPhone || '',
        customerUid: verifiedUid,
        items: verifiedContentIds.map((pid) => ({
          productId: pid,
          variantId: '',
          titleBn: '',
          titleEn: '',
          variantLabel: '',
          sku: '',
          unitPriceBDT: 0,
          quantity: 1,
        })),
      },
      eventSourceUrl: body.eventSourceUrl,
      clientIp,
      userAgent: request.headers.get('User-Agent') || '',
      env,
    });

    return Response.json(
      {
        ok: result.ok,
        mode: result.mode,
        deduplicated: Boolean(result.deduplicated),
        eventName: 'Purchase',
        eventId: result.eventId,
      },
      { status: result.ok ? 200 : 502 }
    );
  }

  const pixelId = await resolvePixelId(env);
  const accessToken = (env.META_CAPI_ACCESS_TOKEN || '').trim();
  const rawEventId = (body.eventId || '').trim();
  const eventId = /^[a-zA-Z0-9_-]{6,80}$/.test(rawEventId) ? rawEventId : `fc-${Date.now()}`;
  const safeSourceUrl = sanitizeEventSourceUrl(body.eventSourceUrl);
  const safeValue =
    typeof body.valueBDT === 'number' && Number.isFinite(body.valueBDT) && body.valueBDT >= 0
      ? Math.round(body.valueBDT * 100) / 100
      : 0;

  const hashedUserData: Record<string, unknown> = {
    client_user_agent: request.headers.get('User-Agent') || '',
  };
  if (clientIp) hashedUserData.client_ip_address = clientIp;
  if (body.userData?.email) hashedUserData.em = [await sha256Hex(body.userData.email)];
  if (body.userData?.phone) {
    const normalizedPhone = body.userData.phone.replace(/\D/g, '');
    if (normalizedPhone) hashedUserData.ph = [await sha256Hex(normalizedPhone)];
  }
  if (body.userData?.externalId) {
    hashedUserData.external_id = [await sha256Hex(body.userData.externalId)];
  }

  const capiPayload = {
    data: [
      {
        event_name: body.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: 'website',
        event_source_url: safeSourceUrl,
        user_data: hashedUserData,
        custom_data: {
          currency: 'BDT',
          value: safeValue,
          order_id: body.orderNumber ? String(body.orderNumber).slice(0, 60) : undefined,
          content_ids: Array.isArray(body.contentIds)
            ? body.contentIds.map((id) => String(id).slice(0, 80)).slice(0, 50)
            : [],
          content_type: 'product',
        },
      },
    ],
    ...(env.META_TEST_EVENT_CODE ? { test_event_code: env.META_TEST_EVENT_CODE } : {}),
  };

  if (!pixelId || !accessToken) {
    return Response.json({
      ok: true,
      mode: 'queued_without_token',
      eventName: body.eventName,
      eventId,
    });
  }

  try {
    const graphRes = await fetchWithIdempotentRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(capiPayload),
      },
      6000,
      1
    );
    const graphJson = await graphRes.json().catch(() => ({}));
    if (!graphRes.ok) {
      logWorkerEvent('warn', 'meta_capi_http_error', {
        status: graphRes.status,
        eventName: body.eventName,
      });
    }
    return Response.json({
      ok: graphRes.ok,
      mode: 'dispatched',
      eventName: body.eventName,
      eventId,
      metaResponse: graphJson,
    });
  } catch (error) {
    logWorkerEvent('error', 'meta_capi_dispatch_failed', {
      eventName: body.eventName,
      message: error instanceof Error ? error.message : 'Network error',
    });
    return Response.json(
      {
        ok: false,
        mode: 'error',
        error: error instanceof Error ? error.message : 'Meta CAPI dispatch error',
      },
      { status: 502 }
    );
  }
}
