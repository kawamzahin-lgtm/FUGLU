export type Language = 'bn' | 'en';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'card';
export type ShippingZone = 'dhaka' | 'outside_dhaka';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentVerificationStatus =
  | 'pending_cod'
  | 'manual_unverified'
  | 'gateway_not_integrated'
  | 'awaiting_gateway'
  | 'verified'
  | 'failed'
  | 'refunded';

export interface ProductColorOption {
  name: string;
  nameBn?: string;
  hex?: string;
  images: string[];
}

export interface ProductVariant {
  id: string;
  labelBn: string;
  labelEn: string;
  sku: string;
  stock: number;
  priceDeltaBDT?: number;
  size?: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
}

export interface Category {
  id: string;
  slug: string;
  parentId?: string | null;
  level?: number;
  nameBn: string;
  nameEn: string;
  descriptionBn: string;
  descriptionEn: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  isCore?: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  subcategoryId?: string;
  slug: string;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  descriptionBn: string;
  descriptionEn: string;
  sku: string;
  priceBDT: number;
  compareAtPriceBDT?: number;
  images: string[];
  promoVideoUrl?: string;
  variants: ProductVariant[];
  sizes?: string[];
  colors?: string[];
  colorOptions?: ProductColorOption[];
  featured: boolean;
  isActive: boolean;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  createdAt?: string;
}

export interface CartItem {
  productId: string;
  variantId: string;
  promoPageId?: string;
  titleBn: string;
  titleEn: string;
  variantLabelBn: string;
  variantLabelEn: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
  size?: string;
  imageUrl: string;
  unitPriceBDT: number;
  quantity: number;
}

export interface PromoCode {
  id: string;
  code: string;
  descriptionBn: string;
  descriptionEn: string;
  discountPercent: number;
  minOrderBDT: number;
  maxDiscountBDT?: number;
  startsAt: string;
  expiresAt: string;
  usageLimit?: number;
  usedCount: number;
  isActive: boolean;
  createdAt?: string;
}

export interface PromoValidationResult {
  valid: boolean;
  code: string;
  discountPercent: number;
  discountBDT: number;
  messageBn: string;
  messageEn: string;
}

export interface FAQItem {
  id: string;
  questionBn: string;
  questionEn: string;
  answerBn: string;
  answerEn: string;
}

export interface PromoPage {
  id: string;
  slug: string;
  titleBn: string;
  titleEn: string;
  eyebrowBn: string;
  eyebrowEn: string;
  subtitleBn: string;
  subtitleEn: string;
  productId: string;
  offerPriceBDT: number;
  benefitsBn: string[];
  benefitsEn: string[];
  heroImageUrl: string;
  promoVideoCaptionBn: string;
  promoVideoCaptionEn: string;
  isPublished: boolean;
}

export interface PaymentMethodSetting {
  enabled: boolean;
  displayNameBn: string;
  displayNameEn: string;
  accountNumber?: string;
  instructionsBn: string;
  instructionsEn: string;
  integrationMode: 'manual' | 'merchant_api';
  apiConnectionStatus: 'manual_only' | 'not_configured' | 'configured';
  environmentMode: 'test' | 'live';
}

export interface PaymentConfig {
  codEnabled: boolean;
  bkashEnabled: boolean;
  bkashNumber: string;
  nagadEnabled: boolean;
  nagadNumber: string;
  rocketEnabled: boolean;
  rocketNumber: string;
  cardEnabled: boolean;
  methods: {
    cod: PaymentMethodSetting;
    bkash: PaymentMethodSetting;
    nagad: PaymentMethodSetting;
    rocket: PaymentMethodSetting;
    card: PaymentMethodSetting;
  };
}

