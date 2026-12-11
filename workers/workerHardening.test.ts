import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'fs';
import path from 'path';
import { handleWorkerRequest } from './index';
import { isMockFallbackAllowed, type WorkerEnv } from './supabaseAuth';

interface SimDb {
  admins: Array<{ uid: string; email: string; role: string }>;
  products: Array<{
    id: string;
    title_en: string;
    title_bn: string;
    price_bdt: number;
    is_active: boolean;
    variants: Array<{ id: string; labelEn: string; labelBn: string; priceDeltaBDT: number; stock: number }>;
  }>;
  stock: Map<string, number>;
  promoCodes: Array<{
    id: string;
    code: string;
    discount_percent: number;
    min_order_bdt: number;
    max_discount_bdt: number | null;
    usage_limit: number | null;
    used_count: number;
    is_active: boolean;
    starts_at: string;
    expires_at: string;
  }>;
  promoPages: Array<{
    id: string;
    product_id: string;
    offer_price_bdt: number;
    is_published: boolean;
  }>;
  orders: Array<Record<string, unknown>>;
  agentConfigPermissions: Record<string, boolean>;
  requireApprovalForHighRisk: boolean;
  rpcCalls: Array<{ fn: string; args: Record<string, unknown> }>;
}

function createSimDb(): SimDb {
  const stock = new Map<string, number>([
    ['prod-a_v1', 2],
    ['prod-b_v1', 2],
  ]);
  return {
    admins: [{ uid: 'admin-uid-1', email: 'admin@fuglu.com', role: 'super_admin' }],
    products: [
      {
        id: 'prod-a',
        title_en: 'Emerald Three Piece',
        title_bn: 'এমারেল্ড থ্রি-পিস',
        price_bdt: 4200,
        is_active: true,
        variants: [{ id: 'v1', labelEn: 'Unstitched', labelBn: 'আনস্টিচড', priceDeltaBDT: 0, stock: 2 }],
      },
      {
        id: 'prod-b',
        title_en: 'Velvet Mules',
        title_bn: 'ভেলভেট মিউলস',
        price_bdt: 3100,
        is_active: true,
        variants: [{ id: 'v1', labelEn: 'EU 38', labelBn: 'EU 38', priceDeltaBDT: 200, stock: 2 }],
      },
    ],
    stock,
    promoCodes: [
      {
        id: 'pc-last',
        code: 'LASTONE10',
        discount_percent: 10,
        min_order_bdt: 1000,
        max_discount_bdt: 1000,
        usage_limit: 1,
        used_count: 0,
        is_active: true,
        starts_at: '2025-01-01T00:00:00.000Z',
        expires_at: '2030-12-31T23:59:59.000Z',
      },
    ],
    promoPages: [
      {
        id: 'promo-1',
        product_id: 'prod-a',
        offer_price_bdt: 3600,
        is_published: true,
      },
    ],
    orders: [
      {
        id: 'ord-existing',
        order_number: 'FC-2026-88123',
        customer_name: 'Nadia Rahman',
        customer_phone: '01711223344',
        customer_email: 'nadia@example.com',
        city: 'Dhaka',
        status: 'confirmed',
        payment_method: 'cod',
        payment_verification_status: 'pending_cod',
        items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1, unitPriceBDT: 4200 }],
        subtotal_bdt: 4200,
        discount_bdt: 0,
        delivery_fee_bdt: 70,
        total_bdt: 4270,
        created_at: new Date().toISOString(),
      },
    ],
    agentConfigPermissions: {
      read_only: true,
      content_editing: true,
      product_management: false,
      inventory_management: false,
      cms_management: false,
      full_approved_website_management: false,
    },
    requireApprovalForHighRisk: true,
    rpcCalls: [],
  };
}

function makeProdEnv(): WorkerEnv {
  return {
    ENVIRONMENT: 'production',
    ENABLE_MOCK_FALLBACK: 'false',
    SUPABASE_URL: 'https://sim.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'https://fuglucollection.com',
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    },
  };
}

