import type { Order } from '../src/lib/commerce';
import { purgeStorefrontCaches } from './cacheHelper';
import { dispatchTransactionalEmail } from './emailService';
import { dispatchAuthoritativePurchaseCapi } from './metaCapi';
import { mapDbOrderRowToOrder } from './payments/types';
import { dispatchTransactionalSms } from './smsService';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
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

  // Lifecycle guard: never start a payment session for cancelled, already-verified, or refunded orders
  if (
    params.order.status === 'cancelled' ||
    params.order.paymentVerificationStatus === 'verified' ||
    params.order.paymentVerificationStatus === 'refunded'
  ) {
    return {
      ok: false,
      status: 409,
      configured: true,
      error: `Cannot initiate SSLCommerz session for order in status "${params.order.status}" (${params.order.paymentVerificationStatus}).`,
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
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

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
        expires_at: expiresAt,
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
      return {
        ok: false,
        status: 500,
        configured: true,
        error: `Failed to persist payment transaction: ${ptxRes.error || 'Database write error'}.`,
      };
    }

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

async function finalizeSslCommerzVerifiedOrder(params: {
  order: Order;
  txRow: Record<string, unknown>;
  tranId: string;
  valId: string;
  bankTranId?: string;
  gatewayPayload: Record<string, unknown>;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<{ ok: true; order: Order } | { ok: false; error: string }> {
  const { order, tranId, valId, bankTranId, gatewayPayload, appOrigin, env } = params;
  const now = new Date().toISOString();

  const txUpdateRes = await supabaseRestUpdate({
    table: 'payment_transactions',
    filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
    patch: {
      status: 'validated',
      val_id: valId,
      bank_tran_id: bankTranId || null,
      gateway_tx_id: bankTranId || valId,
      gateway_response_json: gatewayPayload,
      verified_at: now,
      updated_at: now,
    },
    env,
  });

  if (!txUpdateRes.ok) {
    return { ok: false, error: txUpdateRes.error || 'Database update failed for payment transaction.' };
  }

  const nextOrderStatus = order.status === 'pending' ? 'confirmed' : order.status;
  const orderUpdateRes = await supabaseRestUpdate({
    table: 'orders',
    filterQuery: `id=eq.${encodeURIComponent(order.id)}`,
    patch: {
      payment_verification_status: 'verified',
      payment_gateway: 'sslcommerz',
      payment_tx_id: valId,
      payment_reference: bankTranId || valId,
      paid_at: now,
      status: nextOrderStatus,
      updated_at: now,
    },
    env,
    returnRepresentation: true,
  });

  if (!orderUpdateRes.ok || (orderUpdateRes.affectedRows !== undefined && orderUpdateRes.affectedRows === 0)) {
    return { ok: false, error: orderUpdateRes.error || 'Database update failed for order verification.' };
  }

  const updatedOrder: Order = {
    ...order,
    status: nextOrderStatus,
    paymentVerificationStatus: 'verified',
    paymentGateway: 'sslcommerz',
    paymentTxId: valId,
    paymentReference: bankTranId || valId,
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
    dispatchTransactionalSms({
      template: 'payment_confirmed',
      order: updatedOrder,
      appUrl: appOrigin,
      env,
    }),
  ]);

  return { ok: true, order: updatedOrder };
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

  if (!tranId) {
    logWorkerEvent('warn', 'sslcommerz_callback_missing_tran_id', { action });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Missing required tran_id parameter in callback.' }, { status: 400 })
      : buildRedirect('', 'failed');
  }

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `tran_id=eq.${encodeURIComponent(tranId)}`,
    env
  );

  if (!txRow) {
    logWorkerEvent('warn', 'sslcommerz_tx_not_found', { tranId, action });
    return action === 'ipn'
      ? Response.json({ ok: false, error: `No matching transaction found for tran_id: ${tranId}` }, { status: 404 })
      : buildRedirect('', 'failed');
  }

  if (String(txRow.gateway || '').trim().toLowerCase() !== 'sslcommerz') {
    logWorkerEvent('warn', 'sslcommerz_tx_gateway_mismatch', { tranId, gateway: txRow.gateway });
    return action === 'ipn'
      ? Response.json({ ok: false, error: 'Transaction gateway mismatch.' }, { status: 400 })
      : buildRedirect(String(txRow.order_number || ''), 'failed');
  }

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

  // Fail & cancel callbacks
  if (action === 'fail' || action === 'cancel') {
    const isAlreadyVerified =
      String(txRow.status || '').trim().toLowerCase() === 'validated' ||
      order.paymentVerificationStatus === 'verified' ||
      order.paymentVerificationStatus === 'refunded';

    if (isAlreadyVerified) {
      logWorkerEvent('info', 'sslcommerz_delayed_fail_cancel_ignored', {
        tranId,
        orderNumber: txOrderNumber,
        action,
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

    const atomicCancelRes = await supabaseServiceRpc<{ ok?: boolean; stockRestored?: boolean }>(
      'update_order_status_atomic',
      {
        p_order_id: order.id,
        p_order_number: txOrderNumber,
        p_status: 'cancelled',
        p_payment_verification_status: 'failed',
      },
      env,
      12000
    );
    if (!atomicCancelRes.ok) {
      logWorkerEvent('error', 'sslcommerz_fail_order_update_failed', {
        orderId: order.id,
        error: atomicCancelRes.error,
      });
      return buildRedirect(txOrderNumber, 'error');
    }

    if (atomicCancelRes.data?.stockRestored) {
      await purgeStorefrontCaches();
      logWorkerEvent('info', 'sslcommerz_fail_cancel_stock_restored', {
        orderNumber: txOrderNumber,
        action,
      });
    }

    const failedOrder: Order = {
      ...order,
      status: 'cancelled',
      paymentVerificationStatus: 'failed',
    };
    await Promise.allSettled([
      dispatchTransactionalEmail({
        template: 'payment_failed',
        order: failedOrder,
        appUrl: appOrigin,
        env,
      }),
      dispatchTransactionalSms({
        template: 'payment_failed',
        order: failedOrder,
        appUrl: appOrigin,
        env,
      }),
    ]);

    return buildRedirect(txOrderNumber, action === 'cancel' ? 'cancelled' : 'failed');
  }

  // Success & IPN callbacks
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

  const ineligibleOrderStatuses = new Set(['cancelled', 'refunded']);
  if (
    ineligibleOrderStatuses.has(String(order.status || '').trim().toLowerCase()) ||
    order.paymentVerificationStatus === 'refunded'
  ) {
    logWorkerEvent('warn', 'sslcommerz_order_ineligible_for_verification', {
      tranId,
      orderNumber: txOrderNumber,
      status: order.status,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: `Order is in an ineligible status: ${order.status}` }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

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

  const validStatuses = new Set(['VALID', 'VALIDATED']);
  const valStatus = String(valData.status || '').trim().toUpperCase();
  const verifiedStatus = validStatuses.has(valStatus);

  const valTranId = String(valData.tran_id || '').trim();
  const tranIdMatches = valTranId === tranId && valTranId === String(txRow.tran_id || '').trim();

  const responseValId = String(valData.val_id || '').trim();
  const valIdMatches = !responseValId || responseValId === valId;

  const valCurrency = String(valData.currency_type || valData.currency || '').trim().toUpperCase();
  const verifiedCurrency = valCurrency === 'BDT';

  const paidAmount = Number(valData.amount || 0);
  const amountMatchesTx = isSafeMonetaryMatch(paidAmount, txAmount);
  const amountMatchesOrder = isSafeMonetaryMatch(paidAmount, orderTotal);

  if (
    !verifiedStatus ||
    !tranIdMatches ||
    !valIdMatches ||
    !verifiedCurrency ||
    !amountMatchesTx ||
    !amountMatchesOrder
  ) {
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

    const dbTxStatus: 'currency_mismatch' | 'amount_mismatch' | 'failed' = !verifiedCurrency
      ? 'currency_mismatch'
      : !amountMatchesTx || !amountMatchesOrder
        ? 'amount_mismatch'
        : 'failed';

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

    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
      patch: {
        status: dbTxStatus,
        val_id: valId,
        gateway_response_json: { ...valData, mismatchReason },
        updated_at: now,
      },
      env,
    }).catch(() => undefined);

    return action === 'ipn'
      ? Response.json({ ok: false, error: `Validation rejected: ${mismatchReason}` }, { status: 400 })
      : buildRedirect(txOrderNumber, 'failed');
  }

  const finalRes = await finalizeSslCommerzVerifiedOrder({
    order,
    txRow,
    tranId,
    valId: valData.val_id || valId,
    bankTranId: valData.bank_tran_id,
    gatewayPayload: valData as Record<string, unknown>,
    appOrigin,
    env,
  });

  if (!finalRes.ok) {
    logWorkerEvent('error', 'sslcommerz_finalize_failed', {
      orderNumber: txOrderNumber,
      tranId,
      error: finalRes.error,
    });
    return action === 'ipn'
      ? Response.json({ ok: false, error: finalRes.error }, { status: 500 })
      : buildRedirect(txOrderNumber, 'error');
  }

  logWorkerEvent('info', 'sslcommerz_payment_verified', {
    orderNumber: txOrderNumber,
    tranId,
    valId: valData.val_id || valId,
    amountBDT: orderTotal,
  });

  return action === 'ipn'
    ? Response.json({
        ok: true,
        status: 'validated',
        orderNumber: txOrderNumber,
        valId: valData.val_id || valId,
      })
    : buildRedirect(txOrderNumber, 'success');
}

export async function querySslCommerzTransaction(
  tranId: string,
  env: WorkerEnv
): Promise<
  | {
      ok: true;
      elements: Array<{
        status?: string;
        tran_id?: string;
        val_id?: string;
        bank_tran_id?: string;
        amount?: string | number;
        currency_type?: string;
        currency?: string;
      }>;
      raw: Record<string, unknown>;
    }
  | { ok: false; status: number; error: string }
> {
  const cfg = getSslCommerzConfigStatus(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'SSLCommerz credentials are not configured.' };
  }

  const queryUrl =
    `${cfg.baseUrl}/validator/api/merchantTransIDvalidationAPI.php` +
    `?tran_id=${encodeURIComponent(tranId)}` +
    `&store_id=${encodeURIComponent(env.SSLCZ_STORE_ID!.trim())}` +
    `&store_passwd=${encodeURIComponent(env.SSLCZ_STORE_PASSWD!.trim())}` +
    `&v=1&format=json`;

  const res = await fetchWithTimeout(queryUrl, { method: 'GET' }, 10000).catch(() => null);
  if (!res || !res.ok) {
    return { ok: false, status: 502, error: 'SSLCommerz transaction query API unreachable.' };
  }

  const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const elements = Array.isArray(raw.element)
    ? (raw.element as Array<Record<string, unknown>>)
    : raw.tran_id
      ? [raw]
      : [];

  return {
    ok: true,
    elements: elements.map((el) => ({
      status: typeof el.status === 'string' ? el.status : undefined,
      tran_id: typeof el.tran_id === 'string' ? el.tran_id : undefined,
      val_id: typeof el.val_id === 'string' ? el.val_id : undefined,
      bank_tran_id: typeof el.bank_tran_id === 'string' ? el.bank_tran_id : undefined,
      amount:
        typeof el.amount === 'string' || typeof el.amount === 'number' ? el.amount : undefined,
      currency_type: typeof el.currency_type === 'string' ? el.currency_type : undefined,
      currency: typeof el.currency === 'string' ? el.currency : undefined,
    })),
    raw,
  };
}

export async function reconcileSslCommerzTransaction(params: {
  tranId: string;
  env: WorkerEnv;
  appOrigin: string;
  expireAbandoned?: boolean;
}): Promise<
  | {
      ok: true;
      outcome: 'already_settled' | 'validated' | 'expired_cancelled' | 'still_pending';
      tranId: string;
      orderNumber: string;
      stockRestored?: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  if (!hasSupabaseServiceRole(params.env)) {
    return { ok: false, status: 503, error: 'Service role credentials are required.' };
  }

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `tran_id=eq.${encodeURIComponent(params.tranId)}`,
    params.env
  );
  if (!txRow) {
    return { ok: false, status: 404, error: `Transaction ${params.tranId} not found.` };
  }
  const orderRow = await supabaseRestGetOne(
    'orders',
    `id=eq.${encodeURIComponent(String(txRow.order_id || ''))}`,
    params.env
  );
  if (!orderRow) {
    return { ok: false, status: 404, error: 'Linked order not found.' };
  }

  const order = mapDbOrderRowToOrder(orderRow);
  const currentTxStatus = String(txRow.status || '');
  if (
    currentTxStatus === 'validated' ||
    currentTxStatus === 'refunded' ||
    order.paymentVerificationStatus === 'verified' ||
    order.paymentVerificationStatus === 'refunded'
  ) {
    return {
      ok: true,
      outcome: 'already_settled',
      tranId: params.tranId,
      orderNumber: order.orderNumber,
    };
  }

  const queryRes = await querySslCommerzTransaction(params.tranId, params.env);
  if (!queryRes.ok) {
    return queryRes;
  }

  const matchedValid = queryRes.elements.find((el) => {
    const st = String(el.status || '').trim().toUpperCase();
    const cur = String(el.currency_type || el.currency || 'BDT').trim().toUpperCase();
    return (
      (st === 'VALID' || st === 'VALIDATED') &&
      String(el.tran_id || '').trim() === params.tranId &&
      cur === 'BDT' &&
      isSafeMonetaryMatch(Number(el.amount || 0), order.totalBDT)
    );
  });

  if (matchedValid && matchedValid.val_id) {
    const finalRes = await finalizeSslCommerzVerifiedOrder({
      order,
      txRow,
      tranId: params.tranId,
      valId: matchedValid.val_id,
      bankTranId: matchedValid.bank_tran_id,
      gatewayPayload: queryRes.raw,
      appOrigin: params.appOrigin,
      env: params.env,
    });
    if (!finalRes.ok) {
      return { ok: false, status: 500, error: finalRes.error };
    }
    return {
      ok: true,
      outcome: 'validated',
      tranId: params.tranId,
      orderNumber: order.orderNumber,
    };
  }

  const expiresAtMs = txRow.expires_at ? Date.parse(String(txRow.expires_at)) : NaN;
  const isExpired =
    Boolean(params.expireAbandoned) || (!Number.isNaN(expiresAtMs) && Date.now() > expiresAtMs);
  const hasExplicitFailure = queryRes.elements.some((el) => {
    const st = String(el.status || '').trim().toUpperCase();
    return st === 'FAILED' || st === 'CANCELLED' || st === 'INVALID_TRANSACTION';
  });

  if (isExpired || hasExplicitFailure) {
    const now = new Date().toISOString();
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `tran_id=eq.${encodeURIComponent(params.tranId)}`,
      patch: {
        status: hasExplicitFailure ? 'failed' : 'expired',
        gateway_response_json: queryRes.raw,
        updated_at: now,
      },
      env: params.env,
    });

    const cancelRes = await supabaseServiceRpc<{ ok?: boolean; stockRestored?: boolean }>(
      'update_order_status_atomic',
      {
        p_order_id: order.id,
        p_order_number: order.orderNumber,
        p_status: 'cancelled',
        p_payment_verification_status: 'failed',
      },
      params.env,
      12000
    );

    if (!cancelRes.ok) {
      return { ok: false, status: 500, error: cancelRes.error };
    }

    const stockRestored = Boolean(cancelRes.data?.stockRestored);
    if (stockRestored) {
      await purgeStorefrontCaches();
    }

    const failedOrder: Order = {
      ...order,
      status: 'cancelled',
      paymentVerificationStatus: 'failed',
    };
    await Promise.allSettled([
      dispatchTransactionalEmail({
        template: 'payment_failed',
        order: failedOrder,
        appUrl: params.appOrigin,
        env: params.env,
      }),
      dispatchTransactionalSms({
        template: 'payment_failed',
        order: failedOrder,
        appUrl: params.appOrigin,
        env: params.env,
      }),
    ]);

    return {
      ok: true,
      outcome: 'expired_cancelled',
      tranId: params.tranId,
      orderNumber: order.orderNumber,
      stockRestored,
    };
  }

  return {
    ok: true,
    outcome: 'still_pending',
    tranId: params.tranId,
    orderNumber: order.orderNumber,
  };
}