export interface SiteCMSConfig {
  brandNameEn: string;
  brandNameBn: string;
  logoText: string;
  logoImageUrl: string;
  taglineEn: string;
  taglineBn: string;
  announcementBn: string;
  announcementEn: string;
  heroTitleBn: string;
  heroTitleEn: string;
  heroSubtitleBn: string;
  heroSubtitleEn: string;
  heroCtaBn: string;
  heroCtaEn: string;
  heroSecondaryCtaBn: string;
  heroSecondaryCtaEn: string;
  heroImageUrl: string;
  featuredCategoriesTitleBn: string;
  featuredCategoriesTitleEn: string;
  featuredCategoriesSubtitleBn: string;
  featuredCategoriesSubtitleEn: string;
  featuredProductsTitleBn: string;
  featuredProductsTitleEn: string;
  featuredProductsSubtitleBn: string;
  featuredProductsSubtitleEn: string;
  storyEyebrowBn: string;
  storyEyebrowEn: string;
  storyTitleBn: string;
  storyTitleEn: string;
  storyBodyBn: string;
  storyBodyEn: string;
  footerTaglineBn: string;
  footerTaglineEn: string;
  dhakaDeliveryFee: number;
  outsideDhakaDeliveryFee: number;
  freeShippingThreshold: number;
  socialLinks: {
    facebookUrl: string;
    instagramUrl: string;
    whatsappNumber: string;
    messengerUsername: string;
  };
  paymentConfig: PaymentConfig;
  pages: {
    aboutBn: string;
    aboutEn: string;
    shippingPolicyBn: string;
    shippingPolicyEn: string;
    returnsPolicyBn: string;
    returnsPolicyEn: string;
    contactEmail: string;
    contactPhone: string;
    contactAddressBn: string;
    contactAddressEn: string;
    privacyBn: string;
    privacyEn: string;
    termsBn: string;
    termsEn: string;
    faqItems: FAQItem[];
  };
}

export interface CmsVersionEntry {
  id: string;
  label: string;
  savedAt: string;
  savedBy: string;
  cms: SiteCMSConfig;
}

export interface OrderItem {
  productId: string;
  variantId: string;
  titleBn: string;
  titleEn: string;
  variantLabel: string;
  color?: string;
  colorBn?: string;
  colorHex?: string;
  size?: string;
  sku: string;
  unitPriceBDT: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId?: string;
  customerUid?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  shippingZone: ShippingZone;
  items: OrderItem[];
  subtotalBDT: number;
  discountBDT?: number;
  promoCode?: string;
  deliveryFeeBDT: number;
  totalBDT: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentVerificationStatus?: PaymentVerificationStatus;
  invoiceNumber?: string;
  paymentGateway?: string;
  paymentTxId?: string;
  paidAt?: string;
  stockRestoredAt?: string;
  status: OrderStatus;
  notes?: string;
  createdAt: string;
}

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['pending', 'confirmed', 'shipped', 'cancelled'],
  confirmed: ['confirmed', 'shipped', 'delivered', 'cancelled'],
  shipped: ['shipped', 'delivered', 'cancelled'],
  delivered: ['delivered'],
  cancelled: ['cancelled'],
};

