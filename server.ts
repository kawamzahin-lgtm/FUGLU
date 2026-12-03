import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  appendAgentAudit,
  executeAuthorizedAgentTool,
  runAgentANaturalLanguageCommand,
  type AgentAToolName,
} from './server/agentTools';
import { getMaskedSecretPreview, runConfiguredAIText } from './server/aiRouter';
import {
  ADMIN_COOKIE_NAME,
  CUSTOMER_COOKIE_NAME,
  clearSessionCookie,
  extractRoleSession,
  hashPassword,
  requireAdmin,
  requireCustomer,
  setSessionCookie,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth';
import { createRateLimiter } from './server/rateLimit';
import { loadStore, saveStore } from './server/store';
import {
  calculateCartTotals,
  isSafeMediaUrl,
  isValidPublicHttpUrl,
  type AIProviderConfig,
  type AgentPlatformConfig,
  type Category,
  type ContactInquiry,
  type Language,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type PaymentVerificationStatus,
  type Product,
  type PromoPage,
  type ShippingZone,
  type SiteCMSConfig,
  type TrackingConfig,
  type TrackingEvent,
} from './src/lib/commerce';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.resolve(process.cwd(), 'public', 'uploads');

function ensureUploadDir() {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

async function startServer() {
  ensureUploadDir();
  loadStore();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '15mb' }));
  app.use('/uploads', express.static(UPLOAD_DIR));

  const authLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30, name: 'auth' });
  const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, name: 'ai' });
  const publicWriteLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30, name: 'public' });

  // ---------- PUBLIC STOREFRONT ----------
  app.get('/api/storefront', (_req, res) => {
    const db = loadStore();
    res.json({
      cms: db.cms,
      categories: db.categories
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
      products: db.products.filter((p) => p.isActive),
      promoPages: db.promoPages.filter((pp) => pp.isPublished),
      trackingPublic: {
        metaPixelId: db.tracking.metaPixelId,
        gtmContainerId: db.tracking.gtmContainerId,
        tiktokPixelId: db.tracking.tiktokPixelId,
        ga4MeasurementId: db.tracking.ga4MeasurementId,
      },
      aiPublic: {
        agentBEnabled: db.agentConfig.agentB.enabled && db.aiConfig.features.autoReply,
        agentBName: db.agentConfig.agentB.agentName,
      },
    });
  });

  app.post('/api/tracking/event', publicWriteLimiter, (req, res) => {
    const { eventName, platform, valueBDT, orderNumber, metadata } = req.body || {};
    const validEvents = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Lead'];
    const validPlatforms = ['Meta Pixel + CAPI', 'GTM / Stape SS', 'TikTok Events'];
    if (!validEvents.includes(eventName) || !validPlatforms.includes(platform)) {
      return res.status(400).json({ error: 'Invalid tracking event payload' });
    }
    const db = loadStore();
    const evt: TrackingEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      eventName: eventName as TrackingEvent['eventName'],
      platform: platform as TrackingEvent['platform'],
      valueBDT: typeof valueBDT === 'number' ? valueBDT : undefined,
      orderNumber: typeof orderNumber === 'string' ? orderNumber.slice(0, 40) : undefined,
      metadata: typeof metadata === 'string' ? metadata.slice(0, 200) : undefined,
      timestamp: new Date().toISOString(),
    };
    db.trackingEvents = [evt, ...db.trackingEvents].slice(0, 100);
    saveStore(db);
    return res.json({ ok: true, event: evt });
  });

  app.post('/api/contact', publicWriteLimiter, (req, res) => {
    const { name, contact, message } = req.body || {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof message !== 'string' ||
      message.trim().length < 3
    ) {
      return res.status(400).json({ error: 'Please provide your name and message.' });
    }
    const db = loadStore();
    const inquiry: ContactInquiry = {
      id: `inq-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim().slice(0, 120),
      contact: typeof contact === 'string' ? contact.trim().slice(0, 120) : '',
      message: message.trim().slice(0, 1500),
      status: 'new',
      createdAt: new Date().toISOString(),
    };
    db.contactInquiries = [inquiry, ...db.contactInquiries].slice(0, 200);
    saveStore(db);
    return res.status(201).json({ ok: true, inquiryId: inquiry.id });
  });

  app.post('/api/orders', publicWriteLimiter, (req, res) => {
    const {
      customerName,
      customerPhone,
      customerEmail,
      address,
      city,
      shippingZone,
      paymentMethod,
      paymentReference,
      items,
      notes,
    } = req.body || {};

    if (
      typeof customerName !== 'string' ||
      customerName.trim().length < 2 ||
      typeof customerPhone !== 'string' ||
      customerPhone.trim().length < 7 ||
      typeof address !== 'string' ||
      address.trim().length < 5 ||
      typeof city !== 'string' ||
      city.trim().length < 2
    ) {
      return res.status(400).json({ error: 'Please complete name, phone, city, and full address.' });
    }

    const db = loadStore();
    const zone: ShippingZone = shippingZone === 'outside_dhaka' ? 'outside_dhaka' : 'dhaka';
    const method: PaymentMethod = ['cod', 'bkash', 'nagad', 'rocket', 'card'].includes(paymentMethod)
      ? paymentMethod
      : 'cod';

    const methodSetting = db.cms.paymentConfig.methods?.[method];
    if (methodSetting && !methodSetting.enabled) {
      return res.status(400).json({ error: `Payment method "${method.toUpperCase()}" is currently disabled.` });
    }

    if (
      (method === 'bkash' || method === 'nagad' || method === 'rocket') &&
      (typeof paymentReference !== 'string' || paymentReference.trim().length < 4)
    ) {
      return res.status(400).json({
        error: `Please provide the ${method.toUpperCase()} Transaction ID or last 4 digits.`,
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Your shopping bag is empty.' });
    }

    const verifiedItems: Order['items'] = [];

    for (const rawItem of items) {
      const qty = Math.max(1, Math.min(20, Math.floor(Number(rawItem?.quantity) || 1)));
      const product = db.products.find((p) => p.id === rawItem?.productId && p.isActive);
      if (!product) {
        return res.status(400).json({ error: 'One or more selected products are unavailable.' });
      }
      const variant = product.variants.find((v) => v.id === rawItem?.variantId);
      if (!variant) {
        return res.status(400).json({ error: `Invalid variant for ${product.titleEn}` });
      }
      if (variant.stock < qty) {
        return res.status(400).json({
          error: `Insufficient stock for ${product.titleEn} (${variant.labelEn}). Available: ${variant.stock}`,
        });
      }
      const unitPriceBDT = product.priceBDT + (variant.priceDeltaBDT || 0);
      verifiedItems.push({
        productId: product.id,
        variantId: variant.id,
        titleBn: product.titleBn,
        titleEn: product.titleEn,
        variantLabel: variant.labelEn,
        sku: variant.sku,
        unitPriceBDT,
        quantity: qty,
      });
    }

    // Decrement stock cleanly after validation passes
    for (const item of verifiedItems) {
      const product = db.products.find((p) => p.id === item.productId);
      const variant = product?.variants.find((v) => v.id === item.variantId);
      if (variant) {
        variant.stock = Math.max(0, variant.stock - item.quantity);
      }
    }

    const totals = calculateCartTotals(
      verifiedItems,
      zone,
      db.cms.freeShippingThreshold,
      db.cms.dhakaDeliveryFee,
      db.cms.outsideDhakaDeliveryFee
    );

    const session = extractRoleSession(req, 'customer');
    const customerId = session?.role === 'customer' ? session.sub : undefined;
    const orderNumber = `FC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    let paymentVerificationStatus: PaymentVerificationStatus = 'pending_cod';
    if (method === 'bkash' || method === 'nagad' || method === 'rocket') {
      paymentVerificationStatus = 'manual_unverified';
    } else if (method === 'card') {
      paymentVerificationStatus =
        methodSetting?.apiConnectionStatus === 'configured'
          ? 'manual_unverified'
          : 'gateway_not_integrated';
    }

    const newOrder: Order = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      orderNumber,
      customerId,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: typeof customerEmail === 'string' ? customerEmail.trim() : undefined,
      address: address.trim(),
      city: city.trim(),
      shippingZone: zone,
      items: verifiedItems,
      subtotalBDT: totals.subtotalBDT,
      deliveryFeeBDT: totals.deliveryFeeBDT,
      totalBDT: totals.totalBDT,
      paymentMethod: method,
      paymentReference: typeof paymentReference === 'string' ? paymentReference.trim() : undefined,
      paymentVerificationStatus,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    db.orders = [newOrder, ...db.orders];
    const purchaseEvt: TrackingEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      eventName: 'Purchase',
      platform: db.tracking.metaCapiEnabled ? 'Meta Pixel + CAPI' : 'GTM / Stape SS',
      valueBDT: newOrder.totalBDT,
      orderNumber: newOrder.orderNumber,
      metadata: `${method.toUpperCase()} (${paymentVerificationStatus}) · ${verifiedItems.length} items`,
      timestamp: new Date().toISOString(),
    };
    db.trackingEvents = [purchaseEvt, ...db.trackingEvents].slice(0, 100);

    saveStore(db);
    return res.status(201).json({ order: newOrder });
  });

  app.get('/api/orders/track/:orderNumber', (req, res) => {
    const db = loadStore();
    const order = db.orders.find(
      (o) => o.orderNumber.toLowerCase() === String(req.params.orderNumber).trim().toLowerCase()
    );
    if (!order) return res.status(404).json({ error: 'Order not found' });
    return res.json({
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentVerificationStatus: order.paymentVerificationStatus,
        city: order.city,
        subtotalBDT: order.subtotalBDT,
        deliveryFeeBDT: order.deliveryFeeBDT,
        totalBDT: order.totalBDT,
        items: order.items,
        createdAt: order.createdAt,
      },
    });
  });

  // ---------- AGENT B: CUSTOMER SERVICE AI ASSISTANT ----------
  app.post('/api/ai/customer-reply', aiLimiter, async (req, res) => {
    const { message, lang, orderNumber, phoneLast4 } = req.body || {};
    if (typeof message !== 'string' || message.trim().length < 1) {
      return res.status(400).json({ error: 'Please enter a message.' });
    }
    const db = loadStore();
    if (!db.agentConfig.agentB.enabled || !db.aiConfig.features.autoReply) {
      return res.status(503).json({
        error: 'Customer Service AI Assistant is currently paused by the store admin.',
      });
    }

    const language: Language = lang === 'en' ? 'en' : 'bn';
    let verifiedOrder: Order | null = null;

    // Secure customer verification for Agent B order lookup
    if (db.agentConfig.agentB.allowOrderLookupWithVerification) {
      const custSession = extractRoleSession(req, 'customer');
      const orderNumMatch =
        typeof orderNumber === 'string' && orderNumber.trim()
          ? orderNumber.trim()
          : (message.match(/FC-\d{4}-\d{4}/i) || [])[0];

      if (orderNumMatch) {
        const candidate = db.orders.find(
          (o) => o.orderNumber.toLowerCase() === orderNumMatch.toLowerCase()
        );
        if (candidate) {
          const digitsOnlyPhone = candidate.customerPhone.replace(/\D/g, '');
          const last4 = digitsOnlyPhone.slice(-4);
          const suppliedLast4 =
            typeof phoneLast4 === 'string'
              ? phoneLast4.replace(/\D/g, '').slice(-4)
              : (message.match(/\b\d{4}\b/) || [])[0];

          const isOwnerSession =
            custSession &&
            (candidate.customerId === custSession.sub ||
              (candidate.customerEmail &&
                candidate.customerEmail.toLowerCase() === custSession.email.toLowerCase()));

          if (isOwnerSession || (suppliedLast4 && last4 && suppliedLast4 === last4)) {
            verifiedOrder = candidate;
          }
        }
      }
    }

    try {
      const result = await runConfiguredAIText({
        prompt: `Customer inquiry (${language === 'bn' ? 'Reply naturally in Bengali' : 'Reply in English'}): ${message.trim().slice(0, 800)}`,
        lang: language,
        verifiedOrder,
      });
      appendAgentAudit({
        tenantId: db.agentConfig.tenantId,
        agentIdentity: 'agent_b_customer_service',
        action: verifiedOrder ? 'customer_reply_with_verified_order' : 'customer_reply',
        targetResource: verifiedOrder ? verifiedOrder.orderNumber : 'catalog_faq',
        result: 'success',
        approvalStatus: 'not_required',
        details: `Provider: ${result.provider} (${result.model})`,
      });
      return res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI service unavailable';
      return res.status(502).json({ error: msg });
    }
  });

  // ---------- SEPARATED CUSTOMER AUTH ----------
  app.get('/api/auth/session', (req, res) => {
    const session = extractRoleSession(req, 'customer');
    if (!session) return res.json({ customer: null, orders: [] });
    const db = loadStore();
    const customer = db.customers.find((c) => c.id === session.sub);
    if (!customer) return res.json({ customer: null, orders: [] });
    const { passwordHash: _ignored, ...safeCustomer } = customer;
    const orders = db.orders.filter(
      (o) =>
        o.customerId === customer.id ||
        (o.customerEmail && o.customerEmail.toLowerCase() === customer.email)
    );
    const refreshedToken = signToken({
      sub: customer.id,
      role: 'customer',
      email: customer.email,
      name: customer.name,
    });
    return res.json({ token: refreshedToken, customer: safeCustomer, orders });
  });

  app.post('/api/auth/register', authLimiter, (req, res) => {
    const { name, email, phone, password, defaultAddress, defaultCity } = req.body || {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      return res.status(400).json({ error: 'Valid name, email, and 6+ character password required.' });
    }
    const db = loadStore();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.customers.some((c) => c.email === normalizedEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const customer = {
      id: `cust-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: normalizedEmail,
      phone: typeof phone === 'string' ? phone.trim() : '',
      defaultAddress: typeof defaultAddress === 'string' ? defaultAddress.trim() : '',
      defaultCity: typeof defaultCity === 'string' ? defaultCity.trim() : 'Dhaka',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    db.customers.push(customer);
    saveStore(db);

    const token = signToken({
      sub: customer.id,
      role: 'customer',
      email: customer.email,
      name: customer.name,
    });
    setSessionCookie(res, CUSTOMER_COOKIE_NAME, token);
    const { passwordHash: _ignored, ...safeCustomer } = customer;
    return res.status(201).json({ token, customer: safeCustomer });
  });

  app.post('/api/auth/login', authLimiter, (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password required.' });
    }
    const db = loadStore();
    const customer = db.customers.find((c) => c.email === email.trim().toLowerCase());
    if (!customer || !verifyPassword(password, customer.passwordHash)) {
      return res.status(401).json({ error: 'Invalid customer email or password.' });
    }
    const token = signToken({
      sub: customer.id,
      role: 'customer',
      email: customer.email,
      name: customer.name,
    });
    setSessionCookie(res, CUSTOMER_COOKIE_NAME, token);
    const { passwordHash: _ignored, ...safeCustomer } = customer;
    return res.json({ token, customer: safeCustomer });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res, CUSTOMER_COOKIE_NAME);
    return res.json({ ok: true });
  });

  app.get('/api/auth/me', requireCustomer, (req: AuthenticatedRequest, res) => {
    const db = loadStore();
    const customer = db.customers.find((c) => c.id === req.session?.sub);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    const { passwordHash: _ignored, ...safeCustomer } = customer;
    const orders = db.orders.filter(
      (o) =>
        o.customerId === customer.id ||
        (o.customerEmail && o.customerEmail.toLowerCase() === customer.email)
    );
    return res.json({ customer: safeCustomer, orders });
  });

  app.put('/api/auth/profile', requireCustomer, (req: AuthenticatedRequest, res) => {
    const { name, phone, defaultAddress, defaultCity } = req.body || {};
    const db = loadStore();
    const customer = db.customers.find((c) => c.id === req.session?.sub);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    if (typeof name === 'string' && name.trim().length >= 2) {
      customer.name = name.trim().slice(0, 80);
    }
    if (typeof phone === 'string') {
      customer.phone = phone.trim().slice(0, 30);
    }
    if (typeof defaultAddress === 'string') {
      customer.defaultAddress = defaultAddress.trim().slice(0, 300);
    }
    if (typeof defaultCity === 'string' && defaultCity.trim().length >= 2) {
      customer.defaultCity = defaultCity.trim().slice(0, 60);
    }
    saveStore(db);
    const { passwordHash: _ignored, ...safeCustomer } = customer;
    return res.json({ customer: safeCustomer });
  });

  // ---------- SEPARATED ADMIN AUTH ----------
  app.get('/api/admin/auth/status', (_req, res) => {
    const db = loadStore();
    const usesEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim());
    return res.json({
      hasAdminClaimed: db.admins.length > 0,
      usesEnvPasscode,
    });
  });

  app.get('/api/admin/auth/session', (req, res) => {
    const session = extractRoleSession(req, 'admin');
    if (!session) return res.json({ admin: null });
    const token = signToken({
      sub: session.sub,
      role: 'admin',
      email: session.email,
      name: session.name,
    });
    return res.json({
      token,
      admin: { id: session.sub, name: session.name, email: session.email },
    });
  });

  app.post('/api/admin/auth/setup', authLimiter, (req, res) => {
    const usesEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim());
    if (usesEnvPasscode) {
      return res.status(403).json({
        error: 'Admin passcode is managed by environment secrets. Please sign in directly.',
      });
    }
    const db = loadStore();
    if (db.admins.length > 0) {
      return res.status(403).json({
        error: 'An admin account has already been claimed. Please sign in.',
      });
    }
    const { name, email, password } = req.body || {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      return res.status(400).json({ error: 'Admin name, valid email, and 6+ char password required.' });
    }
    const admin = {
      id: `adm-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash: hashPassword(password),
      role: 'admin' as const,
      createdAt: new Date().toISOString(),
    };
    db.admins.push(admin);
    saveStore(db);
    const token = signToken({
      sub: admin.id,
      role: 'admin',
      email: admin.email,
      name: admin.name,
    });
    setSessionCookie(res, ADMIN_COOKIE_NAME, token);
    return res.status(201).json({
      token,
      admin: { id: admin.id, name: admin.name, email: admin.email },
    });
  });

  app.post('/api/admin/auth/login', authLimiter, (req, res) => {
    const { email, password } = req.body || {};
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Password or passcode is required.' });
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode && password === envPasscode) {
      const adminEmail =
        typeof email === 'string' && email.includes('@')
          ? email.trim()
          : 'admin@fuglucollection.com';
      const token = signToken({
        sub: 'env-admin',
        role: 'admin',
        email: adminEmail,
        name: 'Store Administrator',
      });
      setSessionCookie(res, ADMIN_COOKIE_NAME, token);
      return res.json({
        token,
        admin: { id: 'env-admin', name: 'Store Administrator', email: adminEmail },
      });
    }

    const db = loadStore();
    if (db.admins.length === 0) {
      return res.status(401).json({
        error: envPasscode
          ? 'Invalid admin passcode.'
          : 'No admin account claimed yet. Complete first-run setup.',
      });
    }
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const admin = normalized
      ? db.admins.find((a) => a.email === normalized)
      : db.admins[0];
    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      return res.status(401).json({ error: 'Invalid admin email or password.' });
    }
    const token = signToken({
      sub: admin.id,
      role: 'admin',
      email: admin.email,
      name: admin.name,
    });
    setSessionCookie(res, ADMIN_COOKIE_NAME, token);
    return res.json({
      token,
      admin: { id: admin.id, name: admin.name, email: admin.email },
    });
  });

  app.post('/api/admin/auth/logout', (_req, res) => {
    clearSessionCookie(res, ADMIN_COOKIE_NAME);
    return res.json({ ok: true });
  });

  // ---------- ADMIN FULL-SITE CMS & OPERATIONS ----------
  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const db = loadStore();
    const secretVar = db.aiConfig.envSecretVarName || 'GEMINI_API_KEY';
    const secretInfo = getMaskedSecretPreview(secretVar);
    return res.json({
      cms: db.cms,
      categories: db.categories.sort((a, b) => a.sortOrder - b.sortOrder),
      products: db.products,
      promoPages: db.promoPages,
      orders: db.orders,
      customers: db.customers.map(({ passwordHash: _p, ...safe }) => safe),
      contactInquiries: db.contactInquiries,
      tracking: db.tracking,
      trackingEvents: db.trackingEvents,
      aiConfig: db.aiConfig,
      agentConfig: db.agentConfig,
      agentAuditLogs: db.agentAuditLogs,
      agentApprovals: db.agentApprovals,
      envSecretConfigured: secretInfo.configured,
      maskedSecretPreview: secretInfo.maskedPreview,
    });
  });

  app.put('/api/admin/cms', requireAdmin, (req, res) => {
    const nextCms = req.body as Partial<SiteCMSConfig>;
    if (!nextCms || typeof nextCms.brandNameEn !== 'string') {
      return res.status(400).json({ error: 'Invalid CMS configuration payload.' });
    }
    if (nextCms.logoImageUrl && !isSafeMediaUrl(nextCms.logoImageUrl)) {
      return res.status(400).json({ error: 'Invalid logo media URL.' });
    }
    if (nextCms.heroImageUrl && !isSafeMediaUrl(nextCms.heroImageUrl)) {
      return res.status(400).json({ error: 'Invalid hero image URL.' });
    }
    const db = loadStore();
    db.cms = {
      ...db.cms,
      ...nextCms,
      socialLinks: { ...db.cms.socialLinks, ...(nextCms.socialLinks || {}) },
      paymentConfig: {
        ...db.cms.paymentConfig,
        ...(nextCms.paymentConfig || {}),
        methods: {
          cod: {
            ...db.cms.paymentConfig.methods.cod,
            ...(nextCms.paymentConfig?.methods?.cod || {}),
          },
          bkash: {
            ...db.cms.paymentConfig.methods.bkash,
            ...(nextCms.paymentConfig?.methods?.bkash || {}),
          },
          nagad: {
            ...db.cms.paymentConfig.methods.nagad,
            ...(nextCms.paymentConfig?.methods?.nagad || {}),
          },
          rocket: {
            ...db.cms.paymentConfig.methods.rocket,
            ...(nextCms.paymentConfig?.methods?.rocket || {}),
          },
          card: {
            ...db.cms.paymentConfig.methods.card,
            ...(nextCms.paymentConfig?.methods?.card || {}),
          },
        },
      },
      pages: { ...db.cms.pages, ...(nextCms.pages || {}) },
    };
    // Keep legacy top-level payment flags synced with detailed methods config
    if (db.cms.paymentConfig.methods) {
      db.cms.paymentConfig.codEnabled = db.cms.paymentConfig.methods.cod.enabled;
      db.cms.paymentConfig.bkashEnabled = db.cms.paymentConfig.methods.bkash.enabled;
      db.cms.paymentConfig.bkashNumber =
        db.cms.paymentConfig.methods.bkash.accountNumber ?? db.cms.paymentConfig.bkashNumber;
      db.cms.paymentConfig.nagadEnabled = db.cms.paymentConfig.methods.nagad.enabled;
      db.cms.paymentConfig.nagadNumber =
        db.cms.paymentConfig.methods.nagad.accountNumber ?? db.cms.paymentConfig.nagadNumber;
      db.cms.paymentConfig.rocketEnabled = db.cms.paymentConfig.methods.rocket.enabled;
      db.cms.paymentConfig.rocketNumber =
        db.cms.paymentConfig.methods.rocket.accountNumber ?? db.cms.paymentConfig.rocketNumber;
      db.cms.paymentConfig.cardEnabled = db.cms.paymentConfig.methods.card.enabled;
    }

    saveStore(db);
    return res.json({ cms: db.cms });
  });

  // Contact Inquiries Status
  app.patch('/api/admin/inquiries/:id', requireAdmin, (req, res) => {
    const { status } = req.body || {};
    if (!['new', 'reviewed', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Invalid inquiry status' });
    }
    const db = loadStore();
    const inquiry = db.contactInquiries.find((i) => i.id === req.params.id);
    if (!inquiry) return res.status(404).json({ error: 'Inquiry not found' });
    inquiry.status = status;
    saveStore(db);
    return res.json({ inquiry });
  });

  // Categories CRUD
  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const body = req.body as Partial<Category>;
    if (!body.nameBn || !body.nameEn) {
      return res.status(400).json({ error: 'Both Bengali and English category names are required.' });
    }
    if (body.imageUrl && !isSafeMediaUrl(body.imageUrl)) {
      return res.status(400).json({ error: 'Invalid category image URL.' });
    }
    const db = loadStore();
    const slugBase = (body.slug || body.nameEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const cat: Category = {
      id: `cat-${crypto.randomUUID().slice(0, 6)}`,
      slug: slugBase || `cat-${Date.now()}`,
      nameBn: body.nameBn.trim(),
      nameEn: body.nameEn.trim(),
      descriptionBn: (body.descriptionBn || '').trim(),
      descriptionEn: (body.descriptionEn || '').trim(),
      imageUrl: body.imageUrl || '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg',
      sortOrder: Number(body.sortOrder) || db.categories.length + 1,
      isActive: body.isActive !== false,
    };
    db.categories.push(cat);
    saveStore(db);
    return res.status(201).json({ category: cat });
  });

  app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    const idx = db.categories.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Category not found' });
    const patch = req.body as Partial<Category>;
    if (patch.imageUrl && !isSafeMediaUrl(patch.imageUrl)) {
      return res.status(400).json({ error: 'Invalid category image URL.' });
    }
    db.categories[idx] = { ...db.categories[idx], ...patch, id: db.categories[idx].id };
    saveStore(db);
    return res.json({ category: db.categories[idx] });
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    db.categories = db.categories.filter((c) => c.id !== req.params.id);
    saveStore(db);
    return res.json({ ok: true });
  });

  // Products CRUD
  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const body = req.body as Partial<Product>;
    if (!body.titleBn || !body.titleEn || !body.categoryId || !body.priceBDT) {
      return res.status(400).json({ error: 'Title (BN & EN), category, and BDT price are required.' });
    }
    const imgs =
      Array.isArray(body.images) && body.images.length > 0
        ? body.images.filter((u) => isSafeMediaUrl(u))
        : ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'];
    const db = loadStore();
    const prod: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 6)}`,
      categoryId: body.categoryId,
      slug:
        (body.slug || body.titleEn)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || `prod-${Date.now()}`,
      titleBn: body.titleBn.trim(),
      titleEn: body.titleEn.trim(),
      subtitleBn: (body.subtitleBn || '').trim(),
      subtitleEn: (body.subtitleEn || '').trim(),
      descriptionBn: (body.descriptionBn || '').trim(),
      descriptionEn: (body.descriptionEn || '').trim(),
      sku: (body.sku || `FC-${Date.now().toString().slice(-4)}`).trim(),
      priceBDT: Math.max(1, Number(body.priceBDT)),
      compareAtPriceBDT: body.compareAtPriceBDT ? Number(body.compareAtPriceBDT) : undefined,
      images: imgs,
      promoVideoUrl: body.promoVideoUrl && isSafeMediaUrl(body.promoVideoUrl) ? body.promoVideoUrl : undefined,
      variants:
        Array.isArray(body.variants) && body.variants.length > 0
          ? body.variants
          : [
              {
                id: `v-${crypto.randomUUID().slice(0, 5)}`,
                labelBn: 'স্ট্যান্ডার্ড',
                labelEn: 'Standard',
                sku: `${body.sku || 'FC'}-STD`,
                stock: 10,
              },
            ],
      featured: body.featured !== false,
      isActive: body.isActive !== false,
    };
    db.products.unshift(prod);
    saveStore(db);
    return res.status(201).json({ product: prod });
  });

  app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found' });
    const patch = req.body as Partial<Product>;
    if (Array.isArray(patch.images)) {
      patch.images = patch.images.filter((u) => isSafeMediaUrl(u));
    }
    if (Array.isArray(patch.variants) && patch.variants.length === 0) {
      return res.status(400).json({ error: 'Product must contain at least one variant.' });
    }
    db.products[idx] = { ...db.products[idx], ...patch, id: db.products[idx].id };
    saveStore(db);
    return res.json({ product: db.products[idx] });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    db.products = db.products.filter((p) => p.id !== req.params.id);
    saveStore(db);
    return res.json({ ok: true });
  });

  // Promo Pages CRUD
  app.post('/api/admin/promo-pages', requireAdmin, (req, res) => {
    const body = req.body as Partial<PromoPage>;
    if (!body.titleBn || !body.titleEn || !body.productId) {
      return res.status(400).json({ error: 'Title (BN/EN) and featured product are required.' });
    }
    const db = loadStore();
    const page: PromoPage = {
      id: `promo-${crypto.randomUUID().slice(0, 6)}`,
      slug: (body.slug || body.titleEn).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      titleBn: body.titleBn.trim(),
      titleEn: body.titleEn.trim(),
      eyebrowBn: body.eyebrowBn || 'বিশেষ প্রমোশনাল অফার',
      eyebrowEn: body.eyebrowEn || 'Exclusive Campaign Offer',
      subtitleBn: body.subtitleBn || '',
      subtitleEn: body.subtitleEn || '',
      productId: body.productId,
      offerPriceBDT: Number(body.offerPriceBDT) || 3500,
      benefitsBn: Array.isArray(body.benefitsBn) ? body.benefitsBn : [],
      benefitsEn: Array.isArray(body.benefitsEn) ? body.benefitsEn : [],
      heroImageUrl:
        body.heroImageUrl && isSafeMediaUrl(body.heroImageUrl)
          ? body.heroImageUrl
          : '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
      promoVideoCaptionBn: body.promoVideoCaptionBn || '',
      promoVideoCaptionEn: body.promoVideoCaptionEn || '',
      isPublished: body.isPublished !== false,
    };
    db.promoPages.unshift(page);
    saveStore(db);
    return res.status(201).json({ promoPage: page });
  });

  app.put('/api/admin/promo-pages/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    const idx = db.promoPages.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Promo page not found' });
    const patch = req.body as Partial<PromoPage>;
    if (patch.heroImageUrl && !isSafeMediaUrl(patch.heroImageUrl)) {
      return res.status(400).json({ error: 'Invalid hero image URL' });
    }
    db.promoPages[idx] = { ...db.promoPages[idx], ...patch, id: db.promoPages[idx].id };
    saveStore(db);
    return res.json({ promoPage: db.promoPages[idx] });
  });

  app.delete('/api/admin/promo-pages/:id', requireAdmin, (req, res) => {
    const db = loadStore();
    db.promoPages = db.promoPages.filter((p) => p.id !== req.params.id);
    saveStore(db);
    return res.json({ ok: true });
  });

  // Order Status Update
  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const { status, paymentVerificationStatus } = req.body || {};
    const db = loadStore();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (status) {
      const allowed: OrderStatus[] = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
      if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid order status' });
      order.status = status;
    }
    if (paymentVerificationStatus) {
      const allowedPay: PaymentVerificationStatus[] = [
        'pending_cod',
        'manual_unverified',
        'gateway_not_integrated',
        'verified',
      ];
      if (!allowedPay.includes(paymentVerificationStatus)) {
        return res.status(400).json({ error: 'Invalid payment verification status' });
      }
      order.paymentVerificationStatus = paymentVerificationStatus;
    }
    saveStore(db);
    return res.json({ order });
  });

  // Tracking & Ads Config
  app.put('/api/admin/tracking', requireAdmin, (req, res) => {
    const patch = req.body as Partial<TrackingConfig>;
    if (patch.stapeServerUrl && !isValidPublicHttpUrl(patch.stapeServerUrl)) {
      return res.status(400).json({ error: 'Stape server URL must be a valid public https:// URL.' });
    }
    const db = loadStore();
    db.tracking = { ...db.tracking, ...patch };
    saveStore(db);
    return res.json({ tracking: db.tracking });
  });

  // Multi-Provider AI Config & Connection Testing
  app.put('/api/admin/ai-config', requireAdmin, (req, res) => {
    const patch = req.body as Partial<AIProviderConfig>;
    if (patch.baseUrl && patch.activeProvider !== 'gemini' && !isValidPublicHttpUrl(patch.baseUrl)) {
      return res.status(400).json({ error: 'Custom AI / Self-Hosted Base URL must be a valid public http(s) URL.' });
    }
    if (patch.mcpServerUrl && !isValidPublicHttpUrl(patch.mcpServerUrl)) {
      return res.status(400).json({ error: 'MCP / Orchestration URL must be a valid public http(s) URL.' });
    }
    if (patch.envSecretVarName && !/^[A-Z0-9_]{3,64}$/.test(patch.envSecretVarName)) {
      return res.status(400).json({
        error: 'Environment secret name must use uppercase letters, numbers, and underscores (e.g. GEMINI_API_KEY).',
      });
    }
    const db = loadStore();
    // Reset connectionStatus to untested whenever endpoint/provider/model changes
    const endpointChanged =
      (patch.activeProvider && patch.activeProvider !== db.aiConfig.activeProvider) ||
      (patch.baseUrl !== undefined && patch.baseUrl !== db.aiConfig.baseUrl) ||
      (patch.modelName && patch.modelName !== db.aiConfig.modelName) ||
      (patch.envSecretVarName && patch.envSecretVarName !== db.aiConfig.envSecretVarName);

    db.aiConfig = {
      ...db.aiConfig,
      ...patch,
      connectionStatus: endpointChanged ? 'untested' : db.aiConfig.connectionStatus,
      features: { ...db.aiConfig.features, ...(patch.features || {}) },
    };
    saveStore(db);
    const secretVar = db.aiConfig.envSecretVarName || 'GEMINI_API_KEY';
    const secretInfo = getMaskedSecretPreview(secretVar);
    return res.json({
      aiConfig: db.aiConfig,
      envSecretConfigured: secretInfo.configured,
      maskedSecretPreview: secretInfo.maskedPreview,
    });
  });

  app.post('/api/admin/ai/test', requireAdmin, aiLimiter, async (req, res) => {
    const { lang } = req.body || {};
    const db = loadStore();
    try {
      const result = await runConfiguredAIText({
        prompt: 'Respond with one short sentence confirming Fuglu Collection AI connection is active.',
        lang: lang === 'en' ? 'en' : 'bn',
        skipCatalogContext: true,
      });
      db.aiConfig.connectionStatus = 'connected';
      db.aiConfig.lastTestedAt = new Date().toISOString();
      db.aiConfig.lastTestError = undefined;
      saveStore(db);
      return res.json({ ok: true, aiConfig: db.aiConfig, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI connection test failed';
      db.aiConfig.connectionStatus = 'error';
      db.aiConfig.lastTestedAt = new Date().toISOString();
      db.aiConfig.lastTestError = msg;
      saveStore(db);
      return res.status(502).json({ ok: false, aiConfig: db.aiConfig, error: msg });
    }
  });

  app.post('/api/admin/ai/generate-copy', requireAdmin, aiLimiter, async (req, res) => {
    const { mode, topic, categoryName, lang } = req.body || {};
    if (typeof topic !== 'string' || !topic.trim()) {
      return res.status(400).json({ error: 'Please provide a product or campaign topic.' });
    }
    const targetLang: Language = lang === 'en' ? 'en' : 'bn';
    let prompt = '';
    if (mode === 'promo_video_script') {
      prompt = `Create a luxury 15-second promotional reel script & 4-scene visual storyboard for Fuglu Collection (${categoryName || 'Boutique'}) about: "${topic.trim()}". Include Scene captions in Bengali and English, hook line, and Facebook/TikTok ad copy.`;
    } else if (mode === 'image_prompt') {
      prompt = `Write a studio product photography prompt and visual staging guide for Fuglu Collection's dark luxury aesthetic (Deep Cypress Obsidian stone, Silk Ivory, Burnished Rose-Copper lighting) for: "${topic.trim()}".`;
    } else {
      prompt = `Write a luxury boutique product title, subtitle, and persuasive 3-sentence description in both Bengali and English for Fuglu Collection (${categoryName || 'Boutique'}) featuring: "${topic.trim()}".`;
    }
    try {
      const result = await runConfiguredAIText({ prompt, lang: targetLang });
      return res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI generation failed';
      return res.status(502).json({ error: msg });
    }
  });

  // ---------- DUAL AI AGENTS, PERMISSIONS, APPROVALS & REPORTS ----------
  app.put('/api/admin/agent-config', requireAdmin, (req, res) => {
    const patch = req.body as Partial<AgentPlatformConfig>;
    if (
      patch.agentA?.orchestrationEndpointUrl &&
      !isValidPublicHttpUrl(patch.agentA.orchestrationEndpointUrl)
    ) {
      return res.status(400).json({ error: 'Agent A orchestration endpoint must be a valid public URL.' });
    }
    const db = loadStore();
    db.agentConfig = {
      ...db.agentConfig,
      ...patch,
      tenantId: db.agentConfig.tenantId,
      agentA: {
        ...db.agentConfig.agentA,
        ...(patch.agentA || {}),
        permissions: {
          ...db.agentConfig.agentA.permissions,
          ...(patch.agentA?.permissions || {}),
        },
      },
      agentB: {
        ...db.agentConfig.agentB,
        ...(patch.agentB || {}),
      },
      subscription: {
        ...db.agentConfig.subscription,
        ...(patch.subscription || {}),
        billingIntegrationStatus: 'not_integrated',
        entitledAgents: {
          ...db.agentConfig.subscription.entitledAgents,
          ...(patch.subscription?.entitledAgents || {}),
        },
      },
    };
    saveStore(db);
    return res.json({ agentConfig: db.agentConfig });
  });

  app.post('/api/admin/agent-a/tool', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { toolName, args } = req.body || {};
    if (typeof toolName !== 'string') {
      return res.status(400).json({ error: 'toolName is required.' });
    }
    const outcome = executeAuthorizedAgentTool({
      toolName: toolName as AgentAToolName,
      args: (args && typeof args === 'object' ? args : {}) as Record<string, unknown>,
      requestedBy: req.session?.email || 'admin',
    });
    const db = loadStore();
    return res.json({
      ...outcome,
      agentAuditLogs: db.agentAuditLogs,
      agentApprovals: db.agentApprovals,
      products: db.products,
      orders: db.orders,
      cms: db.cms,
    });
  });

  app.post('/api/admin/agent-a/command', requireAdmin, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const { instruction, lang } = req.body || {};
    if (typeof instruction !== 'string' || !instruction.trim()) {
      return res.status(400).json({ error: 'Please enter a management instruction.' });
    }
    try {
      const outcome = await runAgentANaturalLanguageCommand({
        instruction: instruction.trim(),
        lang: lang === 'en' ? 'en' : 'bn',
        requestedBy: req.session?.email || 'admin',
      });
      const db = loadStore();
      return res.json({
        ...outcome,
        agentAuditLogs: db.agentAuditLogs,
        agentApprovals: db.agentApprovals,
        products: db.products,
        orders: db.orders,
        cms: db.cms,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Agent A command failed';
      return res.status(502).json({ error: msg });
    }
  });

  app.post('/api/admin/agent-a/approvals/:id/decision', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { decision } = req.body || {};
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'Decision must be approved or rejected.' });
    }
    const db = loadStore();
    const approval = db.agentApprovals.find((a) => a.id === req.params.id);
    if (!approval) return res.status(404).json({ error: 'Approval request not found.' });
    if (approval.status !== 'pending') {
      return res.status(400).json({ error: 'Approval request has already been resolved.' });
    }

    approval.status = decision;
    approval.resolvedAt = new Date().toISOString();
    saveStore(db);

    if (decision === 'rejected') {
      appendAgentAudit({
        tenantId: db.agentConfig.tenantId,
        agentIdentity: 'admin_manual',
        action: approval.toolName,
        targetResource: approval.id,
        result: 'denied',
        approvalStatus: 'rejected',
        details: `Admin (${req.session?.email}) rejected high-risk action.`,
      });
      const latest = loadStore();
      return res.json({
        status: 'rejected',
        message: 'Pending action rejected.',
        agentAuditLogs: latest.agentAuditLogs,
        agentApprovals: latest.agentApprovals,
      });
    }

    const execResult = executeAuthorizedAgentTool({
      toolName: approval.toolName as AgentAToolName,
      args: approval.args,
      bypassApproval: true,
      requestedBy: req.session?.email || 'admin',
    });
    const latest = loadStore();
    return res.json({
      ...execResult,
      agentAuditLogs: latest.agentAuditLogs,
      agentApprovals: latest.agentApprovals,
      products: latest.products,
      orders: latest.orders,
      cms: latest.cms,
    });
  });

  // Secure File Upload (Product images, category banners, logo)
  app.post('/api/admin/upload', requireAdmin, (req, res) => {
    const { dataUrl, filename } = req.body || {};
    if (typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'Image dataUrl is required.' });
    }
    const match = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      return res.status(400).json({ error: 'Only PNG, JPEG, WebP, or SVG images are supported.' });
    }
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1] === 'svg+xml' ? 'svg' : match[1];
    const buf = Buffer.from(match[2], 'base64');
    if (ext === 'svg') {
      const svgText = buf.toString('utf-8');
      if (/<script|on\w+\s*=|javascript:/i.test(svgText)) {
        return res.status(400).json({ error: 'Unsafe SVG content is not permitted.' });
      }
    }
    if (buf.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image file size must be under 5MB.' });
    }
    const safeBase =
      typeof filename === 'string'
        ? filename.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'asset'
        : 'asset';
    const outName = `${safeBase}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const resolved = path.resolve(UPLOAD_DIR, outName);
    if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload path.' });
    }
    fs.writeFileSync(resolved, buf);
    return res.status(201).json({ url: `/uploads/${outName}` });
  });

  // ---------- VITE DEV OR PRODUCTION STATIC ----------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fuglu Collection server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
