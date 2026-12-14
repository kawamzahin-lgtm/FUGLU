import type { Order } from '../../src/lib/commerce';
import { purgeStorefrontCaches } from '../cacheHelper';
import { dispatchTransactionalEmail } from '../emailService';
import { dispatchAuthoritativePurchaseCapi } from '../metaCapi';
import { dispatchTransactionalSms } from '../smsService';
import { isSafeMonetaryMatch } from '../sslcommerz';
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
} from '../supabaseAuth';
import {
  mapDbOrderRowToOrder,
  type GatewayHealthStatus,
  type GatewayInitResponse,
  type GatewayRefundResponse,
} from './types';

export function getBkashConfigStatus(env: WorkerEnv): GatewayHealthStatus {
  const appKey = (env.BKASH_APP_KEY || '').trim();
  const appSecret = (env.BKASH_APP_SECRET || '').trim();
  const username = (env.BKASH_USERNAME || '').trim();
  const password = (env.BKASH_PASSWORD || '').trim();
  const sandbox = (env.BKASH_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const baseUrl = sandbox
    ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta'
    : 'https://tokenized.pay.bka.sh/v1.2.0-beta';
  return {
    configured: Boolean(appKey && appSecret && username && password),
    sandbox,
    baseUrl,
    supported: true,
  };
}

async function grantBkashToken(env: WorkerEnv): Promise<
  | { ok: true; idToken: string; baseUrl: string; appKey: string }
  | { ok: false; status: number; error: string }
> {
  const cfg = getBkashConfigStatus(env);
  if (!cfg.configured || !cfg.baseUrl) {
    return {
      ok: false,
      status: 503,
      error:
        'bKash Tokenized Checkout credentials (BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD) are not configured on the server.',
    };
  }

  const res = await fetchWithTimeout(
    `${cfg.baseUrl}/tokenized/checkout/token/grant`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        username: env.BKASH_USERNAME!.trim(),
        password: env.BKASH_PASSWORD!.trim(),
      },
      body: JSON.stringify({
        app_key: env.BKASH_APP_KEY!.trim(),
        app_secret: env.BKASH_APP_SECRET!.trim(),
      }),
    },
    10000
  ).catch(() => null);

  if (!res || !res.ok) {
    return { ok: false, status: 502, error: 'bKash token grant endpoint unreachable.' };
  }

  const data = (await res.json().catch(() => ({}))) as {
    id_token?: string;
    statusCode?: string;
    statusMessage?: string;
  };
  if (!data.id_token || (data.statusCode && data.statusCode !== '0000')) {
    return {
      ok: false,
      status: 502,
      error: data.statusMessage || 'bKash token authorization failed.',
    };
  }

  return {
    ok: true,
    idToken: data.id_token,
    baseUrl: cfg.baseUrl,
    appKey: env.BKASH_APP_KEY!.trim(),
  };
}

