// TODO: REMOVE BEFORE PRODUCTION
// Temporary local mock database (in-memory + browser localStorage) so the entire storefront,
// checkout, order tracking, wishlist, promo codes, analytics, customer portal, admin CMS, and AI agents
// work end-to-end inside Google AI Studio without live Supabase credentials or external API secrets.

import {
  calculateCartTotals,
  evaluatePromoCode,
  getProductColorOptions,
  isAllowedOrderStatusTransition,
  isCosmeticsCategory,
  isSafeMediaUrl,
  resolveColorHex,
  type AdminAccountRecord,
  type AdminRole,
  type AgentPlatformConfig,
  type AnalyticsEventRecord,
  type AnalyticsTrafficSummary,
  type Category,
  type CmsVersionEntry,
  type CustomerPublic,
  type Order,
  type OrderStatus,
  type OrderTrackingSummary,
  type PaymentMethod,
  type PaymentVerificationStatus,
  type Product,
  type ProductColorOption,
  type PromoCode,
  type PromoPage,
  type PromoValidationResult,
  type ShippingZone,
  type SiteCMSConfig,
  type SupportTicket,
  type TrackingConfig,
} from './commerce';
import {
  DEFAULT_AGENT_CONFIG,
  DEFAULT_CATEGORIES,
  DEFAULT_CMS,
  DEFAULT_PRODUCTS,
  DEFAULT_PROMO_CODES,
  DEFAULT_PROMO_PAGES,
  DEFAULT_TRACKING,
} from './defaultSeed';

const MOCK_DB_STORAGE_KEY = 'fuglu_mock_db_v2';
const MOCK_SESSION_STORAGE_KEY = 'fuglu_mock_session_v1';

// TODO: REMOVE BEFORE PRODUCTION
export interface MockAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isMock: true;
  getIdToken: () => Promise<string>;
}

export type MockSessionRole = 'none' | 'customer' | 'admin';

export const MOCK_CUSTOMER_USER: MockAuthUser = {
  uid: 'demo-cust-1',
  email: 'demo@fuglu.test',
  displayName: 'Nadia Rahman (Test Customer)',
  photoURL: null,
  emailVerified: true,
  isMock: true,
  getIdToken: async () => 'mock-customer-token',
};

export const MOCK_ADMIN_USER: MockAuthUser = {
  uid: 'demo-admin-1',
  email: 'admin@fuglucollection.test',
  displayName: 'FUGLU Studio Admin (Test Mode)',
  photoURL: null,
  emailVerified: true,
  isMock: true,
  getIdToken: async () => 'mock-admin-token',
};

export interface MockDatabaseState {
  cms: SiteCMSConfig;
  cmsVersions: CmsVersionEntry[];
  categories: Category[];
  products: Product[];
  promoPages: PromoPage[];
  promoCodes: PromoCode[];
  orders: Order[];
  orderTracking: Record<string, OrderTrackingSummary>;
  customers: CustomerPublic[];
  adminAccounts: AdminAccountRecord[];
  wishlists: Record<string, string[]>;
  supportTickets: SupportTicket[];
  analyticsEvents: AnalyticsEventRecord[];
  tracking: TrackingConfig;
  agentConfig: AgentPlatformConfig;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createInitialMockDatabase(): MockDatabaseState {
  const now = new Date();
  const isoDaysAgo = (days: number, hour = 11) => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(hour, 15, 0, 0);
    return d.toISOString();
  };

