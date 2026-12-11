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

export function isSafeMonetaryMatch(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0) return false;
  // Compare in cents/poisha (1/100 of BDT) to avoid floating-point inaccuracies
  return Math.abs(Math.round(a * 100) - Math.round(b * 100)) <= 1;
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

  // Database credentials required to persist payment transactions
  if (!hasSupabaseServiceRole(params.env)) {
    logWorkerEvent('error', 'sslcommerz_db_not_configured', {
      orderNumber: params.order.orderNumber,
    });
    return {
      ok: false,
      status: 503,
      configured: true,
      error: 'Database service role credentials are required to persist payment transactions.',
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

    const now = new Date().toISOString();

    // 1. Require a successfully persisted transaction row before returning gateway URL
    const ptxRes = await supabaseRestUpsert({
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
    });

    if (!ptxRes.ok) {
      logWorkerEvent('error', 'sslcommerz_tx_persist_failed', {
        orderNumber: params.order.orderNumber,
        tranId,
        error: ptxRes.error,
      });
      // Fail closed: do NOT redirect the customer if transaction persistence fails
      return {
        ok: false,
        status: 500,
        configured: true,
        error: `Failed to persist payment transaction: ${ptxRes.error || 'Database write error'}.`,
      };
    }

    // Link transaction to order in database
    const orderLinkRes = await supabaseRestUpdate({
      table: 'orders',
      filterQuery: `id=eq.${encodeURIComponent(params.order.id)}`,
      patch: {
        payment_gateway: 'sslcommerz',
        payment_tx_id: tranId,
        updated_at: now,
      },
      env: params.env,
    });

    if (!orderLinkRes.ok) {
      logWorkerEvent('error', 'sslcommerz_order_link_failed', {
        orderNumber: params.order.orderNumber,
        tranId,
        error: orderLinkRes.error,
      });
      // Fail closed: do NOT redirect if order linking fails
      return {
        ok: false,
        status: 500,
        configured: true,
        error: `Failed to link payment transaction to order: ${orderLinkRes.error || 'Database write error'}.`,
      };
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
  const buildRedirect = (orderNum: string, outcome: string) =>
    Response.redirect(
      `${appOrigin}/track?order=${encodeURIComponent(orderNum)}&payment=${encodeURIComponent(outcome)}`,
      302
    );

  if (!hasSupabaseServiceRole(env)) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Server database not configured.' }, { status: 503 })
      : buildRedirect('', 'error');
  }

  // 1. Require a valid tran_id in every callback
  if (!tranId) {
    logWorkerEvent('warn', 'sslcommerz_callback_missing_tran_id', { action });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Missing required tran_id parameter in callback.' }, { status: 400 })
      : buildRedirect('', 'failed');
  }

  // 2. Locate existing payment_transactions row by tran_id (NEVER rely on value_a or parsed order numbers)
  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `tran_id=eq.${encodeURIComponent(tranId)}`,
    env
  );

  if (!txRow) {
    logWorkerEvent('warn', 'sslcommerz_tx_not_found', { tranId, action });
    // Reject callback without changing any order
    return action === 'ipn'
      ? Response.json({ ok: false, error: `No matching transaction found for tran_id: ${tranId}` }, { status: 404 })
      : buildRedirect('', 'failed');
  }

  // Verify gateway field
  if (String(txRow.gateway || '').trim().toLowerCase() !== 'sslcommerz') {
    logWorkerEvent('warn', 'sslcommerz_tx_gateway_mismatch', { tranId, gateway: txRow.gateway });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Transaction gateway mismatch.' }, { status: 400 })
      : buildRedirect(String(txRow.order_number || ''), 'failed');
  }

  // Verify transaction currency in local DB
  if (String(txRow.currency || '').trim().toUpperCase() !== 'BDT') {
    logWorkerEvent('warn', 'sslcommerz_tx_currency_invalid', { tranId, currency: txRow.currency });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Invalid transaction currency in local record.' }, { status: 400 })
      : buildRedirect(String(txRow.order_number || ''), 'failed');
  }

  const txOrderId = String(txRow.order_id || '').trim();
  const txOrderNumber = String(txRow.order_number || '').trim().toUpperCase();

  if (!txOrderId || !txOrderNumber) {
    logWorkerEvent('warn', 'sslcommerz_tx_unlinked', { tranId });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Transaction is not properly linked to an order.' }, { status: 400 })
      : buildRedirect('', 'failed');
  }

  // Locate the corresponding database order by txRow.order_id
  const orderRow = await supabaseRestGetOne(
    'orders',
    `id=eq.${encodeURIComponent(txOrderId)}`,
    env
  );

  if (!orderRow) {
    logWorkerEvent('warn', 'sslcommerz_linked_order_not_found', { tranId, txOrderId, txOrderNumber });
    return action === 'ipn'
      ? Response.json({ ok: false, error: `Linked order not found for order_id: ${txOrderId}` }, { status: 404 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  const order = mapDbOrderRowToOrder(orderRow);
  const dbOrderNumber = order.orderNumber.trim().toUpperCase();

  // Verify order number linkage between transaction and database order
  if (dbOrderNumber !== txOrderNumber) {
    logWorkerEvent('warn', 'sslcommerz_order_number_linkage_mismatch', {
      tranId,
      txOrderNumber,
      dbOrderNumber,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Order number linkage mismatch between transaction and order.' }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  // If callback payload contains value_a, it must match the verified order number
  const callbackValueA = (payload.value_a || '').trim().toUpperCase();
  if (callbackValueA && callbackValueA !== txOrderNumber) {
    logWorkerEvent('warn', 'sslcommerz_callback_value_a_mismatch', {
      tranId,
      txOrderNumber,
      callbackValueA,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Callback value_a does not match transaction order number.' }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  // Verify transaction amount matches authoritative order total
  const txAmount = Number(txRow.amount_bdt || 0);
  const orderTotal = Number(order.totalBDT || 0);
  if (!isSafeMonetaryMatch(txAmount, orderTotal)) {
    logWorkerEvent('warn', 'sslcommerz_tx_amount_mismatch_order', {
      tranId,
      txAmount,
      orderTotal,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Transaction amount does not match authoritative order total.' }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  const now = new Date().toISOString();

  // 3. Handle fail and cancel callbacks
  if (action === 'fail' || action === 'cancel') {
    const isAlreadyVerified =
      String(txRow.status || '').trim().toLowerCase() === 'validated' ||
      order.paymentVerificationStatus === 'verified';

    // Do NOT downgrade a verified payment because a delayed fail/cancel callback arrives!
    if (isAlreadyVerified) {
      logWorkerEvent('info', 'sslcommerz_delayed_fail_cancel_ignored', {
        tranId,
        orderNumber: txOrderNumber,
        action,
        txStatus: txRow.status,
        orderVerificationStatus: order.paymentVerificationStatus,
      });
      return buildRedirect(txOrderNumber, 'success');
    }

    const newTxStatus = action === 'cancel' ? 'cancelled' : 'failed';
    const txUpdateRes = await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
      patch: {
        status: newTxStatus,
        gateway_response_json: payload,
        updated_at: now,
      },
      env,
    });
    if (!txUpdateRes.ok) {
      logWorkerEvent('error', 'sslcommerz_fail_tx_update_failed', { tranId, error: txUpdateRes.error });
      return buildRedirect(txOrderNumber, 'error');
    }

    const orderUpdateRes = await supabaseRestUpdate({
      table: 'orders',
      filterQuery: `id=eq.${encodeURIComponent(order.id)}`,
      patch: {
        payment_verification_status: 'failed',
        updated_at: now,
      },
      env,
    });
    if (!orderUpdateRes.ok) {
      logWorkerEvent('error', 'sslcommerz_fail_order_update_failed', { orderId: order.id, error: orderUpdateRes.error });
      return buildRedirect(txOrderNumber, 'error');
    }

    return buildRedirect(txOrderNumber, action === 'cancel' ? 'cancelled' : 'failed');
  }

  // 4. Handle success and IPN callbacks
  if (!cfg.configured) {
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'SSLCommerz credentials missing.' }, { status: 503 })
      : buildRedirect(txOrderNumber, 'error');
  }

  const valId = (payload.val_id || '').trim();
  if (!valId) {
    logWorkerEvent('warn', 'sslcommerz_callback_missing_val_id', { tranId, action });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Missing required val_id parameter in callback.' }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  // Safe idempotency: if already validated and verified, deduplicate cleanly without re-dispatching CAPI/email
  const isAlreadyValidated =
    String(txRow.status || '').trim().toLowerCase() === 'validated' &&
    order.paymentVerificationStatus === 'verified';

  if (isAlreadyValidated) {
    logWorkerEvent('info', 'sslcommerz_callback_already_validated', {
      tranId,
      orderNumber: txOrderNumber,
    });
    return action === 'ipn'
      ? Response.json({ ok: true, deduplicated: true, orderNumber: txOrderNumber, status: 'validated' })
      : buildRedirect(txOrderNumber, 'success');
  }

  // Ineligible order state check: do NOT overwrite cancelled or refunded orders
  const ineligibleOrderStatuses = new Set(['cancelled', 'refunded']);
  if (ineligibleOrderStatuses.has(String(order.status || '').trim().toLowerCase())) {
    logWorkerEvent('warn', 'sslcommerz_order_ineligible_for_verification', {
      tranId,
      orderNumber: txOrderNumber,
      status: order.status,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: `Order is in an ineligible status: ${order.status}` }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  // Query SSLCommerz validation API
  const validateUrl =
    `${cfg.baseUrl}/validator/api/validationserverAPI.php` +
    `?val_id=${encodeURIComponent(valId)}` +
    `&store_id=${encodeURIComponent(env.SSLCZ_STORE_ID!.trim())}` +
    `&store_passwd=${encodeURIComponent(env.SSLCZ_STORE_PASSWD!.trim())}` +
    `&format=json`;

  const valRes = await fetchWithTimeout(validateUrl, { method: 'GET' }, 10000).catch(() => null);
  if (!valRes || !valRes.ok) {
    logWorkerEvent('warn', 'sslcommerz_validation_unreachable', { tranId, valId });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'SSLCommerz validation API unreachable.' }, { status: 502 })
      : buildRedirect(txOrderNumber, 'failed');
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

  // Validate SSLCommerz validation response:
  // Requirement 1: Status must be VALID or VALIDATED
  const validStatuses = new Set(['VALID', 'VALIDATED']);
  const valStatus = String(valData.status || '').trim().toUpperCase();
  const verifiedStatus = validStatuses.has(valStatus);

  // Requirement 2: tran_id must exactly match callback tranId AND persisted txRow tran_id
  const valTranId = String(valData.tran_id || '').trim();
  const tranIdMatches = valTranId === tranId && valTranId === String(txRow.tran_id || '').trim();

  // Requirement 3: val_id consistency
  const responseValId = String(valData.val_id || '').trim();
  const valIdMatches = !responseValId || responseValId === valId;

  // Requirement 4: Currency must be BDT
  const valCurrency = String(valData.currency_type || valData.currency || '').trim().toUpperCase();
  const verifiedCurrency = valCurrency === 'BDT';

  // Requirement 5: Validated amount must match both persisted transaction amount and authoritative order total
  const paidAmount = Number(valData.amount || 0);
  const amountMatchesTx = isSafeMonetaryMatch(paidAmount, txAmount);
  const amountMatchesOrder = isSafeMonetaryMatch(paidAmount, orderTotal);

  if (!verifiedStatus || !tranIdMatches || !valIdMatches || !verifiedCurrency || !amountMatchesTx || !amountMatchesOrder) {
    const mismatchReason = !verifiedStatus
      ? `invalid_gateway_status_${valStatus || 'empty'}`
      : !tranIdMatches
        ? 'tran_id_mismatch'
        : !valIdMatches
          ? 'val_id_mismatch'
          : !verifiedCurrency
            ? 'currency_mismatch'
            : !amountMatchesTx
              ? 'tx_amount_mismatch'
              : 'order_amount_mismatch';

    logWorkerEvent('warn', 'sslcommerz_validation_rejected', {
      orderNumber: txOrderNumber,
      tranId,
      valId,
      valTranId,
      mismatchReason,
      paidAmount,
      txAmount,
      orderTotal,
      currency: valCurrency,
      status: valStatus,
    });

    // Record failure status on transaction
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
      patch: {
        status: mismatchReason,
        val_id: valId,
        gateway_response_json: valData,
        updated_at: now,
      },
      env,
    }).catch(() => undefined);

    return action === 'ipn'
      ? Response.json({ ok: false, error: `Validation rejected: ${mismatchReason}` }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  // 5. Fail-closed payment state updates
  // Step A: Update payment_transactions to 'validated'
  const txUpdateRes = await supabaseRestUpdate({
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
  });

  if (!txUpdateRes.ok) {
    logWorkerEvent('error', 'sslcommerz_tx_validated_update_failed', {
      tranId,
      orderNumber: txOrderNumber,
      error: txUpdateRes.error,
    });
    // Fail closed: do NOT mark order verified, do NOT dispatch CAPI or email
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Database update failed for payment transaction.' }, { status: 500 })
      : buildRedirect(txOrderNumber, 'error');
  }

  // Step B: Update orders to 'verified'
  const nextOrderStatus = order.status === 'pending' ? 'confirmed' : order.status;
  const orderUpdateRes = await supabaseRestUpdate({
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
    returnRepresentation: true,
  });

  if (!orderUpdateRes.ok || (orderUpdateRes.affectedRows !== undefined && orderUpdateRes.affectedRows === 0)) {
    logWorkerEvent('error', 'sslcommerz_order_verification_update_failed', {
      orderId: order.id,
      orderNumber: txOrderNumber,
      error: orderUpdateRes.error || 'Zero rows affected',
    });
    // Fail closed: do NOT dispatch CAPI or email
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Database update failed for order payment verification.' }, { status: 500 })
      : buildRedirect(txOrderNumber, 'error');
  }

  // Step C: ONLY after both database updates succeed, dispatch Purchase CAPI and email
  const updatedOrder: Order = {
    ...order,
    status: nextOrderStatus,
    paymentVerificationStatus: 'verified',
    paymentGateway: 'sslcommerz',
    paymentTxId: valData.val_id || valId,
    paymentReference: valData.bank_tran_id || valData.val_id || valId,
    paidAt: now,
  };

  await Promise.allSettled([
    dispatchAuthoritativePurchaseCapi({
      order: updatedOrder,
      eventSourceUrl: `${appOrigin}/track?order=${encodeURIComponent(order.orderNumber)}`,
      env,
    }),
    dispatchTransactionalEmail({
      template: 'payment_confirmed',
      order: updatedOrder,
      appUrl: appOrigin,
      env,
    }),
  ]);

  logWorkerEvent('info', 'sslcommerz_payment_verified', {
    orderNumber: txOrderNumber,
    tranId,
    valId: valData.val_id || valId,
    amountBDT: orderTotal,
  });

  return action === 'ipn'
    ? Response.json({ ok: true, status: 'validated', orderNumber: txOrderNumber, valId: valData.val_id || valId })
    : buildRedirect(txOrderNumber, 'success');
}
