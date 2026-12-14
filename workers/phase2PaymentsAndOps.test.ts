import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildMessengerUrl,
  buildWhatsAppUrl,
  isValidBangladeshPhoneInput,
  type Order,
} from '../src/lib/commerce';
import { dispatchTransactionalEmail, renderOrderEmailTemplate } from './emailService';
import { handleWorkerRequest, validatePaymentSubmission } from './index';
import { handleBkashCallback, initiateBkashSession, refundBkashPayment } from './payments/bkash';
import {
  decryptNagadSensitiveData,
  encryptNagadPayload,
  handleNagadCallback,
  initiateNagadSession,
  signNagadPayload,
} from './payments/nagad';
import { handleRocketCallback, initiateRocketSession } from './payments/rocket';
import {
  dispatchTransactionalSms,
  normalizeBangladeshPhone,
  renderOrderSmsText,
} from './smsService';
import {
  initiateSslCommerzRefund,
  initiateSslCommerzSession,
  querySslCommerzRefundStatus,
  reconcileSslCommerzTransaction,
} from './sslcommerz';
import type { WorkerEnv } from './supabaseAuth';

function makeSampleOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-p2-1',
    orderNumber: 'FC-2026-90123',
    customerUid: 'cust-uid-1',
    customerName: 'Samira Tasnim',
    customerPhone: '01711223344',
    customerEmail: 'samira@example.com',
    address: 'House 14, Road 9, Banani',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    items: [
      {
        productId: 'prod-a',
        variantId: 'v1',
        titleBn: 'এমারেল্ড থ্রি-পিস',
        titleEn: 'Emerald Three Piece',
        variantLabel: 'Unstitched',
        sku: 'FC-EM-1',
        unitPriceBDT: 4200,
        quantity: 1,
      },
    ],
    subtotalBDT: 4200,
    discountBDT: 0,
    deliveryFeeBDT: 70,
    totalBDT: 4270,
    paymentMethod: 'card',
    paymentVerificationStatus: 'awaiting_gateway',
    status: 'pending',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function makeFullEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    APP_URL: 'https://fuglucollection.com',
    ALLOWED_ORIGINS: 'https://fuglucollection.com',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    TURNSTILE_SECRET_KEY: 'valid-secret',
    SSLCZ_STORE_ID: 'fuglustore',
    SSLCZ_STORE_PASSWD: 'fuglupass',
    SSLCZ_SANDBOX: 'true',
    BKASH_APP_KEY: 'bkash-key',
    BKASH_APP_SECRET: 'bkash-secret',
    BKASH_USERNAME: 'bkash-user',
    BKASH_PASSWORD: 'bkash-password',
    BKASH_SANDBOX: 'true',
    RESEND_API_KEY: 're_test_key',
    EMAIL_FROM: 'orders@fuglucollection.com',
    SMS_PROVIDER: 'sslwireless',
    SMS_SSLW_API_TOKEN: 'sslw-token',
    SMS_SSLW_SID: 'FUGLU_SID',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
    ...overrides,
  };
}

interface Phase2SimDb {
  admins: Array<{ uid: string; email: string; role: string }>;
  products: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  stock: Map<string, number>;
  orders: Array<Record<string, unknown>>;
  customers: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
  paymentTransactions: Array<Record<string, unknown>>;
  emailLogs: Array<Record<string, unknown>>;
  smsLogs: Array<Record<string, unknown>>;
  cmsPaymentConfig: Record<string, unknown>;
  rpcCalls: Array<{ fn: string; args: Record<string, unknown> }>;
}