  const sampleOrders: Order[] = [
    {
      id: 'ord-demo-10421',
      orderNumber: 'FC-2026-10421',
      customerUid: 'demo-cust-1',
      customerName: 'Nadia Rahman',
      customerPhone: '01711000111',
      customerEmail: 'demo@fuglu.test',
      address: 'House 14, Road 7, Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [
        {
          productId: 'prod-1',
          variantId: 'v-101-std',
          titleBn: 'সাইপ্রেস এমারেল্ড জারদৌসি ভেলভেট থ্রি-পিস',
          titleEn: 'Cypress Emerald Zardozi Velvet Three-Piece',
          variantLabel: 'Unstitched 3-Piece (Standard)',
          color: 'Cypress Emerald',
          colorBn: 'সাইপ্রেস এমারেল্ড',
          colorHex: '#1F5C48',
          sku: 'FC-DR-101-S',
          unitPriceBDT: 4850,
          quantity: 1,
        },
      ],
      subtotalBDT: 4850,
      discountBDT: 0,
      deliveryFeeBDT: 70,
      totalBDT: 4920,
      paymentMethod: 'cod',
      paymentVerificationStatus: 'pending_cod',
      status: 'confirmed',
      notes: 'Deliver after 4 PM please',
      createdAt: isoDaysAgo(2, 10),
    },
    {
      id: 'ord-demo-10422',
      orderNumber: 'FC-2026-10422',
      customerUid: null,
      customerName: 'Farhana Karim',
      customerPhone: '01819222333',
      address: 'Agrabad Access Road, Block B',
      city: 'Chattogram',
      shippingZone: 'outside_dhaka',
      items: [
        {
          productId: 'prod-3',
          variantId: 'v-201-38',
          titleBn: 'গোল্ড বাকল ভেলভেট ব্লক-হিল মিউলস',
          titleEn: 'Rose-Copper Buckle Velvet Mules',
          variantLabel: 'EU 38',
          color: 'Champagne Gold',
          colorBn: 'শ্যাম্পেইন গোল্ড',
          colorHex: '#D5B87B',
          size: 'EU 38',
          sku: 'FC-FT-201-38',
          unitPriceBDT: 3250,
          quantity: 1,
        },
      ],
      subtotalBDT: 3250,
      discountBDT: 0,
      deliveryFeeBDT: 130,
      totalBDT: 3380,
      paymentMethod: 'bkash',
      paymentReference: 'TRX9K201M',
      paymentVerificationStatus: 'manual_unverified',
      status: 'pending',
      createdAt: isoDaysAgo(0, 9),
    },
    {
      id: 'ord-demo-10423',
      orderNumber: 'FC-2026-10423',
      customerUid: 'demo-cust-1',
      customerName: 'Nadia Rahman',
      customerPhone: '01711000111',
      customerEmail: 'demo@fuglu.test',
      address: 'House 14, Road 7, Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [
        {
          productId: 'prod-7',
          variantId: 'v-103-m',
          titleBn: 'মিডনাইট নেভি এমব্রয়ডার্ড জর্জেট স্টিচড থ্রি-পিস',
          titleEn: 'Midnight Navy Georgette Chikankari Stitched Three-Piece',
          variantLabel: 'Size M (40)',
          color: 'Midnight Navy',
          colorBn: 'মিডনাইট নেভি',
          colorHex: '#1B2A4A',
          size: 'M',
          sku: 'FC-DR-103-M',
          unitPriceBDT: 5850,
          quantity: 1,
        },
      ],
      subtotalBDT: 5850,
      discountBDT: 585,
      promoCode: 'ELEGANCE10',
      deliveryFeeBDT: 0,
      totalBDT: 5265,
      paymentMethod: 'cod',
      paymentVerificationStatus: 'pending_cod',
      status: 'delivered',
      createdAt: isoDaysAgo(5, 16),
    },
  ];

  const orderTracking: Record<string, OrderTrackingSummary> = {};
  for (const ord of sampleOrders) {
    orderTracking[ord.orderNumber] = {
      orderNumber: ord.orderNumber,
      status: ord.status,
      paymentMethod: ord.paymentMethod,
      paymentVerificationStatus: ord.paymentVerificationStatus || 'pending_cod',
      city: ord.city,
      itemCount: ord.items.reduce((sum, i) => sum + i.quantity, 0),
      items: ord.items.map((it) => ({
        titleBn: it.titleBn,
        titleEn: it.titleEn,
        variantLabel: it.variantLabel,
        ...(it.color ? { color: it.color, colorHex: it.colorHex } : {}),
        ...(it.size ? { size: it.size } : {}),
        quantity: it.quantity,
      })),
      subtotalBDT: ord.subtotalBDT,
      discountBDT: ord.discountBDT || 0,
      promoCode: ord.promoCode,
      deliveryFeeBDT: ord.deliveryFeeBDT,
      totalBDT: ord.totalBDT,
      createdAt: ord.createdAt,
    };
  }

  return {
    cms: clone(DEFAULT_CMS),
    cmsVersions: [
      {
        id: 'ver-initial',
        label: 'Initial Published Baseline',
        savedAt: isoDaysAgo(3, 10),
        savedBy: 'System Seed',
        cms: clone(DEFAULT_CMS),
      },
    ],
    categories: clone(DEFAULT_CATEGORIES),
    products: clone(DEFAULT_PRODUCTS),
    promoPages: clone(DEFAULT_PROMO_PAGES),
    promoCodes: clone(DEFAULT_PROMO_CODES),
    orders: sampleOrders,
    orderTracking,
    customers: [
      {
        id: 'demo-cust-1',
        uid: 'demo-cust-1',
        name: 'Nadia Rahman',
        email: 'demo@fuglu.test',
        phone: '01711000111',
        defaultAddress: 'House 14, Road 7, Banani',
        defaultCity: 'Dhaka',
        createdAt: isoDaysAgo(14, 9),
      },
    ],
    adminAccounts: [
      {
        uid: 'demo-admin-1',
        email: 'admin@fuglucollection.test',
        role: 'super_admin',
        createdAt: isoDaysAgo(14, 9),
      },
    ],
    wishlists: {
      'demo-cust-1': ['prod-1', 'prod-5'],
    },
    supportTickets: [
      {
        id: 'tkt-demo-101',
        source: 'agent_b',
        customerUid: 'demo-cust-1',
        customerName: 'Nadia Rahman',
        customerContact: '01711000111',
        orderNumber: 'FC-2026-10421',
        question: 'Can I exchange EU 37 velvet mules to EU 38 if needed after delivery?',
        agentReplySummary: 'Customer inquired about 3-day footwear size exchange policy.',
        status: 'open',
        createdAt: isoDaysAgo(1, 14),
      },
    ],
    analyticsEvents: [],
    tracking: clone(DEFAULT_TRACKING),
    agentConfig: clone(DEFAULT_AGENT_CONFIG),
  };
}

let memoryState: MockDatabaseState | null = null;
const dbListeners = new Set<(state: MockDatabaseState) => void>();
const sessionListeners = new Set<(role: MockSessionRole) => void>();

function readPersistedState(): MockDatabaseState {
  if (memoryState) return memoryState;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(MOCK_DB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MockDatabaseState>;
        const defaults = createInitialMockDatabase();
        memoryState = {
          cms: parsed.cms || defaults.cms,
          cmsVersions: Array.isArray(parsed.cmsVersions) ? parsed.cmsVersions : defaults.cmsVersions,
          categories: Array.isArray(parsed.categories) ? parsed.categories : defaults.categories,
          products: Array.isArray(parsed.products) ? parsed.products : defaults.products,
          promoPages: Array.isArray(parsed.promoPages) ? parsed.promoPages : defaults.promoPages,
          promoCodes: Array.isArray(parsed.promoCodes) ? parsed.promoCodes : defaults.promoCodes,
          orders: Array.isArray(parsed.orders) ? parsed.orders : defaults.orders,
          orderTracking: parsed.orderTracking || defaults.orderTracking,
          customers: Array.isArray(parsed.customers) ? parsed.customers : defaults.customers,
          adminAccounts: Array.isArray(parsed.adminAccounts)
            ? parsed.adminAccounts
            : defaults.adminAccounts,
          wishlists: parsed.wishlists || defaults.wishlists,
          supportTickets: Array.isArray(parsed.supportTickets)
            ? parsed.supportTickets
            : defaults.supportTickets,
          analyticsEvents: Array.isArray(parsed.analyticsEvents)
            ? parsed.analyticsEvents
            : defaults.analyticsEvents,
          tracking: parsed.tracking || defaults.tracking,
          agentConfig: parsed.agentConfig || defaults.agentConfig,
        };
        return memoryState;
      }
    } catch {
      // Ignore corrupt localStorage payload and reset cleanly
    }
  }
  memoryState = createInitialMockDatabase();
  return memoryState;
}