export async function initiateBkashSession(params: {
  order: Order;
  appOrigin: string;
  env: WorkerEnv;
}): Promise<GatewayInitResponse> {
  const cfg = getBkashConfigStatus(params.env);
  if (!cfg.configured) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 503,
      configured: false,
      error:
        'bKash Tokenized Checkout credentials are not configured on the server.',
    };
  }
  if (!hasSupabaseServiceRole(params.env)) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 503,
      configured: true,
      error: 'Database service role credentials are required to persist bKash transactions.',
    };
  }
  if (
    params.order.status === 'cancelled' ||
    params.order.paymentVerificationStatus === 'verified' ||
    params.order.paymentVerificationStatus === 'refunded'
  ) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 409,
      configured: true,
      error: `Cannot initiate bKash payment for order in status "${params.order.status}".`,
    };
  }

  const tokenRes = await grantBkashToken(params.env);
  if (!tokenRes.ok) {
    return {
      ok: false,
      gateway: 'bkash',
      status: tokenRes.status,
      configured: true,
      error: tokenRes.error,
    };
  }

  const origin = (params.appOrigin || params.env.APP_URL || '').trim().replace(/\/+$/, '');
  const tranId = `BK-${params.order.orderNumber}-${Date.now().toString(36).toUpperCase()}`;

  const createRes = await fetchWithTimeout(
    `${tokenRes.baseUrl}/tokenized/checkout/create`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: tokenRes.idToken,
        'X-APP-Key': tokenRes.appKey,
      },
      body: JSON.stringify({
        mode: '0011',
        payerReference: params.order.customerPhone,
        callbackURL: `${origin}/api/payments/bkash/callback`,
        amount: String(Math.round(params.order.totalBDT)),
        currency: 'BDT',
        intent: 'sale',
        merchantInvoiceNumber: tranId,
      }),
    },
    10000
  ).catch(() => null);

  if (!createRes || !createRes.ok) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 502,
      configured: true,
      error: 'bKash create payment API unreachable.',
    };
  }

  const data = (await createRes.json().catch(() => ({}))) as {
    paymentID?: string;
    bkashURL?: string;
    statusCode?: string;
    statusMessage?: string;
  };

  if (!data.paymentID || !data.bkashURL || (data.statusCode && data.statusCode !== '0000')) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 502,
      configured: true,
      error: data.statusMessage || 'bKash checkout session creation failed.',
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
      gateway: 'bkash',
      tran_id: tranId,
      session_key: data.paymentID,
      amount_bdt: Math.round(params.order.totalBDT),
      currency: 'BDT',
      status: 'initiated',
      expires_at: expiresAt,
      gateway_response_json: data,
      created_at: now,
      updated_at: now,
    },
    env: params.env,
  });

  if (!ptxRes.ok) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 500,
      configured: true,
      error: `Failed to persist bKash transaction: ${ptxRes.error || 'Database error'}.`,
    };
  }

  const linkRes = await supabaseRestUpdate({
    table: 'orders',
    filterQuery: `id=eq.${encodeURIComponent(params.order.id)}`,
    patch: {
      payment_gateway: 'bkash',
      payment_tx_id: data.paymentID,
      updated_at: now,
    },
    env: params.env,
  });

  if (!linkRes.ok) {
    return {
      ok: false,
      gateway: 'bkash',
      status: 500,
      configured: true,
      error: 'Failed to link bKash paymentID to order.',
    };
  }

  return {
    ok: true,
    gateway: 'bkash',
    gatewayUrl: data.bkashURL,
    tranId,
    sessionKey: data.paymentID,
    sandbox: cfg.sandbox,
  };
}

