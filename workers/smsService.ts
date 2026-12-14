import type { Order } from '../src/lib/commerce';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestUpsert,
  type WorkerEnv,
} from './supabaseAuth';

export type SmsTemplateKey =
  | 'order_placed'
  | 'payment_confirmed'
  | 'payment_failed'
  | 'payment_refunded'
  | 'order_confirmed'
  | 'order_shipped'
  | 'order_delivered'
  | 'order_cancelled';

export interface SmsDispatchResult {
  delivered: boolean;
  status: 'sent' | 'failed' | 'not_configured';
  provider: string;
  providerMessageId?: string;
  attempts: number;
  deduplicated?: boolean;
  error?: string;
}

export interface SmsConfigStatus {
  configured: boolean;
  provider: 'sslwireless' | 'bulksmsbd' | 'webhook' | 'unconfigured';
}

export function normalizeBangladeshPhone(rawPhone: string): string | null {
  const digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits) return null;
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits;
  if (/^01[3-9]\d{8}$/.test(digits)) return `88${digits}`;
  if (/^1[3-9]\d{8}$/.test(digits)) return `880${digits}`;
  return null;
}

export function getSmsConfigStatus(env: WorkerEnv): SmsConfigStatus {
  const explicit = (env.SMS_PROVIDER || '').trim().toLowerCase();
  const hasSslw = Boolean((env.SMS_SSLW_API_TOKEN || '').trim() && (env.SMS_SSLW_SID || '').trim());
  const hasBulkSms = Boolean(
    (env.SMS_BULKSMSBD_API_KEY || '').trim() && (env.SMS_BULKSMSBD_SENDER_ID || '').trim()
  );
  const hasWebhook = Boolean((env.SMS_WEBHOOK_URL || '').trim());

  if (explicit === 'sslwireless') {
    return { configured: hasSslw, provider: hasSslw ? 'sslwireless' : 'unconfigured' };
  }
  if (explicit === 'bulksmsbd') {
    return { configured: hasBulkSms, provider: hasBulkSms ? 'bulksmsbd' : 'unconfigured' };
  }
  if (explicit === 'webhook') {
    return { configured: hasWebhook, provider: hasWebhook ? 'webhook' : 'unconfigured' };
  }

  if (hasSslw) return { configured: true, provider: 'sslwireless' };
  if (hasBulkSms) return { configured: true, provider: 'bulksmsbd' };
  if (hasWebhook) return { configured: true, provider: 'webhook' };
  return { configured: false, provider: 'unconfigured' };
}

export function renderOrderSmsText(params: {
  template: SmsTemplateKey;
  order: Order;
  appUrl?: string;
}): string {
  const { template, order, appUrl } = params;
  const total = Math.round(order.totalBDT);
  const trackUrl = appUrl
    ? `${appUrl.replace(/\/+$/, '')}/track?order=${encodeURIComponent(order.orderNumber)}`
    : '';
  const trackSuffix = trackUrl ? ` Track: ${trackUrl}` : '';

  switch (template) {
    case 'order_placed':
      return `FUGLU: অর্ডার ${order.orderNumber} গৃহীত হয়েছে (৳${total}). Order received (${order.paymentMethod.toUpperCase()}).${trackSuffix}`;
    case 'payment_confirmed':
      return `FUGLU: অর্ডার ${order.orderNumber}-এর পেমেন্ট ৳${total} নিশ্চিত হয়েছে। Payment verified.${trackSuffix}`;
    case 'payment_failed':
      return `FUGLU: অর্ডার ${order.orderNumber}-এর অনলাইন পেমেন্ট সম্পন্ন হয়নি। Payment failed/cancelled.${trackSuffix}`;
    case 'payment_refunded':
      return `FUGLU: অর্ডার ${order.orderNumber}-এর রিফান্ড প্রক্রিয়া সম্পন্ন হয়েছে (৳${total}). Refund processed.${trackSuffix}`;
    case 'order_confirmed':
      return `FUGLU: আপনার অর্ডার ${order.orderNumber} নিশ্চিত করা হয়েছে এবং প্রস্তুত হচ্ছে। Order confirmed.${trackSuffix}`;
    case 'order_shipped':
      return `FUGLU: আপনার অর্ডার ${order.orderNumber} (${order.city}) কুরিয়ারে পাঠানো হয়েছে। Order shipped.${trackSuffix}`;
    case 'order_delivered':
      return `FUGLU: অর্ডার ${order.orderNumber} ডেলিভারি সম্পন্ন হয়েছে। ধন্যবাদ! Order delivered.`;
    case 'order_cancelled':
      return `FUGLU: অর্ডার ${order.orderNumber} বাতিল করা হয়েছে। সহায়তার জন্য যোগাযোগ করুন। Order cancelled.`;
  }
}

