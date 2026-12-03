export type Language = 'bn' | 'en';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'card';
export type ShippingZone = 'dhaka' | 'outside_dhaka';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentVerificationStatus =
  | 'pending_cod'
  | 'manual_unverified'
  | 'gateway_not_integrated'
  | 'verified';

export interface ProductVariant {
  id: string;
  labelBn: string;
  labelEn: string;
  sku: string;
  stock: number;
  priceDeltaBDT?: number;
}

export interface Category {
  id: string;
  slug: string;
  nameBn: string;
  nameEn: string;
  descriptionBn: string;
  descriptionEn: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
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
  featured: boolean;
  isActive: boolean;
  seoTitle?: string;
  seoDescription?: string;
}

export interface CartItem {
  productId: string;
  variantId: string;
  titleBn: string;
  titleEn: string;
  variantLabelBn: string;
  variantLabelEn: string;
  imageUrl: string;
  unitPriceBDT: number;
  quantity: number;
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
  announcementBn: string;
  announcementEn: string;
  heroTitleBn: string;
  heroTitleEn: string;
  heroSubtitleBn: string;
  heroSubtitleEn: string;
  heroCtaBn: string;
  heroCtaEn: string;
  heroImageUrl: string;
  storyTitleBn: string;
  storyTitleEn: string;
  storyBodyBn: string;
  storyBodyEn: string;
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

export interface OrderItem {
  productId: string;
  variantId: string;
  titleBn: string;
  titleEn: string;
  variantLabel: string;
  sku: string;
  unitPriceBDT: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  shippingZone: ShippingZone;
  items: OrderItem[];
  subtotalBDT: number;
  deliveryFeeBDT: number;
  totalBDT: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentVerificationStatus?: PaymentVerificationStatus;
  status: OrderStatus;
  notes?: string;
  createdAt: string;
}

export interface CustomerPublic {
  id: string;
  name: string;
  email: string;
  phone: string;
  defaultAddress: string;
  defaultCity: string;
  createdAt: string;
}

export interface ContactInquiry {
  id: string;
  name: string;
  contact: string;
  message: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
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
}

export interface TrackingEvent {
  id: string;
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'Lead';
  platform: 'Meta Pixel + CAPI' | 'GTM / Stape SS' | 'TikTok Events';
  valueBDT?: number;
  orderNumber?: string;
  metadata?: string;
  timestamp: string;
}

export type AIProviderType =
  | 'gemini'
  | 'openai-compatible'
  | 'self-hosted-llm'
  | 'anthropic-compatible'
  | 'custom-webhook';

export interface AIProviderConfig {
  tenantId: string;
  activeProvider: AIProviderType;
  providerDisplayName: string;
  modelName: string;
  baseUrl: string;
  mcpServerUrl?: string;
  envSecretVarName: string;
  timeoutMs: number;
  maxRetries: number;
  dailyRequestLimit: number;
  requestsToday: number;
  tokensUsedToday: number;
  lastUsageDate: string;
  connectionStatus: 'untested' | 'connected' | 'error';
  lastTestedAt?: string;
  lastTestError?: string;
  systemInstructionBn: string;
  systemInstructionEn: string;
  features: {
    autoReply: boolean;
    stockAssistant: boolean;
    imageStudio: boolean;
    promoVideoStudio: boolean;
  };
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

export interface AgentAuditLogEntry {
  id: string;
  tenantId: string;
  agentIdentity: 'agent_a_website_manager' | 'agent_b_customer_service' | 'admin_manual';
  action: string;
  targetResource: string;
  timestamp: string;
  result: 'success' | 'denied' | 'pending_approval' | 'error';
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  details?: string;
}

export interface AgentPendingApproval {
  id: string;
  tenantId: string;
  toolName: string;
  summary: string;
  args: Record<string, unknown>;
  requestedBy: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedAt?: string;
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
  outsideDhakaFee = 130
) {
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
  const subtotalBDT = items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPriceBDT) * Math.max(0, item.quantity),
    0
  );
  const deliveryFeeBDT = calculateShippingFee(
    zone,
    subtotalBDT,
    freeShippingThresholdBDT,
    dhakaFee,
    outsideDhakaFee
  );
  const totalBDT = subtotalBDT + deliveryFeeBDT;
  return { itemCount, subtotalBDT, deliveryFeeBDT, totalBDT };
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
    // Block private IPv4 ranges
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
  if (url.startsWith('/src/assets/') || url.startsWith('/uploads/')) return true;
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
