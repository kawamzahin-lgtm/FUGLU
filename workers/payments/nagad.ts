import { constants, createSign, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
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
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
  type WorkerEnv,
} from '../supabaseAuth';
import {
  mapDbOrderRowToOrder,
  type GatewayHealthStatus,
  type GatewayInitResponse,
} from './types';

export function getNagadConfigStatus(env: WorkerEnv): GatewayHealthStatus {
  const merchantId = (env.NAGAD_MERCHANT_ID || '').trim();
  const merchantNumber = (env.NAGAD_MERCHANT_NUMBER || '').trim();
  const privateKey = (env.NAGAD_MERCHANT_PRIVATE_KEY || '').trim();
  const pgPublicKey = (env.NAGAD_PG_PUBLIC_KEY || '').trim();
  const sandbox = (env.NAGAD_SANDBOX || 'true').trim().toLowerCase() !== 'false';
  const baseUrl = sandbox
    ? 'https://sandbox.mynagad.com:10080/remote-payment-gateway-1.0/api/dfs'
    : 'https://api.mynagad.com/api/dfs';

  return {
    configured: Boolean(merchantId && merchantNumber && privateKey && pgPublicKey),
    sandbox,
    baseUrl,
    supported: true,
  };
}

function normalizePemKey(rawKey: string, type: 'PRIVATE KEY' | 'PUBLIC KEY'): string {
  const unescaped = rawKey.replace(/\\n/g, '\n').trim();
  if (unescaped.includes('-----BEGIN ')) {
    return unescaped;
  }
  const cleanB64 = unescaped.replace(/\s+/g, '');
  const lines = cleanB64.match(/.{1,64}/g)?.join('\n') || cleanB64;
  return `-----BEGIN ${type}-----\n${lines}\n-----END ${type}-----`;
}

export function encryptNagadPayload(data: unknown, pgPublicKeyRaw: string): string {
  const pem = normalizePemKey(pgPublicKeyRaw, 'PUBLIC KEY');
  const buf = Buffer.from(JSON.stringify(data), 'utf8');
  return publicEncrypt(
    {
      key: pem,
      padding: constants.RSA_PKCS1_PADDING,
    },
    buf
  ).toString('base64');
}

export function signNagadPayload(data: unknown, merchantPrivateKeyRaw: string): string {
  const pem = normalizePemKey(merchantPrivateKeyRaw, 'PRIVATE KEY');
  const signer = createSign('RSA-SHA256');
  signer.update(JSON.stringify(data));
  signer.end();
  return signer.sign(pem, 'base64');
}

export function decryptNagadSensitiveData(
  encryptedBase64: string,
  merchantPrivateKeyRaw: string
): Record<string, unknown> {
  const pem = normalizePemKey(merchantPrivateKeyRaw, 'PRIVATE KEY');
  const decrypted = privateDecrypt(
    {
      key: pem,
      padding: constants.RSA_PKCS1_PADDING,
    },
    Buffer.from(encryptedBase64, 'base64')
  ).toString('utf8');
  return JSON.parse(decrypted) as Record<string, unknown>;
}

function formatNagadDateTime(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  // Bangladesh Standard Time (UTC+6)
  const bdt = new Date(date.getTime() + 6 * 3600_000);
  return (
    `${bdt.getUTCFullYear()}${pad(bdt.getUTCMonth() + 1)}${pad(bdt.getUTCDate())}` +
    `${pad(bdt.getUTCHours())}${pad(bdt.getUTCMinutes())}${pad(bdt.getUTCSeconds())}`
  );
}