export async function initiateSslCommerzRefund(params: {
  orderNumber: string;
  amountBDT?: number;
  reason: string;
  env: WorkerEnv;
  appOrigin: string;
}): Promise<
  | {
      ok: true;
      orderNumber: string;
      tranId: string;
      refundRefId: string;
      refundAmountBDT: number;
      refundStatus: 'refunded' | 'refund_pending';
      stockRestored: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const cfg = getSslCommerzConfigStatus(params.env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'SSLCommerz credentials are not configured.' };
  }
  if (!hasSupabaseServiceRole(params.env)) {
    return { ok: false, status: 503, error: 'Database service role credentials are required.' };
  }

  const cleanOrderNum = params.orderNumber.trim().toUpperCase();
  const orderRow = await supabaseRestGetOne(
    'orders',
    `order_number=eq.${encodeURIComponent(cleanOrderNum)}`,
    params.env
  );
  if (!orderRow) {
    return { ok: false, status: 404, error: `Order ${cleanOrderNum} not found.` };
  }

  const order = mapDbOrderRowToOrder(orderRow);
  if (order.paymentVerificationStatus === 'refunded') {
    return { ok: false, status: 409, error: 'Order payment has already been refunded.' };
  }
  if (order.paymentVerificationStatus !== 'verified') {
    return {
      ok: false,
      status: 409,
      error: 'Only verified online payments can be refunded through the gateway.',
    };
  }

  const txRows = await supabaseRestSelect(
    'payment_transactions',
    `order_number=eq.${encodeURIComponent(cleanOrderNum)}&gateway=eq.sslcommerz&status=eq.validated&order=created_at.desc&limit=1`,
    params.env
  );
  const txRow = txRows[0];
  if (!txRow || !txRow.bank_tran_id) {
    return {
      ok: false,
      status: 400,
      error: 'Missing validated SSLCommerz bank_tran_id for this order.',
    };
  }

  const refundAmount = Math.round(params.amountBDT ?? order.totalBDT);
  if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > order.totalBDT) {
    return {
      ok: false,
      status: 400,
      error: `Refund amount must be between 1 and ${Math.round(order.totalBDT)} BDT.`,
    };
  }

  const bankTranId = String(txRow.bank_tran_id);
  const tranId = String(txRow.tran_id || '');
  const cleanReason = (params.reason || 'Customer return / refund approved').trim().slice(0, 120);

  const refundUrl =
    `${cfg.baseUrl}/validator/api/merchantTransIDvalidationAPI.php` +
    `?bank_tran_id=${encodeURIComponent(bankTranId)}` +
    `&refund_amount=${encodeURIComponent(refundAmount.toFixed(2))}` +
    `&refund_remarks=${encodeURIComponent(cleanReason)}` +
    `&store_id=${encodeURIComponent(params.env.SSLCZ_STORE_ID!.trim())}` +
    `&store_passwd=${encodeURIComponent(params.env.SSLCZ_STORE_PASSWD!.trim())}` +
    `&v=1&format=json`;

  const res = await fetchWithTimeout(refundUrl, { method: 'GET' }, 12000).catch(() => null);
  if (!res || !res.ok) {
    return { ok: false, status: 502, error: 'SSLCommerz Refund API unreachable.' };
  }

  const data = (await res.json().catch(() => ({}))) as {
    APIConnect?: string;
    status?: string;
    refund_ref_id?: string;
    bank_tran_id?: string;
    trans_id?: string;
    errorReason?: string;
  };

  const apiStatus = String(data.status || '').trim().toLowerCase();
  if (
    String(data.APIConnect || '').trim().toUpperCase() !== 'DONE' ||
    (apiStatus !== 'success' && apiStatus !== 'processing')
  ) {
    return {
      ok: false,
      status: 502,
      error: data.errorReason || `SSLCommerz refund rejected (status: ${data.status || 'unknown'}).`,
    };
  }

  const now = new Date().toISOString();
  const refundRefId = String(data.refund_ref_id || `REF-${tranId}`);
  const isFinalized = apiStatus === 'success';
  const nextTxStatus = isFinalized ? 'refunded' : 'refund_pending';

  await supabaseRestUpdate({
    table: 'payment_transactions',
    filterQuery: `tran_id=eq.${encodeURIComponent(tranId)}`,
    patch: {
      status: nextTxStatus,
      refund_ref_id: refundRefId,
      refund_amount_bdt: refundAmount,
      refund_status: apiStatus,
      refund_reason: cleanReason,
      ...(isFinalized ? { refunded_at: now } : {}),
      refund_response_json: data,
      updated_at: now,
    },
    env: params.env,
  });

  let stockRestored = false;
  if (isFinalized) {
    const rpcRes = await supabaseServiceRpc<{ ok?: boolean; stockRestored?: boolean }>(
      'update_order_status_atomic',
      {
        p_order_id: order.id,
        p_order_number: order.orderNumber,
        p_status: null,
        p_payment_verification_status: 'refunded',
      },
      params.env,
      12000
    );
    if (!rpcRes.ok) {
      return { ok: false, status: 500, error: rpcRes.error };
    }
    stockRestored = Boolean(rpcRes.data?.stockRestored);
    if (stockRestored) {
      await purgeStorefrontCaches();
    }

    const refundedOrder: Order = {
      ...order,
      paymentVerificationStatus: 'refunded',
    };
    await Promise.allSettled([
      dispatchTransactionalEmail({
        template: 'payment_refunded',
        order: refundedOrder,
        appUrl: params.appOrigin,
        env: params.env,
      }),
      dispatchTransactionalSms({
        template: 'payment_refunded',
        order: refundedOrder,
        appUrl: params.appOrigin,
        env: params.env,
      }),
    ]);
  }

  logWorkerEvent('info', 'sslcommerz_refund_initiated', {
    orderNumber: order.orderNumber,
    tranId,
    refundRefId,
    refundAmount,
    refundStatus: nextTxStatus,
    stockRestored,
  });

  return {
    ok: true,
    orderNumber: order.orderNumber,
    tranId,
    refundRefId,
    refundAmountBDT: refundAmount,
    refundStatus: nextTxStatus,
    stockRestored,
  };
}