function installFetchMock(db: SimDb) {
  const originalFetch = globalThis.fetch;
  let rpcLock = Promise.resolve();

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(urlStr);

    if (u.hostname === 'challenges.cloudflare.com' && u.pathname === '/turnstile/v0/siteverify') {
      const formBody = new URLSearchParams(String(init?.body || ''));
      const token = formBody.get('response') || '';
      if (token === 'valid-turnstile-token') {
        return Response.json({ success: true, hostname: 'fuglucollection.com' });
      }
      if (token === 'valid-preview-turnstile-token') {
        return Response.json({
          success: true,
          hostname: 'branch-1.fuglu-collection.pages.dev',
        });
      }
      if (token === 'wrong-host-turnstile-token') {
        return Response.json({ success: true, hostname: 'evil-host.example.com' });
      }
      if (token === 'expired-turnstile-token') {
        return Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] });
      }
      return Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
    }

    if (u.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('Authorization') || '';
      if (auth === 'Bearer valid-admin-jwt') {
        return Response.json({
          id: 'admin-uid-1',
          email: 'admin@fuglu.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
        });
      }
      if (auth === 'Bearer non-admin-bypass-attempt-jwt') {
        return Response.json({
          id: 'user-uid-999',
          email: 'unauthorized@fuglu.test',
          email_confirmed_at: '2026-01-01T00:00:00Z',
        });
      }
      return Response.json({ error: 'invalid jwt' }, { status: 401 });
    }

    if (u.pathname === '/rest/v1/admins') {
      const eqMatch = /uid=eq\.([^&]+)/.exec(u.search);
      const uid = eqMatch ? decodeURIComponent(eqMatch[1]) : '';
      return Response.json(db.admins.filter((a) => a.uid === uid));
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
              },
            },
          },
        ]);
      }
      if (u.search.includes('key=eq.admin_integrations')) {
        return Response.json([
          {
            key: 'admin_integrations',
            value: {
              agentConfig: {
                agentA: {
                  enabled: true,
                  requireApprovalForHighRisk: db.requireApprovalForHighRisk,
                  permissions: db.agentConfigPermissions,
                },
                agentB: { enabled: true },
              },
            },
          },
        ]);
      }
      return Response.json([]);
    }

    if (u.pathname === '/rest/v1/products') {
      return Response.json(db.products);
    }

    if (u.pathname === '/rest/v1/promo_pages') {
      return Response.json(db.promoPages);
    }

    if (u.pathname === '/rest/v1/promo_codes') {
      const codeMatch = /code=eq\.([^&]+)/.exec(u.search);
      const code = codeMatch ? decodeURIComponent(codeMatch[1]).toUpperCase() : '';
      return Response.json(db.promoCodes.filter((p) => p.code === code));
    }

    if (u.pathname === '/rest/v1/support_tickets') {
      if ((init?.method || 'GET').toUpperCase() === 'POST') {
        return new Response(null, { status: 201 });
      }
      return Response.json([]);
    }

    if (u.pathname === '/rest/v1/orders') {
      const orderNumMatch = /order_number=eq\.([^&]+)/.exec(u.search);
      if (orderNumMatch) {
        const ordNum = decodeURIComponent(orderNumMatch[1]);
        return Response.json(db.orders.filter((o) => o.order_number === ordNum));
      }
      return new Response(JSON.stringify(db.orders), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'content-range': `0-${Math.max(0, db.orders.length - 1)}/${db.orders.length}`,
        },
      });
    }

    if (u.pathname === '/rest/v1/rpc/get_admin_order_analytics') {
      return Response.json({
        totalOrders: db.orders.length,
        totalRevenue: db.orders.reduce((s, o) => s + Number(o.total_bdt || 0), 0),
        todayOrders: 1,
        todayPending: 0,
        todayConfirmed: 1,
        todayRevenue: 4270,
        monthlyOrders: db.orders.length,
        monthlyPending: 0,
        monthlyDelivered: 0,
        monthlyRevenue: 4270,
        inTransitCount: 1,
        totalCustomers: 1,
        newCustomersInRange: 1,
        rangeTotalOrders: 1,
        rangeNonCancelledOrders: 1,
        rangeRevenue: 4270,
        rangeDiscounts: 0,
        statusBreakdown: { pending: 0, confirmed: 1, shipped: 0, delivered: 0, cancelled: 0 },
        dailySeries: [],
        topProducts: [],
      });
    }

    if (u.pathname === '/rest/v1/rpc/get_analytics_summary') {
      return Response.json({
        totalVisitors: 12,
        totalSessions: 14,
        totalPageViews: 40,
        todayVisitors: 4,
        todaySessions: 5,
        todayPageViews: 10,
      });
    }

    if (u.pathname === '/rest/v1/rpc/place_order_atomic') {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      db.rpcCalls.push({ fn: 'place_order_atomic', args: body });

      // Serialize transactional lock simulation like PostgreSQL FOR UPDATE
      const runTx = async () => {
        const idem = body.p_idempotency_key ? String(body.p_idempotency_key) : null;
        if (idem) {
          const existing = db.orders.find((o) => o.idempotency_key === idem);
          if (existing) {
            return Response.json({ ...existing, duplicate: true });
          }
        }

        const items =
          (body.p_items as Array<{
            productId: string;
            variantId: string;
            quantity: number;
            promoPageId?: string;
          }>) || [];

        const sorted = [...items].sort((a, b) =>
          `${a.productId}_${a.variantId}`.localeCompare(`${b.productId}_${b.variantId}`)
        );

        let subtotal = 0;
        for (const it of sorted) {
          const key = `${it.productId}_${it.variantId}`;
          const avail = db.stock.get(key) ?? 0;
          if (avail < it.quantity) {
            return Response.json({ message: 'Insufficient stock' }, { status: 400 });
          }
          const prod = db.products.find((p) => p.id === it.productId)!;
          const variant = prod.variants.find((v) => v.id === it.variantId)!;
          let base = prod.price_bdt;
          if (it.promoPageId) {
            const pp = db.promoPages.find((p) => p.id === it.promoPageId && p.is_published);
            if (pp) base = pp.offer_price_bdt;
          }
          subtotal += (base + variant.priceDeltaBDT) * it.quantity;
        }

        const promoCode = body.p_promo_code ? String(body.p_promo_code).toUpperCase() : null;
        let discount = 0;
        let promoRef: SimDb['promoCodes'][0] | undefined;
        if (promoCode) {
          promoRef = db.promoCodes.find((p) => p.code === promoCode && p.is_active);
          if (!promoRef) {
            return Response.json({ message: 'Invalid promo code' }, { status: 400 });
          }
          if (promoRef.usage_limit !== null && promoRef.used_count >= promoRef.usage_limit) {
            return Response.json({ message: 'Promo code usage limit has been reached' }, { status: 400 });
          }
          discount = Math.round((subtotal * promoRef.discount_percent) / 100);
          promoRef.used_count += 1;
        }

        for (const it of sorted) {
          const key = `${it.productId}_${it.variantId}`;
          db.stock.set(key, Math.max(0, (db.stock.get(key) ?? 0) - it.quantity));
        }

        const deliveryFee = body.p_shipping_zone === 'outside_dhaka' ? 130 : 70;
        const total = Math.max(0, subtotal - discount) + deliveryFee;

        const created = {
          id: body.p_order_id,
          orderNumber: body.p_order_number,
          order_number: body.p_order_number,
          customer_phone: body.p_customer_phone,
          idempotency_key: idem,
          subtotalBDT: subtotal,
          discountBDT: discount,
          deliveryFeeBDT: deliveryFee,
          totalBDT: total,
          status: 'pending',
        };
        db.orders.push(created);
        return Response.json(created);
      };

      const next = rpcLock.then(runTx);
      rpcLock = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    }

    return Response.json({ error: `Unhandled fetch mock: ${urlStr}` }, { status: 500 });
  }) as unknown as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