function writePersistedState(next: MockDatabaseState): MockDatabaseState {
  memoryState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MOCK_DB_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted preview browsers
    }
  }
  const snapshot = clone(next);
  dbListeners.forEach((fn) => fn(snapshot));
  return snapshot;
}

export function getMockState(): MockDatabaseState {
  return clone(readPersistedState());
}

export function subscribeMockStore(listener: (state: MockDatabaseState) => void): () => void {
  dbListeners.add(listener);
  listener(getMockState());
  return () => {
    dbListeners.delete(listener);
  };
}

export function resetMockStore(): MockDatabaseState {
  const fresh = createInitialMockDatabase();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(MOCK_DB_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return writePersistedState(fresh);
}

// ==================== MOCK AUTH SESSION HELPERS ====================

let memorySessionRole: MockSessionRole = 'none';

export function getMockSessionRole(): MockSessionRole {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(MOCK_SESSION_STORAGE_KEY);
      if (saved === 'customer' || saved === 'admin' || saved === 'none') {
        memorySessionRole = saved;
      }
    } catch {
      // ignore
    }
  }
  return memorySessionRole;
}

export function getMockSessionUser(): MockAuthUser | null {
  const role = getMockSessionRole();
  if (role === 'admin') return MOCK_ADMIN_USER;
  if (role === 'customer') return MOCK_CUSTOMER_USER;
  return null;
}

export function setMockSessionRole(role: MockSessionRole): MockAuthUser | null {
  memorySessionRole = role;
  if (typeof window !== 'undefined') {
    try {
      if (role === 'none') {
        window.localStorage.removeItem(MOCK_SESSION_STORAGE_KEY);
      } else {
        window.localStorage.setItem(MOCK_SESSION_STORAGE_KEY, role);
      }
    } catch {
      // ignore
    }
  }
  sessionListeners.forEach((fn) => fn(role));
  return getMockSessionUser();
}

export function subscribeMockSession(listener: (role: MockSessionRole) => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function isMockUserObject(user: unknown): user is MockAuthUser {
  return Boolean(
    user &&
      typeof user === 'object' &&
      'isMock' in user &&
      (user as { isMock?: unknown }).isMock === true
  );
}

// ==================== MOCK STOREFRONT & CMS OPERATIONS ====================

function makeMockId(prefix: string, raw?: string): string {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 7);
  return clean ? `${prefix}-${clean}-${suffix}` : `${prefix}-${Date.now()}-${suffix}`;
}

export function mockValidatePromoCode(codeRaw: string, subtotalBDT: number): PromoValidationResult {
  const code = codeRaw.trim().toUpperCase();
  const state = readPersistedState();
  const found = state.promoCodes.find((p) => p.code.toUpperCase() === code);
  return evaluatePromoCode(found, subtotalBDT);
}

export function mockSavePromoCode(
  promo: Omit<PromoCode, 'id' | 'usedCount'> & { id?: string; usedCount?: number }
): PromoCode {
  const state = readPersistedState();
  const id = promo.id || makeMockId('code', promo.code);
  const cleanCode = promo.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  if (!cleanCode) {
    throw new Error('Promo code cannot be empty.');
  }
  const existing = state.promoCodes.find((p) => p.id === id);
  const saved: PromoCode = {
    id,
    code: cleanCode,
    descriptionBn: (promo.descriptionBn || '').trim().slice(0, 240),
    descriptionEn: (promo.descriptionEn || '').trim().slice(0, 240),
    discountPercent: Math.max(1, Math.min(90, Math.round(Number(promo.discountPercent) || 10))),
    minOrderBDT: Math.max(0, Math.round(Number(promo.minOrderBDT) || 0)),
    maxDiscountBDT:
      typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0
        ? Math.round(promo.maxDiscountBDT)
        : undefined,
    startsAt: promo.startsAt || new Date().toISOString(),
    expiresAt: promo.expiresAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
    usageLimit:
      typeof promo.usageLimit === 'number' && promo.usageLimit > 0
        ? Math.round(promo.usageLimit)
        : undefined,
    usedCount: existing ? existing.usedCount : Math.max(0, Math.round(Number(promo.usedCount || 0))),
    isActive: promo.isActive !== false,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };

  const promoCodes = existing
    ? state.promoCodes.map((p) => (p.id === id ? saved : p))
    : [saved, ...state.promoCodes];

  writePersistedState({ ...state, promoCodes });
  return clone(saved);
}

export function mockDeletePromoCode(id: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    promoCodes: state.promoCodes.filter((p) => p.id !== id),
  });
}