function createPhase2Db(): Phase2SimDb {
  return {
    admins: [
      { uid: 'admin-uid-1', email: 'admin@fuglu.com', role: 'super_admin' },
      { uid: 'manager-uid-2', email: 'fuglucollection@gmail.com', role: 'manager' },
    ],
    products: [
      {
        id: 'prod-a',
        category_id: 'cat-dresses',
        title_en: 'Emerald Three Piece',
        title_bn: 'এমারেল্ড থ্রি-পিস',
        price_bdt: 4200,
        is_active: true,
        variants: [{ id: 'v1', labelEn: 'Unstitched', labelBn: 'আনস্টিচড', priceDeltaBDT: 0, stock: 5 }],
      },
    ],
    categories: [{ id: 'cat-dresses', parent_id: null }],
    stock: new Map([['prod-a_v1', 5]]),
    orders: [
      {
        id: 'ord-p2-1',
        order_number: 'FC-2026-90123',
        invoice_number: 'INV-FC-2026-90123',
        customer_uid: 'cust-uid-1',
        customer_name: 'Samira Tasnim',
        customer_phone: '01711223344',
        customer_email: 'samira@example.com',
        address: 'House 14, Road 9, Banani',
        city: 'Dhaka',
        shipping_zone: 'dhaka',
        items: [
          {
            productId: 'prod-a',
            variantId: 'v1',
            titleBn: 'এমারেল্ড থ্রি-পিস',
            titleEn: 'Emerald Three Piece',
            variantLabel: 'Unstitched',
            sku: 'FC-EM-1',
            unitPriceBDT: 4200,
            quantity: 1,
          },
        ],
        subtotal_bdt: 4200,
        discount_bdt: 0,
        delivery_fee_bdt: 70,
        total_bdt: 4270,
        payment_method: 'card',
        payment_verification_status: 'awaiting_gateway',
        status: 'pending',
        stock_restored_at: null,
        created_at: '2026-12-10T10:00:00.000Z',
      },
    ],
    customers: [
      {
        id: 'cust-1',
        uid: 'cust-uid-1',
        name: 'Samira Tasnim',
        email: 'samira@example.com',
        phone: '01711223344',
        default_address: 'House 14, Road 9, Banani',
        default_city: 'Dhaka',
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    tickets: [
      {
        id: 'tkt-1',
        source: 'contact_form',
        customer_uid: 'cust-uid-1',
        customer_name: 'Samira Tasnim',
        customer_contact: '01711223344',
        order_number: 'FC-2026-90123',
        question: 'Can you confirm delivery timeline?',
        agent_reply_summary: null,
        status: 'open',
        created_at: '2026-12-10T11:00:00.000Z',
      },
    ],
    paymentTransactions: [],
    emailLogs: [],
    smsLogs: [],
    cmsPaymentConfig: {
      methods: {
        cod: { enabled: true, integrationMode: 'manual' },
        card: { enabled: true, apiConnectionStatus: 'configured', integrationMode: 'merchant_api' },
        bkash: { enabled: true, integrationMode: 'merchant_api' },
        nagad: { enabled: true, integrationMode: 'merchant_api' },
        rocket: { enabled: true, integrationMode: 'manual' },
      },
    },
    rpcCalls: [],
  };
}

function matchEqFilters(row: Record<string, unknown>, searchParams: URLSearchParams): boolean {
  for (const [key, rawVal] of searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset', 'or'].includes(key)) continue;
    if (rawVal.startsWith('eq.')) {
      const target = rawVal.slice(3);
      if (String(row[key] ?? '') !== target) return false;
    }
  }
  return true;
}

function installPhase2FetchMock(
  db: Phase2SimDb,
  externalHandler?: (url: URL, init?: RequestInit) => Promise<Response> | Response
) {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);

    if (u.hostname === 'challenges.cloudflare.com' && u.pathname === '/turnstile/v0/siteverify') {
      return Response.json({ success: true, hostname: 'fuglucollection.com' });
    }

    if (u.hostname === 'sim.supabase.co') {
      if (u.pathname === '/auth/v1/user') {
        const auth = new Headers(init?.headers).get('Authorization') || '';
        if (auth === 'Bearer valid-admin-jwt') {
          return Response.json({
            id: 'admin-uid-1',
            email: 'admin@fuglu.com',
            email_confirmed_at: '2026-01-01T00:00:00Z',
          });
        }
        if (auth === 'Bearer valid-customer-jwt') {
          return Response.json({
            id: 'cust-uid-99',
            email: 'buyer@example.com',
            email_confirmed_at: '2026-01-01T00:00:00Z',
          });
        }
        return Response.json({ error: 'invalid jwt' }, { status: 401 });
      }

      if (u.pathname === '/rest/v1/admins') {
        return Response.json(db.admins.filter((a) => matchEqFilters(a, u.searchParams)));
      }

      if (u.pathname === '/rest/v1/site_settings') {
        if (u.search.includes('key=eq.public')) {
          return Response.json([
            {
              key: 'public',
              value: {
                cms: {
                  dhakaDeliveryFee: 70,
                  outsideDhakaDeliveryFee: 130,
                  freeShippingThreshold: 5000,
                  paymentConfig: db.cmsPaymentConfig,
                },
              },
            },
          ]);
        }
        return Response.json([]);
      }

      if (u.pathname === '/rest/v1/products') return Response.json(db.products);
      if (u.pathname === '/rest/v1/categories') return Response.json(db.categories);

      const method = (init?.method || 'GET').toUpperCase();
      const tableMap: Record<string, Array<Record<string, unknown>>> = {
        '/rest/v1/orders': db.orders,
        '/rest/v1/customers': db.customers,
        '/rest/v1/support_tickets': db.tickets,
        '/rest/v1/payment_transactions': db.paymentTransactions,
        '/rest/v1/email_logs': db.emailLogs,
        '/rest/v1/sms_logs': db.smsLogs,
      };

      if (tableMap[u.pathname]) {
        const rows = tableMap[u.pathname];
        if (method === 'GET') {
          const matched = rows.filter((r) => matchEqFilters(r, u.searchParams));
          const limitVal = Number(u.searchParams.get('limit') || 100);
          const sliced = matched.slice(0, limitVal);
          return new Response(JSON.stringify(sliced), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'content-range': `0-${Math.max(0, sliced.length - 1)}/${matched.length}`,
            },
          });
        }
        if (method === 'POST') {
          const payload = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
          rows.push(payload);
          return Response.json([payload], { status: 201 });
        }
        if (method === 'PATCH') {
          const patch = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
          const updated: Array<Record<string, unknown>> = [];
          for (const row of rows) {
            if (matchEqFilters(row, u.searchParams)) {
              Object.assign(row, patch);
              updated.push(row);
            }
          }
          return Response.json(updated, {
            status: 200,
            headers: {
              'content-range':
                updated.length > 0 ? `0-${updated.length - 1}/${updated.length}` : '*/0',
            },
          });
        }
      }

      if (u.pathname === '/rest/v1/rpc/place_order_atomic') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        db.rpcCalls.push({ fn: 'place_order_atomic', args: body });
        const items = (body.p_items as Array<{ productId: string; variantId: string; quantity: number }>) || [];
        for (const it of items) {
          const k = `${it.productId}_${it.variantId}`;
          const curr = db.stock.get(k) ?? 0;
          if (curr < it.quantity) {
            return Response.json({ message: 'Insufficient stock' }, { status: 400 });
          }
          db.stock.set(k, curr - it.quantity);
        }
        const created = {
          id: body.p_order_id,
          orderNumber: body.p_order_number,
          order_number: body.p_order_number,
          customerName: body.p_customer_name,
          customerPhone: body.p_customer_phone,
          customerEmail: body.p_customer_email,
          address: body.p_address,
          city: body.p_city,
          shippingZone: body.p_shipping_zone,
          paymentMethod: body.p_payment_method,
          paymentVerificationStatus: body.p_payment_verification_status,
          items: body.p_items,
          subtotalBDT: 4200,
          discountBDT: 0,
          deliveryFeeBDT: 70,
          totalBDT: 4270,
          status: 'pending',
        };
        db.orders.push({
          ...created,
          subtotal_bdt: 4200,
          discount_bdt: 0,
          delivery_fee_bdt: 70,
          total_bdt: 4270,
          customer_name: body.p_customer_name,
          customer_phone: body.p_customer_phone,
          customer_email: body.p_customer_email,
          shipping_zone: body.p_shipping_zone,
          payment_method: body.p_payment_method,
          payment_verification_status: body.p_payment_verification_status,
          stock_restored_at: null,
        });
        return Response.json(created);
      }

      if (u.pathname === '/rest/v1/rpc/update_order_status_atomic') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        db.rpcCalls.push({ fn: 'update_order_status_atomic', args: body });
        const ord = db.orders.find((o) => o.id === body.p_order_id);
        if (!ord) return Response.json({ message: 'Order not found' }, { status: 404 });
        if (body.p_status) ord.status = body.p_status;
        if (body.p_payment_verification_status) {
          ord.payment_verification_status = body.p_payment_verification_status;
        }
        let stockRestored = false;
        const shouldRestore =
          !ord.stock_restored_at &&
          (ord.status === 'cancelled' || ord.payment_verification_status === 'refunded');
        if (shouldRestore) {
          ord.stock_restored_at = new Date().toISOString();
          stockRestored = true;
          const items = (ord.items as Array<{ productId: string; variantId: string; quantity: number }>) || [];
          for (const it of items) {
            const k = `${it.productId}_${it.variantId}`;
            db.stock.set(k, (db.stock.get(k) ?? 0) + it.quantity);
          }
        }
        return Response.json({
          ok: true,
          status: ord.status,
          paymentVerificationStatus: ord.payment_verification_status,
          stockRestored,
        });
      }
    }

    if (externalHandler) {
      return externalHandler(u, init);
    }

    return Response.json({ error: `Unhandled external URL: ${urlStr}` }, { status: 500 });
  }) as unknown as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