test('rejects manipulated client item price, totals, and invalid variants', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();

    const priceTamperRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Test Buyer',
          customerPhone: '01711000111',
          address: 'House 12 Road 5 Banani',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'cod',
          turnstileToken: 'valid-turnstile-token',
          items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1, unitPriceBDT: 1 }],
        }),
      }),
      env
    );
    assert.equal(priceTamperRes.status, 400);
    assert.equal(db.rpcCalls.length, 0);

    const totalTamperRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Test Buyer',
          customerPhone: '01711000111',
          address: 'House 12 Road 5 Banani',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'cod',
          turnstileToken: 'valid-turnstile-token',
          totalBDT: 100,
          items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
        }),
      }),
      env
    );
    assert.equal(totalTamperRes.status, 400);
    assert.equal(db.rpcCalls.length, 0);

    const badVariantRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Test Buyer',
          customerPhone: '01711000111',
          address: 'House 12 Road 5 Banani',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'cod',
          turnstileToken: 'valid-turnstile-token',
          items: [{ productId: 'prod-a', variantId: 'non-existent', quantity: 1 }],
        }),
      }),
      env
    );
    assert.equal(badVariantRes.status, 400);
    assert.equal(db.rpcCalls.length, 0);
  } finally {
    restoreFetch();
  }
});

test('promo last-slot race allows only one order and blocks second atomically', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();
    const makeReq = (idem: string) =>
      handleWorkerRequest(
        new Request('https://fuglucollection.com/api/orders/place', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: 'Race Buyer',
            customerPhone: '01711000222',
            address: 'Road 11 Banani',
            city: 'Dhaka',
            shippingZone: 'dhaka',
            paymentMethod: 'cod',
            promoCode: 'LASTONE10',
            idempotencyKey: idem,
            turnstileToken: 'valid-turnstile-token',
            items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
          }),
        }),
        env
      );

    const [r1, r2] = await Promise.all([makeReq('race-key-1'), makeReq('race-key-2')]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 400]);
    assert.equal(db.promoCodes[0].used_count, 1);
    assert.equal(db.stock.get('prod-a_v1'), 1);
  } finally {
    restoreFetch();
  }
});

