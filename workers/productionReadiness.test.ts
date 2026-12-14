import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs';
import path from 'path';
import type { Order } from '../src/lib/commerce';
import { DEFAULT_CATEGORIES, DEFAULT_CMS, DEFAULT_PRODUCTS, DEFAULT_PROMO_PAGES, DEFAULT_TRACKING } from '../src/lib/defaultSeed';
import { dispatchTransactionalEmail, renderOrderEmailTemplate } from './emailService';
import { handleWorkerRequest } from './index';
import {
  detectImageSignatureAndDimensions,
  detectVideoSignature,
} from './mediaPipeline';
import { resetMetaCapiPurchaseDedupeForTest } from './metaCapi';
import { buildOrderInvoicePdfBytes, tokenizeMixedPdfRuns } from './pdfInvoice';
import {
  CF_RATE_LIMITER_BASE_THRESHOLD,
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
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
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

test('rate limiter: native Cloudflare binding allows and rejects correctly with standard headers', async () => {
  const allowedEnv = makeEnv({
    RATE_LIMITER: {
      limit: async (opts) => {
        assert.equal(typeof opts.key, 'string');
        return { success: true };
      },
    },
  });

  const allowedDecision = await checkDistributedRateLimit({
    ip: '203.0.113.10',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env: allowedEnv,
  });
  assert.equal(allowedDecision.allowed, true);
  assert.equal(allowedDecision.source, 'cf_binding');
  assert.equal(allowedDecision.limit, 15);
  assert.equal(allowedDecision.remaining, 14);

  const blockedEnv = makeEnv({
    RATE_LIMITER: {
      limit: async () => ({ success: false }),
    },
  });

  const blockedDecision = await checkDistributedRateLimit({
    ip: '203.0.113.10',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env: blockedEnv,
  });
  assert.equal(blockedDecision.allowed, false);
  assert.equal(blockedDecision.source, 'cf_binding');
  assert.equal(blockedDecision.remaining, 0);
  assert.equal(blockedDecision.retryAfterSeconds, 60);

  const res = rateLimitExceededResponse(blockedDecision, 'Too many order attempts');
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('Retry-After'), '60');
  assert.equal(res.headers.get('X-RateLimit-Limit'), '15');
  assert.equal(res.headers.get('X-RateLimit-Remaining'), '0');
});

test('rate limiter: preserves isolated route counters and applies weighted delta for 120-unit binding', async () => {
  const calls: Array<{ key: string; delta?: number }> = [];
  const env = makeEnv({
    RATE_LIMITER: {
      limit: async (opts) => {
        calls.push(opts);
        return { success: true };
      },
    },
  });

  // Test 1: orders-place (route limit = 15) -> delta = Math.ceil(120 / 15) = 8
  await checkDistributedRateLimit({
    ip: '198.51.100.22',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env,
  });

  // Test 2: orders-track (route limit = 30) -> delta = Math.ceil(120 / 30) = 4
  await checkDistributedRateLimit({
    ip: '198.51.100.22',
    bucket: 'orders-track',
    max: 30,
    windowSeconds: 60,
    env,
  });

  // Test 3: support-ticket (route limit = 10) -> delta = Math.ceil(120 / 10) = 12
  await checkDistributedRateLimit({
    ip: '198.51.100.22',
    bucket: 'support-ticket',
    max: 10,
    windowSeconds: 60,
    env,
  });

  // Test 4: analytics-track (route limit = 120) -> delta = Math.ceil(120 / 120) = 1
  await checkDistributedRateLimit({
    ip: '198.51.100.22',
    bucket: 'analytics-track',
    max: 120,
    windowSeconds: 60,
    env,
  });

  assert.equal(calls.length, 4);
  assert.equal(calls[0].key, 'orders-place:198.51.100.22');
  assert.equal(calls[0].delta, 8);

  assert.equal(calls[1].key, 'orders-track:198.51.100.22');
  assert.equal(calls[1].delta, 4);

  assert.equal(calls[2].key, 'support-ticket:198.51.100.22');
  assert.equal(calls[2].delta, 12);

  assert.equal(calls[3].key, 'analytics-track:198.51.100.22');
  assert.equal(calls[3].delta, 1);

  // Counter isolation test: simulated binding where bucket 'orders-place' hits limit (120 units),
  // but 'orders-track' has an isolated key and continues to be allowed
  const state = new Map<string, number>();
  const isolationEnv = makeEnv({
    RATE_LIMITER: {
      limit: async ({ key, delta = 1 }) => {
        const cur = state.get(key) || 0;
        if (cur + delta > CF_RATE_LIMITER_BASE_THRESHOLD) {
          return { success: false };
        }
        state.set(key, cur + delta);
        return { success: true };
      },
    },
  });

  // Exhaust orders-place: 15 calls * 8 delta = 120 units
  for (let i = 0; i < 15; i += 1) {
    const d = await checkDistributedRateLimit({
      ip: '203.0.113.99',
      bucket: 'orders-place',
      max: 15,
      windowSeconds: 60,
      env: isolationEnv,
    });
    assert.equal(d.allowed, true);
  }
  // 16th call to orders-place must exceed
  const placeBlocked = await checkDistributedRateLimit({
    ip: '203.0.113.99',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env: isolationEnv,
  });
  assert.equal(placeBlocked.allowed, false);

  // Different bucket 'orders-track' for the SAME IP must NOT be blocked (isolated counters)
  const trackAllowed = await checkDistributedRateLimit({
    ip: '203.0.113.99',
    bucket: 'orders-track',
    max: 30,
    windowSeconds: 60,
    env: isolationEnv,
  });
  assert.equal(trackAllowed.allowed, true);
});