test('migration 012 defines expanded payment_transactions refund/expiry schema and sms_logs + notification dedup indexes', () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/012_payments_refunds_and_notifications.sql'),
    'utf8'
  );
  assert.ok(sql.includes('payment_transactions_status_check'));
  assert.ok(sql.includes("'refund_pending'"));
  assert.ok(sql.includes("'refunded'"));
  assert.ok(sql.includes('add column if not exists refund_ref_id'));
  assert.ok(sql.includes('add column if not exists expires_at'));
  assert.ok(sql.includes('uq_email_logs_order_template_sent'));
  assert.ok(sql.includes('create table if not exists public.sms_logs'));
  assert.ok(sql.includes('uq_sms_logs_order_template_sent'));
  assert.ok(sql.includes('sms_logs_admin_read'));
});

test('SSLCommerz enforces order lifecycle guards, timeout reconciliation with stock restore, and gateway refunds', async () => {
  const db = createPhase2Db();
  const env = makeFullEnv();

  let sslQueryStatus = 'VALID';
  let sslRefundPollCount = 0;

  const restoreFetch = installPhase2FetchMock(db, async (u) => {
    if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/gwprocess/v4/api.php') {
      return Response.json({
        status: 'SUCCESS',
        GatewayPageURL: 'https://sandbox.sslcommerz.com/gwprocess/v4/pay/mock-sess',
        sessionkey: 'SESS-123',
      });
    }
    if (u.hostname === 'sandbox.sslcommerz.com' && u.pathname === '/validator/api/merchantTransIDvalidationAPI.php') {
      if (u.searchParams.has('bank_tran_id')) {
        return Response.json({
          APIConnect: 'DONE',
          status: 'processing',
          refund_ref_id: 'REF-SSL-991',
        });
      }
      if (u.searchParams.has('refund_ref_id')) {
        sslRefundPollCount += 1;
        return Response.json({
          status: 'refunded',
          refund_ref_id: 'REF-SSL-991',
        });
      }
      const tranId = u.searchParams.get('tran_id') || '';
      if (sslQueryStatus === 'VALID') {
        return Response.json({
          element: [
            {
              status: 'VALID',
              tran_id: tranId,
              val_id: 'VAL-SSLCZ-1',
              bank_tran_id: 'BANK-TRAN-1',
              amount: '4270.00',
              currency_type: 'BDT',
            },
          ],
        });
      }
      return Response.json({ element: [{ status: 'PENDING', tran_id: tranId }] });
    }
    if (u.hostname === 'api.resend.com' || u.hostname === 'smsplus.sslwireless.com') {
      return Response.json({ id: 'msg-ok', status: 'SUCCESS' });
    }
    return Response.json({ error: `Unexpected external call ${u.toString()}` }, { status: 500 });
  });

  try {
    // 1. Lifecycle guard blocks already-cancelled / already-verified orders (409)
    const cancelledRes = await initiateSslCommerzSession({
      order: makeSampleOrder({ status: 'cancelled' }),
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(cancelledRes.ok, false);
    if (!cancelledRes.ok) assert.equal(cancelledRes.status, 409);

    const verifiedRes = await initiateSslCommerzSession({
      order: makeSampleOrder({ paymentVerificationStatus: 'verified' }),
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(verifiedRes.ok, false);
    if (!verifiedRes.ok) assert.equal(verifiedRes.status, 409);

    // 2. Session creation persists payment_transactions row
    const initRes = await initiateSslCommerzSession({
      order: makeSampleOrder(),
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(initRes.ok, true);
    assert.equal(db.paymentTransactions.length, 1);

    // 3. Reconcile paid transaction validates order and sets bank_tran_id
    if (!initRes.ok) throw new Error('expected ok');
    const recValid = await reconcileSslCommerzTransaction({
      tranId: initRes.tranId,
      env,
      appOrigin: 'https://fuglucollection.com',
    });
    assert.equal(recValid.ok, true);
    if (recValid.ok) assert.equal(recValid.outcome, 'validated');
    assert.equal(db.orders[0].payment_verification_status, 'verified');

    // 4. Initiate refund -> processing, then querySslCommerzRefundStatus settles & restores stock
    const refInit = await initiateSslCommerzRefund({
      orderNumber: 'FC-2026-90123',
      reason: 'Customer requested size return',
      env,
      appOrigin: 'https://fuglucollection.com',
    });
    assert.equal(refInit.ok, true);
    if (refInit.ok) {
      assert.equal(refInit.refundStatus, 'refund_pending');
      assert.equal(refInit.refundRefId, 'REF-SSL-991');
    }

    const stockBeforeRefund = db.stock.get('prod-a_v1')!;
    const refPoll = await querySslCommerzRefundStatus({
      refundRefId: 'REF-SSL-991',
      env,
      appOrigin: 'https://fuglucollection.com',
    });
    assert.equal(refPoll.ok, true);
    assert.equal(sslRefundPollCount, 1);
    if (refPoll.ok) {
      assert.equal(refPoll.settled, true);
      assert.equal(refPoll.stockRestored, true);
    }
    assert.equal(db.stock.get('prod-a_v1'), stockBeforeRefund + 1);
    assert.equal(db.orders[0].payment_verification_status, 'refunded');

    // 5. Abandoned timeout reconciliation expires transaction & cancels order + restores stock
    sslQueryStatus = 'PENDING';
    db.orders.push({
      id: 'ord-p2-timeout',
      order_number: 'FC-2026-90999',
      customer_name: 'Timeout Buyer',
      customer_phone: '01722334455',
      customer_email: 'timeout@example.com',
      address: 'Dhaka',
      city: 'Dhaka',
      shipping_zone: 'dhaka',
      items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
      subtotal_bdt: 4200,
      delivery_fee_bdt: 70,
      total_bdt: 4270,
      payment_method: 'card',
      payment_verification_status: 'awaiting_gateway',
      status: 'pending',
      stock_restored_at: null,
      created_at: '2026-12-10T10:00:00.000Z',
    });
    db.paymentTransactions.push({
      id: 'ptx-timeout-1',
      order_id: 'ord-p2-timeout',
      order_number: 'FC-2026-90999',
      gateway: 'sslcommerz',
      tran_id: 'FC-2026-90999-EXP',
      amount_bdt: 4270,
      currency: 'BDT',
      status: 'initiated',
      expires_at: '2020-01-01T00:00:00.000Z',
    });
    const stockBeforeExpire = db.stock.get('prod-a_v1')!;
    const recExp = await reconcileSslCommerzTransaction({
      tranId: 'FC-2026-90999-EXP',
      env,
      appOrigin: 'https://fuglucollection.com',
    });
    assert.equal(recExp.ok, true);
    if (recExp.ok) {
      assert.equal(recExp.outcome, 'expired_cancelled');
      assert.equal(recExp.stockRestored, true);
    }
    assert.equal(db.stock.get('prod-a_v1'), stockBeforeExpire + 1);
  } finally {
    restoreFetch();
  }
});

test('bKash Tokenized Checkout supports initiate, callback verification, amount guard, cancel stock restore, and refund', async () => {
  const db = createPhase2Db();
  const env = makeFullEnv();

  let executeAmount = '4270';

  const restoreFetch = installPhase2FetchMock(db, async (u) => {
    if (u.hostname === 'tokenized.sandbox.bka.sh') {
      if (u.pathname.endsWith('/token/grant')) {
        return Response.json({ id_token: 'bkash-id-token-1', statusCode: '0000' });
      }
      if (u.pathname.endsWith('/create')) {
        return Response.json({
          paymentID: 'BK-PAY-001',
          bkashURL: 'https://sandbox.payment.bkash.com/pay/BK-PAY-001',
          statusCode: '0000',
        });
      }
      if (u.pathname.endsWith('/execute')) {
        const tx = db.paymentTransactions.find((t) => t.session_key === 'BK-PAY-001');
        return Response.json({
          paymentID: 'BK-PAY-001',
          trxID: 'TRXBKASH999',
          transactionStatus: 'Completed',
          amount: executeAmount,
          currency: 'BDT',
          merchantInvoiceNumber: tx?.tran_id,
          statusCode: '0000',
        });
      }
      if (u.pathname.endsWith('/payment/refund')) {
        return Response.json({
          transactionStatus: 'Completed',
          refundTrxID: 'REFBKASH777',
          statusCode: '0000',
        });
      }
    }
    if (u.hostname === 'api.resend.com' || u.hostname === 'smsplus.sslwireless.com') {
      return Response.json({ id: 'msg-ok', status: 'SUCCESS' });
    }
    return Response.json({ error: `Unhandled ${u.toString()}` }, { status: 500 });
  });

  try {
    // 1. Unconfigured returns 503
    const unconf = await initiateBkashSession({
      order: makeSampleOrder({ paymentMethod: 'bkash' }),
      appOrigin: 'https://fuglucollection.com',
      env: makeFullEnv({ BKASH_APP_KEY: '', BKASH_APP_SECRET: '' }),
    });
    assert.equal(unconf.ok, false);
    if (!unconf.ok) assert.equal(unconf.status, 503);

    // 2. Initiate session creates transaction
    const init = await initiateBkashSession({
      order: makeSampleOrder({ paymentMethod: 'bkash' }),
      appOrigin: 'https://fuglucollection.com',
      env,
    });
    assert.equal(init.ok, true);
    if (!init.ok) throw new Error('expected ok');
    assert.equal(init.sessionKey, 'BK-PAY-001');

    // 3. Amount mismatch rejected in execute callback
    executeAmount = '100';
    const mismatchRes = await handleBkashCallback(
      new Request('https://fuglucollection.com/api/payments/bkash/callback?paymentID=BK-PAY-001&status=success'),
      env
    );
    assert.equal(mismatchRes.status, 302);
    assert.ok((mismatchRes.headers.get('location') || '').includes('payment=failed'));
    assert.equal(db.paymentTransactions[0].status, 'amount_mismatch');

    // 4. Valid execute settles order & enables refundBkashPayment
    executeAmount = '4270';
    const validRes = await handleBkashCallback(
      new Request('https://fuglucollection.com/api/payments/bkash/callback?paymentID=BK-PAY-001&status=success'),
      env
    );
    assert.equal(validRes.status, 302);
    assert.ok((validRes.headers.get('location') || '').includes('payment=success'));
    assert.equal(db.orders[0].payment_verification_status, 'verified');

    const stockBeforeRefund = db.stock.get('prod-a_v1')!;
    const refundRes = await refundBkashPayment({
      orderNumber: 'FC-2026-90123',
      reason: 'Customer exchange refund',
      env,
      appOrigin: 'https://fuglucollection.com',
    });
    assert.equal(refundRes.ok, true);
    if (refundRes.ok) {
      assert.equal(refundRes.refundRefId, 'REFBKASH777');
      assert.equal(refundRes.stockRestored, true);
    }
    assert.equal(db.stock.get('prod-a_v1'), stockBeforeRefund + 1);

    // 5. Cancel callback on pending order cancels order & restores stock
    db.orders.push({
      id: 'ord-bk-cancel',
      order_number: 'FC-2026-90222',
      customer_name: 'Cancel Buyer',
      customer_phone: '01733445566',
      address: 'Dhaka',
      city: 'Dhaka',
      shipping_zone: 'dhaka',
      items: [{ productId: 'prod-a', variantId: 'v1', quantity: 2 }],
      subtotal_bdt: 8400,
      delivery_fee_bdt: 70,
      total_bdt: 8470,
      payment_method: 'bkash',
      payment_verification_status: 'awaiting_gateway',
      status: 'pending',
      stock_restored_at: null,
      created_at: '2026-12-10T10:00:00.000Z',
    });
    db.paymentTransactions.push({
      id: 'ptx-bk-cancel',
      order_id: 'ord-bk-cancel',
      order_number: 'FC-2026-90222',
      gateway: 'bkash',
      tran_id: 'BK-FC-2026-90222',
      session_key: 'BK-CANCEL-1',
      amount_bdt: 8470,
      currency: 'BDT',
      status: 'initiated',
    });
    const stockBeforeCancel = db.stock.get('prod-a_v1')!;
    const cancelCallback = await handleBkashCallback(
      new Request('https://fuglucollection.com/api/payments/bkash/callback?paymentID=BK-CANCEL-1&status=cancel'),
      env
    );
    assert.equal(cancelCallback.status, 302);
    assert.ok((cancelCallback.headers.get('location') || '').includes('payment=cancelled'));
    assert.equal(db.stock.get('prod-a_v1'), stockBeforeCancel + 2);
  } finally {
    restoreFetch();
  }
});

test('Nagad PGW performs real RSA encrypt/decrypt/sign roundtrip, initiates checkout, and verifies callback', async () => {
  const { publicKey: merchantPub, privateKey: merchantPriv } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const { publicKey: pgPub, privateKey: pgPriv } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  // Direct RSA helper verification
  const encryptedForPg = encryptNagadPayload({ hello: 'nagad' }, pgPub);
  const decryptedByPg = decryptNagadSensitiveData(encryptedForPg, pgPriv);
  assert.equal(decryptedByPg.hello, 'nagad');
  const sig = signNagadPayload({ orderId: 'FG1' }, merchantPriv);
  assert.ok(sig.length > 20);

  const db = createPhase2Db();
  const env = makeFullEnv({
    NAGAD_MERCHANT_ID: '683002007104225',
    NAGAD_MERCHANT_NUMBER: '01700000000',
    NAGAD_MERCHANT_PRIVATE_KEY: merchantPriv,
    NAGAD_PG_PUBLIC_KEY: pgPub,
    NAGAD_SANDBOX: 'true',
  });

  const restoreFetch = installPhase2FetchMock(db, async (u) => {
    if (u.hostname === 'sandbox.mynagad.com') {
      if (u.pathname.includes('/check-out/initialize/')) {
        const sensitiveForMerchant = encryptNagadPayload(
          { paymentReferenceId: 'NAGAD-REF-555', challenge: 'srv-chal-1' },
          merchantPub
        );
        return Response.json({ sensitiveData: sensitiveForMerchant, signature: 'pg-sig' });
      }
      if (u.pathname.includes('/check-out/complete/')) {
        return Response.json({
          callBackUrl: 'https://sandbox.mynagad.com/pay/NAGAD-REF-555',
          status: 'Success',
        });
      }
      if (u.pathname.includes('/verify/payment/NAGAD-REF-555')) {
        const tx = db.paymentTransactions.find((t) => t.session_key === 'NAGAD-REF-555');
        return Response.json({
          status: 'Success',
          orderId: tx?.tran_id,
          paymentRefId: 'NAGAD-REF-555',
          issuerPaymentRefNo: 'NG-ISSUER-888',
          amount: '4270',
          currencyCode: '050',
        });
      }
    }
    if (u.hostname === 'api.resend.com' || u.hostname === 'smsplus.sslwireless.com') {
      return Response.json({ id: 'msg-ok', status: 'SUCCESS' });
    }
    return Response.json({ error: `Unhandled ${u.toString()}` }, { status: 500 });
  });

  try {
    const init = await initiateNagadSession({
      order: makeSampleOrder({ paymentMethod: 'nagad' }),
      appOrigin: 'https://fuglucollection.com',
      clientIp: '103.10.20.30',
      env,
    });
    assert.equal(init.ok, true);
    if (!init.ok) throw new Error('expected ok');
    assert.equal(init.sessionKey, 'NAGAD-REF-555');

    const cbRes = await handleNagadCallback(
      new Request(
        'https://fuglucollection.com/api/payments/nagad/callback?payment_ref_id=NAGAD-REF-555&status=Success'
      ),
      env
    );
    assert.equal(cbRes.status, 302);
    assert.ok((cbRes.headers.get('location') || '').includes('payment=success'));
    assert.equal(db.orders[0].payment_verification_status, 'verified');
    assert.equal(db.orders[0].payment_tx_id, 'NG-ISSUER-888');
  } finally {
    restoreFetch();
  }
});

test('DBBL Rocket fails closed with 503 when merchant_api is invoked and checkout validates gateway readiness cleanly', async () => {
  const rocketInit = await initiateRocketSession();
  assert.equal(rocketInit.ok, false);
  if (!rocketInit.ok) assert.equal(rocketInit.status, 503);

  const rocketCb = await handleRocketCallback();
  assert.equal(rocketCb.status, 503);

  // validatePaymentSubmission checks
  assert.equal(
    validatePaymentSubmission({
      paymentMethod: 'bkash',
      bkashConfigured: false,
      cmsPaymentConfig: { methods: { bkash: { enabled: true, integrationMode: 'merchant_api' } } },
    }).ok,
    false
  );
  assert.equal(
    validatePaymentSubmission({
      paymentMethod: 'bkash',
      bkashConfigured: true,
      cmsPaymentConfig: { methods: { bkash: { enabled: true, integrationMode: 'merchant_api' } } },
    }).ok,
    true
  );
  const rocketValidation = validatePaymentSubmission({
    paymentMethod: 'rocket',
    rocketConfigured: false,
    cmsPaymentConfig: { methods: { rocket: { enabled: true, integrationMode: 'merchant_api' } } },
  });
  assert.equal(rocketValidation.ok, false);
  if (!rocketValidation.ok) assert.equal(rocketValidation.status, 503);

  // /api/orders/place with Rocket merchant_api must fail closed 503 before mutating stock
  const db = createPhase2Db();
  db.cmsPaymentConfig = {
    methods: {
      rocket: { enabled: true, integrationMode: 'merchant_api' },
    },
  };
  const restoreFetch = installPhase2FetchMock(db);
  try {
    const res = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Test Buyer',
          customerPhone: '01711223344',
          address: 'Banani Dhaka',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'rocket',
          turnstileToken: 'valid',
          items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
        }),
      }),
      makeFullEnv()
    );
    assert.equal(res.status, 503);
    assert.equal(db.rpcCalls.length, 0);
    assert.equal(db.stock.get('prod-a_v1'), 5);
  } finally {
    restoreFetch();
  }
});