test('prevents negative stock and enforces idempotency on duplicate retries', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();
    const body = JSON.stringify({
      customerName: 'Retry Buyer',
      customerPhone: '01711000333',
      address: 'Gulshan 2 Dhaka',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      paymentMethod: 'cod',
      idempotencyKey: 'same-idem-key',
      turnstileToken: 'valid-turnstile-token',
      items: [{ productId: 'prod-b', variantId: 'v1', quantity: 2 }],
    });

    const first = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
      env
    );
    assert.equal(first.status, 201);
    assert.equal(db.stock.get('prod-b_v1'), 0);

    const retry = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
      env
    );
    assert.equal(retry.status, 200);
    assert.equal(db.stock.get('prod-b_v1'), 0);

    const oversell = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Late Buyer',
          customerPhone: '01711000444',
          address: 'Dhanmondi Dhaka',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'cod',
          idempotencyKey: 'late-key',
          turnstileToken: 'valid-turnstile-token',
          items: [{ productId: 'prod-b', variantId: 'v1', quantity: 1 }],
        }),
      }),
      env
    );
    assert.equal(oversell.status, 400);
    assert.equal(db.stock.get('prod-b_v1'), 0);
  } finally {
    restoreFetch();
  }
});

test('migration 003 defines deterministic (product_id, variant_id) lock ordering and promo FOR UPDATE', () => {
  const sqlPath = path.resolve(
    process.cwd(),
    'supabase/migrations/003_security_and_scalability_hardening.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.ok(sql.includes("order by trim(elem ->> 'productId') asc, trim(elem ->> 'variantId') asc"));
  assert.ok(sql.includes('from public.promo_codes'));
  assert.ok(sql.includes('for update;'));
  assert.ok(sql.includes('if not found then'));
  assert.ok(sql.includes('revoke all on function public.place_order_atomic'));
});

test('verifies phone on /api/orders/track and blocks mismatched phone without leaking PII', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();

    const wrongPhone = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'FC-2026-88123', phone: '01899999999' }),
      }),
      env
    );
    assert.equal(wrongPhone.status, 404);
    const wrongPayload = (await wrongPhone.json()) as Record<string, unknown>;
    assert.equal(wrongPayload.tracking, undefined);

    const rightPhone = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: 'FC-2026-88123', phone: '+8801711223344' }),
      }),
      env
    );
    assert.equal(rightPhone.status, 200);
    const okPayload = (await rightPhone.json()) as {
      tracking: Record<string, unknown>;
    };
    assert.equal(okPayload.tracking.orderNumber, 'FC-2026-88123');
    assert.equal(okPayload.tracking.customerPhone, undefined);
    assert.equal(okPayload.tracking.address, undefined);
  } finally {
    restoreFetch();
  }
});

test('blocks mock-admin-token in production even when ENABLE_MOCK_FALLBACK=true and rejects email bypass', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const prodEnvWithAccidentalFlag: WorkerEnv = {
      ...makeProdEnv(),
      ENVIRONMENT: 'production',
      ENABLE_MOCK_FALLBACK: 'true',
    };

    const mockTokenRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders?page=1&limit=20', {
        method: 'GET',
        headers: { Authorization: 'Bearer mock-admin-token' },
      }),
      prodEnvWithAccidentalFlag
    );
    assert.equal(mockTokenRes.status, 401);

    const emailBypassRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders?page=1&limit=20', {
        method: 'GET',
        headers: { Authorization: 'Bearer non-admin-bypass-attempt-jwt' },
      }),
      prodEnvWithAccidentalFlag
    );
    assert.equal(emailBypassRes.status, 403);

    const realAdminRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders?page=1&limit=20', {
        method: 'GET',
        headers: { Authorization: 'Bearer valid-admin-jwt' },
      }),
      prodEnvWithAccidentalFlag
    );
    assert.equal(realAdminRes.status, 200);
    const data = (await realAdminRes.json()) as { total: number; rows: unknown[] };
    assert.equal(data.total, 1);
    assert.equal(data.rows.length, 1);
  } finally {
    restoreFetch();
  }
});