export async function initiateNagadSession(params: {
  order: Order;
  appOrigin: string;
  clientIp?: string;
  env: WorkerEnv;
}): Promise<GatewayInitResponse> {
  const cfg = getNagadConfigStatus(params.env);
  if (!cfg.configured || !cfg.baseUrl) {
    return {
      ok: false,
      gateway: 'nagad',
      status: 503,
      configured: false,
      error:
        'Nagad Merchant PGW credentials (NAGAD_MERCHANT_ID, NAGAD_MERCHANT_NUMBER, NAGAD_MERCHANT_PRIVATE_KEY, NAGAD_PG_PUBLIC_KEY) are not configured on the server.',
    };
  }
  if (!hasSupabaseServiceRole(params.env)) {
    return {
      ok: false,
      gateway: 'nagad',
      status: 503,
      configured: true,
      error: 'Database service role credentials are required to persist Nagad transactions.',
    };
  }
  if (
    params.order.status === 'cancelled' ||
    params.order.paymentVerificationStatus === 'verified' ||
    params.order.paymentVerificationStatus === 'refunded'
  ) {
    return {
      ok: false,
      gateway: 'nagad',
      status: 409,
      configured: true,
      error: `Cannot initiate Nagad payment for order in status "${params.order.status}".`,
    };
  }

  const merchantId = params.env.NAGAD_MERCHANT_ID!.trim();
  const merchantNumber = params.env.NAGAD_MERCHANT_NUMBER!.trim();
  const privateKey = params.env.NAGAD_MERCHANT_PRIVATE_KEY!.trim();
  const pgPublicKey = params.env.NAGAD_PG_PUBLIC_KEY!.trim();
  const origin = (params.appOrigin || params.env.APP_URL || '').trim().replace(/\/+$/, '');

  // Nagad requires alphanumeric orderId <= 20 chars for initialize path
  const nagadOrderId = `FG${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`.slice(0, 20);
  const dateTime = formatNagadDateTime();
  const challenge = randomBytes(16).toString('hex');
  const clientIp =
    params.clientIp && params.clientIp !== 'local' && /^\d+\.\d+\.\d+\.\d+$/.test(params.clientIp)
      ? params.clientIp
      : '103.1.1.1';

  const nagadHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-KM-Api-Version': 'v-0.2.0',
    'X-KM-IP-V4': clientIp,
    'X-KM-Client-Type': 'PC_WEB',
  };

  try {
    const initSensitive = {
      merchantId,
      datetime: dateTime,
      orderId: nagadOrderId,
      challenge,
    };
    const initRes = await fetchWithTimeout(
      `${cfg.baseUrl}/check-out/initialize/${encodeURIComponent(merchantId)}/${encodeURIComponent(nagadOrderId)}`,
      {
        method: 'POST',
        headers: nagadHeaders,
        body: JSON.stringify({
          accountNumber: merchantNumber,
          dateTime,
          sensitiveData: encryptNagadPayload(initSensitive, pgPublicKey),
          signature: signNagadPayload(initSensitive, privateKey),
        }),
      },
      10000
    ).catch(() => null);

    if (!initRes || !initRes.ok) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 502,
        configured: true,
        error: 'Nagad initialize endpoint unreachable or rejected request.',
      };
    }

    const initData = (await initRes.json().catch(() => ({}))) as {
      sensitiveData?: string;
      signature?: string;
      reason?: string;
      message?: string;
    };
    if (!initData.sensitiveData) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 502,
        configured: true,
        error: initData.message || initData.reason || 'Nagad initialize response missing sensitiveData.',
      };
    }

    const decryptedInit = decryptNagadSensitiveData(initData.sensitiveData, privateKey);
    const paymentReferenceId = String(decryptedInit.paymentReferenceId || '').trim();
    const serverChallenge = String(decryptedInit.challenge || '').trim();
    if (!paymentReferenceId || !serverChallenge) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 502,
        configured: true,
        error: 'Nagad initialize response decryption missing paymentReferenceId or challenge.',
      };
    }

    const completeSensitive = {
      merchantId,
      orderId: nagadOrderId,
      currencyCode: '050',
      amount: String(Math.round(params.order.totalBDT)),
      challenge: serverChallenge,
    };

    const completeRes = await fetchWithTimeout(
      `${cfg.baseUrl}/check-out/complete/${encodeURIComponent(paymentReferenceId)}`,
      {
        method: 'POST',
        headers: nagadHeaders,
        body: JSON.stringify({
          sensitiveData: encryptNagadPayload(completeSensitive, pgPublicKey),
          signature: signNagadPayload(completeSensitive, privateKey),
          merchantCallbackURL: `${origin}/api/payments/nagad/callback`,
          additionalMerchantInfo: {
            orderNumber: params.order.orderNumber,
          },
        }),
      },
      10000
    ).catch(() => null);

    if (!completeRes || !completeRes.ok) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 502,
        configured: true,
        error: 'Nagad checkout complete endpoint unreachable or rejected request.',
      };
    }

    const completeData = (await completeRes.json().catch(() => ({}))) as {
      callBackUrl?: string;
      status?: string;
      message?: string;
    };
    if (!completeData.callBackUrl) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 502,
        configured: true,
        error: completeData.message || 'Nagad did not return a payment redirect URL.',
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
        gateway: 'nagad',
        tran_id: nagadOrderId,
        session_key: paymentReferenceId,
        amount_bdt: Math.round(params.order.totalBDT),
        currency: 'BDT',
        status: 'initiated',
        expires_at: expiresAt,
        gateway_response_json: completeData,
        created_at: now,
        updated_at: now,
      },
      env: params.env,
    });

    if (!ptxRes.ok) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 500,
        configured: true,
        error: `Failed to persist Nagad transaction: ${ptxRes.error || 'Database write error'}.`,
      };
    }

    const linkRes = await supabaseRestUpdate({
      table: 'orders',
      filterQuery: `id=eq.${encodeURIComponent(params.order.id)}`,
      patch: {
        payment_gateway: 'nagad',
        payment_tx_id: paymentReferenceId,
        updated_at: now,
      },
      env: params.env,
    });

    if (!linkRes.ok) {
      return {
        ok: false,
        gateway: 'nagad',
        status: 500,
        configured: true,
        error: 'Failed to link Nagad paymentReferenceId to order.',
      };
    }

    return {
      ok: true,
      gateway: 'nagad',
      gatewayUrl: completeData.callBackUrl,
      tranId: nagadOrderId,
      sessionKey: paymentReferenceId,
      sandbox: cfg.sandbox,
    };
  } catch (err) {
    return {
      ok: false,
      gateway: 'nagad',
      status: 502,
      configured: true,
      error: err instanceof Error ? err.message : 'Nagad cryptographic or gateway initiation error.',
    };
  }
}