test('rate limiter: production missing binding fails closed with HTTP 503 and Retry-After', async () => {
  const prodEnvNoBinding = makeEnv({
    ENVIRONMENT: 'production',
    RATE_LIMITER: undefined,
  });

  const decision = await checkDistributedRateLimit({
    ip: '203.0.113.20',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env: prodEnvNoBinding,
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.unavailable, true);
  assert.equal(decision.retryAfterSeconds, 60);

  const res = rateLimitExceededResponse(decision, 'Too many requests');
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Retry-After'), '60');
  const body = (await res.json()) as { error: string; retryAfterSeconds: number };
  assert.ok(body.error.includes('temporarily unavailable'));
});

test('rate limiter: production binding exception fails closed with HTTP 503 and Retry-After', async () => {
  const prodEnvThrowingBinding = makeEnv({
    ENVIRONMENT: 'production',
    RATE_LIMITER: {
      limit: async () => {
        throw new Error('Cloudflare internal edge rate limiter timeout');
      },
    },
  });

  const decision = await checkDistributedRateLimit({
    ip: '203.0.113.21',
    bucket: 'orders-place',
    max: 15,
    windowSeconds: 60,
    env: prodEnvThrowingBinding,
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.source, 'unavailable');
  assert.equal(decision.unavailable, true);
  assert.equal(decision.retryAfterSeconds, 60);

  const res = rateLimitExceededResponse(decision, 'Too many requests');
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Retry-After'), '60');
  const body = (await res.json()) as { error: string; retryAfterSeconds: number };
  assert.ok(body.error.includes('temporarily unavailable'));
});

test('rate limiter: development and test mode uses bounded memory fallback and returns 429 when exceeded', async () => {
  resetInMemoryRateLimitsForTest();
  const devEnv = makeEnv({
    ENVIRONMENT: 'development',
    RATE_LIMITER: undefined,
  });

  for (let i = 0; i < 3; i += 1) {
    const decision = await checkDistributedRateLimit({
      ip: '203.0.113.30',
      bucket: 'test_dev_bucket',
      max: 3,
      windowSeconds: 60,
      env: devEnv,
    });
    assert.equal(decision.allowed, true);
    assert.equal(decision.source, 'memory');
  }

  const blocked = await checkDistributedRateLimit({
    ip: '203.0.113.30',
    bucket: 'test_dev_bucket',
    max: 3,
    windowSeconds: 60,
    env: devEnv,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.source, 'memory');
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  const res = rateLimitExceededResponse(blocked, 'Too many test requests');
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('X-RateLimit-Limit'), '3');
  assert.equal(res.headers.get('X-RateLimit-Remaining'), '0');
  assert.ok(Number(res.headers.get('Retry-After')) >= 1);
});

test('SSLCommerz hardening: session creation requires transaction persistence and fails closed on error', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const env = makeEnv();
    const ord = sampleOrder({
      id: 'ord-ssl-init-1',
      orderNumber: 'FC-2026-88001',
      totalBDT: 4920,
    });

    let failTxPersist = false;
    let failOrderLink = false;
    let persistedTx: Record<string, unknown> | null = null;
    let updatedOrder: Record<string, unknown> | null = null;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);

      if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/gwprocess/v4/api.php') {
        return Response.json({
          status: 'SUCCESS',
          GatewayPageURL: 'https://sandbox.sslcommerz.com/EasyCheckOut/sessionABC',
          sessionkey: 'sess_init_test',
        });
      }

      if (u.pathname === '/rest/v1/payment_transactions') {
        if (failTxPersist) {
          return new Response('Database write error: disk full', { status: 500 });
        }
        persistedTx = JSON.parse(String(init?.body || '{}'));
        return Response.json(persistedTx, { status: 201 });
      }

      if (u.pathname === '/rest/v1/orders') {
        if (failOrderLink) {
          return new Response('Database write error: lock timeout', { status: 500 });
        }
        updatedOrder = JSON.parse(String(init?.body || '{}'));
        return Response.json([updatedOrder], { status: 200 });
      }

      return Response.json({ error: 'Not found' }, { status: 404 });
    }) as typeof fetch;

    // Test 1: Transaction persistence failure -> fail closed, no gateway URL returned
    failTxPersist = true;
    const resFailTx = await initiateSslCommerzSession({
      order: ord,
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(resFailTx.ok, false);
    if (!resFailTx.ok) {
      assert.equal(resFailTx.status, 500);
      assert.ok(resFailTx.error.includes('Failed to persist payment transaction'));
    }

    // Test 2: Order link failure -> fail closed, no gateway URL returned
    failTxPersist = false;
    failOrderLink = true;
    const resFailLink = await initiateSslCommerzSession({
      order: ord,
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(resFailLink.ok, false);
    if (!resFailLink.ok) {
      assert.equal(resFailLink.status, 500);
      assert.ok(resFailLink.error.includes('Failed to link payment transaction'));
    }

    // Test 3: Successful session creation -> returns gateway URL and verified database writes
    failOrderLink = false;
    const resSuccess = await initiateSslCommerzSession({
      order: ord,
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(resSuccess.ok, true);
    if (resSuccess.ok) {
      assert.ok(resSuccess.gatewayUrl.includes('sandbox.sslcommerz.com/EasyCheckOut'));
      assert.ok(resSuccess.tranId.startsWith('FC-2026-88001-'));
      const tx = persistedTx as Record<string, unknown> | null;
      const ordRow = updatedOrder as Record<string, unknown> | null;
      assert.equal(tx?.status, 'initiated');
      assert.equal(tx?.amount_bdt, 4920);
      assert.equal(tx?.currency, 'BDT');
      assert.equal(tx?.order_id, 'ord-ssl-init-1');
      assert.equal(tx?.order_number, 'FC-2026-88001');
      assert.equal(ordRow?.payment_gateway, 'sslcommerz');
      assert.equal(ordRow?.payment_tx_id, resSuccess.tranId);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SSLCommerz hardening: callback rejects missing or forged transactions and linkage mismatches without order mutation', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const env = makeEnv();
    const orderRow: Record<string, unknown> = {
      id: 'ord-ssl-link-1',
      order_number: 'FC-2026-77102',
      invoice_number: 'INV-FC-2026-77102',
      customer_uid: null,
      customer_name: 'Sadia Islam',
      customer_phone: '01711002233',
      address: 'Dhanmondi',
      city: 'Dhaka',
      shipping_zone: 'dhaka',
      items: [{ productId: 'p1', titleEn: 'Test Dress', unitPriceBDT: 3500, quantity: 1 }],
      subtotal_bdt: 3500,
      discount_bdt: 0,
      delivery_fee_bdt: 70,
      total_bdt: 3570,
      payment_method: 'card',
      payment_verification_status: 'awaiting_gateway',
      status: 'pending',
    };

    let txRow: Record<string, unknown> | null = null;
    let orderPatchCallCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);

      if (u.pathname === '/rest/v1/payment_transactions') {
        if ((init?.method || 'GET').toUpperCase() === 'GET') {
          if (txRow && u.search.includes(encodeURIComponent(String(txRow.tran_id)))) {
            return Response.json([txRow]);
          }
          return Response.json([]);
        }
      }

      if (u.pathname === '/rest/v1/orders') {
        if (u.search.includes('id=eq.ord-different-id')) {
          return Response.json([]);
        }
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          orderPatchCallCount += 1;
          const patch = JSON.parse(String(init?.body || '{}'));
          Object.assign(orderRow, patch);
          return Response.json([orderRow]);
        }
        return Response.json([orderRow]);
      }

      return Response.json({ error: 'Not found' }, { status: 404 });
    }) as typeof fetch;

    // Test 1: Missing local transaction on IPN -> 404, order unchanged
    const ipnMissingRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/ipn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'NON-EXISTENT-TRAN-ID',
          val_id: 'VAL_MISSING',
        }).toString(),
      }),
      env
    );
    assert.equal(ipnMissingRes.status, 404);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(orderPatchCallCount, 0);

    // Test 2: Missing local transaction on success redirect -> redirect to failed, order unchanged
    const successMissingRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'NON-EXISTENT-TRAN-ID',
          val_id: 'VAL_MISSING',
        }).toString(),
      }),
      env
    );
    assert.equal(successMissingRes.status, 302);
    assert.ok((successMissingRes.headers.get('Location') || '').includes('payment=failed'));
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(orderPatchCallCount, 0);

    // Test 3: Forged fail/cancel callback without matching transaction -> no order mutation
    const forgedCancelRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FORGED-CANCEL-TX',
          value_a: 'FC-2026-77102',
        }).toString(),
      }),
      env
    );
    assert.equal(forgedCancelRes.status, 302);
    assert.ok((forgedCancelRes.headers.get('Location') || '').includes('payment=failed'));
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(orderRow.status, 'pending');
    assert.equal(orderPatchCallCount, 0);

    // Test 4: Wrong order_id linkage in transaction row -> rejected
    txRow = {
      id: 'ptx-wrong-link',
      tran_id: 'FC-2026-77102-TX1',
      order_id: 'ord-different-id', // mismatch against ord-ssl-link-1
      order_number: 'FC-2026-77102',
      gateway: 'sslcommerz',
      amount_bdt: 3570,
      currency: 'BDT',
      status: 'initiated',
    };
    const wrongLinkRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/ipn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77102-TX1',
          val_id: 'VAL_TEST',
        }).toString(),
      }),
      env
    );
    assert.equal(wrongLinkRes.status, 404);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(orderPatchCallCount, 0);

    // Test 5: Wrong order_number linkage in transaction row -> rejected
    txRow.order_id = 'ord-ssl-link-1';
    txRow.order_number = 'FC-2026-DIFFERENT'; // mismatch against orderRow.order_number
    const wrongNumRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/ipn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77102-TX1',
          val_id: 'VAL_TEST',
        }).toString(),
      }),
      env
    );
    assert.equal(wrongNumRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(orderPatchCallCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SSLCommerz hardening: rejects validation response mismatches and update failures fail closed', async () => {
  const originalFetch = globalThis.fetch;
  resetMetaCapiPurchaseDedupeForTest();

  try {
    const env = makeEnv();
    const orderRow: Record<string, unknown> = {
      id: 'ord-ssl-val-1',
      order_number: 'FC-2026-77103',
      invoice_number: 'INV-FC-2026-77103',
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

    const txRow: Record<string, unknown> = {
      id: 'ptx-ssl-103',
      tran_id: 'FC-2026-77103-TX',
      order_id: 'ord-ssl-val-1',
      order_number: 'FC-2026-77103',
      gateway: 'sslcommerz',
      amount_bdt: 4920,
      currency: 'BDT',
      status: 'initiated',
    };

    let capiDispatchCount = 0;
    let emailDispatchCount = 0;
    let validationOverride: Record<string, unknown> = {};
    let failTxUpdate = false;
    let failOrderUpdate = false;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);

      if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/validator/api/validationserverAPI.php') {
        return Response.json({
          status: 'VALIDATED',
          tran_id: 'FC-2026-77103-TX',
          val_id: 'VAL123456',
          bank_tran_id: 'BANK999',
          currency_type: 'BDT',
          amount: '4920.00',
          ...validationOverride,
        });
      }

      if (u.hostname === 'graph.facebook.com') {
        capiDispatchCount += 1;
        return Response.json({ events_received: 1 });
      }

      if (u.hostname === 'api.resend.com') {
        emailDispatchCount += 1;
        return Response.json({ id: 'email_msg_123' });
      }

      if (u.pathname === '/rest/v1/payment_transactions') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          if (failTxUpdate) {
            return new Response('Database error on transaction update', { status: 500 });
          }
          const patch = JSON.parse(String(init?.body || '{}'));
          Object.assign(txRow, patch);
          return Response.json([txRow]);
        }
        return Response.json([txRow]);
      }

      if (u.pathname === '/rest/v1/orders') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          if (failOrderUpdate) {
            return new Response('Database error on order update', { status: 500 });
          }
          const patch = JSON.parse(String(init?.body || '{}'));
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

    const postCallback = (action: 'success' | 'ipn' = 'ipn') =>
      handleWorkerRequest(
        new Request(`https://fuglucollection.com/api/payments/sslcommerz/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            tran_id: 'FC-2026-77103-TX',
            val_id: 'VAL123456',
            value_a: 'FC-2026-77103',
          }).toString(),
        }),
        env
      );

    // Test 1: Wrong tran_id in validation response -> rejected
    validationOverride = { tran_id: 'WRONG-VALIDATION-TRAN-ID' };
    const wrongTranIdRes = await postCallback('ipn');
    assert.equal(wrongTranIdRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);

    // Test 2: Amount mismatch against transaction row -> rejected
    txRow.amount_bdt = 3000; // mismatch against 4920
    validationOverride = { tran_id: 'FC-2026-77103-TX', amount: '4920.00' };
    const txAmountMismatchRes = await postCallback('ipn');
    assert.equal(txAmountMismatchRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);
    txRow.amount_bdt = 4920; // restore

    // Test 3: Amount mismatch against order total -> rejected
    validationOverride = { tran_id: 'FC-2026-77103-TX', amount: '10.00' };
    const orderAmountMismatchRes = await postCallback('ipn');
    assert.equal(orderAmountMismatchRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);

    // Test 4: Currency mismatch -> rejected
    validationOverride = { tran_id: 'FC-2026-77103-TX', amount: '4920.00', currency_type: 'USD' };
    const curMismatchRes = await postCallback('ipn');
    assert.equal(curMismatchRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);

    // Test 5: Invalid gateway status -> rejected
    validationOverride = { tran_id: 'FC-2026-77103-TX', amount: '4920.00', currency_type: 'BDT', status: 'FAILED' };
    const statusInvalidRes = await postCallback('ipn');
    assert.equal(statusInvalidRes.status, 400);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);

    // Test 6: Transaction update failure -> order is NOT marked verified, no CAPI or email
    validationOverride = { tran_id: 'FC-2026-77103-TX', amount: '4920.00', currency_type: 'BDT', status: 'VALIDATED' };
    failTxUpdate = true;
    const txUpdateFailRes = await postCallback('ipn');
    assert.equal(txUpdateFailRes.status, 500);
    assert.equal(orderRow.payment_verification_status, 'awaiting_gateway');
    assert.equal(capiDispatchCount, 0);
    assert.equal(emailDispatchCount, 0);
    failTxUpdate = false;

    // Test 7: Order update failure -> fails closed, no CAPI or email dispatch
    failOrderUpdate = true;
    const orderUpdateFailRes = await postCallback('ipn');
    assert.equal(orderUpdateFailRes.status, 500);
    assert.equal(capiDispatchCount, 0);
    assert.equal(emailDispatchCount, 0);
    failOrderUpdate = false;
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SSLCommerz hardening: valid response verifies order, deduplicates duplicates, and preserves verified state against delayed fail/cancel', async () => {
  const originalFetch = globalThis.fetch;
  resetMetaCapiPurchaseDedupeForTest();

  try {
    const env = makeEnv();
    const orderRow: Record<string, unknown> = {
      id: 'ord-ssl-verified-1',
      order_number: 'FC-2026-77104',
      invoice_number: 'INV-FC-2026-77104',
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

    const txRow: Record<string, unknown> = {
      id: 'ptx-ssl-104',
      tran_id: 'FC-2026-77104-TX',
      order_id: 'ord-ssl-verified-1',
      order_number: 'FC-2026-77104',
      gateway: 'sslcommerz',
      amount_bdt: 4920,
      currency: 'BDT',
      status: 'initiated',
    };

    let capiDispatchCount = 0;
    let emailDispatchCount = 0;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);

      if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/validator/api/validationserverAPI.php') {
        return Response.json({
          status: 'VALIDATED',
          tran_id: 'FC-2026-77104-TX',
          val_id: 'VAL123456',
          bank_tran_id: 'BANK999',
          currency_type: 'BDT',
          amount: '4920.00',
        });
      }

      if (u.hostname === 'graph.facebook.com') {
        capiDispatchCount += 1;
        return Response.json({ events_received: 1 });
      }

      if (u.hostname === 'api.resend.com') {
        emailDispatchCount += 1;
        return Response.json({ id: 'email_msg_123' });
      }

      if (u.pathname === '/rest/v1/payment_transactions') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          const patch = JSON.parse(String(init?.body || '{}'));
          Object.assign(txRow, patch);
          return Response.json([txRow]);
        }
        return Response.json([txRow]);
      }

      if (u.pathname === '/rest/v1/orders') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          const patch = JSON.parse(String(init?.body || '{}'));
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

    // Test 1: Valid matching transaction and valid SSLCommerz response -> verified
    const successRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77104-TX',
          val_id: 'VAL123456',
          value_a: 'FC-2026-77104',
        }).toString(),
      }),
      env
    );
    assert.equal(successRes.status, 302);
    assert.ok((successRes.headers.get('Location') || '').includes('/track?order=FC-2026-77104&payment=success'));
    assert.equal(orderRow.payment_verification_status, 'verified');
    assert.equal(orderRow.status, 'confirmed');
    assert.equal(txRow.status, 'validated');
    assert.equal(capiDispatchCount, 1);
    assert.equal(emailDispatchCount, 1);

    // Test 2: Duplicate valid callback -> safely deduplicated without duplicate Purchase/email
    const duplicateRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/ipn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77104-TX',
          val_id: 'VAL123456',
          value_a: 'FC-2026-77104',
        }).toString(),
      }),
      env
    );
    assert.equal(duplicateRes.status, 200);
    const dupBody = (await duplicateRes.json()) as { ok: boolean; deduplicated?: boolean };
    assert.equal(dupBody.ok, true);
    assert.equal(dupBody.deduplicated, true);
    assert.equal(capiDispatchCount, 1); // No duplicate CAPI call
    assert.equal(emailDispatchCount, 1); // No duplicate email call

    // Test 3: Delayed fail/cancel callback after successful verification -> verified state preserved
    const delayedCancelRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77104-TX',
          value_a: 'FC-2026-77104',
        }).toString(),
      }),
      env
    );
    assert.equal(delayedCancelRes.status, 302);
    assert.ok((delayedCancelRes.headers.get('Location') || '').includes('payment=success'));
    assert.equal(orderRow.payment_verification_status, 'verified');
    assert.equal(orderRow.status, 'confirmed');
    assert.equal(txRow.status, 'validated');

    // Test 4: Valid cancel callback for an UNVERIFIED transaction -> marks cancelled
    const unverifiedTxRow: Record<string, unknown> = {
      id: 'ptx-ssl-105',
      tran_id: 'FC-2026-77105-TX',
      order_id: 'ord-ssl-unverified-1',
      order_number: 'FC-2026-77105',
      gateway: 'sslcommerz',
      amount_bdt: 4920,
      currency: 'BDT',
      status: 'initiated',
    };
    const unverifiedOrderRow: Record<string, unknown> = {
      ...orderRow,
      id: 'ord-ssl-unverified-1',
      order_number: 'FC-2026-77105',
      payment_verification_status: 'awaiting_gateway',
      status: 'pending',
    };

    // Swap DB fetch to point to unverified order and transaction
    const oldFetch = globalThis.fetch;
    let atomicRestoreCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);
      if (u.pathname === '/rest/v1/payment_transactions') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          const patch = JSON.parse(String(init?.body || '{}'));
          Object.assign(unverifiedTxRow, patch);
          return Response.json([unverifiedTxRow]);
        }
        return Response.json([unverifiedTxRow]);
      }
      if (u.pathname === '/rest/v1/rpc/update_order_status_atomic') {
        atomicRestoreCalls += 1;
        const rpcArgs = JSON.parse(String(init?.body || '{}')) as {
          p_status?: string;
          p_payment_verification_status?: string;
        };
        const alreadyRestored = Boolean(unverifiedOrderRow.stock_restored_at);
        if (rpcArgs.p_status) unverifiedOrderRow.status = rpcArgs.p_status;
        if (rpcArgs.p_payment_verification_status) {
          unverifiedOrderRow.payment_verification_status = rpcArgs.p_payment_verification_status;
        }
        if (!alreadyRestored) {
          unverifiedOrderRow.stock_restored_at = '2026-12-14T00:00:00.000Z';
        }
        return Response.json({
          ok: true,
          stockRestored: !alreadyRestored,
          status: unverifiedOrderRow.status,
        });
      }
      if (u.pathname === '/rest/v1/orders') {
        if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
          const patch = JSON.parse(String(init?.body || '{}'));
          Object.assign(unverifiedOrderRow, patch);
          return Response.json([unverifiedOrderRow]);
        }
        return Response.json([unverifiedOrderRow]);
      }
      return oldFetch(input, init);
    }) as typeof fetch;

    const validCancelRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/payments/sslcommerz/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          tran_id: 'FC-2026-77105-TX',
          value_a: 'FC-2026-77105',
        }).toString(),
      }),
      env
    );
    assert.equal(validCancelRes.status, 302);
    assert.ok((validCancelRes.headers.get('Location') || '').includes('payment=cancelled'));
    assert.equal(unverifiedTxRow.status, 'cancelled');
    assert.equal(unverifiedOrderRow.status, 'cancelled');
    assert.equal(unverifiedOrderRow.payment_verification_status, 'failed');
    assert.equal(atomicRestoreCalls, 1);
    assert.ok(unverifiedOrderRow.stock_restored_at);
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

test('PDF commercial invoice generator produces valid Unicode BN+EN PDF bytes with Hind Siliguri fonts and enforces phone auth on /api/orders/invoice', async () => {
  const mixedRuns = tokenizeMixedPdfRuns('ফুগলু কালেকশন | FC-2026-99001');
  assert.equal(mixedRuns.some((r) => r.script === 'bn' && r.text.includes('ফুগলু')), true);
  assert.equal(mixedRuns.some((r) => r.script === 'latin' && r.text.includes('FC-2026-99001')), true);

  const ord = sampleOrder({
    customerName: 'সামিরা রহমান',
    address: 'বাসা ১৪, রোড ৯, বনানী',
    city: 'ঢাকা',
  });

  const enBytes = await buildOrderInvoicePdfBytes(ord, { brandName: 'FUGLU COLLECTION' }, { lang: 'en' });
  const enText = new TextDecoder().decode(enBytes);
  assert.ok(enText.startsWith('%PDF-1.'));
  assert.ok(enText.trimEnd().endsWith('%%EOF'));
  assert.ok(enText.includes('/Type0'));
  assert.ok(enText.includes('/ToUnicode'));
  assert.ok(enBytes.byteLength > 10000);

  const bnBytes = await buildOrderInvoicePdfBytes(ord, { brandName: 'FUGLU COLLECTION' }, { lang: 'bn' });
  const bnText = new TextDecoder().decode(bnBytes);
  assert.ok(bnText.startsWith('%PDF-1.'));
  assert.ok(bnText.trimEnd().endsWith('%%EOF'));
  assert.ok(bnText.includes('/CIDFontType2'));
  assert.ok(bnBytes.byteLength > 10000);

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
        lang: 'bn',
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
        lang: 'bn',
        mockOrder: ord,
      }),
    }),
    devEnv
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('Content-Type'), 'application/pdf');
  const pdfBuf = await okRes.arrayBuffer();
  assert.ok(new TextDecoder().decode(pdfBuf).startsWith('%PDF-1.'));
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

test('Atomic Product & Inventory Synchronization (save_product_atomic): successful create/update, variant removal, duplicate variants, and simulated failure rollback', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const env = makeEnv();
    const productRows = new Map<string, Record<string, unknown>>();
    const stockRows = new Map<string, Record<string, unknown>>();
    let simulateDbFailure = false;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const u = new URL(urlStr);

      if (u.pathname === '/auth/v1/user') {
        const auth = new Headers(init?.headers).get('Authorization') || '';
        if (auth === 'Bearer token-admin') {
          return Response.json({ id: 'uid-admin', email: 'admin@fuglu.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
        }
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }

      if (u.pathname === '/rest/v1/admins') {
        return Response.json([{ uid: 'uid-admin', role: 'super_admin' }]);
      }

      if (u.pathname === '/rest/v1/categories') {
        return Response.json([{ id: 'cat-apparel', parent_id: null }]);
      }

      if (u.pathname === '/rest/v1/rpc/save_product_atomic') {
        if (simulateDbFailure) {
          return new Response('Database deadlock / check constraint violation', { status: 500 });
        }
        const body = JSON.parse(String(init?.body || '{}')) as { p_product: Record<string, unknown>; p_variants: Array<Record<string, unknown>> };
        const prod = body.p_product;
        const variants = body.p_variants || [];

        const prodId = String(prod.id || '');
        if (!prodId) {
          return Response.json({ message: 'Product ID is required.' }, { status: 400 });
        }

        // Check for duplicate variant IDs in payload
        const varIds = variants.map((v) => String(v.id || ''));
        const uniqueIds = new Set(varIds);
        if (uniqueIds.size !== varIds.length) {
          return Response.json({ message: 'Duplicate variant ID detected.' }, { status: 400 });
        }

        productRows.set(prodId, prod);

        // Reconcile stock rows without deleting before upserting replacements
        const incomingVariantIds = new Set(variants.map((v) => String(v.id)));
        for (const [stockKey, stockRow] of stockRows.entries()) {
          if (stockRow.product_id === prodId && !incomingVariantIds.has(String(stockRow.variant_id))) {
            stockRows.delete(stockKey);
          }
        }

        for (const v of variants) {
          const varId = String(v.id);
          const stockKey = `${prodId}_${varId}`;
          stockRows.set(stockKey, {
            id: stockKey,
            product_id: prodId,
            variant_id: varId,
            stock: Math.max(0, Number(v.stock || 0)),
            updated_at: new Date().toISOString(),
          });
        }

        return Response.json({ ok: true, productId: prodId, variantCount: variants.length });
      }

      return Response.json({ error: `Unexpected URL: ${urlStr}` }, { status: 404 });
    }) as typeof fetch;

    const createProductReq = async (payload: Record<string, unknown>, authHeader = 'Bearer token-admin') => {
      return handleWorkerRequest(
        new Request('https://fuglucollection.com/api/admin/products', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
          },
          body: JSON.stringify(payload),
        }),
        env
      );
    };

    // 1. Successful Create with multiple variants
    const createRes = await createProductReq({
      id: 'prod-test-1',
      titleEn: 'Velvet Stitched Gown',
      categoryId: 'cat-apparel',
      priceBDT: 5500,
      variants: [
        { id: 'v-s', labelEn: 'Small', sku: 'GOWN-S', stock: 15 },
        { id: 'v-m', labelEn: 'Medium', sku: 'GOWN-M', stock: 25 },
      ],
    });
    assert.equal(createRes.status, 200);
    const createData = (await createRes.json()) as { ok: boolean };
    assert.equal(createData.ok, true);
    assert.equal(stockRows.size, 2);
    assert.equal(stockRows.get('prod-test-1_v-s')?.stock, 15);
    assert.equal(stockRows.get('prod-test-1_v-m')?.stock, 25);

    // 2. Successful Update with Variant Removal (removing 'v-m', adding 'v-l')
    const updateRes = await createProductReq({
      id: 'prod-test-1',
      titleEn: 'Velvet Stitched Gown (Updated)',
      categoryId: 'cat-apparel',
      priceBDT: 5500,
      variants: [
        { id: 'v-s', labelEn: 'Small', sku: 'GOWN-S', stock: 12 },
        { id: 'v-l', labelEn: 'Large', sku: 'GOWN-L', stock: 8 },
      ],
    });
    assert.equal(updateRes.status, 200);
    assert.equal(stockRows.size, 2); // 'v-m' should be safely removed, 'v-s' and 'v-l' kept
    assert.equal(stockRows.get('prod-test-1_v-s')?.stock, 12);
    assert.equal(stockRows.get('prod-test-1_v-l')?.stock, 8);
    assert.equal(stockRows.has('prod-test-1_v-m'), false);

    // 3. Duplicate Variants -> rejected with 400 error
    const duplicateVarRes = await createProductReq({
      id: 'prod-test-1',
      titleEn: 'Velvet Stitched Gown',
      categoryId: 'cat-apparel',
      priceBDT: 5500,
      variants: [
        { id: 'v-dup', labelEn: 'Standard 1', sku: 'DUP-1', stock: 10 },
        { id: 'v-dup', labelEn: 'Standard 2', sku: 'DUP-2', stock: 5 },
      ],
    });
    assert.equal(duplicateVarRes.status, 400);

    // 4. Simulated Database Failure / Rollback -> error returned, product/stock state uncorrupted
    simulateDbFailure = true;
    const failRes = await createProductReq({
      id: 'prod-fail-1',
      titleEn: 'Failed Product',
      categoryId: 'cat-apparel',
      priceBDT: 2000,
      variants: [{ id: 'v-fail', labelEn: 'One', sku: 'FAIL-1', stock: 5 }],
    });
    assert.equal(failRes.status, 400);
    assert.equal(productRows.has('prod-fail-1'), false);
    assert.equal(stockRows.has('prod-fail-1_v-fail'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Cloudflare Workers Static Assets: wrangler.toml config, no _redirects loop, ESM vite config, SPA fallback, and /api/* 404 isolation', async () => {
  const wranglerToml = fs.readFileSync(path.resolve(process.cwd(), 'wrangler.toml'), 'utf-8');
  assert.match(wranglerToml, /^name\s*=\s*"fuglu"/m);
  assert.match(wranglerToml, /\[assets\]/);
  assert.match(wranglerToml, /directory\s*=\s*"\.\/dist"/);
  assert.match(wranglerToml, /binding\s*=\s*"ASSETS"/);
  assert.match(wranglerToml, /not_found_handling\s*=\s*"single-page-application"/);
  assert.match(wranglerToml, /run_worker_first\s*=\s*\[.*\/api\/\*/);

  // Ensure public/_redirects is removed so Cloudflare Static Assets never hits [code: 100324] infinite loop
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/_redirects')), false);

  // Ensure vite.config.ts uses import.meta.dirname rather than CommonJS __dirname
  const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
  assert.ok(viteConfig.includes('import.meta.dirname'));
  assert.equal(viteConfig.includes('__dirname'), false);

  const env = makeEnv({
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    ASSETS: {
      fetch: async (req: Request) => {
        const u = new URL(req.url);
        if (u.pathname === '/' || u.pathname === '/index.html') {
          return new Response('<!doctype html><html><head><title>FUGLU</title></head><body>SPA Root</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        if (u.pathname === '/assets/app.js') {
          return new Response('console.log("ok");', {
            status: 200,
            headers: { 'Content-Type': 'application/javascript' },
          });
        }
        return new Response('Not Found', { status: 404 });
      },
    },
  });

  // 1. Direct static asset served
  const jsRes = await handleWorkerRequest(
    new Request('https://fuglucollection.com/assets/app.js', { method: 'GET' }),
    env
  );
  assert.equal(jsRes.status, 200);
  assert.ok((await jsRes.text()).includes('console.log'));

  // 2. Active SPA client product route returns 200 + injected SEO HTML
  const spaRes = await handleWorkerRequest(
    new Request('https://fuglucollection.com/product/emerald-zardozi-velvet-three-piece', { method: 'GET' }),
    env
  );
  assert.equal(spaRes.status, 200);
  assert.ok((await spaRes.text()).includes('SPA Root'));

  // 2b. Missing product slug returns genuine HTTP 404
  const missingProdRes = await handleWorkerRequest(
    new Request('https://fuglucollection.com/product/non-existent-three-piece', { method: 'GET' }),
    env
  );
  assert.equal(missingProdRes.status, 404);

  // 3. Unknown /api/* route MUST return 404 JSON, never index.html
  const api404 = await handleWorkerRequest(
    new Request('https://fuglucollection.com/api/non-existent-endpoint', { method: 'GET' }),
    env
  );
  assert.equal(api404.status, 404);
  const apiBody = (await api404.json()) as { error?: string };
  assert.equal(apiBody.error, 'Worker route not found.');

  // 4. Missing static JS/CSS file MUST return 404, never index.html
  const missingJs = await handleWorkerRequest(
    new Request('https://fuglucollection.com/assets/missing-chunk.js', { method: 'GET' }),
    env
  );
  assert.equal(missingJs.status, 404);
});

test('Manager role support: migration 010 & /api/admin/* access without hardcoded passwords', async () => {
  const mig10Path = path.resolve(process.cwd(), 'supabase/migrations/010_manager_role_support.sql');
  const sql = fs.readFileSync(mig10Path, 'utf-8');
  assert.ok(sql.includes("check (role in ('super_admin', 'admin', 'manager'))"));
  assert.ok(sql.includes("p_role not in ('manager', 'admin', 'super_admin')"));
  assert.ok(sql.includes('fuglucollection@gmail.com'));
  assert.equal(sql.includes('12345678'), false);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('Authorization') || '';
      if (auth === 'Bearer manager-jwt') {
        return Response.json({
          id: 'uid-manager',
          email: 'fuglucollection@gmail.com',
          email_confirmed_at: '2026-12-11T00:00:00Z',
        });
      }
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    if (u.pathname === '/rest/v1/admins') {
      return Response.json(
        u.search.includes('uid-manager')
          ? [{ uid: 'uid-manager', role: 'manager' }]
          : []
      );
    }
    if (u.pathname === '/rest/v1/email_logs') {
      return Response.json([{ id: 'eml-mgr', template: 'order_placed', status: 'sent' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv();
    const res = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/email-logs', {
        headers: { Authorization: 'Bearer manager-jwt' },
      }),
      env
    );
    assert.equal(res.status, 200);
    const data = (await res.json()) as { ok: boolean; logs: unknown[] };
    assert.equal(data.ok, true);
    assert.equal(data.logs.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Phase 1: order lifecycle transition guards, atomic stock restoration, slug 409 collisions, video magic-bytes, and HTTP 404 SSR status', async () => {
  // 1. Video magic-byte validator
  const mp4Bytes = new Uint8Array(24);
  mp4Bytes.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
  assert.deepEqual(detectVideoSignature(mp4Bytes), { mimeType: 'video/mp4', ext: 'mp4' });

  const webmBytes = new Uint8Array(32);
  webmBytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  webmBytes.set([0x77, 0x65, 0x62, 0x6d], 16); // 'webm'
  assert.deepEqual(detectVideoSignature(webmBytes), { mimeType: 'video/webm', ext: 'webm' });

  assert.equal(detectVideoSignature(new TextEncoder().encode('<svg onload="alert(1)"></svg>')), null);
  assert.equal(detectVideoSignature(new TextEncoder().encode('<!doctype html><html></html>')), null);

  // 2. Migration 011 structural check
  const mig011 = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/011_order_lifecycle_and_stock_restoration.sql'),
    'utf8'
  );
  assert.ok(mig011.includes('stock_restored_at'));
  assert.ok(mig011.includes('uq_products_slug_lower'));
  assert.ok(mig011.includes('update_order_status_atomic'));
  assert.ok(mig011.includes('INVALID_STATUS_TRANSITION'));

  // 3. Worker Order Status Transition Guard (409 on illegal jump, 200 + idempotent restore on cancel) + Slug 409 Collision
  const originalFetch = globalThis.fetch;
  const orderRecord: Record<string, unknown> = {
    id: 'ord-guard-1',
    order_number: 'FC-2026-88111',
    status: 'pending',
    payment_verification_status: 'pending_cod',
    stock_restored_at: null,
  };
  let rpcCount = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/auth/v1/user') {
      return Response.json({ id: 'uid-admin', email: 'admin@fuglu.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins') {
      return Response.json([{ uid: 'uid-admin', role: 'super_admin' }]);
    }
    if (u.pathname === '/rest/v1/orders') {
      return Response.json([orderRecord]);
    }
    if (u.pathname === '/rest/v1/rpc/update_order_status_atomic') {
      rpcCount += 1;
      const body = JSON.parse(String(init?.body || '{}')) as { p_status?: string };
      const firstRestore = !orderRecord.stock_restored_at && body.p_status === 'cancelled';
      if (body.p_status) orderRecord.status = body.p_status;
      if (firstRestore) orderRecord.stock_restored_at = '2026-12-14T01:00:00.000Z';
      return Response.json({ ok: true, stockRestored: firstRestore, status: orderRecord.status });
    }
    if (u.pathname === '/rest/v1/categories') {
      return Response.json([{ id: 'cat-existing-1', slug: 'bridal-edit' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const env = makeEnv({
      ASSETS: {
        fetch: async (req: Request) => {
          const u = new URL(req.url);
          if (u.pathname === '/' || u.pathname === '/index.html') {
            return new Response(
              '<!doctype html><html><head><title>Default</title><meta name="description" content="d" /><meta name="robots" content="index, follow" /><meta property="og:title" content="t" /><meta property="og:description" content="d" /><meta property="og:type" content="website" /><meta name="twitter:title" content="t" /><meta name="twitter:description" content="d" /></head><body>SPA Root</body></html>',
              { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
            );
          }
          return new Response('Not Found', { status: 404 });
        },
      },
    });

    // Illegal transition: pending -> delivered blocked with 409
    const badTransition = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-jwt' },
        body: JSON.stringify({ orderNumber: 'FC-2026-88111', status: 'delivered' }),
      }),
      env
    );
    assert.equal(badTransition.status, 409);
    assert.equal(rpcCount, 0);

    // Legal transition: pending -> cancelled returns 200 and restores stock once
    const cancel1 = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-jwt' },
        body: JSON.stringify({ orderNumber: 'FC-2026-88111', status: 'cancelled' }),
      }),
      env
    );
    assert.equal(cancel1.status, 200);
    const c1Json = (await cancel1.json()) as { stockRestored?: boolean };
    assert.equal(c1Json.stockRestored, true);

    // Repeat cancelled transition is idempotent (stockRestored: false)
    const cancel2 = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-jwt' },
        body: JSON.stringify({ orderNumber: 'FC-2026-88111', status: 'cancelled' }),
      }),
      env
    );
    assert.equal(cancel2.status, 200);
    const c2Json = (await cancel2.json()) as { stockRestored?: boolean };
    assert.equal(c2Json.stockRestored, false);

    // Duplicate category slug rejected with 409 Conflict
    const dupCat = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-jwt' },
        body: JSON.stringify({
          id: 'cat-new-2',
          slug: 'bridal-edit',
          nameBn: 'ব্রাইডাল',
          nameEn: 'Bridal',
        }),
      }),
      env
    );
    assert.equal(dupCat.status, 409);

    // Worker SSR HTTP 404 for unknown HTML routes & unknown /promo/:slug
    const notFoundHtml = await handleWorkerRequest(
      new Request('https://fuglucollection.com/does-not-exist-anywhere', { method: 'GET' }),
      env
    );
    assert.equal(notFoundHtml.status, 404);
    assert.ok((await notFoundHtml.text()).includes('noindex, nofollow'));

    const missingPromoHtml = await handleWorkerRequest(
      new Request('https://fuglucollection.com/promo/non-existent-campaign', { method: 'GET' }),
      env
    );
    assert.equal(missingPromoHtml.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