test('enforces Agent A RBAC permissions and high-risk approval confirmation', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const devEnv: WorkerEnv = {
      ...makeProdEnv(),
      ENVIRONMENT: 'development',
      ENABLE_MOCK_FALLBACK: 'true',
      ALLOWED_ORIGINS: 'http://localhost:3000',
    };

    // Permission disabled -> 403
    db.agentConfigPermissions.product_management = false;
    const deniedRes = await handleWorkerRequest(
      new Request('http://localhost:3000/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Delete product Emerald Three Piece',
        }),
      }),
      devEnv
    );
    assert.equal(deniedRes.status, 403);

    // Permission enabled + requireApprovalForHighRisk=true -> asks for confirmation first
    db.agentConfigPermissions.product_management = true;
    db.requireApprovalForHighRisk = true;
    const askApprovalRes = await handleWorkerRequest(
      new Request('http://localhost:3000/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Delete product Emerald Three Piece',
        }),
      }),
      devEnv
    );
    assert.equal(askApprovalRes.status, 200);
    const askData = (await askApprovalRes.json()) as {
      requiresApproval?: boolean;
      executed?: boolean;
      commandType?: string;
    };
    assert.equal(askData.requiresApproval, true);
    assert.equal(askData.executed, false);
    assert.equal(askData.commandType, 'delete_product');

    // Confirmed -> proceeds without requiresApproval blocker
    const confirmedRes = await handleWorkerRequest(
      new Request('http://localhost:3000/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-admin-jwt',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Delete product Emerald Three Piece',
          confirmHighRisk: true,
        }),
      }),
      devEnv
    );
    assert.equal(confirmedRes.status, 200);
    const confData = (await confDataCheck(confirmedRes)) as {
      requiresApproval?: boolean;
      executed?: boolean;
    };
    assert.notEqual(confData.requiresApproval, true);
    assert.equal(confData.executed, true);
  } finally {
    restoreFetch();
  }
});

async function confDataCheck(res: Response) {
  return (await res.json()) as Record<string, unknown>;
}

test('returns SQL-aggregated admin analytics report and sets private no-store cache header', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();
    const res = await handleWorkerRequest(
      new Request(
        'https://fuglucollection.com/api/admin/analytics-report?from=2026-01-01T00:00:00Z&to=2026-12-31T23:59:59Z',
        {
          method: 'GET',
          headers: { Authorization: 'Bearer valid-admin-jwt' },
        }
      ),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    const json = (await res.json()) as {
      ok: boolean;
      orderAnalytics: { totalOrders: number };
      trafficSummary: { totalVisitors: number };
    };
    assert.equal(json.ok, true);
    assert.equal(json.orderAnalytics.totalOrders, 1);
    assert.equal(json.trafficSummary.totalVisitors, 12);
  } finally {
    restoreFetch();
  }
});

test('migration 006 eliminates public bootstrap RPC and restricts initialization to privileged dashboard operators', () => {
  const migPath = path.resolve(process.cwd(), 'supabase/migrations/006_secure_admin_bootstrap.sql');
  const sql = fs.readFileSync(migPath, 'utf8');

  // Verify legacy public bootstrap is dropped
  assert.ok(sql.includes('drop function if exists public.bootstrap_first_admin'));
  assert.ok(sql.includes('drop function if exists public.is_bootstrap_available'));

  // Verify privileged initialize_first_super_admin function exists and checks auth.users
  assert.ok(sql.includes('create or replace function public.initialize_first_super_admin'));
  assert.ok(sql.includes('from auth.users'));
  assert.ok(sql.includes('revoke all on function public.initialize_first_super_admin(uuid) from public, anon, authenticated'));
  assert.ok(sql.includes('grant execute on function public.initialize_first_super_admin(uuid) to service_role'));

  // Verify Super Admin account management requires super_admin role and protects last Super Admin
  assert.ok(sql.includes('create or replace function public.manage_admin_account'));
  assert.ok(sql.includes("role = 'super_admin'"));
  assert.ok(sql.includes('Cannot delete the last Super Admin in the system.'));
  assert.ok(sql.includes('Cannot demote the last Super Admin in the system.'));
  assert.ok(sql.includes('revoke all on function public.manage_admin_account(uuid, text, text, text) from public, anon'));
  assert.ok(sql.includes('grant execute on function public.manage_admin_account(uuid, text, text, text) to authenticated'));
});