export async function handleNagadCallback(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  const cfg = getNagadConfigStatus(env);
  const url = new URL(request.url);
  const appOrigin = (env.APP_URL || url.origin).replace(/\/+$/, '');
  const paymentRefId = (url.searchParams.get('payment_ref_id') || '').trim();
  const statusParam = (url.searchParams.get('status') || '').trim();

  const buildRedirect = (orderNum: string, outcome: string) =>
    Response.redirect(
      `${appOrigin}/track?order=${encodeURIComponent(orderNum)}&payment=${encodeURIComponent(outcome)}`,
      302
    );

  if (!hasSupabaseServiceRole(env)) {
    return buildRedirect('', 'error');
  }
  if (!paymentRefId) {
    return buildRedirect('', 'failed');
  }

  const txRow = await supabaseRestGetOne(
    'payment_transactions',
    `gateway=eq.nagad&session_key=eq.${encodeURIComponent(paymentRefId)}`,
    env
  );
  if (!txRow) {
    logWorkerEvent('warn', 'nagad_tx_not_found', { paymentRefId, statusParam });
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

  if (statusParam && statusParam.toLowerCase() !== 'success') {
    if (order.paymentVerificationStatus === 'verified' || order.paymentVerificationStatus === 'refunded') {
      return buildRedirect(order.orderNumber, 'success');
    }
    const isCancel = statusParam.toLowerCase().includes('cancel');
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: isCancel ? 'cancelled' : 'failed',
        gateway_response_json: { paymentRefId, status: statusParam },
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
    return buildRedirect(order.orderNumber, isCancel ? 'cancelled' : 'failed');
  }

  if (String(txRow.status || '') === 'validated' && order.paymentVerificationStatus === 'verified') {
    return buildRedirect(order.orderNumber, 'success');
  }
  if (!cfg.configured || !cfg.baseUrl) {
    return buildRedirect(order.orderNumber, 'error');
  }

  const verifyRes = await fetchWithTimeout(
    `${cfg.baseUrl}/verify/payment/${encodeURIComponent(paymentRefId)}`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    10000
  ).catch(() => null);

  if (!verifyRes || !verifyRes.ok) {
    return buildRedirect(order.orderNumber, 'failed');
  }

  const verifyData = (await verifyRes.json().catch(() => ({}))) as {
    status?: string;
    orderId?: string;
    paymentRefId?: string;
    issuerPaymentRefNo?: string;
    amount?: string | number;
    currencyCode?: string;
  };

  const statusOk = String(verifyData.status || '').trim().toLowerCase() === 'success';
  const orderMatch =
    !verifyData.orderId || verifyData.orderId === String(txRow.tran_id || '');
  const amountOk = isSafeMonetaryMatch(Number(verifyData.amount || 0), order.totalBDT);
  const currencyOk = !verifyData.currencyCode || String(verifyData.currencyCode) === '050';

  if (!statusOk || !orderMatch || !amountOk || !currencyOk) {
    await supabaseRestUpdate({
      table: 'payment_transactions',
      filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
      patch: {
        status: !currencyOk ? 'currency_mismatch' : !amountOk ? 'amount_mismatch' : 'failed',
        gateway_response_json: verifyData,
        updated_at: now,
      },
      env,
    }).catch(() => undefined);
    return buildRedirect(order.orderNumber, 'failed');
  }

  const issuerRef = String(verifyData.issuerPaymentRefNo || paymentRefId);
  await supabaseRestUpdate({
    table: 'payment_transactions',
    filterQuery: `id=eq.${encodeURIComponent(String(txRow.id || ''))}`,
    patch: {
      status: 'validated',
      val_id: paymentRefId,
      gateway_tx_id: issuerRef,
      gateway_response_json: verifyData,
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
      payment_gateway: 'nagad',
      payment_tx_id: issuerRef,
      payment_reference: issuerRef,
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
    paymentGateway: 'nagad',
    paymentTxId: issuerRef,
    paymentReference: issuerRef,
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
