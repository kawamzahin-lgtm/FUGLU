import {
  isAllowedOrderStatusTransition,
  isCosmeticsCategory,
  isSafeMediaUrl,
  type AgentPlatformConfig,
  type Category,
  type Order,
  type OrderStatus,
  type PaymentVerificationStatus,
  type Product,
  type PromoCode,
  type PromoPage,
  type SiteCMSConfig,
  type SupportTicket,
  type TrackingConfig,
} from '../src/lib/commerce';
import { purgeStorefrontCaches } from './cacheHelper';
import { dispatchTransactionalEmail, type EmailTemplateKey } from './emailService';
import { handleAdminMediaUpload } from './mediaPipeline';
import { refundBkashPayment } from './payments/bkash';
import { buildOrderInvoicePdfBytes } from './pdfInvoice';
import { dispatchTransactionalSms, normalizeBangladeshPhone, type SmsTemplateKey } from './smsService';
import {
  initiateSslCommerzRefund,
  querySslCommerzRefundStatus,
  reconcileSslCommerzTransaction,
} from './sslcommerz';
import {
  hasSupabaseServiceRole,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestDelete,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  supabaseServiceRpc,
  verifyAdminRole,
  verifySupabaseToken,
  type VerifiedSupabaseUser,
  type WorkerEnv,
} from './supabaseAuth';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
};

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
]);

const VALID_PAYMENT_VERIFICATION = new Set<PaymentVerificationStatus>([
  'pending_cod',
  'manual_unverified',
  'gateway_not_integrated',
  'awaiting_gateway',
  'verified',
  'failed',
  'refunded',
]);

const VALID_TICKET_STATUSES = new Set<SupportTicket['status']>(['open', 'in_progress', 'resolved']);

async function requireAuthenticatedAdmin(request: Request, env: WorkerEnv): Promise<
  | { ok: true; user: VerifiedSupabaseUser; role: 'super_admin' | 'admin' | 'manager' }
  | { ok: false; res: Response }
> {
  const reqHost = resolveRequestMockHostname(request);
  const authUser = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!authUser) {
    return {
      ok: false,
      res: Response.json({ error: 'Authentication required.' }, { status: 401, headers: NO_STORE_HEADERS }),
    };
  }
  const role = await verifyAdminRole(authUser, env, reqHost);
  if (!role) {
    return {
      ok: false,
      res: Response.json({ error: 'Admin role required.' }, { status: 403, headers: NO_STORE_HEADERS }),
    };
  }
  return { ok: true, user: authUser, role };
}

function buildSlug(raw: string | undefined, fallback: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return clean || fallback;
}

function makeId(prefix: string, raw?: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 7);
  return clean ? `${prefix}-${clean}-${suffix}` : `${prefix}-${Date.now()}-${suffix}`;
}