test('strictly enforces Preview vs Production mock rules and host validation on Workers', () => {
  // Local dev
  assert.equal(
    isMockFallbackAllowed({ ENVIRONMENT: 'development', ENABLE_MOCK_FALLBACK: 'true' }),
    true
  );
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'development', ENABLE_MOCK_FALLBACK: 'true' },
      'localhost'
    ),
    true
  );
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'development', ENABLE_MOCK_FALLBACK: 'false' },
      'localhost'
    ),
    false
  );

  // Approved Preview with mock enabled vs disabled
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'preview', ENABLE_MOCK_FALLBACK: 'true' },
      'branch-1.fuglu-collection.pages.dev'
    ),
    true
  );
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'preview', ENABLE_MOCK_FALLBACK: 'false' },
      'branch-1.fuglu-collection.pages.dev'
    ),
    false
  );

  // Production with all mock flags enabled
  assert.equal(isMockFallbackAllowed({ ENVIRONMENT: 'production' }), false);
  assert.equal(
    isMockFallbackAllowed(
      {
        ENVIRONMENT: 'production',
        ENABLE_MOCK_FALLBACK: 'true',
        APPROVED_PREVIEW_HOSTS: 'fuglucollection.com,branch-1.fuglu-collection.pages.dev',
      },
      'branch-1.fuglu-collection.pages.dev'
    ),
    false
  );
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'PRODUCTION', ENABLE_MOCK_FALLBACK: 'true' },
      'localhost'
    ),
    false
  );

  // Production hostname with Preview configuration
  assert.equal(
    isMockFallbackAllowed(
      {
        ENVIRONMENT: 'preview',
        ENABLE_MOCK_FALLBACK: 'true',
        APPROVED_PREVIEW_HOSTS: 'fuglucollection.com,www.fuglucollection.com',
      },
      'fuglucollection.com'
    ),
    false
  );
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'staging', ALLOWED_ORIGINS: 'https://fuglucollection.com', ENABLE_MOCK_FALLBACK: 'true' },
      'branch-1.fuglu-collection.pages.dev'
    ),
    false
  );

  // Unauthorized hostname
  assert.equal(
    isMockFallbackAllowed(
      { ENVIRONMENT: 'preview', ENABLE_MOCK_FALLBACK: 'true' },
      'evil-attacker.example.com'
    ),
    false
  );
});

test('mock-admin-token works ONLY on approved Preview hosts with mock enabled and is rejected on Production or unauthorized hosts', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const previewMockEnv: WorkerEnv = {
      ENVIRONMENT: 'preview',
      ENABLE_MOCK_FALLBACK: 'true',
      APPROVED_PREVIEW_HOSTS: 'preview-custom.fuglu.test',
    };

    // Approved *.pages.dev preview host + mock enabled -> allowed (200)
    const approvedRes = await handleWorkerRequest(
      new Request('https://branch-1.fuglu-collection.pages.dev/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-admin-token',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'List featured dresses',
        }),
      }),
      previewMockEnv
    );
    assert.equal(approvedRes.status, 200);

    // Production hostname hitting preview Worker -> rejected (401)
    const prodHostRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-admin-token',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'List featured dresses',
        }),
      }),
      previewMockEnv
    );
    assert.equal(prodHostRes.status, 401);

    // Approved host but production Origin header -> rejected (401)
    const prodOriginRes = await handleWorkerRequest(
      new Request('https://branch-1.fuglu-collection.pages.dev/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://www.fuglucollection.com',
          Authorization: 'Bearer mock-admin-token',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'List featured dresses',
        }),
      }),
      previewMockEnv
    );
    assert.equal(prodOriginRes.status, 401);

    // Unauthorized hostname -> rejected (401)
    const unauthHostRes = await handleWorkerRequest(
      new Request('https://unauthorized-host.example.com/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-admin-token',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'List featured dresses',
        }),
      }),
      previewMockEnv
    );
    assert.equal(unauthHostRes.status, 401);

    // Preview with mock disabled -> rejected (401)
    const disabledMockRes = await handleWorkerRequest(
      new Request('https://branch-1.fuglu-collection.pages.dev/api/agent-a', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-admin-token',
        },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'List featured dresses',
        }),
      }),
      { ENVIRONMENT: 'preview', ENABLE_MOCK_FALLBACK: 'false' }
    );
    assert.equal(disabledMockRes.status, 401);
  } finally {
    restoreFetch();
  }
});