export function mockPlaceOrder(params: {
  customerUid: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  shippingZone: ShippingZone;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  promoCode?: string;
  notes?: string;
  items: { productId: string; variantId: string; color?: string; quantity: number }[];
  cms?: SiteCMSConfig;
}): Order {
  if (params.items.length === 0 || params.items.length > 50) {
    throw new Error('Shopping bag must contain between 1 and 50 line items.');
  }

  const state = readPersistedState();
  const effectiveCms = params.cms || state.cms;
  const nextProducts = clone(state.products);

  const verifiedItems: Order['items'] = params.items.map((raw) => {
    const qty = Math.max(1, Math.min(20, Math.floor(Number(raw.quantity) || 1)));
    const prod = nextProducts.find((p) => p.id === raw.productId && p.isActive);
    if (!prod) {
      throw new Error('One or more selected products are no longer available.');
    }
    const variant = prod.variants.find((v) => v.id === raw.variantId);
    if (!variant) {
      throw new Error(`Invalid variation selected for ${prod.titleEn}.`);
    }

    const reqColor = typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : undefined;
    const isCosmetics = isCosmeticsCategory(prod.categoryId, state.categories);
    if (isCosmetics && reqColor) {
      throw new Error(`Color selection is not supported for cosmetics product ${prod.titleEn}.`);
    }

    let resolvedColor: string | undefined;
    let resolvedColorBn: string | undefined;
    let resolvedColorHex: string | undefined;

    if (!isCosmetics) {
      const colorOpts = getProductColorOptions(prod, state.categories);
      if (variant.color) {
        if (reqColor && variant.color.trim().toLowerCase() !== reqColor.toLowerCase()) {
          throw new Error(`Selected color "${reqColor}" does not match variation "${variant.color}".`);
        }
        resolvedColor = variant.color.trim();
        const opt = colorOpts.find((o) => o.name.toLowerCase() === resolvedColor!.toLowerCase());
        resolvedColorBn = variant.colorBn || opt?.nameBn;
        resolvedColorHex = variant.colorHex || opt?.hex || resolveColorHex(resolvedColor);
      } else if (reqColor) {
        const opt = colorOpts.find((o) => o.name.toLowerCase() === reqColor.toLowerCase());
        if (!opt) {
          throw new Error(`Invalid color "${reqColor}" selected for ${prod.titleEn}.`);
        }
        resolvedColor = opt.name;
        resolvedColorBn = opt.nameBn;
        resolvedColorHex = opt.hex || resolveColorHex(opt.name);
      }
    }

    if (variant.stock < qty) {
      throw new Error(`Insufficient stock for ${prod.titleEn} (${variant.labelEn}).`);
    }
    variant.stock -= qty;
    return {
      productId: prod.id,
      variantId: variant.id,
      titleBn: prod.titleBn,
      titleEn: prod.titleEn,
      variantLabel: variant.labelEn,
      ...(resolvedColor ? { color: resolvedColor } : {}),
      ...(resolvedColorBn ? { colorBn: resolvedColorBn } : {}),
      ...(resolvedColorHex ? { colorHex: resolvedColorHex } : {}),
      ...(variant.size ? { size: variant.size } : {}),
      sku: variant.sku,
      unitPriceBDT: Math.max(1, prod.priceBDT + (variant.priceDeltaBDT || 0)),
      quantity: qty,
    };
  });

  const rawSubtotal = verifiedItems.reduce(
    (s, it) => s + it.unitPriceBDT * it.quantity,
    0
  );

  let appliedPromoCode: string | undefined;
  let discountBDT = 0;
  let nextPromoCodes = state.promoCodes;

  if (params.promoCode && params.promoCode.trim()) {
    const cleanCode = params.promoCode.trim().toUpperCase();
    const matchedPromo = state.promoCodes.find((p) => p.code.toUpperCase() === cleanCode);
    const evalResult = evaluatePromoCode(matchedPromo, rawSubtotal);
    if (!evalResult.valid) {
      throw new Error(evalResult.messageEn);
    }
    appliedPromoCode = evalResult.code;
    discountBDT = evalResult.discountBDT;
    nextPromoCodes = state.promoCodes.map((p) =>
      p.code.toUpperCase() === cleanCode ? { ...p, usedCount: p.usedCount + 1 } : p
    );
  }

  const totals = calculateCartTotals(
    verifiedItems,
    params.shippingZone,
    effectiveCms.freeShippingThreshold,
    effectiveCms.dhakaDeliveryFee,
    effectiveCms.outsideDhakaDeliveryFee,
    discountBDT
  );

  const orderId = makeMockId('ord');
  let orderNumber = `FC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  while (state.orderTracking[orderNumber]) {
    orderNumber = `FC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
  }

  const methodSetting = effectiveCms.paymentConfig.methods?.[params.paymentMethod];
  let paymentVerificationStatus: PaymentVerificationStatus = 'pending_cod';
  if (
    params.paymentMethod === 'bkash' ||
    params.paymentMethod === 'nagad' ||
    params.paymentMethod === 'rocket'
  ) {
    paymentVerificationStatus = 'manual_unverified';
  } else if (params.paymentMethod === 'card') {
    paymentVerificationStatus =
      methodSetting?.apiConnectionStatus === 'configured'
        ? 'manual_unverified'
        : 'gateway_not_integrated';
  }

  const createdAt = new Date().toISOString();
  const order: Order = {
    id: orderId,
    orderNumber,
    customerUid: params.customerUid || null,
    customerName: params.customerName.trim().slice(0, 120),
    customerPhone: params.customerPhone.trim().slice(0, 32),
    customerEmail: params.customerEmail?.trim().slice(0, 160) || undefined,
    address: params.address.trim().slice(0, 400),
    city: params.city.trim().slice(0, 80),
    shippingZone: params.shippingZone,
    items: verifiedItems,
    subtotalBDT: totals.subtotalBDT,
    discountBDT: totals.discountBDT,
    promoCode: appliedPromoCode,
    deliveryFeeBDT: totals.deliveryFeeBDT,
    totalBDT: totals.totalBDT,
    paymentMethod: params.paymentMethod,
    paymentReference: params.paymentReference?.trim().slice(0, 120) || undefined,
    paymentVerificationStatus,
    status: 'pending',
    notes: params.notes?.trim().slice(0, 500) || undefined,
    createdAt,
  };

  const summary: OrderTrackingSummary = {
    orderNumber,
    status: 'pending',
    paymentMethod: params.paymentMethod,
    paymentVerificationStatus,
    city: order.city,
    itemCount: totals.itemCount,
    items: verifiedItems.map((it) => ({
      titleBn: it.titleBn,
      titleEn: it.titleEn,
      variantLabel: it.variantLabel,
      ...(it.color ? { color: it.color, colorHex: it.colorHex } : {}),
      ...(it.size ? { size: it.size } : {}),
      quantity: it.quantity,
    })),
    subtotalBDT: totals.subtotalBDT,
    discountBDT: totals.discountBDT,
    promoCode: appliedPromoCode,
    deliveryFeeBDT: totals.deliveryFeeBDT,
    totalBDT: totals.totalBDT,
    createdAt,
  };

  writePersistedState({
    ...state,
    products: nextProducts,
    promoCodes: nextPromoCodes,
    orders: [order, ...state.orders],
    orderTracking: {
      ...state.orderTracking,
      [orderNumber]: summary,
    },
  });

  return clone(order);
}