export async function querySslCommerzRefundStatus(params: {
  refundRefId: string;
  env: WorkerEnv;
  appOrigin: string;
}): Promise<
  | { ok: true; status: string; settled: boolean; stockRestored: boolean; raw: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const cfg = getSslCommerzConfigStatus(params.env);
  if (!cfg.configured) {
    return { ok: false, status: 503, error: 'SSLCommerz credentials are not configured.' };
  }
  if (!hasSupabaseServiceRole(params.env)) {
    return { ok: false, status: 503, error: 'Database service role credentials are required.' };
  }

  const queryUrl =
    `${cfg.baseUrl}/validator/api/merchantTransIDvalidationAPI.php` +
    `?refund_ref_id=${encodeURIComponent(params.refundRefId)}` +
    `&store_id=${encodeURIComponent(params.env.SSLCZ_STORE_ID!.trim())}` +
    `&store_passwd=${encodeURIComponent(params.env.SSLCZ_STORE_PASSWD!.trim())}` +
    `&v=1&format=json`;

  const res = await fetchWithTimeout(queryUrl, { method: 'GET' }, 10000).catch(() => null);
  if (!res || !res.ok) {
    return { ok: false, status: 502, error: 'SSLCommerz refund status API unreachable.' };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const gatewayStatus = String(data.status || '').trim().toLowerCase();
  const settled = gatewayStatus === 'refunded' || gatewayStatus === 'success';

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `refund_ref_id=eq.${encodeURIComponent(params.refundRefId)}`,
    params.env
  );

  let stockRestored = false;
  if (txRow && settled && String(txRow.status || '') !== 'refunded') {
    const now = new Date().toISOString();
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: 'refunded',
        refund_status: gatewayStatus,
        refunded_at: now,
        refund_response_json: data,
        updated_at: now,
      },
      env: params.env,
    });

    const orderRow = await supabaseRestGetOne(
      'orders',
      `id=eq.${encodeURIComponent(String(txRow.order_id || ''))}`,
      params.env
    );
    if (orderRow) {
      const order = mapDbOrderRowToOrder(orderRow);
      const rpcRes = await supabaseServiceRpc<{ ok?: boolean; stockRestored?: boolean }>(
        'update_order_status_atomic',
        {
          p_order_id: order.id,
          p_order_number: order.orderNumber,
          p_status: null,
          p_payment_verification_status: 'refunded',
        },
        params.env,
        12000
      );
      if (rpcRes.ok) {
        stockRestored = Boolean(rpcRes.data?.stockRestored);
        if (stockRestored) await purgeStorefrontCaches();
        const refundedOrder: Order = { ...order, paymentVerificationStatus: 'refunded' };
        await Promise.allSettled([
          dispatchTransactionalEmail({
            template: 'payment_refunded',
            order: refundedOrder,
            appUrl: params.appOrigin,
            env: params.env,
          }),
          dispatchTransactionalSms({
            template: 'payment_refunded',
            order: refundedOrder,
            appUrl: params.appOrigin,
            env: params.env,
          }),
        ]);
      }
    }
  }

  return {
    ok: true,
    status: gatewayStatus || 'unknown',
    settled,
    stockRestored,
    raw: data,
  };
}