test('enforces Cloudflare Turnstile fail-closed in production and validates tokens/hostnames on checkout and support tickets', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const validOrderPayload = {
      customerName: 'Turnstile Buyer',
      customerPhone: '01711555666',
      address: 'Road 7 Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      paymentMethod: 'cod',
      subtotalBDT: 4200,
      deliveryFeeBDT: 70,
      totalBDT: 4270,
      items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
    };

    // 1. Production with missing TURNSTILE_SECRET_KEY fails CLOSED (503)
    const prodNoSecretEnv: WorkerEnv = {
      ...makeProdEnv(),
      TURNSTILE_SECRET_KEY: '',
    };
    const noSecretOrder = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validOrderPayload, turnstileToken: 'valid-turnstile-token' }),
      }),
      prodNoSecretEnv
    );
    assert.equal(noSecretOrder.status, 503);

    const noSecretTicket = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/support/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Visitor',
          customerContact: '01711555666',
          question: 'Sizing help please',
          turnstileToken: 'valid-turnstile-token',
        }),
      }),
      prodNoSecretEnv
    );
    assert.equal(noSecretTicket.status, 503);

    // 2. Production with secret but missing token -> 403
    const prodEnv = makeProdEnv();
    const missingTokenRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validOrderPayload),
      }),
      prodEnv
    );
    assert.equal(missingTokenRes.status, 403);

    // 3. Expired/replayed token (timeout-or-duplicate) -> 403 on both checkout and support
    const expiredOrderRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validOrderPayload, turnstileToken: 'expired-turnstile-token' }),
      }),
      prodEnv
    );
    assert.equal(expiredOrderRes.status, 403);

    const invalidSupportRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/support/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Visitor',
          customerContact: '01711555666',
          question: 'Need sizing info',
          turnstileToken: 'bad-token',
        }),
      }),
      prodEnv
    );
    assert.equal(invalidSupportRes.status, 403);

    // 4. Token solved for wrong hostname -> 403
    const wrongHostRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validOrderPayload, turnstileToken: 'wrong-host-turnstile-token' }),
      }),
      prodEnv
    );
    assert.equal(wrongHostRes.status, 403);

    // 5. Valid token for matching hostname -> 201 on support ticket
    const validTicketRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/support/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Visitor',
          customerContact: '01711555666',
          question: 'Need sizing info for three piece',
          turnstileToken: 'valid-turnstile-token',
        }),
      }),
      prodEnv
    );
    assert.equal(validTicketRes.status, 201);

    // 6. Non-production Preview without TURNSTILE_SECRET_KEY allows checkout testing
    const previewNoTurnstileEnv: WorkerEnv = {
      ...makeProdEnv(),
      ENVIRONMENT: 'preview',
      TURNSTILE_SECRET_KEY: '',
    };
    const previewAllowed = await handleWorkerRequest(
      new Request('https://branch-1.fuglu-collection.pages.dev/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validOrderPayload, idempotencyKey: 'preview-no-turnstile' }),
      }),
      previewNoTurnstileEnv
    );
    assert.equal(previewAllowed.status, 201);
  } finally {
    restoreFetch();
  }
});

test('migration 007 closes admins_write RLS bypass, shares one advisory lock, guards last Super Admin by trigger, and secures support_tickets', () => {
  const migPath = path.resolve(process.cwd(), 'supabase/migrations/007_concurrent_admin_hardening.sql');
  const sql = fs.readFileSync(migPath, 'utf8');

  // Direct write bypass on public.admins dropped, select policy retained
  assert.ok(sql.includes('drop policy if exists "admins_write" on public.admins;'));
  assert.ok(sql.includes('create policy "admins_select" on public.admins'));

  // Super admin helper + single shared advisory lock across both RPCs and trigger
  assert.ok(sql.includes('create or replace function public.is_fuglu_super_admin()'));
  const lockCalls = sql.match(/pg_advisory_xact_lock\(hashtext\('fuglu_admin_rbac_mutation'\)\)/g) || [];
  assert.equal(lockCalls.length, 3);

  // Trigger protects last Super Admin on UPDATE/DELETE while permitting auth.users FK cascade cleanup
  assert.ok(sql.includes('create or replace function public.prevent_last_super_admin_removal()'));
  assert.ok(sql.includes('before update or delete on public.admins'));
  assert.ok(sql.includes('not exists (select 1 from auth.users where id = old.uid)'));

  // support_tickets direct REST bypass closed
  assert.ok(sql.includes('drop policy if exists "support_tickets_authenticated_create" on public.support_tickets;'));
  assert.ok(sql.includes('create policy "support_tickets_admin_insert" on public.support_tickets'));
});

test('supports guest checkout without authorization header while blocking admin access without credentials', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();

    // 1. Guest checkout with no Authorization header + valid Turnstile must succeed (201)
    const guestOrderRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/orders/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Customer',
          customerPhone: '01899112233',
          address: 'Road 12, Banani',
          city: 'Dhaka',
          shippingZone: 'dhaka',
          paymentMethod: 'cod',
          turnstileToken: 'valid-turnstile-token',
          subtotalBDT: 4200,
          deliveryFeeBDT: 70,
          totalBDT: 4270,
          items: [{ productId: 'prod-a', variantId: 'v1', quantity: 1 }],
        }),
      }),
      env
    );
    assert.equal(guestOrderRes.status, 201);
    const guestData = (await guestOrderRes.json()) as { ok: boolean; order: { orderNumber: string; totalBDT: number } };
    assert.equal(guestData.ok, true);
    assert.ok(guestData.order.orderNumber.startsWith('FC-'));
    assert.equal(guestData.order.totalBDT, 4270);

    // 2. Unauthenticated request to admin route must be rejected (401)
    const unauthAdminRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/admin/orders?page=1&limit=20', {
        method: 'GET',
      }),
      env
    );
    assert.equal(unauthAdminRes.status, 401);
  } finally {
    restoreFetch();
  }
});

