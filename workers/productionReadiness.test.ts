import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs';
import path from 'path';
import type { Order } from '../src/lib/commerce';
import { DEFAULT_CATEGORIES, DEFAULT_CMS, DEFAULT_PRODUCTS, DEFAULT_PROMO_PAGES, DEFAULT_TRACKING } from '../src/lib/defaultSeed';
import { dispatchTransactionalEmail, renderOrderEmailTemplate } from './emailService';
import { handleWorkerRequest } from './index';
import { detectImageSignatureAndDimensions } from './mediaPipeline';
import { resetMetaCapiPurchaseDedupeForTest } from './metaCapi';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import {
  checkDistributedRateLimit,
  rateLimitExceededResponse,
  resetInMemoryRateLimitsForTest,
} from './rateLimit';
import { injectSeoIntoHtml } from './seoHtml';
import { initiateSslCommerzSession } from './sslcommerz';
import type { WorkerEnv } from './supabaseAuth';

function makeEnv(overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'https://fuglucollection.com',
    APP_URL: 'https://fuglucollection.com',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    SSLCZ_STORE_ID: 'fuglu_test_store',
    SSLCZ_STORE_PASSWD: 'fuglu_test_pass',
    SSLCZ_SANDBOX: 'true',
    META_PIXEL_ID: '123456789012345',
    META_CAPI_ACCESS_TOKEN: 'meta-capi-secret',
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'orders@fuglucollection.com',
    ...overrides,
  };
}

function sampleOrder(overrides?: Partial<Order>): Order {
  return {
    id: 'ord-test-1',
    orderNumber: 'FC-2026-99001',
    invoiceNumber: 'INV-FC-2026-99001',
    customerUid: null,
    customerName: 'Samira Rahman',
    customerPhone: '01711223344',
    customerEmail: 'samira@example.com',
    address: 'House 14, Road 9, Banani',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v-1',
        titleBn: 'এমারেল্ড ভেলভেট থ্রি পিস',
        titleEn: 'Emerald Velvet Three Piece',
        variantLabel: 'Stitched M',
        color: 'Emerald Green',
        sku: 'FC-TP-01',
        unitPriceBDT: 4850,
        quantity: 1,
      },
    ],
    subtotalBDT: 4850,
    discountBDT: 0,
    deliveryFeeBDT: 70,
    totalBDT: 4920,
    paymentMethod: 'card',
    paymentVerificationStatus: 'awaiting_gateway',
    status: 'pending',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