export function isAllowedOrderStatusTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface EmailLogRecord {
  id: string;
  orderNumber?: string;
  template: string;
  recipient: string;
  provider: string;
  status: 'sent' | 'failed' | 'not_configured';
  providerMessageId?: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export interface SmsLogRecord {
  id: string;
  orderNumber?: string;
  template: string;
  recipientPhone: string;
  provider: string;
  status: 'sent' | 'failed' | 'not_configured';
  providerMessageId?: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  gateway: 'sslcommerz' | 'bkash' | 'nagad' | 'rocket' | string;
  tranId: string;
  valId?: string;
  bankTranId?: string;
  gatewayTxId?: string;
  amountBDT: number;
  currency: string;
  status:
    | 'initiated'
    | 'validated'
    | 'failed'
    | 'cancelled'
    | 'expired'
    | 'refund_pending'
    | 'refunded'
    | 'amount_mismatch'
    | 'currency_mismatch'
    | string;
  refundRefId?: string;
  refundAmountBDT?: number;
  refundStatus?: string;
  refundReason?: string;
  refundedAt?: string;
  expiresAt?: string;
  verifiedAt?: string;
  createdAt: string;
}

export interface GatewayHealthStatusMap {
  geminiModel?: string;
  sslcommerz?: { configured: boolean; sandbox: boolean; baseUrl: string };
  bkash?: { configured: boolean; sandbox: boolean; baseUrl: string };
  nagad?: { configured: boolean; sandbox: boolean; baseUrl: string };
  rocket?: { configured: boolean; integrationBlockedReason?: string };
  sms?: { configured: boolean; provider: string };
  emailConfigured?: boolean;
}

export interface MediaAssetRecord {
  id: string;
  folder: string;
  objectPath: string;
  publicUrl: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  altText: string;
  createdAt: string;
}

export interface OrderTrackingItemSummary {
  titleBn: string;
  titleEn: string;
  variantLabel: string;
  color?: string;
  colorHex?: string;
  size?: string;
  quantity: number;
}

export interface OrderTrackingSummary {
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentVerificationStatus: PaymentVerificationStatus;
  city: string;
  itemCount: number;
  items?: OrderTrackingItemSummary[];
  subtotalBDT: number;
  discountBDT?: number;
  promoCode?: string;
  deliveryFeeBDT: number;
  totalBDT: number;
  createdAt: string;
}

export interface CustomerPublic {
  id: string;
  uid?: string;
  name: string;
  email: string;
  phone: string;
  defaultAddress: string;
  defaultCity: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  source: 'agent_b' | 'contact_form';
  customerUid?: string | null;
  customerName: string;
  customerContact: string;
  orderNumber?: string;
  question: string;
  agentReplySummary?: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
}

export interface AnalyticsEventRecord {
  id: string;
  visitorId: string;
  sessionId: string;
  eventType: 'page_view' | 'session_start';
  path: string;
  createdAt: string;
}

export interface AnalyticsTrafficSummary {
  totalVisitors: number;
  totalSessions: number;
  totalPageViews: number;
  todayVisitors: number;
  todaySessions: number;
  todayPageViews: number;
}

export interface PagedResult<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminOrderAnalyticsReport {
  totalOrders: number;
  totalRevenue: number;
  todayOrders: number;
  todayPending: number;
  todayConfirmed: number;
  todayRevenue: number;
  monthlyOrders: number;
  monthlyPending: number;
  monthlyDelivered: number;
  monthlyRevenue: number;
  inTransitCount: number;
  totalCustomers: number;
  newCustomersInRange: number;
  rangeTotalOrders: number;
  rangeNonCancelledOrders: number;
  rangeRevenue: number;
  rangeDiscounts: number;
  statusBreakdown: Record<OrderStatus, number>;
  dailySeries: Array<{ day: string; orders: number; revenue: number }>;
  topProducts: Array<{
    productId: string;
    titleBn: string;
    titleEn: string;
    units: number;
    revenue: number;
  }>;
}

export type AdminRole = 'super_admin' | 'admin' | 'manager';

export interface AdminAccountRecord {
  uid: string;
  email: string;
  role: AdminRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface TrackingConfig {
  metaBusinessId: string;
  metaPixelId: string;
  metaCapiEnabled: boolean;
  gtmContainerId: string;
  stapeServerUrl: string;
  tiktokPixelId: string;
  tiktokAdsEnabled: boolean;
  ga4MeasurementId: string;
  googleSiteVerification?: string;
}

export type AgentPermissionKey =
  | 'read_only'
  | 'content_editing'
  | 'product_management'
  | 'product_image_management'
  | 'inventory_management'
  | 'order_management'
  | 'customer_support_tools'
  | 'cms_management'
  | 'full_approved_website_management';

export interface AgentPlatformConfig {
  tenantId: string;
  managementMode: 'manual_and_assisted' | 'manual_only';
  agentA: {
    enabled: boolean;
    agentName: string;
    orchestrationEndpointUrl: string;
    requireApprovalForHighRisk: boolean;
    permissions: Record<AgentPermissionKey, boolean>;
  };
  agentB: {
    enabled: boolean;
    agentName: string;
    allowProductCatalogLookup: boolean;
    allowOrderLookupWithVerification: boolean;
    allowPolicyFaqLookup: boolean;
  };
  subscription: {
    planStatus: 'manual_mode' | 'self_hosted_pending' | 'active_rental' | 'suspended';
    planLabel: string;
    monthlyRequestQuota: number;
    monthlyTokenQuota: number;
    entitledAgents: {
      websiteManager: boolean;
      customerService: boolean;
    };
    billingIntegrationStatus: 'not_integrated';
    notes: string;
  };
}

export function calculateShippingFee(
  zone: ShippingZone,
  subtotalBDT: number,
  freeShippingThresholdBDT: number,
  dhakaFee = 70,
  outsideDhakaFee = 130
): number {
  if (subtotalBDT <= 0) return 0;
  if (freeShippingThresholdBDT > 0 && subtotalBDT >= freeShippingThresholdBDT) {
    return 0;
  }
  return zone === 'dhaka' ? dhakaFee : outsideDhakaFee;
}

export function calculateCartTotals(
  items: Pick<CartItem, 'unitPriceBDT' | 'quantity'>[],
  zone: ShippingZone,
  freeShippingThresholdBDT: number,
  dhakaFee = 70,
  outsideDhakaFee = 130,
  discountBDT = 0
) {
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
  const subtotalBDT = items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPriceBDT) * Math.max(0, item.quantity),
    0
  );
  const clampedDiscountBDT = Math.min(subtotalBDT, Math.max(0, Math.round(discountBDT)));
  const discountedSubtotalBDT = Math.max(0, subtotalBDT - clampedDiscountBDT);
  const deliveryFeeBDT = calculateShippingFee(
    zone,
    discountedSubtotalBDT,
    freeShippingThresholdBDT,
    dhakaFee,
    outsideDhakaFee
  );
  const totalBDT = discountedSubtotalBDT + deliveryFeeBDT;
  return {
    itemCount,
    subtotalBDT,
    discountBDT: clampedDiscountBDT,
    deliveryFeeBDT,
    totalBDT,
  };
}