test('SMS & Email services format bilingual BN+EN messages, deduplicate repeats, and retry transient 503 errors', async () => {
  assert.equal(normalizeBangladeshPhone('01711-223344'), '8801711223344');
  assert.equal(normalizeBangladeshPhone('+880 1812 345678'), '8801812345678');
  assert.equal(normalizeBangladeshPhone('12345'), null);

  const sampleOrder = makeSampleOrder();
  const smsFailText = renderOrderSmsText({
    template: 'payment_failed',
    order: sampleOrder,
    appUrl: 'https://fuglucollection.com',
  });
  assert.ok(smsFailText.includes('FUGLU:'));
  assert.ok(smsFailText.includes(sampleOrder.orderNumber));

  const emailRefundTpl = renderOrderEmailTemplate({
    template: 'payment_refunded',
    order: sampleOrder,
    appUrl: 'https://fuglucollection.com',
  });
  assert.ok(emailRefundTpl.subject.includes('Refunded'));
  assert.ok(emailRefundTpl.html.includes('রিফান্ড'));

  const db = createPhase2Db();
  let smsCallCount = 0;
  let emailCallCount = 0;

  const restoreFetch = installPhase2FetchMock(db, async (u) => {
    if (u.hostname === 'smsplus.sslwireless.com') {
      smsCallCount += 1;
      if (smsCallCount === 1) {
        return new Response('temporary overload', { status: 503 });
      }
      return Response.json({ status: 'SUCCESS', smsinfo: [{ reference_id: 'SSLW-REF-1' }] });
    }
    if (u.hostname === 'api.resend.com') {
      emailCallCount += 1;
      return Response.json({ id: 'RESEND-1' });
    }
    return Response.json({ error: 'unexpected' }, { status: 500 });
  });

  try {
    const env = makeFullEnv();
    const smsRes1 = await dispatchTransactionalSms({
      template: 'payment_confirmed',
      order: sampleOrder,
      env,
    });
    assert.equal(smsRes1.delivered, true);
    assert.equal(smsRes1.attempts, 2); // 1st 503 retried once -> succeeded
    assert.equal(smsCallCount, 2);
    assert.equal(db.smsLogs.length, 1);

    // Repeat call is deduplicated from sms_logs without hitting provider again
    const smsRes2 = await dispatchTransactionalSms({
      template: 'payment_confirmed',
      order: sampleOrder,
      env,
    });
    assert.equal(smsRes2.deduplicated, true);
    assert.equal(smsCallCount, 2);

    const emailRes1 = await dispatchTransactionalEmail({
      template: 'payment_refunded',
      order: sampleOrder,
      env,
    });
    assert.equal(emailRes1.delivered, true);
    assert.equal(emailCallCount, 1);

    const emailRes2 = await dispatchTransactionalEmail({
      template: 'payment_refunded',
      order: sampleOrder,
      env,
    });
    assert.equal(emailRes2.deduplicated, true);
    assert.equal(emailCallCount, 1);
  } finally {
    restoreFetch();
  }
});

