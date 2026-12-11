import {
  fetchWithIdempotentRetry,
  logWorkerEvent,
  supabaseRestGetOne,
  type WorkerEnv,
} from './supabaseAuth';

const ALLOWED_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Lead',
]);

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input.trim().toLowerCase());
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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

  let pixelId = (env.META_PIXEL_ID || '').trim();
  if (!pixelId) {
    const pubRow = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const pubValue = (pubRow?.value as Record<string, unknown> | undefined) || {};
    const tracking = (pubValue.tracking as Record<string, unknown> | undefined) || {};
    if (typeof tracking.metaPixelId === 'string') {
      pixelId = tracking.metaPixelId.trim();
    }
  }

  const accessToken = (env.META_CAPI_ACCESS_TOKEN || '').trim();
  const eventId = body.eventId || `fc-${Date.now()}`;

  const hashedUserData: Record<string, unknown> = {
    client_user_agent: request.headers.get('User-Agent') || '',
  };
  const cfIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For');
  if (cfIp) hashedUserData.client_ip_address = cfIp.split(',')[0].trim();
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
        event_source_url: body.eventSourceUrl || '',
        user_data: hashedUserData,
        custom_data: {
          currency: body.currency || 'BDT',
          value: typeof body.valueBDT === 'number' ? body.valueBDT : 0,
          order_id: body.orderNumber,
          content_ids: Array.isArray(body.contentIds) ? body.contentIds : [],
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