export function evaluatePromoCode(
  promo: PromoCode | undefined | null,
  subtotalBDT: number,
  nowIso = new Date().toISOString()
): PromoValidationResult {
  if (!promo) {
    return {
      valid: false,
      code: '',
      discountPercent: 0,
      discountBDT: 0,
      messageBn: 'প্রমো কোডটি সঠিক নয় বা খুঁজে পাওয়া যায়নি।',
      messageEn: 'Promo code is invalid or not found.',
    };
  }
  if (!promo.isActive) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: 'এই প্রমো কোডটি বর্তমানে নিষ্ক্রিয় রয়েছে।',
      messageEn: 'This promo code is currently inactive.',
    };
  }
  const nowMs = Date.parse(nowIso);
  const startMs = Date.parse(promo.startsAt);
  const expMs = Date.parse(promo.expiresAt);
  if (!Number.isNaN(startMs) && nowMs < startMs) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: 'এই প্রমো কোডটির অফার এখনো শুরু হয়নি।',
      messageEn: 'This promo code is not active yet.',
    };
  }
  if (!Number.isNaN(expMs) && nowMs > expMs) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: 'এই প্রমো কোডটির মেয়াদ শেষ হয়ে গেছে।',
      messageEn: 'This promo code has expired.',
    };
  }
  if (typeof promo.usageLimit === 'number' && promo.usageLimit > 0 && promo.usedCount >= promo.usageLimit) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: 'প্রমো কোডটির ব্যবহারের সীমা পূর্ণ হয়ে গেছে।',
      messageEn: 'This promo code has reached its redemption limit.',
    };
  }
  if (subtotalBDT < (promo.minOrderBDT || 0)) {
    return {
      valid: false,
      code: promo.code,
      discountPercent: promo.discountPercent,
      discountBDT: 0,
      messageBn: `কোডটি ব্যবহার করতে ন্যূনতম ৳ ${promo.minOrderBDT.toLocaleString()} অর্ডার প্রয়োজন।`,
      messageEn: `Minimum order of BDT ${promo.minOrderBDT.toLocaleString()} is required.`,
    };
  }

  let discountBDT = Math.round((subtotalBDT * Math.max(1, Math.min(90, promo.discountPercent))) / 100);
  if (typeof promo.maxDiscountBDT === 'number' && promo.maxDiscountBDT > 0) {
    discountBDT = Math.min(discountBDT, promo.maxDiscountBDT);
  }
  discountBDT = Math.min(subtotalBDT, Math.max(0, discountBDT));

  return {
    valid: true,
    code: promo.code,
    discountPercent: promo.discountPercent,
    discountBDT,
    messageBn: `${promo.code} প্রয়োগ হয়েছে — ${promo.discountPercent}% ছাড় (৳ ${discountBDT.toLocaleString()})`,
    messageEn: `${promo.code} applied — ${promo.discountPercent}% off (BDT ${discountBDT.toLocaleString()})`,
  };
}

export function getDescendantCategoryIds(categories: Category[], rootCategoryId: string): string[] {
  const result = new Set<string>([rootCategoryId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of categories) {
      if (c.parentId && result.has(c.parentId) && !result.has(c.id)) {
        result.add(c.id);
        added = true;
      }
    }
  }
  return Array.from(result);
}

export function getTotalProductStock(product: Pick<Product, 'variants'>): number {
  return product.variants.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
}

export function formatBDT(amount: number, lang: Language = 'bn'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return lang === 'bn' ? `৳ ${formatted}` : `BDT ${formatted}`;
}

export function maskSecretValue(secret: string | undefined): string {
  if (!secret || secret.length === 0) return '';
  if (secret.length <= 6) return '••••••';
  return `${secret.slice(0, 4)}••••${secret.slice(-2)}`;
}