export async function handleBkashCallback(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const url = new URL(request.url);
  const appOrigin = (env.APP_URL || url.origin).replace(/\/+$/, '');
  const paymentID = (url.searchParams.get('paymentID') || '').trim();
  const statusParam = (url.searchParams.get('status') || '').trim().toLowerCase();

  const buildRedirect = (orderNum: string, outcome: string) =>
    Response.redirect(
      `${appOrigin}/track?order=${encodeURIComponent(orderNum)}&payment=${encodeURIComponent(outcome)}`,
      302
    );

  if (!hasSupabaseServiceRole(env)) {
    return buildRedirect('', 'error');
  }
  if (!paymentID) {
    return buildRedirect('', 'failed');
  }

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `gateway=eq.bkash&session_key=eq.${encodeURIComponent(paymentID)}`,
    env
  );
  if (!txRow) {
    logWorkerEvent('warn', 'bkash_tx_not_found', { paymentID, statusParam });
    return buildRedirect('', 'failed');
  }

  const orderRow = await supabaseRestGetOne(
    'orders',
    `id=eq.${encodeURIComponent(String(txRow.order_id || ''))}`,
    env
  );
  if (!orderRow) {
    return buildRedirect(String(txRow.order_number || ''), 'failed');
  }

  const order = mapDbOrderRowToOrder(orderRow);
  const now = new Date().toISOString();

  if (statusParam === 'cancel' || statusParam === 'failure') {
    if (order.paymentVerificationStatus === 'verified' || order.paymentVerificationStatus === 'refunded') {
      return buildRedirect(order.orderNumber, 'success');
    }
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: statusParam === 'cancel' ? 'cancelled' : 'failed',
        gateway_response_json: { paymentID, status: statusParam },
        updated_at: now,
      },
      env,
    });
    const cancelRes = await supabaseServiceRpc<{ ok?: boolean; stockRestored?: boolean }>(
      'update_order_status_atomic',
      {
        p_order_id: order.id,
        p_order_number: order.orderNumber,
        p_status: 'cancelled',
        p_payment_verification_status: 'failed',
      },
      env,
      12000
    );
    if (cancelRes.ok && cancelRes.data?.stockRestored) {
      await purgeStorefrontCaches();
    }
    const failedOrder: Order = { ...order, status: 'cancelled', paymentVerificationStatus: 'failed' };
    await Promise.allSettled([
      dispatchTransactionalEmail({ template: 'payment_failed', order: failedOrder, appUrl: appOrigin, env }),
      dispatchTransactionalSms({ template: 'payment_failed', order: failedOrder, appUrl: appOrigin, env }),
    ]);
    return buildRedirect(order.orderNumber, statusParam === 'cancel' ? 'cancelled' : 'failed');
  }

  if (statusParam !== 'success') {
    return buildRedirect(order.orderNumber, 'failed');
  }

  if (String(txRow.status || '') === 'validated' && order.paymentVerificationStatus === 'verified') {
    return buildRedirect(order.orderNumber, 'success');
  }

  if (order.status === 'cancelled' || order.paymentVerificationStatus === 'refunded') {
    return buildRedirect(order.orderNumber, 'failed');
  }

  const tokenRes = await grantBkashToken(env);
  if (!tokenRes.ok) {
    return buildRedirect(order.orderNumber, 'error');
  }

  const execRes = await fetchWithTimeout(
    `${tokenRes.baseUrl}/tokenized/checkout/execute`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: tokenRes.idToken,
        'X-APP-Key': tokenRes.appKey,
      },
      body: JSON.stringify({ paymentID }),
    },
    12000
  ).catch(() => null);

  let execData = (execRes && execRes.ok ? await execRes.json().catch(() => ({})) : {}) as {
    paymentID?: string;
    trxID?: string;
    transactionStatus?: string;
    amount?: string | number;
    currency?: string;
    merchantInvoiceNumber?: string;
    statusCode?: string;
    statusMessage?: string;
  };

  // Fallback to query payment status if execute timed out or returned uncertain state
  if (!execData.trxID && execRes && execRes.status >= 500) {
    const queryRes = await fetchWithTimeout(
      `${tokenRes.baseUrl}/tokenized/checkout/payment/status`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: tokenRes.idToken,
          'X-APP-Key': tokenRes.appKey,
        },
        body: JSON.stringify({ paymentID }),
      },
      10000
    ).catch(() => null);
    if (queryRes && queryRes.ok) {
      execData = (await queryRes.json().catch(() => ({}))) as typeof execData;
    }
  }

  const completed =
    String(execData.transactionStatus || '').trim() === 'Completed' &&
    Boolean(execData.trxID) &&
    (!execData.statusCode || execData.statusCode === '0000');
  const currencyOk = String(execData.currency || 'BDT').trim().toUpperCase() === 'BDT';
  const amountOk = isSafeMonetaryMatch(Number(execData.amount || 0), order.totalBDT);
  const invoiceOk =
    !execData.merchantInvoiceNumber ||
    execData.merchantInvoiceNumber === String(txRow.tran_id || '');

  if (!completed || !currencyOk || !amountOk || !invoiceOk) {
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: !currencyOk ? 'currency_mismatch' : !amountOk ? 'amount_mismatch' : 'failed',
        gateway_response_json: execData,
        updated_at: now,
      },
      env,
    }).catch(() => undefined);
    return buildRedirect(order.orderNumber, 'failed');
  }

  await supabaseRestUpdate({
    table: 'payment_transactions',
    filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
    patch: {
      status: 'validated',
      val_id: paymentID,
      gateway_tx_id: execData.trxID,
      gateway_response_json: execData,
      verified_at: now,
      updated_at: now,
    },
    env,
  });

  const nextOrderStatus = order.status === 'pending' ? 'confirmed' : order.status;
  await supabaseRestUpdate({
    table: 'orders',
    filterQuery: `id=eq.${encodeURIComponent(order.id)}`,
    patch: {
      payment_verification_status: 'verified',
      payment_gateway: 'bkash',
      payment_tx_id: execData.trxID,
      payment_reference: execData.trxID,
      paid_at: now,
      status: nextOrderStatus,
      updated_at: now,
    },
    env,
  });

  const verifiedOrder: Order = {
    ...order,
    status: nextOrderStatus,
    paymentVerificationStatus: 'verified',
    paymentGateway: 'bkash',
    paymentTxId: execData.trxID,
    paymentReference: execData.trxID,
    paidAt: now,
  };

  await Promise.allSettled([
    dispatchAuthoritativePurchaseCapi({
      order: verifiedOrder,
      eventSourceUrl: `${appOrigin}/track?order=${encodeURIComponent(order.orderNumber)}`,
      env,
    }),
    dispatchTransactionalEmail({ template: 'payment_confirmed', order: verifiedOrder, appUrl: appOrigin, env }),
    dispatchTransactionalSms({ template: 'payment_confirmed', order: verifiedOrder, appUrl: appOrigin, env }),
  ]);

  return buildRedirect(order.orderNumber, 'success');
}