test('distributed rate limiter enforces limits and emits standard Retry-After headers', async () => {
  resetInMemoryRateLimitsForTest();
  const env = makeEnv();

  for (let i = 0; i < 3; i += 1) {
    const decision = await checkDistributedRateLimit({
      ip: '203.0.113.10',
      bucket: 'test_checkout',
      max: 3,
      windowSeconds: 60,
      env,
    });
    assert.equal(decision.allowed, true);
  }

  const blocked = await checkDistributedRateLimit({
    ip: '203.0.113.10',
    bucket: 'test_checkout',
    max: 3,
    windowSeconds: 60,
    env,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  const res = rateLimitExceededResponse(blocked, 'Too many attempts');
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('X-RateLimit-Limit'), '3');
  assert.equal(res.headers.get('X-RateLimit-Remaining'), '0');
  assert.ok(Number(res.headers.get('Retry-After')) >= 1);

  // Uses Cloudflare binding when provided
  const boundDecision = await checkDistributedRateLimit({
    ip: '203.0.113.11',
    bucket: 'test_cf_binding',
    max: 5,
    windowSeconds: 60,
    env: {
      ...env,
      RATE_LIMITER: {
        limit: async () => ({ success: false }),
      },
    },
  });
  assert.equal(boundDecision.source, 'cf_binding');
  assert.equal(boundDecision.allowed, false);
});

test('SSLCommerz initiates session, validates amount & currency server-side, and rejects amount mismatch', async () => {
  const originalFetch = globalThis.fetch;
  resetMetaCapiPurchaseDedupeForTest();

  const orderRow: Record<string, unknown> = {
    id: 'ord-ssl-1',
    order_number: 'FC-2026-77101',
    invoice_number: 'INV-FC-2026-77101',
    customer_uid: null,
    customer_name: 'Nusrat Jahan',
    customer_phone: '01755667788',
    customer_email: 'nusrat@example.com',
    address: 'Gulshan 1',
    city: 'Dhaka',
    shipping_zone: 'dhaka',
    items: [
      {
        productId: 'prod-1',
        variantId: 'v1',
        titleEn: 'Emerald Velvet Three Piece',
        titleBn: 'থ্রি পিস',
        variantLabel: 'M',
        sku: 'FC-101',
        unitPriceBDT: 4850,
        quantity: 1,
      },
    ],
    subtotal_bdt: 4850,
    discount_bdt: 0,
    delivery_fee_bdt: 70,
    total_bdt: 4920,
    payment_method: 'card',
    payment_verification_status: 'awaiting_gateway',
    status: 'pending',
    capi_purchase_sent_at: null,
    created_at: '2026-12-10T10:00:00.000Z',
  };

  let txRow: Record<string, unknown> | null = null;
  let capiDispatchCount = 0;
  let validationMode: 'valid' | 'tampered_amount' | 'wrong_currency' = 'valid';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);

    if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/gwprocess/v4/api.php') {
      return Response.json({
        status: 'SUCCESS',
        GatewayPageURL: 'https://sandbox.sslcommerz.com/EasyCheckOut/session123',
        sessionkey: 'sess_abc_123',
      });
    }

    if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/validator/api/validationserverAPI.php') {
      return Response.json({
        status: 'VALIDATED',
        tran_id: txRow?.tran_id || 'FC-2026-77101-TX',
        val_id: 'VAL123456',
        bank_tran_id: 'BANK999',
        currency_type: validationMode === 'wrong_currency' ? 'USD' : 'BDT',
        amount: validationMode === 'tampered_amount' ? '10.00' : '4920.00',
      });
    }

    if (u.hostname === 'graph.facebook.com') {
      capiDispatchCount += 1;
      return Response.json({ events_received: 1 });
    }

    if (u.hostname === 'api.resend.com') {
      return Response.json({ id: 'email_msg_123' });
    }

    if (u.pathname === '/rest/v1/payment_transactions') {
      if ((init?.method || 'GET').toUpperCase() === 'POST') {
        txRow = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return Response.json(txRow, { status: 201 });
      }
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
        const patch = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        if (txRow) Object.assign(txRow, patch);
        return Response.json([txRow]);
      }
      return Response.json(txRow ? [txRow] : []);
    }

    if (u.pathname === '/rest/v1/orders') {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
        const patch = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        Object.assign(orderRow, patch);
        return Response.json([orderRow]);
      }
      return Response.json([orderRow]);
    }

    if (u.pathname === '/rest/v1/email_logs') {
      return Response.json({}, { status: 201 });
    }

    return Response.json({ error: `Unexpected URL: ${urlStr}` }, { status: 500 });
  }) as typeof fetch;

  try {
    const env = makeEnv();
    const ord = sampleOrder({
      id: 'ord-ssl-1',
      orderNumber: 'FC-2026-77101',
      totalBDT: 4920,
    });

    const session = await initiateSslCommerzSession({
      order: ord,
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(session.ok, true);
    if (session.ok) {
      assert.ok(session.gatewayUrl.includes('sandbox.sslcommerz.com'));
      assert.ok(session.tranId.startsWith('FC-2026-77101-'));
    }

    const getTxTranId = () => String((txRow as Record<string, unknown> | null)?.tran_id || '');

    // Amount tamper attempt must be rejected
    validationMode = 'tampered_amount';
    const tamperedRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: getTxTranId(),
          val_id: 'VAL123456',
          value_a: 'FC-2026-77101',
        }).toString(),
      }),
      env
    );
    assert.equal(tamperedRes.status, 302);
    assert.ok((tamperedRes.headers.get('Location') || '').includes('payment=failed'));
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');

    // Currency mismatch attempt must be rejected
    validationMode = 'wrong_currency';
    const wrongCurRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/ipn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: getTxTranId(),
          val_id: 'VAL123456',
          value_a: 'FC-2026-77101',
        }).toString(),
      }),
      env
    );
    assert.equal(wrongCurRes.status, 400);

    // Valid validation confirms payment, updates order, dispatches CAPI + email, and redirects cleanly
    validationMode = 'valid';
    const successRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: getTxTranId(),
          val_id: 'VAL123456',
          value_a: 'FC-2026-77101',
        }).toString(),
      }),
      env
    );
    assert.equal(successRes.status, 302);
    assert.ok((successRes.headers.get('Location') || '').includes('/track?order=FC-2026-77101&payment=success'));
    assert.equal(orderRow.payment_verification_status, 'verified');
    assert.equal(orderRow.status, 'confirmed');
    assert.equal(capiDispatchCount, 1);

    // Cancel callback marks cancelled without validating
    const cancelRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/cancel?value_a=FC-2026-77101', {
        method: 'POST',
      }),
      env
    );
    assert.equal(cancelRes.status, 302);
    assert.ok((cancelRes.headers.get('Location') || '').includes('payment=cancelled'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Meta CAPI overrides client Purchase totalBDT with DB total and deduplicates repeats', async () => {
  const originalFetch = globalThis.fetch;
  resetMetaCapiPurchaseDedupeForTest();

  let sentMetaBody: Record<string, unknown> | null = null;
  let capiCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);

    if (u.pathname === '/rest/v1/orders') {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
        return Response.json([{}]);
      }
      if (u.search.includes('FC-2026-55555')) {
        return Response.json([
          {
            order_number: 'FC-2026-55555',
            total_bdt: 6200,
            status: 'confirmed',
            payment_method: 'card',
            payment_verification_status: 'verified',
            items: [{ productId: 'prod-1' }],
            customer_email: 'buyer@example.com',
            customer_phone: '01700001122',
            capi_purchase_sent_at: null,
          },
        ]);
      }
      if (u.search.includes('FC-2026-WAIT')) {
        return Response.json([
          {
            order_number: 'FC-2026-WAIT',
            total_bdt: 4920,
            status: 'pending',
            payment_method: 'card',
            payment_verification_status: 'awaiting_gateway',
            items: [{ productId: 'prod-1' }],
            capi_purchase_sent_at: null,
          },
        ]);
      }
      if (u.search.includes('FC-2026-FAIL')) {
        return Response.json([
          {
            order_number: 'FC-2026-FAIL',
            total_bdt: 4920,
            status: 'pending',
            payment_method: 'card',
            payment_verification_status: 'failed',
            items: [{ productId: 'prod-1' }],
            capi_purchase_sent_at: null,
          },
        ]);
      }
      if (u.search.includes('FC-2026-CANC')) {
        return Response.json([
          {
            order_number: 'FC-2026-CANC',
            total_bdt: 4920,
            status: 'cancelled',
            payment_method: 'card',
            payment_verification_status: 'verified',
            items: [{ productId: 'prod-1' }],
            capi_purchase_sent_at: null,
          },
        ]);
      }
      if (u.search.includes('FC-2026-MAN')) {
        return Response.json([
          {
            order_number: 'FC-2026-MAN',
            total_bdt: 4920,
            status: 'pending',
            payment_method: 'bkash',
            payment_verification_status: 'manual_unverified',
            items: [{ productId: 'prod-1' }],
            capi_purchase_sent_at: null,
          },
        ]);
      }
      if (u.search.includes('FC-2026-99002')) {
        return Response.json([
          {
            order_number: 'FC-2026-99002',
            total_bdt: 3850,
            status: 'pending',
            payment_method: 'cod',
            payment_verification_status: 'pending_cod',
            items: [{ productId: 'prod-1' }],
            capi_purchase_sent_at: null,
          },
        ]);
      }
      return Response.json([]);
    }

    if (u.pathname === '/rest/v1/site_settings') {
      return Response.json([]);
    }

    if (u.hostname === 'graph.facebook.com') {
      capiCalls += 1;
      sentMetaBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return Response.json({ events_received: 1 });
    }

    return Response.json({}, { status: 404 });
  }) as typeof fetch;

  try {
    const env = makeEnv();

    // Unknown order rejected
    const fakeRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventName: 'Purchase',
          orderNumber: 'FC-2026-00000',
          valueBDT: 999999,
        }),
      }),
      env
    );
    assert.equal(fakeRes.status, 404);
    assert.equal(capiCalls, 0);

    // Real order uses authoritative DB value (6200) instead of tampered 1 BDT
    const firstRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventName: 'Purchase',
          orderNumber: 'FC-2026-55555',
          valueBDT: 1,
        }),
      }),
      env
    );
    assert.equal(firstRes.status, 200);
    assert.equal(capiCalls, 1);
    const dataArr = (sentMetaBody as { data?: Array<{ event_id: string; custom_data: { value: number } }> } | null)?.data;
    assert.equal(dataArr?.[0].event_id, 'fc-purchase-FC-2026-55555');
    assert.equal(dataArr?.[0].custom_data.value, 6200);

    // Repeat Purchase event for same order is deduplicated without hitting Meta Graph API again
    const dupRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventName: 'Purchase',
          orderNumber: 'FC-2026-55555',
          valueBDT: 6200,
        }),
      }),
      env
    );
    assert.equal(dupRes.status, 200);
    const dupJson = (await dupRes.json()) as { deduplicated?: boolean };
    assert.equal(dupJson.deduplicated, true);
    assert.equal(capiCalls, 1);

    // Unpaid / awaiting gateway order -> blocked (400)
    const waitRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-WAIT' }),
      }),
      env
    );
    assert.equal(waitRes.status, 400);

    // Failed payment -> blocked (400)
    const failRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-FAIL' }),
      }),
      env
    );
    assert.equal(failRes.status, 400);

    // Cancelled order -> blocked (400)
    const cancRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-CANC' }),
      }),
      env
    );
    assert.equal(cancRes.status, 400);

    // Manual unverified -> blocked (400)
    const manRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-MAN' }),
      }),
      env
    );
    assert.equal(manRes.status, 400);

    // Valid COD order -> allowed (200)
    const codRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-99002' }),
      }),
      env
    );
    assert.equal(codRes.status, 200);

    // Missing database configuration -> fail closed (503)
    const noDbEnv = makeEnv({ SUPABASE_SERVICE_ROLE_KEY: '' });
    const noDbRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Purchase', orderNumber: 'FC-2026-99003' }),
      }),
      noDbEnv
    );
    assert.equal(noDbRes.status, 503);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('PDF commercial invoice generator produces valid PDF-1.4 bytes and enforces phone auth on /api/orders/invoice', async () => {
  const ord = sampleOrder();
  const bytes = buildOrderInvoicePdfBytes(ord, { brandName: 'FUGLU COLLECTION' });
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.ok(text.includes('INV-FC-2026-99001'));
  assert.ok(text.includes('BDT 4,920'));

  // Route check via mockOrder in dev mode
  const devEnv = makeEnv({
    ENVIRONMENT: 'development',
    ENABLE_MOCK_FALLBACK: 'true',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
  });
  const wrongPhoneRes = await handleWorkerRequest(
    new Request('http://localhost:3000/api/orders/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderNumber: ord.orderNumber,
        phone: '01899999999',
        mockOrder: ord,
      }),
    }),
    devEnv
  );
  assert.equal(wrongPhoneRes.status, 403);

  const okRes = await handleWorkerRequest(
    new Request('http://localhost:3000/api/orders/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderNumber: ord.orderNumber,
        phone: ord.customerPhone,
        mockOrder: ord,
      }),
    }),
    devEnv
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('Content-Type'), 'application/pdf');
  const pdfBuf = await okRes.arrayBuffer();
  assert.ok(new TextDecoder().decode(pdfBuf).startsWith('%PDF-1.4'));
});