test('Admin API exposes gateway health matrix (without secrets), SMS logs, transactions, customer edits, ticket summaries, and enforces RBAC', async () => {
  const db = createPhase2Db();
  db.paymentTransactions.push({
    id: 'ptx-1',
    order_id: 'ord-p2-1',
    order_number: 'FC-2026-90123',
    gateway: 'sslcommerz',
    tran_id: 'FC-2026-90123-ABC',
    amount_bdt: 4270,
    currency: 'BDT',
    status: 'initiated',
    created_at: '2026-12-10T10:01:00.000Z',
  });
  db.smsLogs.push({
    id: 'sms-1',
    order_number: 'FC-2026-90123',
    template: 'order_placed',
    recipient_phone: '8801711223344',
    provider: 'sslwireless',
    status: 'sent',
    attempts: 1,
    created_at: '2026-12-10T10:02:00.000Z',
  });

  const restoreFetch = installPhase2FetchMock(db);
  const env = makeFullEnv();

  try {
    // 1. /api/health reports boolean status flags without leaking secrets
    const healthRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/health', { method: 'GET' }),
      env
    );
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.text();
    assert.ok(!healthBody.includes('fuglupass'));
    assert.ok(!healthBody.includes('bkash-secret'));
    assert.ok(!healthBody.includes('sslw-token'));
    const healthJson = JSON.parse(healthBody) as {
      sslcommerz: { configured: boolean };
      bkash: { configured: boolean };
      rocket: { configured: boolean };
      sms: { configured: boolean; provider: string };
      emailConfigured: boolean;
    };
    assert.equal(healthJson.sslcommerz.configured, true);
    assert.equal(healthJson.bkash.configured, true);
    assert.equal(healthJson.rocket.configured, false);
    assert.equal(healthJson.sms.provider, 'sslwireless');
    assert.equal(healthJson.emailConfigured, true);

    // 2. Non-admin JWT rejected (403) and missing auth rejected (401)
    const unauth = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/sms-logs', { method: 'GET' }),
      env
    );
    assert.equal(unauth.status, 401);

    const nonAdmin = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/payments/transactions', {
        method: 'GET',
        headers: { Authorization: 'Bearer valid-customer-jwt' },
      }),
      env
    );
    assert.equal(nonAdmin.status, 403);

    // 3. Admin SMS logs + transactions fetch
    const smsRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/sms-logs', {
        method: 'GET',
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      }),
      env
    );
    assert.equal(smsRes.status, 200);
    const smsJson = (await smsRes.json()) as { logs: Array<{ recipientPhone: string }> };
    assert.equal(smsJson.logs.length, 1);
    assert.equal(smsJson.logs[0].recipientPhone, '8801711223344');

    const txRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/payments/transactions', {
        method: 'GET',
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      }),
      env
    );
    assert.equal(txRes.status, 200);
    const txJson = (await txRes.json()) as { transactions: Array<{ tranId: string }> };
    assert.equal(txJson.transactions[0].tranId, 'FC-2026-90123-ABC');

    // 4. Customer profile update & order history inspector
    const patchCust = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/customers/cust-uid-1', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
        },
        body: JSON.stringify({
          name: 'Samira Tasnim Updated',
          phone: '01711223344',
          email: 'samira.new@example.com',
          defaultAddress: 'Gulshan 2, Dhaka',
          defaultCity: 'Dhaka',
        }),
      }),
      env
    );
    assert.equal(patchCust.status, 200);
    assert.equal(db.customers[0].name, 'Samira Tasnim Updated');

    const custOrders = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/customers/cust-uid-1/orders', {
        method: 'GET',
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      }),
      env
    );
    assert.equal(custOrders.status, 200);
    const custOrdersJson = (await custOrders.json()) as { rows: unknown[] };
    assert.equal(custOrdersJson.rows.length, 1);

    // 5. Support ticket status + agentReplySummary update
    const ticketRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/tickets/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
        },
        body: JSON.stringify({
          ticketId: 'tkt-1',
          status: 'resolved',
          agentReplySummary: 'Confirmed dispatch via Steadfast Courier for tomorrow.',
        }),
      }),
      env
    );
    assert.equal(ticketRes.status, 200);
    assert.equal(db.tickets[0].status, 'resolved');
    assert.equal(
      db.tickets[0].agent_reply_summary,
      'Confirmed dispatch via Steadfast Courier for tomorrow.'
    );
  } finally {
    restoreFetch();
  }
});

test('commerce phone and messaging link helpers validate BD numbers and sanitize WhatsApp / Messenger URLs', () => {
  assert.equal(isValidBangladeshPhoneInput('01711223344'), true);
  assert.equal(isValidBangladeshPhoneInput('+8801811223344'), true);
  assert.equal(isValidBangladeshPhoneInput('12345'), false);

  assert.equal(
    buildWhatsAppUrl('01711-223344', 'Order FC-2026-10001'),
    'https://wa.me/8801711223344?text=Order%20FC-2026-10001'
  );
  assert.equal(buildWhatsAppUrl('abc'), null);

  assert.equal(buildMessengerUrl('@fuglucollection'), 'https://m.me/fuglucollection');
  assert.equal(buildMessengerUrl('https://m.me/fuglu.boutique'), 'https://m.me/fuglu.boutique');
  assert.equal(buildMessengerUrl('javascript:alert(1)'), null);
  assert.equal(buildMessengerUrl('https://evil.example.com/phish'), null);
});