export async function handleAdminMutationOrQuery(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  // Match only new Admin mutation/media/email/invoice routes; existing GET endpoints remain in workers/index.ts
  const isNewAdminRoute =
    pathname === '/api/admin/cms' ||
    pathname === '/api/admin/integrations' ||
    pathname === '/api/admin/categories' ||
    pathname.startsWith('/api/admin/categories/') ||
    pathname === '/api/admin/products' ||
    pathname.startsWith('/api/admin/products/') ||
    pathname === '/api/admin/promo-codes' ||
    pathname.startsWith('/api/admin/promo-codes/') ||
    pathname === '/api/admin/promo-pages' ||
    pathname.startsWith('/api/admin/promo-pages/') ||
    pathname === '/api/admin/orders/status' ||
    pathname === '/api/admin/tickets/status' ||
    pathname === '/api/admin/media/upload' ||
    pathname === '/api/admin/email-logs' ||
    pathname === '/api/admin/sms-logs' ||
    pathname === '/api/admin/payments/transactions' ||
    pathname === '/api/admin/payments/verify' ||
    pathname === '/api/admin/payments/refund' ||
    pathname.startsWith('/api/admin/customers/') ||
    (pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/invoice'));

  if (!isNewAdminRoute) return null;

  const auth = await requireAuthenticatedAdmin(request, env);
  if (!auth.ok) return auth.res;

  if (!hasSupabaseServiceRole(env)) {
    return Response.json(
      { error: 'Live Admin API routes require SUPABASE_SERVICE_ROLE_KEY configured on the server.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  // 1. Admin Media Upload (Magic bytes + dimensions + media_assets)
  if (pathname === '/api/admin/media/upload' && request.method === 'POST') {
    return handleAdminMediaUpload(request, auth.user, env);
  }

  // 2. Admin Email Delivery Logs
  if (pathname === '/api/admin/email-logs' && request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
    const rows = await supabaseRestSelect(
      'email_logs',
      `select=*&order=created_at.desc&limit=${limit}`,
      env
    );
    const logs = rows.map((r) => ({
      id: String(r.id || ''),
      orderNumber: typeof r.order_number === 'string' ? r.order_number : undefined,
      template: String(r.template || ''),
      recipient: String(r.recipient || ''),
      provider: String(r.provider || 'unconfigured'),
      status: String(r.status || 'not_configured'),
      providerMessageId:
        typeof r.provider_message_id === 'string' ? r.provider_message_id : undefined,
      attempts: Number(r.attempts || 1),
      lastError: typeof r.last_error === 'string' ? r.last_error : undefined,
      createdAt: String(r.created_at || ''),
    }));
    return Response.json({ ok: true, logs }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 2b. Admin SMS Delivery Logs
  if (pathname === '/api/admin/sms-logs' && request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
    const rows = await supabaseRestSelect(
      'sms_logs',
      `select=*&order=created_at.desc&limit=${limit}`,
      env
    );
    const logs = rows.map((r) => ({
      id: String(r.id || ''),
      orderNumber: typeof r.order_number === 'string' ? r.order_number : undefined,
      template: String(r.template || ''),
      recipientPhone: String(r.recipient_phone || ''),
      provider: String(r.provider || 'unconfigured'),
      status: String(r.status || 'not_configured'),
      providerMessageId:
        typeof r.provider_message_id === 'string' ? r.provider_message_id : undefined,
      attempts: Number(r.attempts || 1),
      lastError: typeof r.last_error === 'string' ? r.last_error : undefined,
      createdAt: String(r.created_at || ''),
    }));
    return Response.json({ ok: true, logs }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 2c. Admin Payment Gateway Transactions Ledger
  if (pathname === '/api/admin/payments/transactions' && request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 40)));
    const gateway = (url.searchParams.get('gateway') || '').trim().toLowerCase();
    const orderNumber = (url.searchParams.get('orderNumber') || '').trim().toUpperCase();
    const parts = ['select=*', 'order=created_at.desc', `limit=${limit}`];
    if (gateway && ['sslcommerz', 'bkash', 'nagad', 'rocket'].includes(gateway)) {
      parts.push(`gateway=eq.${encodeURIComponent(gateway)}`);
    }
    if (orderNumber) {
      parts.push(`order_number=eq.${encodeURIComponent(orderNumber)}`);
    }
    const rows = await supabaseRestSelect('payment_transactions', parts.join('&'), env);
    const transactions = rows.map((r) => ({
      id: String(r.id || ''),
      orderId: String(r.order_id || ''),
      orderNumber: String(r.order_number || ''),
      gateway: String(r.gateway || 'sslcommerz'),
      tranId: String(r.tran_id || ''),
      valId: typeof r.val_id === 'string' ? r.val_id : undefined,
      bankTranId: typeof r.bank_tran_id === 'string' ? r.bank_tran_id : undefined,
      gatewayTxId: typeof r.gateway_tx_id === 'string' ? r.gateway_tx_id : undefined,
      amountBDT: Number(r.amount_bdt || 0),
      currency: String(r.currency || 'BDT'),
      status: String(r.status || 'initiated'),
      refundRefId: typeof r.refund_ref_id === 'string' ? r.refund_ref_id : undefined,
      refundAmountBDT:
        r.refund_amount_bdt === null || r.refund_amount_bdt === undefined
          ? undefined
          : Number(r.refund_amount_bdt),
      refundStatus: typeof r.refund_status === 'string' ? r.refund_status : undefined,
      refundReason: typeof r.refund_reason === 'string' ? r.refund_reason : undefined,
      refundedAt: typeof r.refunded_at === 'string' ? r.refunded_at : undefined,
      expiresAt: typeof r.expires_at === 'string' ? r.expires_at : undefined,
      verifiedAt: typeof r.verified_at === 'string' ? r.verified_at : undefined,
      createdAt: String(r.created_at || ''),
    }));
    return Response.json({ ok: true, transactions }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 2d. Admin Gateway Transaction Reconcile / Timeout Expiry Check
  if (pathname === '/api/admin/payments/verify' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      tranId?: string;
      expireAbandoned?: boolean;
    };
    const tranId = (body.tranId || '').trim();
    if (!tranId) {
      return Response.json({ error: 'tranId is required.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    const appOrigin = (env.APP_URL || url.origin).replace(/\/+$/, '');
    const res = await reconcileSslCommerzTransaction({
      tranId,
      env,
      appOrigin,
      expireAbandoned: Boolean(body.expireAbandoned),
    });
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: res.status, headers: NO_STORE_HEADERS });
    }
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'reconcile_gateway_tx',
      tranId,
      outcome: res.outcome,
    });
    return Response.json(res, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 2e. Admin Gateway Refund Initiation & Status Query (SSLCommerz / bKash)
  if (pathname === '/api/admin/payments/refund' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      orderNumber?: string;
      gateway?: string;
      amountBDT?: number;
      reason?: string;
      refundRefId?: string;
    };
    const appOrigin = (env.APP_URL || url.origin).replace(/\/+$/, '');

    if (body.refundRefId && !body.orderNumber) {
      const pollRes = await querySslCommerzRefundStatus({
        refundRefId: body.refundRefId.trim(),
        env,
        appOrigin,
      });
      if (!pollRes.ok) {
        return Response.json(
          { error: pollRes.error },
          { status: pollRes.status, headers: NO_STORE_HEADERS }
        );
      }
      return Response.json(pollRes, { status: 200, headers: NO_STORE_HEADERS });
    }

    const orderNumber = (body.orderNumber || '').trim().toUpperCase();
    if (!orderNumber) {
      return Response.json(
        { error: 'orderNumber is required for refund initiation.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const reason = (body.reason || 'Customer refund approved by FUGLU Admin').trim();
    const txRows = await supabaseRestSelect(
      'payment_transactions',
      `order_number=eq.${encodeURIComponent(orderNumber)}&status=eq.validated&order=created_at.desc&limit=1`,
      env
    );
    const txGateway = (body.gateway || String(txRows[0]?.gateway || 'sslcommerz'))
      .trim()
      .toLowerCase();

    if (txGateway === 'bkash') {
      const res = await refundBkashPayment({
        orderNumber,
        amountBDT: body.amountBDT,
        reason,
        env,
        appOrigin,
      });
      if (!res.ok) {
        return Response.json({ error: res.error }, { status: res.status, headers: NO_STORE_HEADERS });
      }
      logWorkerEvent('info', 'admin_mutation_audit', {
        uid: auth.user.uid,
        role: auth.role,
        action: 'refund_bkash',
        orderNumber,
        refundRefId: res.refundRefId,
      });
      return Response.json(res, { status: 200, headers: NO_STORE_HEADERS });
    }

    if (txGateway === 'sslcommerz') {
      const res = await initiateSslCommerzRefund({
        orderNumber,
        amountBDT: body.amountBDT,
        reason,
        env,
        appOrigin,
      });
      if (!res.ok) {
        return Response.json({ error: res.error }, { status: res.status, headers: NO_STORE_HEADERS });
      }
      logWorkerEvent('info', 'admin_mutation_audit', {
        uid: auth.user.uid,
        role: auth.role,
        action: 'refund_sslcommerz',
        orderNumber,
        refundRefId: res.refundRefId,
      });
      return Response.json(res, { status: 200, headers: NO_STORE_HEADERS });
    }

    return Response.json(
      {
        error: `Direct automated gateway refund is currently supported for SSLCommerz and bKash. For ${txGateway.toUpperCase()}, refund externally and update payment verification status to "refunded".`,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // 2f. Admin Customer Profile Update & Order History
  if (pathname.startsWith('/api/admin/customers/')) {
    const rest = pathname.slice('/api/admin/customers/'.length);
    if (rest.endsWith('/orders') && request.method === 'GET') {
      const customerUid = decodeURIComponent(rest.slice(0, -'/orders'.length)).trim();
      if (!customerUid) {
        return Response.json({ error: 'Customer UID is required.' }, { status: 400 });
      }
      const customerRow = await supabaseRestGetOne(
        'customers',
        `uid=eq.${encodeURIComponent(customerUid)}`,
        env
      );
      const phone = customerRow ? String(customerRow.phone || '').trim() : '';
      const filter = phone
        ? `or=(customer_uid.eq.${encodeURIComponent(customerUid)},customer_phone.eq.${encodeURIComponent(phone)})`
        : `customer_uid=eq.${encodeURIComponent(customerUid)}`;
      const rows = await supabaseRestSelect(
        'orders',
        `select=*&${filter}&order=created_at.desc&limit=50`,
        env
      );
      return Response.json({ ok: true, rows }, { status: 200, headers: NO_STORE_HEADERS });
    }

    if (!rest.includes('/') && request.method === 'PATCH') {
      const customerUid = decodeURIComponent(rest).trim();
      const body = (await request.json().catch(() => ({}))) as {
        name?: string;
        phone?: string;
        email?: string;
        defaultAddress?: string;
        defaultCity?: string;
      };
      const name = (body.name || '').trim().slice(0, 120);
      const phone = (body.phone || '').trim().slice(0, 40);
      const email = (body.email || '').trim().slice(0, 160);
      const defaultAddress = (body.defaultAddress || '').trim().slice(0, 360);
      const defaultCity = (body.defaultCity || '').trim().slice(0, 80);

      if (name.length < 2) {
        return Response.json({ error: 'Customer name must be at least 2 characters.' }, { status: 400 });
      }
      if (phone && !normalizeBangladeshPhone(phone) && phone.replace(/\D+/g, '').length < 6) {
        return Response.json({ error: 'Please provide a valid customer phone number.' }, { status: 400 });
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return Response.json({ error: 'Please provide a valid email address.' }, { status: 400 });
      }

      const patchRes = await supabaseRestUpdate({
        table: 'customers',
        filterQuery: `uid=eq.${encodeURIComponent(customerUid)}`,
        patch: {
          name,
          phone,
          email,
          default_address: defaultAddress,
          default_city: defaultCity,
          updated_at: new Date().toISOString(),
        },
        env,
        returnRepresentation: true,
      });
      if (!patchRes.ok || !patchRes.rows?.length) {
        return Response.json(
          { error: patchRes.error || 'Customer record not found.' },
          { status: patchRes.ok ? 404 : 400, headers: NO_STORE_HEADERS }
        );
      }

      logWorkerEvent('info', 'admin_mutation_audit', {
        uid: auth.user.uid,
        role: auth.role,
        action: 'update_customer_profile',
        customerUid,
      });
      return Response.json(
        { ok: true, customer: patchRes.rows[0] },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
  }

  // 3. Admin Commercial PDF Invoice Download
  if (pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/invoice') && request.method === 'GET') {
    const seg = pathname.slice('/api/admin/orders/'.length, -'/invoice'.length);
    const orderNumber = decodeURIComponent(seg).trim().toUpperCase();
    const row = await supabaseRestGetOne(
      'orders',
      `order_number=eq.${encodeURIComponent(orderNumber)}`,
      env
    );
    if (!row) {
      return Response.json({ error: 'Order not found.' }, { status: 404, headers: NO_STORE_HEADERS });
    }
    const order: Order = {
      id: String(row.id || ''),
      orderNumber: String(row.order_number || orderNumber),
      invoiceNumber:
        typeof row.invoice_number === 'string' && row.invoice_number
          ? row.invoice_number
          : `INV-${orderNumber}`,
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
      paymentMethod: String(row.payment_method || 'cod') as Order['paymentMethod'],
      paymentReference:
        typeof row.payment_reference === 'string' ? row.payment_reference : undefined,
      paymentVerificationStatus: String(
        row.payment_verification_status || 'pending_cod'
      ) as Order['paymentVerificationStatus'],
      paymentTxId: typeof row.payment_tx_id === 'string' ? row.payment_tx_id : undefined,
      status: String(row.status || 'pending') as Order['status'],
      notes: typeof row.notes === 'string' ? row.notes : undefined,
      createdAt: String(row.created_at || new Date().toISOString()),
    };
    const invoiceLang = url.searchParams.get('lang') === 'bn' ? 'bn' : 'en';
    const pdfBytes = await buildOrderInvoicePdfBytes(order, undefined, { lang: invoiceLang });
    return new Response(pdfBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Invoice-${order.orderNumber}.pdf"`,
      },
    });
  }

  // 4. Save CMS & Version History
  if (pathname === '/api/admin/cms' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      cms?: SiteCMSConfig;
      trackingPublic?: Partial<TrackingConfig>;
      versionMeta?: { label?: string; savedBy?: string };
    };
    if (!body.cms || typeof body.cms !== 'object') {
      return Response.json({ error: 'Valid CMS configuration is required.' }, { status: 400 });
    }
    const existingPublic = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const prevVal = (existingPublic?.value as Record<string, unknown> | undefined) || {};
    const prevTracking = (prevVal.tracking as Record<string, unknown> | undefined) || {};
    const nextTracking = body.trackingPublic
      ? { ...prevTracking, ...body.trackingPublic }
      : prevTracking;
    const prevHistory = Array.isArray(prevVal.cmsVersions)
      ? (prevVal.cmsVersions as Array<Record<string, unknown>>)
      : [];

    const entry = {
      id: makeId('ver'),
      label:
        (body.versionMeta?.label || `Published Snapshot (${new Date().toLocaleTimeString()})`).slice(0, 140),
      savedAt: new Date().toISOString(),
      savedBy: (body.versionMeta?.savedBy || auth.user.email || 'Admin Studio').slice(0, 120),
      cms: body.cms,
    };
    const nextHistory = [entry, ...prevHistory].slice(0, 15);

    const upsertRes = await supabaseRestUpsert({
      table: 'site_settings',
      row: {
        key: 'public',
        value: {
          ...prevVal,
          cms: body.cms,
          tracking: nextTracking,
          cmsVersions: nextHistory,
        },
        updated_at: new Date().toISOString(),
      },
      env,
    });
    if (!upsertRes.ok) {
      return Response.json({ error: upsertRes.error || 'Failed to save CMS.' }, { status: 500 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'save_cms',
    });
    return Response.json({ ok: true, versions: nextHistory }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 5. Save Integrations & Public Analytics/Agent Flags
  if (pathname === '/api/admin/integrations' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      tracking?: TrackingConfig;
      agentConfig?: AgentPlatformConfig;
      cms?: SiteCMSConfig;
    };
    if (!body.tracking || !body.agentConfig || !body.cms) {
      return Response.json({ error: 'Missing tracking, agentConfig, or cms payload.' }, { status: 400 });
    }

    const existingPublic = await supabaseRestGetOne('site_settings', 'key=eq.public', env);
    const prevVal = (existingPublic?.value as Record<string, unknown> | undefined) || {};

    const publicTracking: Partial<TrackingConfig> = {
      metaBusinessId: body.tracking.metaBusinessId,
      metaPixelId: body.tracking.metaPixelId,
      metaCapiEnabled: body.tracking.metaCapiEnabled,
      gtmContainerId: body.tracking.gtmContainerId,
      stapeServerUrl: body.tracking.stapeServerUrl,
      tiktokPixelId: body.tracking.tiktokPixelId,
      tiktokAdsEnabled: body.tracking.tiktokAdsEnabled,
      ga4MeasurementId: body.tracking.ga4MeasurementId,
      googleSiteVerification: body.tracking.googleSiteVerification || '',
    };

    const [intRes, pubRes] = await Promise.all([
      supabaseRestUpsert({
        table: 'site_settings',
        row: {
          key: 'admin_integrations',
          value: { tracking: body.tracking, agentConfig: body.agentConfig },
          updated_at: new Date().toISOString(),
        },
        env,
      }),
      supabaseRestUpsert({
        table: 'site_settings',
        row: {
          key: 'public',
          value: {
            ...prevVal,
            cms: body.cms,
            tracking: publicTracking,
            agentBEnabled: body.agentConfig.agentB.enabled,
          },
          updated_at: new Date().toISOString(),
        },
        env,
      }),
    ]);

    if (!intRes.ok || !pubRes.ok) {
      return Response.json(
        { error: intRes.error || pubRes.error || 'Failed to save integrations.' },
        { status: 500 }
      );
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'save_integrations',
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 6. Categories Upsert & Delete
  if (pathname === '/api/admin/categories' && request.method === 'POST') {
    const cat = (await request.json().catch(() => ({}))) as Partial<Category>;
    if (!cat.nameEn?.trim() && !cat.nameBn?.trim()) {
      return Response.json({ error: 'Category name is required.' }, { status: 400 });
    }
    const id = cat.id || makeId('cat', cat.nameEn || cat.nameBn);
    const slug = buildSlug(cat.slug || cat.nameEn, id);

    const slugCollisions = await supabaseRestSelect(
      'categories',
      `select=id,slug&slug=eq.${encodeURIComponent(slug)}&limit=2`,
      env
    );
    if (slugCollisions.some((c) => String(c.id || '') !== id)) {
      return Response.json(
        { error: `Category slug "${slug}" is already used by another category.` },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const parentId = cat.parentId || null;
    const level = typeof cat.level === 'number' ? cat.level : parentId ? 1 : 0;

    const row = {
      id,
      slug,
      parent_id: parentId,
      level,
      name_bn: (cat.nameBn || cat.nameEn || '').trim().slice(0, 140),
      name_en: (cat.nameEn || cat.nameBn || '').trim().slice(0, 140),
      description_bn: (cat.descriptionBn || '').trim().slice(0, 600),
      description_en: (cat.descriptionEn || '').trim().slice(0, 600),
      image_url: cat.imageUrl || '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg',
      sort_order: Number(cat.sortOrder) || 10,
      is_active: cat.isActive !== false,
      is_core: Boolean(cat.isCore),
      updated_at: new Date().toISOString(),
    };

    const res = await supabaseRestUpsert({ table: 'categories', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save category.' }, { status: 400 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_category',
      categoryId: id,
    });

    return Response.json(
      {
        ok: true,
        category: {
          id,
          slug,
          parentId,
          level,
          nameBn: row.name_bn,
          nameEn: row.name_en,
          descriptionBn: row.description_bn,
          descriptionEn: row.description_en,
          imageUrl: row.image_url,
          sortOrder: row.sort_order,
          isActive: row.is_active,
          isCore: row.is_core,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/categories/') && request.method === 'DELETE') {
    const categoryId = decodeURIComponent(pathname.slice('/api/admin/categories/'.length)).trim();
    const existing = await supabaseRestGetOne('categories', `id=eq.${encodeURIComponent(categoryId)}`, env);
    if (!existing) {
      return Response.json({ error: 'Category not found.' }, { status: 404 });
    }
    if (existing.is_core) {
      return Response.json(
        { error: 'Core FUGLU categories cannot be deleted.' },
        { status: 400 }
      );
    }
    const children = await supabaseRestSelect(
      'categories',
      `select=id&parent_id=eq.${encodeURIComponent(categoryId)}&limit=1`,
      env
    );
    if (children.length > 0) {
      return Response.json(
        { error: 'Please reassign or delete child subcategories first.' },
        { status: 409 }
      );
    }

    const del = await supabaseRestDelete({
      table: 'categories',
      filterQuery: `id=eq.${encodeURIComponent(categoryId)}`,
      env,
    });
    if (!del.ok) {
      return Response.json(
        { error: del.error || 'Cannot delete category referenced by products.' },
        { status: 409 }
      );
    }
    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'delete_category',
      categoryId,
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 7. Products Upsert & Delete
  if (pathname === '/api/admin/products' && request.method === 'POST') {
    const prod = (await request.json().catch(() => ({}))) as Partial<Product>;
    if (!prod.titleEn?.trim() && !prod.titleBn?.trim()) {
      return Response.json({ error: 'Product title is required.' }, { status: 400 });
    }
    if (!prod.categoryId?.trim()) {
      return Response.json({ error: 'Category ID is required.' }, { status: 400 });
    }

    const id = prod.id || makeId('prod', prod.titleEn || prod.titleBn);
    const slug = buildSlug(prod.slug || prod.titleEn, id);

    if (prod.promoVideoUrl && !isSafeMediaUrl(prod.promoVideoUrl)) {
      return Response.json(
        { error: 'Invalid product showcase video URL.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const slugCollisions = await supabaseRestSelect(
      'products',
      `select=id,slug&slug=eq.${encodeURIComponent(slug)}&limit=2`,
      env
    );
    if (slugCollisions.some((p) => String(p.id || '') !== id)) {
      return Response.json(
        { error: `Product slug "${slug}" is already used by another product.` },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const catRows = await supabaseRestSelect('categories', 'select=id,parent_id&limit=100', env);
    const cats = catRows.map((c) => ({
      id: String(c.id || ''),
      parentId: typeof c.parent_id === 'string' ? c.parent_id : null,
    })) as Category[];
    const isCosmetics = isCosmeticsCategory(prod.categoryId, cats);

    const rawVariants =
      Array.isArray(prod.variants) && prod.variants.length > 0
        ? prod.variants.slice(0, 30)
        : [
            {
              id: makeId('v', 'std'),
              labelBn: 'স্ট্যান্ডার্ড',
              labelEn: 'Standard',
              sku: `${prod.sku || 'FC'}-STD`,
              stock: 10,
            },
          ];

    const variants = rawVariants.map((v) => {
      const next = {
        ...v,
        stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
      };
      if (isCosmetics) {
        delete next.color;
        delete next.colorBn;
        delete next.colorHex;
      }
      return next;
    });

    const colorOptions = isCosmetics
      ? []
      : (Array.isArray(prod.colorOptions) ? prod.colorOptions : [])
          .map((c) => ({
            name: (c.name || '').trim().slice(0, 60),
            ...(c.nameBn?.trim() ? { nameBn: c.nameBn.trim().slice(0, 80) } : {}),
            ...(c.hex?.trim() ? { hex: c.hex.trim().slice(0, 16) } : {}),
            images: Array.isArray(c.images) ? c.images.filter(Boolean).slice(0, 8) : [],
          }))
          .filter((c) => Boolean(c.name))
          .slice(0, 20);

    const mergedColors = isCosmetics
      ? []
      : Array.from(
          new Set([
            ...colorOptions.map((c) => c.name),
            ...(Array.isArray(prod.colors) ? prod.colors.map((c) => c.trim()).filter(Boolean) : []),
          ])
        ).slice(0, 20);

    const row = {
      id,
      category_id: prod.categoryId.trim(),
      subcategory_id: prod.subcategoryId || null,
      slug,
      title_bn: (prod.titleBn || prod.titleEn || '').trim().slice(0, 200),
      title_en: (prod.titleEn || prod.titleBn || '').trim().slice(0, 200),
      subtitle_bn: (prod.subtitleBn || '').trim().slice(0, 300),
      subtitle_en: (prod.subtitleEn || '').trim().slice(0, 300),
      description_bn: (prod.descriptionBn || '').trim().slice(0, 3000),
      description_en: (prod.descriptionEn || '').trim().slice(0, 3000),
      seo_title: (prod.seoTitle || '').trim().slice(0, 180),
      seo_description: (prod.seoDescription || '').trim().slice(0, 360),
      tags: Array.isArray(prod.tags) ? prod.tags.slice(0, 20) : [],
      sizes: Array.isArray(prod.sizes) ? prod.sizes.slice(0, 20) : [],
      colors: mergedColors,
      color_options: colorOptions,
      sku: (prod.sku || `FC-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
      price_bdt: Math.max(1, Number(prod.priceBDT || 1)),
      compare_at_price_bdt: prod.compareAtPriceBDT ? Number(prod.compareAtPriceBDT) : null,
      images:
        Array.isArray(prod.images) && prod.images.length > 0
          ? prod.images.slice(0, 10)
          : ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'],
      promo_video_url: prod.promoVideoUrl || null,
      variants,
      featured: prod.featured !== false,
      is_active: prod.isActive !== false,
      updated_at: new Date().toISOString(),
    };

    // Invoke atomic PostgreSQL function save_product_atomic via service role RPC
    const atomicRes = await supabaseServiceRpc<{ ok: boolean; productId: string; variantCount: number }>(
      'save_product_atomic',
      {
        p_product: row,
        p_variants: variants,
      },
      env,
      12000
    );

    if (!atomicRes.ok) {
      logWorkerEvent('error', 'admin_product_atomic_save_failed', {
        productId: id,
        error: atomicRes.error,
      });
      return Response.json(
        { error: atomicRes.error || 'Failed to save product and synchronize inventory atomically.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_product_atomic',
      productId: id,
    });

    return Response.json(
      {
        ok: true,
        product: {
          ...prod,
          id,
          slug,
          variants,
          colors: mergedColors.length > 0 ? mergedColors : undefined,
          colorOptions: colorOptions.length > 0 ? colorOptions : undefined,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/products/') && request.method === 'DELETE') {
    const productId = decodeURIComponent(pathname.slice('/api/admin/products/'.length)).trim();
    const linkedPromo = await supabaseRestSelect(
      'promo_pages',
      `select=id,title_en&product_id=eq.${encodeURIComponent(productId)}&limit=1`,
      env
    );
    if (linkedPromo.length > 0) {
      return Response.json(
        {
          error: `Cannot delete product while promotional funnel "${String(linkedPromo[0].title_en || linkedPromo[0].id)}" references it. Delete or reassign that promo page first.`,
        },
        { status: 409 }
      );
    }

    await supabaseRestDelete({
      table: 'product_stock',
      filterQuery: `product_id=eq.${encodeURIComponent(productId)}`,
      env,
    }).catch(() => undefined);

    const delRes = await supabaseRestDelete({
      table: 'products',
      filterQuery: `id=eq.${encodeURIComponent(productId)}`,
      env,
    });
    if (!delRes.ok) {
      return Response.json({ error: delRes.error || 'Failed to delete product.' }, { status: 400 });
    }

    await purgeStorefrontCaches(ctx);
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'delete_product',
      productId,
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 8. Promo Codes CRUD
  if (pathname === '/api/admin/promo-codes' && request.method === 'POST') {
    const promo = (await request.json().catch(() => ({}))) as Partial<PromoCode>;
    const cleanCode = (promo.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 32);
    if (!cleanCode) {
      return Response.json({ error: 'Promo code cannot be empty.' }, { status: 400 });
    }
    const id = promo.id || makeId('code', cleanCode);
    const nowIso = new Date().toISOString();
    const row = {
      id,
      code: cleanCode,
      description_bn: (promo.descriptionBn || '').trim().slice(0, 240),
      description_en: (promo.descriptionEn || '').trim().slice(0, 240),
      discount_percent: Math.max(1, Math.min(90, Math.round(Number(promo.discountPercent) || 10))),
      min_order_bdt: Math.max(0, Math.round(Number(promo.minOrderBDT) || 0)),
      max_discount_bdt:
        typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0
          ? Math.round(promo.maxDiscountBDT)
          : null,
      starts_at: promo.startsAt || nowIso,
      expires_at: promo.expiresAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
      usage_limit:
        typeof promo.usageLimit === 'number' && promo.usageLimit > 0
          ? Math.round(promo.usageLimit)
          : null,
      is_active: promo.isActive !== false,
      updated_at: nowIso,
    };

    const res = await supabaseRestUpsert({ table: 'promo_codes', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save promo code.' }, { status: 400 });
    }
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'save_promo_code',
      promoId: id,
    });
    return Response.json(
      {
        ok: true,
        promoCode: {
          id,
          code: cleanCode,
          descriptionBn: row.description_bn,
          descriptionEn: row.description_en,
          discountPercent: row.discount_percent,
          minOrderBDT: row.min_order_bdt,
          maxDiscountBDT: row.max_discount_bdt ?? undefined,
          startsAt: row.starts_at,
          expiresAt: row.expires_at,
          usageLimit: row.usage_limit ?? undefined,
          usedCount: promo.usedCount || 0,
          isActive: row.is_active,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/promo-codes/') && request.method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/admin/promo-codes/'.length)).trim();
    const res = await supabaseRestDelete({
      table: 'promo_codes',
      filterQuery: `id=eq.${encodeURIComponent(id)}`,
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to delete promo code.' }, { status: 400 });
    }
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 9. Promo Pages CRUD
  if (pathname === '/api/admin/promo-pages' && request.method === 'POST') {
    const promo = (await request.json().catch(() => ({}))) as Partial<PromoPage>;
    if (!promo.titleEn?.trim() && !promo.titleBn?.trim()) {
      return Response.json({ error: 'Promo campaign title is required.' }, { status: 400 });
    }
    const id = promo.id || makeId('promo', promo.titleEn || promo.titleBn);
    const slug = buildSlug(promo.slug || promo.titleEn, id);

    const promoSlugCollisions = await supabaseRestSelect(
      'promo_pages',
      `select=id,slug&slug=eq.${encodeURIComponent(slug)}&limit=2`,
      env
    );
    if (promoSlugCollisions.some((p) => String(p.id || '') !== id)) {
      return Response.json(
        { error: `Promo slug "${slug}" is already used by another campaign.` },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const row = {
      id,
      slug,
      title_bn: (promo.titleBn || promo.titleEn || '').trim().slice(0, 200),
      title_en: (promo.titleEn || promo.titleBn || '').trim().slice(0, 200),
      eyebrow_bn: (promo.eyebrowBn || 'বিশেষ প্রমোশনাল অফার').slice(0, 160),
      eyebrow_en: (promo.eyebrowEn || 'Exclusive Campaign Offer').slice(0, 160),
      subtitle_bn: (promo.subtitleBn || '').slice(0, 500),
      subtitle_en: (promo.subtitleEn || '').slice(0, 500),
      product_id: promo.productId || '',
      offer_price_bdt: Math.max(1, Number(promo.offerPriceBDT) || 3500),
      benefits_bn: Array.isArray(promo.benefitsBn) ? promo.benefitsBn.slice(0, 10) : [],
      benefits_en: Array.isArray(promo.benefitsEn) ? promo.benefitsEn.slice(0, 10) : [],
      hero_image_url:
        promo.heroImageUrl || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
      promo_video_caption_bn: promo.promoVideoCaptionBn || '',
      promo_video_caption_en: promo.promoVideoCaptionEn || '',
      is_published: promo.isPublished !== false,
      updated_at: new Date().toISOString(),
    };

    const res = await supabaseRestUpsert({ table: 'promo_pages', row, env });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to save promo page.' }, { status: 400 });
    }
    await purgeStorefrontCaches(ctx);
    return Response.json(
      { ok: true, promoPage: { ...promo, id, slug } },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  if (pathname.startsWith('/api/admin/promo-pages/') && request.method === 'DELETE') {
    const promoId = decodeURIComponent(pathname.slice('/api/admin/promo-pages/'.length)).trim();
    const res = await supabaseRestDelete({
      table: 'promo_pages',
      filterQuery: `id=eq.${encodeURIComponent(promoId)}`,
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to delete promo page.' }, { status: 400 });
    }
    await purgeStorefrontCaches(ctx);
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  // 10. Order Status & Payment Verification Update (+ Automatic Transactional Email)
  if (pathname === '/api/admin/orders/status' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      orderId?: string;
      orderNumber?: string;
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
    };

    if (!body.orderId && !body.orderNumber) {
      return Response.json({ error: 'orderId or orderNumber is required.' }, { status: 400 });
    }
    if (body.status && !VALID_ORDER_STATUSES.has(body.status)) {
      return Response.json({ error: 'Invalid order status value.' }, { status: 400 });
    }
    if (
      body.paymentVerificationStatus &&
      !VALID_PAYMENT_VERIFICATION.has(body.paymentVerificationStatus)
    ) {
      return Response.json({ error: 'Invalid payment verification status.' }, { status: 400 });
    }

    const filter = body.orderId
      ? `id=eq.${encodeURIComponent(body.orderId)}`
      : `order_number=eq.${encodeURIComponent(String(body.orderNumber).toUpperCase())}`;

    const existingRow = await supabaseRestGetOne('orders', filter, env);
    if (!existingRow) {
      return Response.json({ error: 'Order not found.' }, { status: 404 });
    }

    const prevStatus = String(existingRow.status || 'pending') as OrderStatus;
    const prevPaymentStatus = String(
      existingRow.payment_verification_status || 'pending_cod'
    ) as PaymentVerificationStatus;
    const nextStatus = body.status || prevStatus;
    const nextPaymentStatus = (body.paymentVerificationStatus ||
      prevPaymentStatus) as PaymentVerificationStatus;

    if (!isAllowedOrderStatusTransition(prevStatus, nextStatus)) {
      return Response.json(
        { error: `Cannot transition order from "${prevStatus}" to "${nextStatus}".` },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const ordNum = String(existingRow.order_number || body.orderNumber || '');
    const rpcRes = await supabaseServiceRpc<{
      ok?: boolean;
      status?: OrderStatus;
      paymentVerificationStatus?: PaymentVerificationStatus;
      stockRestored?: boolean;
    }>(
      'update_order_status_atomic',
      {
        p_order_id: String(existingRow.id || ''),
        p_order_number: ordNum,
        p_status: body.status || null,
        p_payment_verification_status: body.paymentVerificationStatus || null,
      },
      env,
      12000
    );

    if (!rpcRes.ok) {
      const msg = rpcRes.error || 'Failed to update order status atomically.';
      const statusCode = msg.includes('INVALID_STATUS_TRANSITION') ? 409 : 500;
      return Response.json({ error: msg }, { status: statusCode, headers: NO_STORE_HEADERS });
    }

    const now = new Date().toISOString();
    const stockRestored = Boolean(rpcRes.data?.stockRestored);
    if (stockRestored) {
      await purgeStorefrontCaches(ctx);
    }

    // Dispatch transactional Email + SMS on order status and payment transitions
    const statusTemplateMap: Partial<Record<OrderStatus, EmailTemplateKey & SmsTemplateKey>> = {
      confirmed: 'order_confirmed',
      shipped: 'order_shipped',
      delivered: 'order_delivered',
      cancelled: 'order_cancelled',
    };
    const templatesToSend: Array<EmailTemplateKey & SmsTemplateKey> = [];
    if (body.status && body.status !== prevStatus && statusTemplateMap[body.status]) {
      templatesToSend.push(statusTemplateMap[body.status]!);
    }
    if (
      body.paymentVerificationStatus &&
      body.paymentVerificationStatus !== prevPaymentStatus
    ) {
      if (body.paymentVerificationStatus === 'verified') {
        templatesToSend.push('payment_confirmed');
      } else if (body.paymentVerificationStatus === 'refunded') {
        templatesToSend.push('payment_refunded');
      } else if (body.paymentVerificationStatus === 'failed') {
        templatesToSend.push('payment_failed');
      }
    }

    if (templatesToSend.length > 0) {
      const orderObj: Order = {
        id: String(existingRow.id || ''),
        orderNumber: ordNum,
        customerUid: typeof existingRow.customer_uid === 'string' ? existingRow.customer_uid : null,
        customerName: String(existingRow.customer_name || ''),
        customerPhone: String(existingRow.customer_phone || ''),
        customerEmail:
          typeof existingRow.customer_email === 'string' ? existingRow.customer_email : undefined,
        address: String(existingRow.address || ''),
        city: String(existingRow.city || ''),
        shippingZone: existingRow.shipping_zone === 'outside_dhaka' ? 'outside_dhaka' : 'dhaka',
        items: Array.isArray(existingRow.items) ? (existingRow.items as Order['items']) : [],
        subtotalBDT: Number(existingRow.subtotal_bdt || 0),
        discountBDT: Number(existingRow.discount_bdt || 0),
        deliveryFeeBDT: Number(existingRow.delivery_fee_bdt || 0),
        totalBDT: Number(existingRow.total_bdt || 0),
        paymentMethod: String(existingRow.payment_method || 'cod') as Order['paymentMethod'],
        paymentReference:
          typeof existingRow.payment_reference === 'string'
            ? existingRow.payment_reference
            : undefined,
        paymentTxId:
          typeof existingRow.payment_tx_id === 'string' ? existingRow.payment_tx_id : undefined,
        paymentVerificationStatus: nextPaymentStatus,
        status: nextStatus,
        createdAt: String(existingRow.created_at || now),
      };
      const notifyTask = Promise.allSettled(
        templatesToSend.flatMap((tpl) => [
          dispatchTransactionalEmail({
            template: tpl,
            order: orderObj,
            appUrl: env.APP_URL || url.origin,
            env,
          }),
          dispatchTransactionalSms({
            template: tpl,
            order: orderObj,
            appUrl: env.APP_URL || url.origin,
            env,
          }),
        ])
      );
      if (ctx?.waitUntil) ctx.waitUntil(notifyTask);
      else await notifyTask;
    }

    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      action: 'update_order_status',
      orderNumber: ordNum,
      status: nextStatus,
      paymentVerificationStatus: nextPaymentStatus,
      stockRestored,
    });

    return Response.json(
      {
        ok: true,
        status: nextStatus,
        paymentVerificationStatus: nextPaymentStatus,
        stockRestored,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  // 11. Support Ticket Status & Reply Summary Update
  if (pathname === '/api/admin/tickets/status' && request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      ticketId?: string;
      status?: SupportTicket['status'];
      agentReplySummary?: string;
    };
    if (!body.ticketId || (body.status && !VALID_TICKET_STATUSES.has(body.status))) {
      return Response.json({ error: 'Valid ticketId and status are required.' }, { status: 400 });
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.status) patch.status = body.status;
    if (typeof body.agentReplySummary === 'string') {
      patch.agent_reply_summary = body.agentReplySummary.trim().slice(0, 2000) || null;
    }
    const res = await supabaseRestUpdate({
      table: 'support_tickets',
      filterQuery: `id=eq.${encodeURIComponent(body.ticketId)}`,
      patch,
      env,
    });
    if (!res.ok) {
      return Response.json({ error: res.error || 'Failed to update ticket.' }, { status: 500 });
    }
    logWorkerEvent('info', 'admin_mutation_audit', {
      uid: auth.user.uid,
      role: auth.role,
      action: 'update_ticket',
      ticketId: body.ticketId,
    });
    return Response.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }

  return null;
}