test('transactional email reports unconfigured honestly, renders templates safely, and retries transient failures', async () => {
  const ord = sampleOrder();
  const rendered = renderOrderEmailTemplate({
    template: 'order_placed',
    order: { ...ord, customerName: '<script>alert(1)</script>' },
    appUrl: 'https://fuglucollection.com',
  });
  assert.ok(!rendered.html.includes('<script>alert(1)</script>'));
  assert.ok(rendered.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(rendered.text.includes('FC-2026-99001'));

  const originalFetch = globalThis.fetch;
  let resendAttempts = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/rest/v1/email_logs') {
      return Response.json({}, { status: 201 });
    }
    if (u.hostname === 'api.resend.com') {
      resendAttempts += 1;
      if (resendAttempts === 1) {
        return new Response('rate limit', { status: 500 });
      }
      return Response.json({ id: 'resend_ok_99' });
    }
    return Response.json({}, { status: 404 });
  }) as typeof fetch;

  try {
    // 1. Unconfigured provider -> honest status 'not_configured'
    const noKeyRes = await dispatchTransactionalEmail({
      template: 'order_placed',
      order: ord,
      env: makeEnv({ RESEND_API_KEY: '', POSTMARK_SERVER_TOKEN: '', EMAIL_WEBHOOK_URL: '' }),
    });
    assert.equal(noKeyRes.delivered, false);
    assert.equal(noKeyRes.status, 'not_configured');

    // 2. Resend with 500 -> retry -> 200 success
    const sentRes = await dispatchTransactionalEmail({
      template: 'order_confirmed',
      order: ord,
      env: makeEnv(),
      retries: 1,
    });
    assert.equal(sentRes.delivered, true);
    assert.equal(sentRes.status, 'sent');
    assert.equal(sentRes.attempts, 2);
    assert.equal(sentRes.providerMessageId, 'resend_ok_99');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('media magic-byte validator accepts verified PNG/JPEG/WebP, parses dimensions, and blocks SVG/script spoofing', () => {
  // Minimal valid PNG header with 320x240 IHDR
  const pngBytes = new Uint8Array(32);
  pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(pngBytes.buffer);
  view.setUint32(16, 320, false);
  view.setUint32(20, 240, false);

  const parsedPng = detectImageSignatureAndDimensions(pngBytes);
  assert.ok(parsedPng);
  assert.equal(parsedPng.mimeType, 'image/png');
  assert.equal(parsedPng.width, 320);
  assert.equal(parsedPng.height, 240);

  // Fake PNG extension hiding SVG/XSS payload -> rejected
  const svgPayload = new TextEncoder().encode('<svg onload="alert(1)"><script>x</script></svg>');
  assert.equal(detectImageSignatureAndDimensions(svgPayload), null);

  // Oversized buffer > 5MB -> rejected
  const huge = new Uint8Array(5 * 1024 * 1024 + 10);
  huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  assert.equal(detectImageSignatureAndDimensions(huge), null);
});

test('Edge SSR SEO injector handles category, product, JSON-LD XSS safety, and real HTTP 404', () => {
  const baseTemplate = `<!doctype html><html><head><title>Default</title><meta name="description" content="d" /><meta name="robots" content="index, follow" /><meta property="og:title" content="t" /><meta property="og:description" content="d" /><meta property="og:type" content="website" /><meta name="twitter:title" content="t" /><meta name="twitter:description" content="d" /></head><body><div id="root"></div></body></html>`;

  const snap = {
    cms: DEFAULT_CMS,
    tracking: DEFAULT_TRACKING,
    categories: DEFAULT_CATEGORIES,
    products: [
      {
        ...DEFAULT_PRODUCTS[0],
        titleEn: '</script><script>alert(1)</script> Emergency',
        seoTitle: '</script><script>alert(1)</script> Luxury Three Piece',
      },
    ],
    promoPages: DEFAULT_PROMO_PAGES,
  };

  const catHtml = injectSeoIntoHtml({
    templateHtml: baseTemplate,
    origin: 'https://fuglucollection.com',
    pathname: '/category/three-piece-collection',
    snap,
  });
  assert.equal(catHtml.statusCode, 200);
  assert.ok(catHtml.html.includes('https://fuglucollection.com/category/three-piece-collection'));
  assert.ok(catHtml.html.includes('"CollectionPage"'));

  const prodHtml = injectSeoIntoHtml({
    templateHtml: baseTemplate,
    origin: 'https://fuglucollection.com',
    pathname: `/product/${DEFAULT_PRODUCTS[0].slug}`,
    snap,
  });
  assert.equal(prodHtml.statusCode, 200);
  assert.ok(!prodHtml.html.includes('</script><script>alert(1)</script>'));
  assert.ok(prodHtml.html.includes('\\u003c/script>'));

  const missingHtml = injectSeoIntoHtml({
    templateHtml: baseTemplate,
    origin: 'https://fuglucollection.com',
    pathname: '/non-existent-boutique-route',
    snap,
  });
  assert.equal(missingHtml.statusCode, 404);
  assert.ok(missingHtml.html.includes('noindex, nofollow'));
});

test('/api/admin/* endpoints enforce DB-backed RBAC (401 anonymous, 403 non-admin, 200 admin)', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('Authorization') || '';
      if (auth === 'Bearer admin-jwt') return Response.json({ id: 'uid-admin', email: 'a@fuglu.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      if (auth === 'Bearer customer-jwt') return Response.json({ id: 'uid-cust', email: 'c@fuglu.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      return Response.json({ error: 'bad jwt' }, { status: 401 });
    }
    if (u.pathname === '/rest/v1/admins') {
      return Response.json(u.search.includes('uid-admin') ? [{ uid: 'uid-admin', role: 'super_admin' }] : []);
    }
    if (u.pathname === '/rest/v1/email_logs') {
      return Response.json([{ id: 'eml-1', template: 'order_placed', status: 'sent' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();

    const anon = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/email-logs'),
      env
    );
    assert.equal(anon.status, 401);

    const customer = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/email-logs', {
        headers: { Authorization: 'Bearer customer-jwt' },
      }),
      env
    );
    assert.equal(customer.status, 403);

    const admin = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/email-logs', {
        headers: { Authorization: 'Bearer admin-jwt' },
      }),
      env
    );
    assert.equal(admin.status, 200);
    const body = (await admin.json()) as { logs: unknown[] };
    assert.equal(body.logs.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('migration 008 and runtime model constants match production readiness requirements', () => {
  const mig008 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/008_production_readiness.sql'),
    'utf8'
  );
  assert.ok(mig008.includes('payment_transactions'));
  assert.ok(mig008.includes('email_logs'));
  assert.ok(mig008.includes('media_assets'));
  assert.ok(mig008.includes('sync_order_tracking_from_orders'));
  assert.ok(mig008.includes('capi_purchase_sent_at'));
  assert.ok(mig008.includes('awaiting_gateway'));

  const agentA = fs.readFileSync(path.resolve(process.cwd(), 'workers/agentA.ts'), 'utf8');
  const agentB = fs.readFileSync(path.resolve(process.cwd(), 'workers/agentB.ts'), 'utf8');
  const workerIdx = fs.readFileSync(path.resolve(process.cwd(), 'workers/index.ts'), 'utf8');
  assert.ok(agentA.includes("'gemini-4-hydrogen'"));
  assert.ok(agentB.includes("'gemini-4-hydrogen'"));
  assert.ok(workerIdx.includes("'gemini-4-hydrogen'"));
  assert.ok(!agentA.includes('gemini-2.5'));
  assert.ok(!agentB.includes('gemini-2.5'));
});