test('serves robots.txt, sitemap.xml, and accurate health runtime model', async () => {
  const db = createSimDb();
  const restoreFetch = installFetchMock(db);
  try {
    const env = makeProdEnv();
    const robotsRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/robots.txt', { method: 'GET' }),
      env
    );
    assert.equal(robotsRes.status, 200);
    const robotsBody = await robotsRes.text();
    assert.ok(robotsBody.includes('Disallow: /admin'));
    assert.ok(robotsBody.includes('Sitemap: https://fuglucollection.com/sitemap.xml'));

    const sitemapRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/sitemap.xml', { method: 'GET' }),
      env
    );
    assert.equal(sitemapRes.status, 200);
    assert.ok((sitemapRes.headers.get('Content-Type') || '').includes('application/xml'));
    const xml = await sitemapRes.text();
    assert.ok(xml.includes('https://fuglucollection.com/shop'));

    const healthRes = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/health', { method: 'GET' }),
      env
    );
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { geminiModel?: string };
    assert.equal(healthJson.geminiModel, 'gemini-4-hydrogen');
  } finally {
    restoreFetch();
  }
});

test('blocks card payment submission when card merchant API is not configured and requires valid mobile payment ref', async () => {
  const { validatePaymentSubmission } = await import('./index');
  const cardBlocked = validatePaymentSubmission({
    paymentMethod: 'card',
    cmsPaymentConfig: {
      methods: {
        card: { apiConnectionStatus: 'not_configured', enabled: false },
      },
    },
  });
  assert.equal(cardBlocked.ok, false);

  const shortBkashRef = validatePaymentSubmission({
    paymentMethod: 'bkash',
    paymentReference: '12',
    cmsPaymentConfig: {
      methods: {
        bkash: { enabled: true },
      },
    },
  });
  assert.equal(shortBkashRef.ok, false);

  const validCod = validatePaymentSubmission({
    paymentMethod: 'cod',
    customerEmail: 'buyer@example.com',
    cmsPaymentConfig: {
      methods: {
        cod: { enabled: true },
      },
    },
  });
  assert.equal(validCod.ok, true);
});

test('Agent A validateAgentImageInput blocks SVG data URIs and local/SSRF URLs', async () => {
  const { validateAgentImageInput } = await import('./agentA');
  assert.equal(
    validateAgentImageInput({ imageBase64: 'data:image/svg+xml;base64,PHN2Zz4=' }).ok,
    false
  );
  assert.equal(
    validateAgentImageInput({ imageUrl: 'http://127.0.0.1/secret.png' }).ok,
    false
  );
  assert.equal(
    validateAgentImageInput({ imageUrl: 'https://cdn.fuglu.example/dress.webp' }).ok,
    true
  );
});

test('support ticket creation ignores forged body.customerUid when unauthenticated and Agent B honors Tier 1 fees', async () => {
  const db = createSimDb();
  let capturedTicketBody: Record<string, unknown> | null = null;
  const restoreFetch = installFetchMock(db);
  const mockedFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (new URL(urlStr).pathname === '/rest/v1/support_tickets' && init?.method === 'POST') {
      capturedTicketBody = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
      return new Response(null, { status: 201 });
    }
    return mockedFetch(input, init);
  }) as typeof fetch;

  try {
    const prodEnv = makeProdEnv();
    const res = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/support/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Guest Visitor',
          customerContact: '01711223344',
          customerUid: 'forged-victim-uid',
          question: 'Need sizing help for three piece',
          turnstileToken: 'valid-turnstile-token',
        }),
      }),
      prodEnv
    );
    assert.equal(res.status, 201);
    assert.ok(capturedTicketBody);
    assert.equal((capturedTicketBody as Record<string, unknown>).customer_uid, null);

    // Agent B Tier 1 uses dynamic CMS delivery fees instead of stale hardcoded values
    const tier1Res = await handleWorkerRequest(
      new Request('https://fuglucollection.com/api/agent-b', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'What is the delivery charge in Dhaka?',
          lang: 'en',
        }),
      }),
      prodEnv
    );
    assert.equal(tier1Res.status, 200);
    const tier1Json = (await tier1Res.json()) as { reply: string; tier1Matched: boolean };
    assert.equal(tier1Json.tier1Matched, true);
    assert.ok(tier1Json.reply.includes('70'));
    assert.ok(tier1Json.reply.includes('130'));
  } finally {
    restoreFetch();
  }
});


