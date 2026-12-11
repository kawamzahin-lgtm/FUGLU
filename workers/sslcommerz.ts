import type { Order } from '../src/lib/commerce';
import { dispatchTransactionalEmail } from './emailService';
import { dispatchAuthoritativePurchaseCapi } from './metaCapi';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestUpdate,
  supabaseRestUpsert,
  type WorkerEnv,
} from './supabaseAuth';

export interface SslCommerzStatus {
  configured: boolean;
  sandbox: boolean;
  baseUrl: string;
}

export function getSslCommerzConfigStatus(env: WorkerEnv): SslCommerzStatus {
  const storeId = (env.SSLCZ_STORE_ID || '').trim();
  const storePasswd = (env.SSLCZ_STORE_PASSWD || '').trim();
  const sandbox = (env.SSLCZ_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const baseUrl = sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
  return {
    configured: Boolean(storeId && storePasswd),
    sandbox,
    baseUrl,
  };
}

function mapDbOrderRowToOrder(row: Record<string, unknown>): Order {
  return {
    id: String(row.id || ''),
    orderNumber: String(row.order_number || ''),
    invoiceNumber:
      typeof row.invoice_number === 'string' && row.invoice_number
        ? row.invoice_number
        : `INV-${String(row.order_number || '')}`,
    customerUid: typeof row.customer_uid === 'string' ? row.customer_uid : null,
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    customerEmail: typeof row.customer_email === 'string' ? row.customer_email : undefined,
    address: String(row.address || ''),
    city: String(row.city || ''),
    shippingZone: row.shipping_zone === 'outside_dhaka' ? 'outside_dhaka' : 'dhaka',
    items: Array.isArray(row.items) ? (row.items as Order['items']) : [],
    subtotalBDT: Number(row.subtotal_bdt || 0),
    discountBDT: Number(row.discount_bdt || 0),
    promoCode: typeof row.promo_code === 'string' ? row.promo_code : undefined,
    deliveryFeeBDT: Number(row.delivery_fee_bdt || 0),
    totalBDT: Number(row.total_bdt || 0),
    paymentMethod: (String(row.payment_method || 'card') as Order['paymentMethod']),
    paymentReference:
      typeof row.payment_reference === 'string' ? row.payment_reference : undefined,
    paymentVerificationStatus: String(
      row.payment_verification_status || 'awaiting_gateway'
    ) as Order['paymentVerificationStatus'],
    paymentGateway: typeof row.payment_gateway === 'string' ? row.payment_gateway : undefined,
    paymentTxId: typeof row.payment_tx_id === 'string' ? row.payment_tx_id : undefined,
    paidAt: typeof row.paid_at === 'string' ? row.paid_at : undefined,
    status: String(row.status || 'pending') as Order['status'],
    notes: typeof row.notes === 'string' ? row.notes : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function initiateSslCommerzSession(params: {
  order: Order;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<
  | { ok: true; gatewayUrl: string; tranId: string; sessionKey: string; sandbox: boolean }
  | { ok: false; status: number; configured: boolean; error: string }
> {
  const cfg = getSslCommerzConfigStatus(params.env);
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      configured: false,
      error:
        'SSLCommerz credentials (SSLCZ_STORE_ID / SSLCZ_STORE_PASSWD) are not configured on the server.',
    };
  }

  const origin = (params.appOrigin || params.env.APP_URL || '').trim().replace(/\/+$/, '');
  const tranId = `${params.order.orderNumber}-${Date.now().toString(36).toUpperCase()}`;

  const form = new URLSearchParams();
  form.set('store_id', params.env.SSLCZ_STORE_ID!.trim());
  form.set('store_passwd', params.env.SSLCZ_STORE_PASSWD!.trim());
  form.set('total_amount', String(Math.round(params.order.totalBDT)));
  form.set('currency', 'BDT');
  form.set('tran_id', tranId);
  form.set('success_url', `${origin}/api/payments/sslcommerz/success`);
  form.set('fail_url', `${origin}/api/payments/sslcommerz/fail`);
  form.set('cancel_url', `${origin}/api/payments/sslcommerz/cancel`);
  form.set('ipn_url', `${origin}/api/payments/sslcommerz/ipn`);
  form.set('shipping_method', 'Courier');
  form.set('num_of_item', String(Math.max(1, (params.order.items || []).length)));
  form.set(
    'product_name',
    (params.order.items || [])
      .map((i) => i.titleEn)
      .slice(0, 3)
      .join(', ') || `FUGLU Order ${params.order.orderNumber}`
  );
  form.set('product_category', 'Fashion & Boutique');
  form.set('product_profile', 'physical-goods');
  form.set('cus_name', params.order.customerName);
  form.set('cus_email', params.order.customerEmail || 'concierge@fuglucollection.com');
  form.set('cus_add1', params.order.address);
  form.set('cus_city', params.order.city);
  form.set('cus_postcode', '1000');
  form.set('cus_country', 'Bangladesh');
  form.set('cus_phone', params.order.customerPhone);
  form.set('ship_name', params.order.customerName);
  form.set('ship_add1', params.order.address);
  form.set('ship_city', params.order.city);
  form.set('ship_postcode', '1000');
  form.set('ship_country', 'Bangladesh');
  form.set('value_a', params.order.orderNumber);

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/gwprocess/v4/api.php`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      },
      10000
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      failedreason?: string;
      GatewayPageURL?: string;
      sessionkey?: string;
    };

    if (!res.ok || data.status !== 'SUCCESS' || !data.GatewayPageURL) {
      logWorkerEvent('warn', 'sslcommerz_session_init_failed', {
        orderNumber: params.order.orderNumber,
        reason: data.failedreason || res.statusText,
      });
      return {
        ok: false,
        status: 502,
        configured: true,
        error: data.failedreason || 'SSLCommerz session initiation failed.',
      };
    }

    if (hasSupabaseServiceRole(params.env)) {
      const now = new Date().toISOString();
      await supabaseRestUpsert({
        table: 'payment_transactions',
        row: {
          id: `ptx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          order_id: params.order.id,
          order_number: params.order.orderNumber,
          gateway: 'sslcommerz',
          tran_id: tranId,
          amount_bdt: Math.round(params.order.totalBDT),
          currency: 'BDT',
          status: 'initiated',
          session_key: data.sessionkey || null,
          gateway_response_json: data,
          created_at: now,
          updated_at: now,
        },
        env: params.env,
      }).catch(() => undefined);

      await supabaseRestUpdate({
        table: 'orders',
        filterQuery: `id=eq.${encodeURIComponent(params.order.id)}`,
        patch: {
          payment_gateway: 'sslcommerz',
          payment_tx_id: tranId,
          updated_at: now,
        },
        env: params.env,
      }).catch(() => undefined);
    }

    return {
      ok: true,
      gatewayUrl: data.GatewayPageURL,
      tranId,
      sessionKey: data.sessionkey || '',
      sandbox: cfg.sandbox,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      configured: true,
      error: err instanceof Error ? err.message : 'SSLCommerz gateway timeout.',
    };
  }
}

