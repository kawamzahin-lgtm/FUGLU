import type { Order } from '../src/lib/commerce';
import {
  fetchWithTimeout,
  hasSupabaseServiceRole,
  logWorkerEvent,
  supabaseRestGetOne,
  supabaseRestUpsert,
  type WorkerEnv,
} from './supabaseAuth';

export type EmailTemplateKey =
  | 'order_placed'
  | 'payment_confirmed'
  | 'payment_failed'
  | 'payment_refunded'
  | 'order_confirmed'
  | 'order_shipped'
  | 'order_delivered'
  | 'order_cancelled';

export interface EmailDispatchResult {
  delivered: boolean;
  status: 'sent' | 'failed' | 'not_configured';
  provider: string;
  providerMessageId?: string;
  attempts: number;
  deduplicated?: boolean;
  error?: string;
}

function escapeEmailHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderOrderEmailTemplate(params: {
  template: EmailTemplateKey;
  order: Order;
  appUrl?: string;
}): { subject: string; html: string; text: string } {
  const { template, order, appUrl } = params;
  const trackUrl = appUrl
    ? `${appUrl.replace(/\/+$/, '')}/track?order=${encodeURIComponent(order.orderNumber)}`
    : `/track?order=${encodeURIComponent(order.orderNumber)}`;

  const headingMap: Record<
    EmailTemplateKey,
    { subject: string; headlineBn: string; headline: string; introBn: string; intro: string }
  > = {
    order_placed: {
      subject: `Order Received — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'ফুগলু কালেকশনে আপনার অর্ডার গৃহীত হয়েছে',
      headline: 'Thank you for your order at FUGLU COLLECTION',
      introBn: 'আমরা আপনার অর্ডারটি গ্রহণ করেছি এবং আপনার পছন্দের পোশাক/পণ্য সংরক্ষণ করেছি।',
      intro: 'We have received your order request and reserved your pieces in our boutique.',
    },
    payment_confirmed: {
      subject: `Payment Confirmed — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'আপনার অনলাইন পেমেন্ট সফলভাবে নিশ্চিত হয়েছে',
      headline: 'Your online payment is confirmed',
      introBn: `অর্ডার ${order.orderNumber}-এর পেমেন্ট যাচাই সম্পন্ন হয়েছে।`,
      intro: `Payment for order ${order.orderNumber} has been verified (${order.paymentTxId || order.paymentReference || 'Gateway verified'}).`,
    },
    payment_failed: {
      subject: `Payment Unsuccessful — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'অনলাইন পেমেন্ট সম্পন্ন হয়নি',
      headline: 'Your online payment was not completed',
      introBn: `অর্ডার ${order.orderNumber}-এর পেমেন্ট ব্যর্থ বা বাতিল হয়েছে এবং স্টক মুক্ত করা হয়েছে।`,
      intro: `The online payment attempt for order ${order.orderNumber} failed or was cancelled. Any reserved stock has been released.`,
    },
    payment_refunded: {
      subject: `Payment Refunded — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'আপনার অর্ডারের রিফান্ড প্রক্রিয়া সম্পন্ন হয়েছে',
      headline: 'Your payment refund has been processed',
      introBn: `অর্ডার ${order.orderNumber}-এর রিফান্ড অনুমোদিত ও প্রক্রিয়াকরণ করা হয়েছে।`,
      intro: `A refund for order ${order.orderNumber} (${order.paymentTxId || order.paymentReference || 'Gateway Ref'}) has been initiated to your original payment method.`,
    },
    order_confirmed: {
      subject: `Order Confirmed — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'আপনার অর্ডারটি নিশ্চিত করা হয়েছে',
      headline: 'Your order is confirmed for dispatch preparation',
      introBn: 'আমাদের আতেলিয়ের টিম আপনার অর্ডারটি যাচাই ও নিশ্চিত করেছে।',
      intro: 'Our atelier team has verified and confirmed your order.',
    },
    order_shipped: {
      subject: `Order Shipped — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'আপনার পার্সেল কুরিয়ারে পাঠানো হয়েছে',
      headline: 'Your FUGLU COLLECTION parcel is on the way',
      introBn: `আপনার অর্ডার ${order.city}-এর উদ্দেশ্যে পাঠানো হয়েছে।`,
      intro: `Your order is dispatched toward ${order.city}. Please keep your phone reachable for the courier.`,
    },
    order_delivered: {
      subject: `Order Delivered — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'আপনার অর্ডারটি ডেলিভারি সম্পন্ন হয়েছে',
      headline: 'Your order has been delivered',
      introBn: 'ফুগলু কালেকশনের সাথে থাকার জন্য ধন্যবাদ। ৩ দিনের মধ্যে এক্সচেঞ্জ সুবিধা প্রযোজ্য।',
      intro: 'We hope you love your curated FUGLU COLLECTION pieces. Unused items are eligible for our 3-day exchange policy.',
    },
    order_cancelled: {
      subject: `Order Cancelled — ${order.orderNumber} | FUGLU COLLECTION`,
      headlineBn: 'অর্ডার বাতিল সংক্রান্ত বিজ্ঞপ্তি',
      headline: 'Order cancellation notice',
      introBn: `অর্ডার ${order.orderNumber} বাতিল হিসেবে চিহ্নিত করা হয়েছে।`,
      intro: `Order ${order.orderNumber} has been marked as cancelled. Please reply to our concierge desk if you have any questions.`,
    },
  };

  const meta = headingMap[template];
  const itemRowsHtml = (order.items || [])
    .map(
      (it) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e6dfd3;">${escapeEmailHtml(it.titleEn)} (${escapeEmailHtml(it.variantLabel)}${it.color ? ` · ${escapeEmailHtml(it.color)}` : ''}) × ${it.quantity}</td><td style="padding:8px 0;border-bottom:1px solid #e6dfd3;text-align:right;font-family:monospace;">BDT ${Math.round(it.unitPriceBDT * it.quantity).toLocaleString('en-US')}</td></tr>`
    )
    .join('');

  const itemLinesText = (order.items || [])
    .map(
      (it) =>
        `- ${it.titleEn} (${it.variantLabel}${it.color ? ` · ${it.color}` : ''}) x ${it.quantity}: BDT ${Math.round(it.unitPriceBDT * it.quantity).toLocaleString('en-US')}`
    )
    .join('\n');

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F3EEE3;font-family:Georgia,serif;color:#11110F;">
    <div style="max-width:600px;margin:0 auto;background:#FAF7F0;border:1px solid rgba(200,164,93,0.35);border-radius:10px;overflow:hidden;">
      <div style="background:#11110F;padding:20px 24px;color:#C8A45D;">
        <div style="font-size:20px;font-weight:bold;letter-spacing:2px;">FUGLU COLLECTION</div>
        <div style="font-size:12px;color:#E5DFD3;margin-top:4px;">Elegance in Every Thread · Order ${escapeEmailHtml(order.orderNumber)}</div>
      </div>
      <div style="padding:24px;font-family:sans-serif;font-size:14px;line-height:1.6;">
        <div style="font-size:13px;color:#8F6E2C;font-weight:bold;margin-bottom:4px;">${escapeEmailHtml(meta.headlineBn)}</div>
        <h2 style="margin-top:0;font-family:Georgia,serif;color:#11110F;">${escapeEmailHtml(meta.headline)}</h2>
        <p style="margin-bottom:6px;color:#3E3A32;">${escapeEmailHtml(meta.introBn)}</p>
        <p style="margin-top:0;">${escapeEmailHtml(meta.intro)}</p>
        <p><strong>Customer:</strong> ${escapeEmailHtml(order.customerName)}<br/>
        <strong>Delivery:</strong> ${escapeEmailHtml(order.address)}, ${escapeEmailHtml(order.city)}<br/>
        <strong>Payment:</strong> ${escapeEmailHtml(order.paymentMethod.toUpperCase())} (${escapeEmailHtml(order.paymentVerificationStatus || 'pending_cod')})</p>
        <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
          ${itemRowsHtml}
          <tr>
            <td style="padding:10px 0;font-weight:bold;">Total / সর্বমোট (incl. delivery BDT ${Math.round(order.deliveryFeeBDT)})</td>
            <td style="padding:10px 0;text-align:right;font-weight:bold;font-family:monospace;">BDT ${Math.round(order.totalBDT).toLocaleString('en-US')}</td>
          </tr>
        </table>
        <p><a href="${escapeEmailHtml(trackUrl)}" style="display:inline-block;background:#11110F;color:#C8A45D;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold;">অর্ডার ট্র্যাক করুন · Track Order</a></p>
      </div>
    </div>
  </body>
</html>`;

  const text = `${meta.headlineBn}
${meta.headline}

${meta.introBn}
${meta.intro}

Order #: ${order.orderNumber}
Customer: ${order.customerName} (${order.customerPhone})
Address: ${order.address}, ${order.city}
Payment: ${order.paymentMethod.toUpperCase()} (${order.paymentVerificationStatus || 'pending_cod'})

Items:
${itemLinesText}

Delivery Fee: BDT ${Math.round(order.deliveryFeeBDT)}
Total: BDT ${Math.round(order.totalBDT)}

Track your order: ${trackUrl}
`;

  return { subject: meta.subject, html, text };
}

function detectConfiguredProvider(env: WorkerEnv): 'resend' | 'postmark' | 'webhook' | 'unconfigured' {
  if ((env.RESEND_API_KEY || '').trim()) return 'resend';
  if ((env.POSTMARK_SERVER_TOKEN || '').trim()) return 'postmark';
  if ((env.EMAIL_WEBHOOK_URL || '').trim()) return 'webhook';
  return 'unconfigured';
}

export function isEmailServiceConfigured(env: WorkerEnv): boolean {
  return detectConfiguredProvider(env) !== 'unconfigured';
}

async function logEmailAttempt(params: {
  orderNumber?: string;
  template: EmailTemplateKey;
  recipient: string;
  result: EmailDispatchResult;
  env: WorkerEnv;
}) {
  if (!hasSupabaseServiceRole(params.env)) return;
  await supabaseRestUpsert({
    table: 'email_logs',
    row: {
      id: `eml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      order_number: params.orderNumber || null,
      template: params.template,
      recipient: params.recipient,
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

export async function dispatchTransactionalEmail(params: {
  template: EmailTemplateKey;
  order: Order;
  env: WorkerEnv;
  appUrl?: string;
  retries?: number;
}): Promise<EmailDispatchResult> {
  const recipient = (params.order.customerEmail || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return {
      delivered: false,
      status: 'not_configured',
      provider: 'no_recipient',
      attempts: 0,
    };
  }

  // Idempotent duplicate send guard
  if (hasSupabaseServiceRole(params.env) && params.order.orderNumber) {
    const existing = await supabaseRestGetOne(
      'email_logs',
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

  const provider = detectConfiguredProvider(params.env);
  if (provider === 'unconfigured') {
    const result: EmailDispatchResult = {
      delivered: false,
      status: 'not_configured',
      provider: 'unconfigured',
      attempts: 1,
      error: 'No email provider secret configured (RESEND_API_KEY, POSTMARK_SERVER_TOKEN, or EMAIL_WEBHOOK_URL).',
    };
    await logEmailAttempt({
      orderNumber: params.order.orderNumber,
      template: params.template,
      recipient,
      result,
      env: params.env,
    });
    return result;
  }

  const { subject, html, text } = renderOrderEmailTemplate({
    template: params.template,
    order: params.order,
    appUrl: params.appUrl || params.env.APP_URL,
  });
  const fromAddress = (params.env.EMAIL_FROM || 'orders@fuglucollection.com').trim();
  const maxRetries = Math.max(0, Math.min(3, params.retries ?? 2));
  let attempts = 0;
  let lastError = '';

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    attempts = attempt + 1;
    try {
      let res: Response;
      if (provider === 'resend') {
        res = await fetchWithTimeout(
          'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${params.env.RESEND_API_KEY!.trim()}`,
            },
            body: JSON.stringify({
              from: `FUGLU COLLECTION <${fromAddress}>`,
              to: [recipient],
              subject,
              html,
              text,
            }),
          },
          7000
        );
      } else if (provider === 'postmark') {
        res = await fetchWithTimeout(
          'https://api.postmarkapp.com/email',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-Postmark-Server-Token': params.env.POSTMARK_SERVER_TOKEN!.trim(),
            },
            body: JSON.stringify({
              From: fromAddress,
              To: recipient,
              Subject: subject,
              HtmlBody: html,
              TextBody: text,
            }),
          },
          7000
        );
      } else {
        const hook = new URL(params.env.EMAIL_WEBHOOK_URL!.trim());
        if (hook.protocol !== 'https:' && hook.protocol !== 'http:') {
          throw new Error('EMAIL_WEBHOOK_URL must be http(s).');
        }
        res = await fetchWithTimeout(
          hook.toString(),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: fromAddress,
              to: recipient,
              subject,
              html,
              text,
              template: params.template,
              orderNumber: params.order.orderNumber,
            }),
          },
          7000
        );
      }

      if (res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          id?: string;
          MessageID?: string;
        };
        const result: EmailDispatchResult = {
          delivered: true,
          status: 'sent',
          provider,
          providerMessageId: payload.id || payload.MessageID,
          attempts,
        };
        logWorkerEvent('info', 'transactional_email_sent', {
          provider,
          template: params.template,
          orderNumber: params.order.orderNumber,
        });
        await logEmailAttempt({
          orderNumber: params.order.orderNumber,
          template: params.template,
          recipient,
          result,
          env: params.env,
        });
        return result;
      }

      lastError = `HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`;
      if (attempt < maxRetries && (res.status === 429 || res.status >= 500)) {
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)));
        continue;
      }
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt)));
        continue;
      }
      break;
    }
  }

  const failedResult: EmailDispatchResult = {
    delivered: false,
    status: 'failed',
    provider,
    attempts,
    error: lastError || 'Email dispatch failed.',
  };
  logWorkerEvent('warn', 'transactional_email_failed', {
    provider,
    template: params.template,
    orderNumber: params.order.orderNumber,
    error: failedResult.error,
  });
  await logEmailAttempt({
    orderNumber: params.order.orderNumber,
    template: params.template,
    recipient,
    result: failedResult,
    env: params.env,
  });
  return failedResult;
}