export function mockTrackOrder(orderNumber: string): OrderTrackingSummary | null {
  const clean = orderNumber.trim().toUpperCase();
  if (!/^FC-[0-9]{4}-[0-9]{4,8}$/.test(clean)) return null;
  const state = readPersistedState();
  const found = state.orderTracking[clean];
  return found ? clone(found) : null;
}

export function mockGetWishlist(uid: string): string[] {
  const state = readPersistedState();
  return clone(state.wishlists[uid] || []);
}

export function mockSaveWishlist(uid: string, productIds: string[]): string[] {
  const state = readPersistedState();
  const clean = Array.from(new Set(productIds.filter(Boolean)));
  writePersistedState({
    ...state,
    wishlists: {
      ...state.wishlists,
      [uid]: clean,
    },
  });
  return clean;
}

export function mockMergeWishlist(uid: string, guestIds: string[]): string[] {
  const current = mockGetWishlist(uid);
  const merged = Array.from(new Set([...current, ...guestIds.filter(Boolean)]));
  return mockSaveWishlist(uid, merged);
}

export function mockCreateSupportTicket(params: {
  id?: string;
  source: 'agent_b' | 'contact_form';
  customerUid?: string | null;
  customerName: string;
  customerContact: string;
  orderNumber?: string;
  question: string;
  agentReplySummary?: string;
}): string {
  const state = readPersistedState();
  const ticketId = params.id || makeMockId('tkt');
  const existing = state.supportTickets.find((t) => t.id === ticketId);
  if (existing) return ticketId;

  const ticket: SupportTicket = {
    id: ticketId,
    source: params.source,
    customerUid: params.customerUid || null,
    customerName: params.customerName.trim().slice(0, 120) || 'Store Visitor',
    customerContact: params.customerContact.trim().slice(0, 160),
    orderNumber: params.orderNumber ? params.orderNumber.trim().slice(0, 40) : undefined,
    question: params.question.trim().slice(0, 2000),
    agentReplySummary: params.agentReplySummary
      ? params.agentReplySummary.trim().slice(0, 2000)
      : undefined,
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  writePersistedState({
    ...state,
    supportTickets: [ticket, ...state.supportTickets],
  });
  return ticketId;
}

export function mockUpsertCustomer(params: {
  uid: string;
  displayName?: string | null;
  email?: string | null;
}): CustomerPublic {
  const state = readPersistedState();
  const existing = state.customers.find((c) => c.uid === params.uid || c.id === params.uid);
  if (existing) return clone(existing);

  const created: CustomerPublic = {
    id: params.uid,
    uid: params.uid,
    name: (params.displayName || params.email?.split('@')[0] || 'FUGLU Client').slice(0, 120),
    email: (params.email || '').slice(0, 160),
    phone: '',
    defaultAddress: '',
    defaultCity: 'Dhaka',
    createdAt: new Date().toISOString(),
  };

  writePersistedState({
    ...state,
    customers: [created, ...state.customers],
  });
  return clone(created);
}

export function mockUpdateCustomer(
  uid: string,
  patch: { name: string; phone: string; email?: string; defaultAddress: string; defaultCity: string }
): CustomerPublic | null {
  const state = readPersistedState();
  let updated: CustomerPublic | null = null;
  const customers = state.customers.map((c) => {
    if (c.uid !== uid && c.id !== uid) return c;
    updated = {
      ...c,
      name: patch.name.trim().slice(0, 120) || c.name,
      phone: patch.phone.trim().slice(0, 32),
      ...(typeof patch.email === 'string' && patch.email.trim()
        ? { email: patch.email.trim().slice(0, 160) }
        : {}),
      defaultAddress: patch.defaultAddress.trim().slice(0, 400),
      defaultCity: patch.defaultCity.trim().slice(0, 80) || 'Dhaka',
    };
    return updated;
  });

  if (updated) {
    writePersistedState({ ...state, customers });
  }
  return updated ? clone(updated) : null;
}

export function mockGetCustomerOrders(uid: string): Order[] {
  const state = readPersistedState();
  return clone(
    state.orders
      .filter((o) => o.customerUid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );
}

export function mockSaveCms(
  cms: SiteCMSConfig,
  trackingPublic?: Partial<TrackingConfig>,
  versionMeta?: { label?: string; savedBy?: string }
): CmsVersionEntry[] {
  const state = readPersistedState();
  const entry: CmsVersionEntry = {
    id: makeMockId('ver'),
    label: versionMeta?.label || `Published Snapshot (${new Date().toLocaleTimeString()})`,
    savedAt: new Date().toISOString(),
    savedBy: versionMeta?.savedBy || 'Admin Studio',
    cms: clone(cms),
  };
  const nextVersions = [entry, ...state.cmsVersions].slice(0, 15);
  writePersistedState({
    ...state,
    cms: clone(cms),
    cmsVersions: nextVersions,
    tracking: trackingPublic ? { ...state.tracking, ...trackingPublic } : state.tracking,
  });
  return clone(nextVersions);
}

export function mockSaveIntegrations(params: {
  tracking: TrackingConfig;
  agentConfig: AgentPlatformConfig;
  cms: SiteCMSConfig;
}): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    cms: clone(params.cms),
    tracking: clone(params.tracking),
    agentConfig: clone(params.agentConfig),
  });
}