async function logSmsAttempt(params: {
  orderNumber?: string;
  template: SmsTemplateKey;
  recipientPhone: string;
  result: SmsDispatchResult;
  env: WorkerEnv;
}) {
  if (!hasSupabaseServiceRole(params.env)) return;
  await supabaseRestUpsert({
    table: 'sms_logs',
    row: {
      id: `sms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      order_number: params.orderNumber || null,
      template: params.template,
      recipient_phone: params.recipientPhone,
      provider: params.result.provider,
      status: params.result.status,
      provider_message_id: params.result.providerMessageId || null,
      attempts: Math.max(1, params.result.attempts),
      last_error: params.result.error ? params.result.error.slice(0, 500) : null,
      created_at: new Date().toISOString(),
    },
    env: params.env,
  }).catch(() => undefined);
}

export async function dispatchTransactionalSms(params: {
  template: SmsTemplateKey;
  order: Order;
  env: WorkerEnv;
  appUrl?: string;
  retries?: number;
}): Promise<SmsDispatchResult> {
  const normalizedPhone = normalizeBangladeshPhone(params.order.customerPhone);
  if (!normalizedPhone) {
    return {
      delivered: false,
      status: 'not_configured',
      provider: 'invalid_phone',
      attempts: 0,
      error: 'Valid Bangladesh mobile number (01XXXXXXXXX / 8801XXXXXXXXX) is required for SMS.',
    };
  }

  // Idempotent duplicate send guard
  if (hasSupabaseServiceRole(params.env) && params.order.orderNumber) {
    const existing = await supabaseRestGetOne(
      'sms_logs',
      `order_number=eq.${encodeURIComponent(params.order.orderNumber)}&template=eq.${encodeURIComponent(params.template)}&status=eq.sent`,
      params.env
    ).catch(() => null);
    if (existing) {
      return {
        delivered: true,
        status: 'sent',
        provider: String(existing.provider || 'deduplicated'),
        providerMessageId:
          typeof existing.provider_message_id === 'string' ? existing.provider_message_id : undefined,
        attempts: 0,
        deduplicated: true,
      };
    }
  }

  const cfg = getSmsConfigStatus(params.env);
  if (!cfg.configured || cfg.provider === 'unconfigured') {
    const result: SmsDispatchResult = {
      delivered: false,
      status: 'not_configured',
      provider: 'unconfigured',
      attempts: 1,
      error:
        'No SMS gateway credentials configured (SMS_SSLW_API_TOKEN/SMS_SSLW_SID, SMS_BULKSMSBD_API_KEY/SMS_BULKSMSBD_SENDER_ID, or SMS_WEBHOOK_URL).',
    };
    await logSmsAttempt({
      orderNumber: params.order.orderNumber,
      template: params.template,
      recipientPhone: normalizedPhone,
      result,
      env: params.env,
    });
    return result;
  }

  const message = renderOrderSmsText({
    template: params.template,
    order: params.order,
    appUrl: params.appUrl || params.env.APP_URL,
  });
  const csmsId = `${params.order.orderNumber}-${params.template}-${Date.now().toString(36)}`.slice(0, 48);
  const maxRetries = Math.max(0, Math.min(3, params.retries ?? 2));
  let attempts = 0;
  let lastError = '';

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    attempts = attempt + 1;
    try {
      let res: Response;
      if (cfg.provider === 'sslwireless') {
        const endpoint = (
          params.env.SMS_SSLW_URL || 'https://smsplus.sslwireless.com/api/v3/send-sms'
        ).trim();
        res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              api_token: params.env.SMS_SSLW_API_TOKEN!.trim(),
              sid: params.env.SMS_SSLW_SID!.trim(),
              msisdn: normalizedPhone,
              sms: message,
              csms_id: csmsId,
            }),
          },
          7000
        );
      } else if (cfg.provider === 'bulksmsbd') {
        const form = new URLSearchParams();
        form.set('api_key', params.env.SMS_BULKSMSBD_API_KEY!.trim());
        form.set('senderid', params.env.SMS_BULKSMSBD_SENDER_ID!.trim());
        form.set('number', normalizedPhone);
        form.set('message', message);
        res = await fetchWithTimeout(
          'https://bulksmsbd.net/api/smsapi',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
          },
          7000
        );
      } else {
        const hook = new URL(params.env.SMS_WEBHOOK_URL!.trim());
        if (hook.protocol !== 'https:' && hook.protocol !== 'http:') {
          throw new Error('SMS_WEBHOOK_URL must use http(s).');
        }
        res = await fetchWithTimeout(
          hook.toString(),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(params.env.SMS_WEBHOOK_SECRET?.trim()
                ? { 'X-Fuglu-Webhook-Secret': params.env.SMS_WEBHOOK_SECRET.trim() }
                : {}),
            },
            body: JSON.stringify({
              to: normalizedPhone,
              message,
              template: params.template,
              orderNumber: params.order.orderNumber,
              csmsId,
            }),
          },
          7000
        );
      }

      if (res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          status?: string;
          status_code?: number;
          response_code?: number;
          error_message?: string;
          smsinfo?: Array<{ reference_id?: string }>;
          id?: string;
          messageId?: string;
        };

        // SSLWireless & BulkSMSBD return JSON status codes inside 200 OK
        if (cfg.provider === 'sslwireless' && payload.status && payload.status !== 'SUCCESS') {
          lastError = payload.error_message || `SSLWireless error status: ${payload.status}`;
        } else if (
          cfg.provider === 'bulksmsbd' &&
          typeof payload.response_code === 'number' &&
          payload.response_code !== 202
        ) {
          lastError = payload.error_message || `BulkSMSBD response_code: ${payload.response_code}`;
        } else {
          const msgId =
            payload.smsinfo?.[0]?.reference_id || payload.id || payload.messageId || csmsId;
          const result: SmsDispatchResult = {
            delivered: true,
            status: 'sent',
            provider: cfg.provider,
            providerMessageId: String(msgId),
            attempts,
          };
          logWorkerEvent('info', 'transactional_sms_sent', {
            provider: cfg.provider,
            template: params.template,
            orderNumber: params.order.orderNumber,
          });
          await logSmsAttempt({
            orderNumber: params.order.orderNumber,
            template: params.template,
            recipientPhone: normalizedPhone,
            result,
            env: params.env,
          });
          return result;
        }
      } else {
        lastError = `HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`;
      }

      if (attempt < maxRetries && (res.status === 429 || res.status >= 500)) {
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)));
        continue;
      }
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'SMS gateway network error';
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)));
        continue;
      }
      break;
    }
  }

  const failedResult: SmsDispatchResult = {
    delivered: false,
    status: 'failed',
    provider: cfg.provider,
    attempts,
    error: lastError || 'SMS dispatch failed.',
  };
  logWorkerEvent('warn', 'transactional_sms_failed', {
    provider: cfg.provider,
    template: params.template,
    orderNumber: params.order.orderNumber,
    error: failedResult.error,
  });
  await logSmsAttempt({
    orderNumber: params.order.orderNumber,
    template: params.template,
    recipientPhone: normalizedPhone,
    result: failedResult,
    env: params.env,
  });
  return failedResult;
}