export async function refundBkashPayment(params: {
  orderNumber: string;
  amountBDT?: number;
  reason: string;
  env: WorkerEnv;
  appOrigin: string;
}): Promise<GatewayRefundResponse> {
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
    return { ok: false, status: 409, error: 'Order payment is already refunded.' };
  }

  const txRows = await supabaseRestSelect(
    'payment_transactions',
    `order_number=eq.${encodeURIComponent(cleanOrderNum)}&gateway=eq.bkash&status=eq.validated&order=created_at.desc&limit=1`,
    params.env
  );
  const txRow = txRows[0];
  if (!txRow || !txRow.session_key || !txRow.gateway_tx_id) {
    return { ok: false, status: 400, error: 'Missing validated bKash paymentID / trxID for refund.' };
  }

  const refundAmount = Math.round(params.amountBDT ?? order.totalBDT);
  if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > order.totalBDT) {
    return { ok: false, status: 400, error: 'Invalid refund amount.' };
  }

  const tokenRes = await grantBkashToken(params.env);
  if (!tokenRes.ok) {
    return { ok: false, status: tokenRes.status, error: tokenRes.error };
  }

  const cleanReason = (params.reason || 'Order refund').trim().slice(0, 120);
  const res = await fetchWithTimeout(
    `${tokenRes.baseUrl}/tokenized/checkout/payment/refund`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: tokenRes.idToken,
        'X-APP-Key': tokenRes.appKey,
      },
      body: JSON.stringify({
        paymentID: String(txRow.session_key),
        amount: String(refundAmount),
        trxID: String(txRow.gateway_tx_id),
        sku: order.orderNumber,
        reason: cleanReason,
      }),
    },
    12000
  ).catch(() => null);

  if (!res || !res.ok) {
    return { ok: false, status: 502, error: 'bKash refund API unreachable.' };
  }

  const data = (await res.json().catch(() => ({}))) as {
    transactionStatus?: string;
    refundTrxID?: string;
    statusCode?: string;
    statusMessage?: string;
  };
  if (
    String(data.transactionStatus || '') !== 'Completed' ||
    !data.refundTrxID ||
    (data.statusCode && data.statusCode !== '0000')
  ) {
    return {
      ok: false,
      status: 502,
      error: data.statusMessage || 'bKash refund was rejected.',
    };
  }

  const now = new Date().toISOString();
  await supabaseRestUpdate({
    table: 'payment_transactions',
    filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
    patch: {
      status: 'refunded',
      refund_ref_id: data.refundTrxID,
      refund_amount_bdt: refundAmount,
      refund_status: 'completed',
      refund_reason: cleanReason,
      refunded_at: now,
      refund_response_json: data,
      updated_at: now,
    },
    env: params.env,
  });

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
  const stockRestored = Boolean(rpcRes.data?.stockRestored);
  if (stockRestored) await purgeStorefrontCaches();

  const refundedOrder: Order = { ...order, paymentVerificationStatus: 'refunded' };
  await Promise.allSettled([
    dispatchTransactionalEmail({ template: 'payment_refunded', order: refundedOrder, appUrl: params.appOrigin, env: params.env }),
    dispatchTransactionalSms({ template: 'payment_refunded', order: refundedOrder, appUrl: params.appOrigin, env: params.env }),
  ]);

  return {
    ok: true,
    gateway: 'bkash',
    tranId: String(txRow.tran_id || ''),
    refundRefId: data.refundTrxID,
    refundAmountBDT: refundAmount,
    refundStatus: 'refunded',
    stockRestored,
  };
}