export function mockSaveCategory(cat: Omit<Category, 'id'> & { id?: string }): Category {
  const state = readPersistedState();
  const id = cat.id || makeMockId('cat', cat.nameEn);
  const slug =
    (cat.slug || cat.nameEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  if (state.categories.some((c) => c.slug.toLowerCase() === slug.toLowerCase() && c.id !== id)) {
    throw new Error(`Category slug "${slug}" is already in use by another category.`);
  }

  const saved: Category = {
    id,
    slug,
    parentId: cat.parentId || null,
    level: typeof cat.level === 'number' ? cat.level : cat.parentId ? 1 : 0,
    nameBn: cat.nameBn.trim().slice(0, 140),
    nameEn: cat.nameEn.trim().slice(0, 140),
    descriptionBn: (cat.descriptionBn || '').trim().slice(0, 600),
    descriptionEn: (cat.descriptionEn || '').trim().slice(0, 600),
    imageUrl: cat.imageUrl || '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg',
    sortOrder: Number(cat.sortOrder) || 10,
    isActive: cat.isActive !== false,
    isCore: Boolean(cat.isCore),
  };

  const exists = state.categories.some((c) => c.id === id);
  const categories = exists
    ? state.categories.map((c) => (c.id === id ? saved : c))
    : [...state.categories, saved];

  writePersistedState({
    ...state,
    categories: categories.sort((a, b) => a.sortOrder - b.sortOrder),
  });
  return clone(saved);
}

export function mockDeleteCategory(categoryId: string): void {
  const state = readPersistedState();
  const target = state.categories.find((c) => c.id === categoryId);
  if (target?.isCore) {
    throw new Error('Core FUGLU categories cannot be deleted.');
  }
  const hasChildren = state.categories.some((c) => c.parentId === categoryId);
  if (hasChildren) {
    throw new Error('Please delete or reassign child subcategories before deleting this category.');
  }
  writePersistedState({
    ...state,
    categories: state.categories.filter((c) => c.id !== categoryId),
  });
}

export function mockSaveProduct(prod: Omit<Product, 'id'> & { id?: string }): Product {
  const state = readPersistedState();
  const id = prod.id || makeMockId('prod', prod.titleEn);
  const slug =
    (prod.slug || prod.titleEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  if (state.products.some((p) => p.slug.toLowerCase() === slug.toLowerCase() && p.id !== id)) {
    throw new Error(`Product slug "${slug}" is already in use by another product.`);
  }
  if (prod.promoVideoUrl && !isSafeMediaUrl(prod.promoVideoUrl)) {
    throw new Error('Invalid product video URL. Use an uploaded MP4/WebM or valid HTTPS URL.');
  }

  const variants =
    Array.isArray(prod.variants) && prod.variants.length > 0
      ? prod.variants.slice(0, 30)
      : [
          {
            id: makeMockId('v', 'std'),
            labelBn: 'স্ট্যান্ডার্ড',
            labelEn: 'Standard',
            sku: `${prod.sku || 'FC'}-STD`,
            stock: 10,
          },
        ];

  const images =
    Array.isArray(prod.images) && prod.images.length > 0
      ? prod.images.slice(0, 10)
      : ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'];

  const isCosmetics = isCosmeticsCategory(prod.categoryId, state.categories);
  const colorOptions: ProductColorOption[] | undefined = isCosmetics
    ? undefined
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
    ? undefined
    : Array.from(
        new Set([
          ...(colorOptions?.map((c) => c.name) || []),
          ...(Array.isArray(prod.colors) ? prod.colors.map((c) => c.trim()).filter(Boolean) : []),
        ])
      ).slice(0, 20);

  const saved: Product = {
    ...prod,
    id,
    slug,
    subcategoryId: prod.subcategoryId || undefined,
    titleBn: prod.titleBn.trim().slice(0, 200),
    titleEn: prod.titleEn.trim().slice(0, 200),
    subtitleBn: (prod.subtitleBn || '').trim().slice(0, 300),
    subtitleEn: (prod.subtitleEn || '').trim().slice(0, 300),
    descriptionBn: (prod.descriptionBn || '').trim().slice(0, 3000),
    descriptionEn: (prod.descriptionEn || '').trim().slice(0, 3000),
    seoTitle: (prod.seoTitle || '').trim().slice(0, 180),
    seoDescription: (prod.seoDescription || '').trim().slice(0, 360),
    tags: Array.isArray(prod.tags) ? prod.tags.slice(0, 20) : [],
    sizes: Array.isArray(prod.sizes) ? prod.sizes.slice(0, 20) : undefined,
    colors: mergedColors && mergedColors.length > 0 ? mergedColors : undefined,
    colorOptions: colorOptions && colorOptions.length > 0 ? colorOptions : undefined,
    sku: (prod.sku || `FC-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
    priceBDT: Math.max(1, Number(prod.priceBDT)),
    compareAtPriceBDT: prod.compareAtPriceBDT ? Number(prod.compareAtPriceBDT) : undefined,
    images,
    variants: variants.map((v) => {
      const next = { ...v, stock: Math.max(0, Math.floor(Number(v.stock) || 0)) };
      if (isCosmetics) {
        delete next.color;
        delete next.colorBn;
        delete next.colorHex;
      }
      return next;
    }),
    featured: prod.featured !== false,
    isActive: prod.isActive !== false,
    createdAt: prod.createdAt || new Date().toISOString(),
  };

  const exists = state.products.some((p) => p.id === id);
  const products = exists
    ? state.products.map((p) => (p.id === id ? saved : p))
    : [saved, ...state.products];

  writePersistedState({ ...state, products });
  return clone(saved);
}

export function mockDeleteProduct(productId: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    products: state.products.filter((p) => p.id !== productId),
  });
}

export function mockUpdateOrderStatus(params: {
  orderId: string;
  orderNumber: string;
  status?: OrderStatus;
  paymentVerificationStatus?: PaymentVerificationStatus;
}): { stockRestored: boolean } {
  const state = readPersistedState();
  const target = state.orders.find(
    (o) => o.id === params.orderId || o.orderNumber.toUpperCase() === params.orderNumber.toUpperCase()
  );
  if (!target) {
    throw new Error('Order not found.');
  }

  const nextStatus = params.status || target.status;
  if (!isAllowedOrderStatusTransition(target.status, nextStatus)) {
    throw new Error(`Cannot transition order from "${target.status}" to "${nextStatus}".`);
  }

  const nextVerif = params.paymentVerificationStatus || target.paymentVerificationStatus;
  const shouldRestore =
    (nextStatus === 'cancelled' || nextVerif === 'refunded') && !target.stockRestoredAt;
  const nowIso = new Date().toISOString();

  let nextProducts = state.products;
  let nextPromoCodes = state.promoCodes;

  if (shouldRestore) {
    const qtyByKey = new Map<string, number>();
    for (const item of target.items || []) {
      const k = `${item.productId}::${item.variantId}`;
      qtyByKey.set(k, (qtyByKey.get(k) || 0) + Math.max(1, item.quantity || 1));
    }

    nextProducts = state.products.map((prod) => {
      const matchingVariants = prod.variants.map((v) => {
        const restoreQty = qtyByKey.get(`${prod.id}::${v.id}`) || 0;
        return restoreQty > 0 ? { ...v, stock: Math.max(0, v.stock) + restoreQty } : v;
      });
      return { ...prod, variants: matchingVariants };
    });

    if (target.promoCode) {
      const cleanPromo = target.promoCode.trim().toUpperCase();
      nextPromoCodes = state.promoCodes.map((pc) =>
        pc.code.toUpperCase() === cleanPromo
          ? { ...pc, usedCount: Math.max(0, pc.usedCount - 1) }
          : pc
      );
    }
  }

  const orders = state.orders.map((o) => {
    if (o.id !== target.id) return o;
    return {
      ...o,
      status: nextStatus,
      ...(nextVerif ? { paymentVerificationStatus: nextVerif } : {}),
      ...(nextVerif === 'verified' && !o.paidAt ? { paidAt: nowIso } : {}),
      ...(shouldRestore ? { stockRestoredAt: nowIso } : {}),
    };
  });

  const existingSummary = state.orderTracking[target.orderNumber];
  const nextTracking = existingSummary
    ? {
        ...state.orderTracking,
        [target.orderNumber]: {
          ...existingSummary,
          status: nextStatus,
          ...(nextVerif ? { paymentVerificationStatus: nextVerif } : {}),
        },
      }
    : state.orderTracking;

  writePersistedState({
    ...state,
    products: nextProducts,
    promoCodes: nextPromoCodes,
    orders,
    orderTracking: nextTracking,
  });

  return { stockRestored: shouldRestore };
}

export function mockUpdateTicketStatus(
  ticketId: string,
  status?: SupportTicket['status'],
  agentReplySummary?: string
): void {
  const state = readPersistedState();
  const supportTickets = state.supportTickets.map((t) =>
    t.id === ticketId
      ? {
          ...t,
          ...(status ? { status } : {}),
          ...(typeof agentReplySummary === 'string'
            ? { agentReplySummary: agentReplySummary.trim().slice(0, 2000) || undefined }
            : {}),
        }
      : t
  );
  writePersistedState({ ...state, supportTickets });
}

export function mockSavePromo(promo: Omit<PromoPage, 'id'> & { id?: string }): PromoPage {
  const state = readPersistedState();
  const id = promo.id || makeMockId('promo', promo.titleEn);
  const slug =
    (promo.slug || promo.titleEn)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || id;

  if (state.promoPages.some((p) => p.slug.toLowerCase() === slug.toLowerCase() && p.id !== id)) {
    throw new Error(`Promo slug "${slug}" is already used by another campaign.`);
  }

  const saved: PromoPage = {
    ...promo,
    id,
    slug,
    titleBn: promo.titleBn.trim().slice(0, 200),
    titleEn: promo.titleEn.trim().slice(0, 200),
    eyebrowBn: (promo.eyebrowBn || 'বিশেষ প্রমোশনাল অফার').slice(0, 160),
    eyebrowEn: (promo.eyebrowEn || 'Exclusive Campaign Offer').slice(0, 160),
    subtitleBn: (promo.subtitleBn || '').slice(0, 500),
    subtitleEn: (promo.subtitleEn || '').slice(0, 500),
    offerPriceBDT: Math.max(1, Number(promo.offerPriceBDT) || 3500),
    benefitsBn: (promo.benefitsBn || []).slice(0, 10),
    benefitsEn: (promo.benefitsEn || []).slice(0, 10),
    heroImageUrl: promo.heroImageUrl || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
    isPublished: promo.isPublished !== false,
  };

  const exists = state.promoPages.some((p) => p.id === id);
  const promoPages = exists
    ? state.promoPages.map((p) => (p.id === id ? saved : p))
    : [...state.promoPages, saved];

  writePersistedState({ ...state, promoPages });
  return clone(saved);
}

export function mockDeletePromo(promoId: string): void {
  const state = readPersistedState();
  writePersistedState({
    ...state,
    promoPages: state.promoPages.filter((p) => p.id !== promoId),
  });
}

export function mockRecordAnalyticsEvent(evt: Omit<AnalyticsEventRecord, 'id' | 'createdAt'>): void {
  const state = readPersistedState();
  const next: AnalyticsEventRecord = {
    id: makeMockId('an'),
    visitorId: evt.visitorId,
    sessionId: evt.sessionId,
    eventType: evt.eventType,
    path: evt.path,
    createdAt: new Date().toISOString(),
  };
  const updated = [next, ...state.analyticsEvents].slice(0, 1000);
  writePersistedState({ ...state, analyticsEvents: updated });
}

export function mockGetAnalyticsSummary(): AnalyticsTrafficSummary {
  const state = readPersistedState();
  const events = state.analyticsEvents;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const totalVisitors = new Set(events.map((e) => e.visitorId)).size;
  const totalSessions = new Set(events.map((e) => e.sessionId)).size;
  const totalPageViews = events.filter((e) => e.eventType === 'page_view').length;

  const todayEvents = events.filter((e) => Date.parse(e.createdAt) >= todayMs);
  const todayVisitors = new Set(todayEvents.map((e) => e.visitorId)).size;
  const todaySessions = new Set(todayEvents.map((e) => e.sessionId)).size;
  const todayPageViews = todayEvents.filter((e) => e.eventType === 'page_view').length;

  return {
    totalVisitors,
    totalSessions,
    totalPageViews,
    todayVisitors,
    todaySessions,
    todayPageViews,
  };
}

export interface AgentACommandPlan {
  commandType: string;
  summary: string;
  targetProductId?: string;
  targetVariantId?: string;
  categoryId?: string;
  titleBn?: string;
  titleEn?: string;
  priceBDT?: number;
  stock?: number;
  featured?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
}

export function mockApplyAgentACommand(plan: AgentACommandPlan): {
  executed: boolean;
  affectedProductId?: string;
} {
  const state = readPersistedState();
  if (plan.commandType === 'create_product' && plan.titleEn && plan.priceBDT) {
    const created = mockSaveProduct({
      categoryId: plan.categoryId || state.categories[0]?.id || 'cat-unstitched',
      slug: '',
      titleBn: plan.titleBn || plan.titleEn,
      titleEn: plan.titleEn,
      subtitleBn: 'এজেন্ট A দ্বারা যুক্ত',
      subtitleEn: 'Added via Agent A CMS Console',
      descriptionBn: 'FUGLU COLLECTION অ্যাটেলিয়ার সংস্করণ।',
      descriptionEn: 'FUGLU COLLECTION curated edition.',
      sku: `FC-AG-${Date.now().toString().slice(-4)}`,
      priceBDT: Math.round(plan.priceBDT),
      images: ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'],
      variants: [
        {
          id: `v-${Date.now().toString(36)}`,
          labelBn: 'স্ট্যান্ডার্ড',
          labelEn: 'Standard',
          sku: `FC-AG-STD`,
          stock: Math.max(0, Math.floor(Number(plan.stock ?? 10))),
        },
      ],
      featured: plan.featured !== false,
      isActive: true,
    });
    return { executed: true, affectedProductId: created.id };
  }

  if (!plan.targetProductId) return { executed: false };
  const target = state.products.find((p) => p.id === plan.targetProductId);
  if (!target) return { executed: false };

  if (plan.commandType === 'delete_product') {
    mockDeleteProduct(target.id);
    return { executed: true, affectedProductId: target.id };
  }

  const next = clone(target);
  if (plan.commandType === 'update_price' && typeof plan.priceBDT === 'number' && plan.priceBDT > 0) {
    next.priceBDT = Math.round(plan.priceBDT);
  } else if (plan.commandType === 'toggle_featured') {
    next.featured = Boolean(plan.featured);
  } else if (plan.commandType === 'update_seo') {
    if (plan.seoTitle) next.seoTitle = plan.seoTitle;
    if (plan.seoDescription) next.seoDescription = plan.seoDescription;
    if (Array.isArray(plan.tags)) next.tags = plan.tags;
  } else if (plan.commandType === 'update_stock' && typeof plan.stock === 'number') {
    const varId = plan.targetVariantId || next.variants[0]?.id;
    next.variants = next.variants.map((v) =>
      v.id === varId ? { ...v, stock: Math.max(0, Math.floor(plan.stock!)) } : v
    );
  } else {
    return { executed: false };
  }

  mockSaveProduct(next);
  return { executed: true, affectedProductId: target.id };
}

export function mockGetAdminAccounts(): AdminAccountRecord[] {
  return clone(readPersistedState().adminAccounts);
}

export function mockGetAdminRole(uid: string): AdminRole | null {
  const found = readPersistedState().adminAccounts.find((a) => a.uid === uid);
  return found ? found.role : null;
}

export function mockManageAdminAccount(params: {
  targetUid: string;
  targetEmail: string;
  role: AdminRole;
  action: 'upsert' | 'delete';
}): AdminAccountRecord[] {
  const state = readPersistedState();
  const cleanUid = params.targetUid.trim();
  if (!cleanUid) {
    throw new Error('Target user UUID is required.');
  }
  const superAdmins = state.adminAccounts.filter((a) => a.role === 'super_admin');
  const existing = state.adminAccounts.find((a) => a.uid === cleanUid);

  if (params.action === 'delete') {
    if (existing?.role === 'super_admin' && superAdmins.length <= 1) {
      throw new Error('Cannot remove the last remaining Super Admin.');
    }
    const next = state.adminAccounts.filter((a) => a.uid !== cleanUid);
    writePersistedState({ ...state, adminAccounts: next });
    return clone(next);
  }

  const cleanEmail = params.targetEmail.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid email address is required.');
  }
  if (
    existing?.role === 'super_admin' &&
    params.role !== 'super_admin' &&
    superAdmins.length <= 1
  ) {
    throw new Error('Cannot demote the last remaining Super Admin.');
  }

  const nowIso = new Date().toISOString();
  const nextRecord: AdminAccountRecord = {
    uid: cleanUid,
    email: cleanEmail,
    role: params.role,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const next = existing
    ? state.adminAccounts.map((a) => (a.uid === cleanUid ? nextRecord : a))
    : [...state.adminAccounts, nextRecord];
  writePersistedState({ ...state, adminAccounts: next });
  return clone(next);
}