export function isValidPublicHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host)) return false;
    const match172 = /^172\.(\d+)\./.exec(host);
    if (match172) {
      const second = Number(match172[1]);
      if (second >= 16 && second <= 31) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeMediaUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('/uploads/') || url.startsWith('/assets/')) return true;
  if (url.startsWith('data:image/') || url.startsWith('data:video/')) return true;
  return isValidPublicHttpUrl(url);
}

export const HIGH_RISK_AGENT_TOOLS = new Set([
  'delete_product',
  'update_payment_config',
  'update_order_status',
  'publish_major_cms',
  'modify_customer_data',
  'refund_order',
]);

export function isAgentToolAuthorized(
  permissions: Record<AgentPermissionKey, boolean>,
  requiredPermission: AgentPermissionKey
): boolean {
  if (permissions.full_approved_website_management) {
    return true;
  }
  if (requiredPermission === 'read_only') {
    return Boolean(
      permissions.read_only ||
        permissions.content_editing ||
        permissions.product_management ||
        permissions.inventory_management ||
        permissions.order_management ||
        permissions.cms_management
    );
  }
  return Boolean(permissions[requiredPermission]);
}

export const COLOR_SWATCH_MAP: Record<string, string> = {
  emerald: '#1F5C48',
  'cypress emerald': '#1F5C48',
  ivory: '#EDE6D6',
  'silk ivory': '#EDE6D6',
  champagne: '#D5B87B',
  'midnight navy': '#1B2A4A',
  navy: '#1B2A4A',
  'obsidian black': '#171715',
  obsidian: '#171715',
  black: '#171715',
  white: '#FAF9F6',
  cream: '#F5EFE2',
  beige: '#D9CEBC',
  burgundy: '#6E2231',
  maroon: '#6E2231',
  rose: '#C48B8E',
  'dusty rose': '#C48B8E',
  blush: '#DFA8AC',
  sage: '#7F9684',
  olive: '#5D6846',
  gold: '#C8A45D',
  teal: '#1E5F63',
  plum: '#4F2B49',
  lavender: '#9C8EB4',
  taupe: '#8D8175',
  brown: '#6A4732',
  silver: '#B8BDC4',
  red: '#A62B2B',
  blue: '#294C7A',
  green: '#2B5B41',
  pink: '#D88D9A',
  peach: '#E5B299',
};

export function resolveColorHex(colorName: string, customHex?: string): string {
  if (customHex && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(customHex.trim())) {
    return customHex.trim();
  }
  const normalized = (colorName || '').trim().toLowerCase();
  if (!normalized) return '#8F6E2C';
  if (COLOR_SWATCH_MAP[normalized]) return COLOR_SWATCH_MAP[normalized];
  for (const [key, hex] of Object.entries(COLOR_SWATCH_MAP)) {
    if (normalized.includes(key)) return hex;
  }
  return '#8F6E2C';
}

export function isCosmeticsCategory(categoryId?: string, categories?: Category[]): boolean {
  if (!categoryId) return false;
  if (categoryId === 'cat-cosmetics' || categoryId.startsWith('cat-cos')) return true;
  if (categories && categories.length > 0) {
    const cosmeticsIds = new Set(getDescendantCategoryIds(categories, 'cat-cosmetics'));
    return cosmeticsIds.has(categoryId);
  }
  return false;
}

export function getProductColorOptions(
  product: Pick<Product, 'categoryId' | 'colors' | 'colorOptions' | 'variants' | 'images'>,
  categories?: Category[]
): ProductColorOption[] {
  if (isCosmeticsCategory(product.categoryId, categories)) {
    return [];
  }

  const byKey = new Map<string, ProductColorOption>();

  const mergeOption = (rawName: string, patch: Partial<ProductColorOption>) => {
    const name = (rawName || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        name,
        nameBn: patch.nameBn?.trim() || undefined,
        hex: resolveColorHex(name, patch.hex),
        images: Array.isArray(patch.images) ? patch.images.filter(Boolean) : [],
      });
    } else {
      const mergedImages =
        existing.images.length > 0
          ? existing.images
          : Array.isArray(patch.images)
            ? patch.images.filter(Boolean)
            : [];
      byKey.set(key, {
        name: existing.name,
        nameBn: existing.nameBn || patch.nameBn?.trim() || undefined,
        hex: patch.hex ? resolveColorHex(name, patch.hex) : existing.hex,
        images: mergedImages,
      });
    }
  };

  for (const opt of product.colorOptions || []) {
    mergeOption(opt.name, opt);
  }
  for (const c of product.colors || []) {
    mergeOption(c, {});
  }
  for (const v of product.variants || []) {
    if (v.color) {
      mergeOption(v.color, { nameBn: v.colorBn, hex: v.colorHex });
    }
  }

  return Array.from(byKey.values());
}