async function parseCallbackPayload(request: Request): Promise<Record<string, string>> {
  const url = new URL(request.url);
  const out: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    out[k] = v;
  });

  if (request.method === 'POST') {
    const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
    const raw = await request.text().catch(() => '');
    if (raw) {
      if (contentType.includes('application/json')) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          for (const [k, v] of Object.entries(parsed)) {
            if (v !== undefined && v !== null) out[k] = String(v);
          }
        } catch {
          // ignore invalid json
        }
      } else {
        const sp = new URLSearchParams(raw);
        sp.forEach((v, k) => {
          out[k] = v;
        });
      }
    }
  }
  return out;
}

export async function handleSslCommerzCallback(
  request: Request,
  action: 'success' | 'fail' | 'cancel' | 'ipn',
  env: WorkerEnv
): Promise<Response> {
  const cfg = getSslCommerzConfigStatus(env);
  const appOrigin = (env.APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
  const payload = await parseCallbackPayload(request);

  const tranId = (payload.tran_id || '').trim();
  const valId = (payload.val_id || '').trim();
  const extractedOrderNum =
    (payload.value_a || '').trim().toUpperCase() ||
    (/^([A-Z0-9-]+?)(?:-[A-Z0-9]+)?$/.exec(tranId)?.[1] || '');

  const buildRedirect = (orderNum: string, outcome: string) =>
    Response.redirect(
      `${appOrigin}/track?order=${encodeURIComponent(orderNum)}&payment=${encodeURIComponent(outcome)}`,
      302
    );

  if (!hasSupabaseServiceRole(env)) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Server database not configured.' }, { status: 503 })
      : buildRedirect(extractedOrderNum, 'error');
  }

  let txRow = tranId
    ? await supabaseRestGetOne('payment_transactions', `tran_id=eq.${encodeURIComponent(tranId)}`, env)
    : null;
  const orderNumber = String(txRow?.order_number || extractedOrderNum || '').toUpperCase();

  if (!orderNumber) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Missing order or transaction identifier.' }, { status: 400 })
      : buildRedirect('', 'failed');
  }

  const orderRow = await supabaseRestGetOne('orders', `order_number=eq.${encodeURIComponent(orderNumber)}`, env);
  if (!orderRow) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Order not found.' }, { status: 404 })
      : buildRedirect(orderNumber, 'failed');
  }

  const order = mapDbOrderRowToOrder(orderRow);
  const now = new Date().toISOString();

  if (action === 'fail' || action === 'cancel') {
    const newTxStatus = action === 'cancel' ? 'cancelled' : 'failed';
    if (txRow && txRow.status !== 'validated') {
      await supabaseRestUpdate({
        table: 'payment_transactions',
        filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
        patch: {
          status: newTxStatus,
          gateway_response_json: payload,
          updated_at: now,
        },
        env,
      }).catch(() => undefined);
    }
    if (order.paymentVerificationStatus !== 'verified') {
      await supabaseRestUpdate({
        table: 'orders',
        filterQuery: `id=eq.${encodeURIComponent(order.id)}`,
        patch: {
          payment_verification_status: 'failed',
          updated_at: now,
        },
        env,
      }).catch(() => undefined);
    }
    return buildRedirect(orderNumber, action === 'cancel' ? 'cancelled' : 'failed');
  }

  // Success or IPN -> MUST verify via SSLCommerz Validation API
  if (!cfg.configured) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'SSLCommerz credentials missing.' }, { status: 503 })
      : buildRedirect(orderNumber, 'error');
  }

  if (!valId) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Missing val_id for validation.' }, { status: 400 })
      : buildRedirect(orderNumber, 'failed');
  }

  // Idempotency check if already validated
  if (txRow?.status === 'validated' || order.paymentVerificationStatus === 'verified') {
    return action === 'ipn'
      ? Response.json({ ok: true, deduplicated: true, orderNumber })
      : buildRedirect(orderNumber, 'success');
  }

  const validateUrl =
    `${cfg.baseUrl}/validator/api/validationserverAPI.php` +
    `?val_id=${encodeURIComponent(valId)}` +
    `&store_id=${encodeURIComponent(env.SSLCZ_STORE_ID!.trim())}` +
    `&store_passwd=${encodeURIComponent(env.SSLCZ_STORE_PASSWD!.trim())}` +
    `&format=json`;

  const valRes = await fetchWithTimeout(validateUrl, { method: 'GET' }, 10000).catch(() => null);
  if (!valRes || !valRes.ok) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'SSLCommerz validation API unreachable.' }, { status: 502 })
      : buildRedirect(orderNumber, 'failed');
  }

  const valData = (await valRes.json().catch(() => ({}))) as {
    status?: string;
    tran_id?: string;
    val_id?: string;
    amount?: string | number;
    currency_type?: string;
    currency?: string;
    bank_tran_id?: string;
  };

  const validStatuses = new Set(['VALID', 'VALIDATED']);
  const verifiedStatus = validStatuses.has(String(valData.status || '').toUpperCase());
  const verifiedCurrency =
    String(valData.currency_type || valData.currency || '').toUpperCase() === 'BDT';
  const paidAmount = Number(valData.amount || 0);
  const expectedAmount = Number(order.totalBDT || 0);
  const amountMatches =
    Number.isFinite(paidAmount) && Math.abs(paidAmount - expectedAmount) < 1;

  if (!verifiedStatus || !verifiedCurrency || !amountMatches) {
    const mismatchStatus = !verifiedCurrency
      ? 'currency_mismatch'
      : !amountMatches
        ? 'amount_mismatch'
        : 'failed';
    logWorkerEvent('warn', 'sslcommerz_validation_rejected', {
      orderNumber,
      tranId,
      mismatchStatus,
      paidAmount,
      expectedAmount,
      currency: valData.currency_type || valData.currency,
    });

    if (txRow) {
      await supabaseRestUpdate({
        table: 'payment_transactions',
        filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
        patch: {
          status: mismatchStatus,
          val_id: valId,
          gateway_response_json: valData,
          updated_at: now,
        },
        env,
      }).catch(() => undefined);
    }

    return action === 'ipn'
      ? Response.json({ ok: false, error: `Validation rejected: ${mismatchStatus}` }, { status: 400 })
      : buildRedirect(orderNumber, 'failed');
  }

  // Persist verified payment transaction & mark order paid/confirmed
  if (txRow) {
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
      patch: {
        status: 'validated',
        val_id: valData.val_id || valId,
        bank_tran_id: valData.bank_tran_id || null,
        gateway_response_json: valData,
        verified_at: now,
        updated_at: now,
      },
      env,
    }).catch(() => undefined);
  }

  const nextOrderStatus = order.status === 'pending' ? 'confirmed' : order.status;
  await supabaseRestUpdate({
    table: 'orders',
    filterQuery: `id=eq.${encodeURIComponent(order.id)}`,
    patch: {
      payment_verification_status: 'verified',
      payment_gateway: 'sslcommerz',
      payment_tx_id: valData.val_id || valId,
      payment_reference: valData.bank_tran_id || valData.val_id || valId,
      paid_at: now,
      status: nextOrderStatus,
      updated_at: now,
    },
    env,
  }).catch(() => undefined);

  await Promise.allSettled([
    dispatchAuthoritativePurchaseCapi({
      order,
      eventSourceUrl: `${appOrigin}/track?order=${encodeURIComponent(order.orderNumber)}`,
      env,
    }),
    dispatchTransactionalEmail({
      template: 'payment_confirmed',
      order: {
        ...order,
        status: nextOrderStatus,
        paymentVerificationStatus: 'verified',
        paymentTxId: valData.val_id || valId,
      },
      appUrl: appOrigin,
      env,
    }),
  ]);

  logWorkerEvent('info', 'sslcommerz_payment_verified', {
    orderNumber,
    tranId,
    valId: valData.val_id || valId,
    amountBDT: expectedAmount,
  });

  return action === 'ipn'
    ? Response.json({ ok: true, status: 'validated', orderNumber, valId: valData.val_id || valId })
    : buildRedirect(orderNumber, 'success');
}