export function getImagesForProductColor(
  product: Pick<Product, 'categoryId' | 'images' | 'colorOptions' | 'colors' | 'variants'>,
  colorName?: string,
  categories?: Category[]
): string[] {
  const baseImages =
    Array.isArray(product.images) && product.images.length > 0 ? product.images : [];
  if (!colorName || isCosmeticsCategory(product.categoryId, categories)) {
    return baseImages;
  }
  const opts = getProductColorOptions(product, categories);
  const target = colorName.trim().toLowerCase();
  const matched = opts.find((o) => o.name.toLowerCase() === target);
  if (matched && matched.images.length > 0) {
    return matched.images;
  }
  return baseImages;
}

export function getVariantsForColor(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName?: string,
  categories?: Category[]
): ProductVariant[] {
  if (!colorName || isCosmeticsCategory(product.categoryId, categories)) {
    return product.variants;
  }
  const hasAnyVariantColor = product.variants.some((v) => Boolean(v.color?.trim()));
  if (!hasAnyVariantColor) {
    return product.variants;
  }
  const target = colorName.trim().toLowerCase();
  const colorMatches = product.variants.filter(
    (v) => v.color?.trim().toLowerCase() === target
  );
  if (colorMatches.length > 0) {
    return colorMatches;
  }
  const uncoloredFallback = product.variants.filter((v) => !v.color?.trim());
  return uncoloredFallback.length > 0 ? uncoloredFallback : [];
}

export function isColorInStock(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName: string,
  categories?: Category[]
): boolean {
  const variants = getVariantsForColor(product, colorName, categories);
  return variants.some((v) => v.stock > 0);
}

export function findBestVariantForColor(
  product: Pick<Product, 'categoryId' | 'variants'>,
  colorName?: string,
  preferredVariant?: ProductVariant,
  categories?: Category[]
): ProductVariant | undefined {
  const candidates = getVariantsForColor(product, colorName, categories);
  if (candidates.length === 0) return undefined;

  if (preferredVariant?.size) {
    const sameSizeInStock = candidates.find(
      (v) => v.size === preferredVariant.size && v.stock > 0
    );
    if (sameSizeInStock) return sameSizeInStock;
    const sameSizeAny = candidates.find((v) => v.size === preferredVariant.size);
    if (sameSizeAny) return sameSizeAny;
  }

  return candidates.find((v) => v.stock > 0) || candidates[0];
}

export function formatCartItemKey(productId: string, variantId: string, color?: string): string {
  return `${productId}__${variantId}__${(color || '').trim().toLowerCase()}`;
}

export function isValidBangladeshPhoneInput(rawPhone: string): boolean {
  const digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits) return false;
  if (/^8801[3-9][0-9]{8}$/.test(digits)) return true;
  if (/^01[3-9][0-9]{8}$/.test(digits)) return true;
  if (/^1[3-9][0-9]{8}$/.test(digits)) return true;
  return false;
}

export function buildWhatsAppUrl(rawPhone: string, prefillMessage?: string): string | null {
  let digits = (rawPhone || '').replace(/\D+/g, '');
  if (!digits || digits.length < 10) return null;
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `88${digits}`;
  } else if (digits.startsWith('1') && digits.length === 10) {
    digits = `880${digits}`;
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (!/^[1-9][0-9]{9,14}$/.test(digits)) return null;
  const msg = (prefillMessage || '').trim().slice(0, 500);
  return msg
    ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/${digits}`;
}

export function buildMessengerUrl(rawHandleOrUrl: string): string | null {
  const trimmed = (rawHandleOrUrl || '').trim();
  if (!trimmed) return null;

  let handle = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (host === 'm.me' || host === 'www.m.me' || host.endsWith('facebook.com')) {
        handle = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  handle = handle.replace(/^@+/, '').trim();
  if (!/^[a-zA-Z0-9._-]{2,80}$/.test(handle)) return null;
  return `https://m.me/${encodeURIComponent(handle)}`;
}
