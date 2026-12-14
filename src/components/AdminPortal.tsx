import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  FolderPlus,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Save,
  SearchCheck,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  formatBDT,
  getDescendantCategoryIds,
  getTotalProductStock,
  isAllowedOrderStatusTransition,
  isSafeMediaUrl,
  type AdminAccountRecord,
  type AdminOrderAnalyticsReport,
  type AdminRole,
  type AgentPlatformConfig,
  type AnalyticsTrafficSummary,
  type Category,
  type CmsVersionEntry,
  type CustomerPublic,
  type EmailLogRecord,
  type FAQItem,
  type Language,
  type Order,
  type OrderStatus,
  type PaymentVerificationStatus,
  type Product,
  type ProductVariant,
  type PromoCode,
  type PromoPage,
  type SiteCMSConfig,
  type SmsLogRecord,
  type SupportTicket,
  type TrackingConfig,
} from '../lib/commerce';
import {
  signInWithSupabaseEmailPassword,
  signInWithSupabaseGoogle,
  type AppAuthUser,
} from '../lib/supabaseClient';
import {
  deleteCategoryInSupabase,
  deleteProductInSupabase,
  deletePromoCodeInSupabase,
  deletePromoPageInSupabase,
  downloadOrderInvoicePdf,
  fetchAdminAccounts,
  fetchAdminAnalyticsReport,
  fetchAdminBootstrapData,
  fetchAdminCustomerOrders,
  fetchAdminCustomersPage,
  fetchAdminEmailLogs,
  fetchAdminOrdersPage,
  fetchAdminSmsLogs,
  fetchAdminTicketsPage,
  fetchAllAdminCustomersForExport,
  fetchAllAdminOrdersForExport,
  fetchCurrentAdminRole,
  isLocalMockModeEnabled,
  manageAdminAccount,
  saveAdminCms,
  saveAdminIntegrations,
  saveCategoryInSupabase,
  saveProductInSupabase,
  savePromoCodeInSupabase,
  savePromoPageInSupabase,
  updateAdminCustomerProfile,
  updateOrderStatusInSupabase,
  updateSupportTicketStatusInSupabase,
} from '../lib/supabaseService';
// TODO: REMOVE BEFORE PRODUCTION
import {
  isMockUserObject,
  mockApplyAgentACommand,
  resetMockStore,
  setMockSessionRole,
  type AgentACommandPlan,
} from '../lib/mockStore';
import { uploadMediaToStorage, uploadVideoToStorage } from '../lib/supabaseStorage';
import { trackStoreEvent } from '../lib/metaTracking';
import {
  buildCustomersCsv,
  buildOrdersCsv,
  triggerCsvDownload,
} from '../lib/csvExport';
import { BrandLogoMark, SectionReveal } from './MotionPrimitives';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import {
  AdminAgentSection,
  type AnalyzedProductDraft,
  type GeneratedSeoPack,
} from './admin/AdminAgentSection';
import { AdminAnalyticsSection } from './admin/AdminAnalyticsSection';
import { AdminPaymentsSection } from './admin/AdminPaymentsSection';
import { AdminRolesSection } from './admin/AdminRolesSection';
import { AdminSeoSection } from './admin/AdminSeoSection';

interface AdminPortalProps {
  lang: Language;
  authUser: AppAuthUser | null;
  isAdmin: boolean;
  adminName: string | null;
  onAdminLogout: () => Promise<void> | void;
  onStorefrontDataChanged: () => void;
  onPreviewCmsDraft?: (draft: SiteCMSConfig) => void;
}

type AdminTab =
  | 'orders'
  | 'analytics'
  | 'cms'
  | 'catalog'
  | 'promo'
  | 'payments'
  | 'tracking'
  | 'seo'
  | 'admins'
  | 'ai';

const EMPTY_VARIANT = (): ProductVariant => ({
  id: `v-${Math.random().toString(36).slice(2, 7)}`,
  labelBn: 'স্ট্যান্ডার্ড',
  labelEn: 'Standard',
  sku: `FC-${Math.floor(100 + Math.random() * 900)}`,
  stock: 10,
  priceDeltaBDT: 0,
});

const COSMETICS_SHADE_PRESET = (skuBase: string): ProductVariant[] => [
  {
    id: `v-${Math.random().toString(36).slice(2, 6)}-s1`,
    labelBn: 'শেড ১',
    labelEn: 'Shade 1',
    sku: `${skuBase || 'FC-CM'}-S1`,
    stock: 20,
    priceDeltaBDT: 0,
  },
  {
    id: `v-${Math.random().toString(36).slice(2, 6)}-s2`,
    labelBn: 'শেড ২',
    labelEn: 'Shade 2',
    sku: `${skuBase || 'FC-CM'}-S2`,
    stock: 15,
    priceDeltaBDT: 0,
  },
];

const EMPTY_TRAFFIC: AnalyticsTrafficSummary = {
  totalVisitors: 0,
  totalSessions: 0,
  totalPageViews: 0,
  todayVisitors: 0,
  todaySessions: 0,
  todayPageViews: 0,
};

function parseError(err: unknown): string {
  if (!(err instanceof Error)) return 'Operation failed.';
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // plain text
  }
  return err.message;
}

export function AdminPortal({
  lang,
  authUser,
  isAdmin,
  adminName,
  onAdminLogout,
  onStorefrontDataChanged,
  onPreviewCmsDraft,
}: AdminPortalProps) {
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [loadingDash, setLoadingDash] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [cms, setCms] = useState<SiteCMSConfig | null>(null);
  const [cmsVersions, setCmsVersions] = useState<CmsVersionEntry[]>([]);
  const [cmsSnapshotLabel, setCmsSnapshotLabel] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promoPages, setPromoPages] = useState<PromoPage[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [ordersStatusFilter, setOrdersStatusFilter] = useState('all');
  const [ordersPaymentFilter, setOrdersPaymentFilter] = useState('all');
  const [ordersSearch, setOrdersSearch] = useState('');
  const [customers, setCustomers] = useState<CustomerPublic[]>([]);
  const [customersPage, setCustomersPage] = useState(1);
  const [customersTotal, setCustomersTotal] = useState(0);
  const [customersSearch, setCustomersSearch] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<CustomerPublic | null>(null);
  const [customerEditForm, setCustomerEditForm] = useState({
    name: '',
    phone: '',
    email: '',
    defaultCity: 'Dhaka',
    defaultAddress: '',
  });
  const [customerOrdersInspect, setCustomerOrdersInspect] = useState<Order[] | null>(null);
  const [customerOpsBusy, setCustomerOpsBusy] = useState(false);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [ticketsPage, setTicketsPage] = useState(1);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [ticketsSearch, setTicketsSearch] = useState('');
  const [ticketStatusFilter, setTicketStatusFilter] = useState('all');
  const [ticketReplyDrafts, setTicketReplyDrafts] = useState<Record<string, string>>({});
  const [tracking, setTracking] = useState<TrackingConfig | null>(null);
  const [agentConfig, setAgentConfig] = useState<AgentPlatformConfig | null>(null);
  const [trafficSummary, setTrafficSummary] = useState<AnalyticsTrafficSummary>(EMPTY_TRAFFIC);
  const [orderAnalytics, setOrderAnalytics] = useState<AdminOrderAnalyticsReport | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [adminAccounts, setAdminAccounts] = useState<AdminAccountRecord[]>([]);
  const [currentAdminRole, setCurrentAdminRole] = useState<AdminRole | null>(null);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminsBusy, setAdminsBusy] = useState(false);
  const [exportingAllOrders, setExportingAllOrders] = useState(false);
  const [exportingCustomers, setExportingCustomers] = useState(false);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [loadingEmailLogs, setLoadingEmailLogs] = useState(false);
  const [smsLogs, setSmsLogs] = useState<SmsLogRecord[]>([]);
  const [loadingSmsLogs, setLoadingSmsLogs] = useState(false);

  // Category create & inline edit
  const [newCatBn, setNewCatBn] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatDescBn, setNewCatDescBn] = useState('');
  const [newCatDescEn, setNewCatDescEn] = useState('');
  const [newCatParentId, setNewCatParentId] = useState<string>('');
  const [newCatSortOrder, setNewCatSortOrder] = useState<number>(20);
  const [newCatIsActive, setNewCatIsActive] = useState<boolean>(true);
  const [newCatImage, setNewCatImage] = useState(
    '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg'
  );
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  // Multi-variant, multi-image & SEO Product editor
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodSlug, setProdSlug] = useState('');
  const [prodTitleBn, setProdTitleBn] = useState('');
  const [prodTitleEn, setProdTitleEn] = useState('');
  const [prodSubBn, setProdSubBn] = useState('');
  const [prodSubEn, setProdSubEn] = useState('');
  const [prodDescBn, setProdDescBn] = useState('');
  const [prodDescEn, setProdDescEn] = useState('');
  const [prodSeoTitle, setProdSeoTitle] = useState('');
  const [prodSeoDesc, setProdSeoDesc] = useState('');
  const [prodTagsText, setProdTagsText] = useState('');
  const [prodSizesText, setProdSizesText] = useState('');
  const [prodColorsText, setProdColorsText] = useState('');
  const [prodCatId, setProdCatId] = useState('cat-unstitched');
  const [prodSubcategoryId, setProdSubcategoryId] = useState('');
  const [prodPrice, setProdPrice] = useState(2500);
  const [prodComparePrice, setProdComparePrice] = useState<string>('');
  const [prodSku, setProdSku] = useState('FC-NEW-01');
  const [prodImages, setProdImages] = useState<string[]>([
    '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
  ]);
  const [prodPromoVideoUrl, setProdPromoVideoUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [prodVariants, setProdVariants] = useState<ProductVariant[]>([EMPTY_VARIANT()]);
  const [prodFeatured, setProdFeatured] = useState(true);
  const [prodIsActive, setProdIsActive] = useState(true);

  // Promo Funnel create form
  const [newPromoTitleBn, setNewPromoTitleBn] = useState('');
  const [newPromoTitleEn, setNewPromoTitleEn] = useState('');
  const [newPromoSlug, setNewPromoSlug] = useState('');
  const [newPromoProductId, setNewPromoProductId] = useState('');
  const [newPromoPrice, setNewPromoPrice] = useState(3900);

  // Promo Code CRUD form
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [codeValue, setCodeValue] = useState('');
  const [codeDescBn, setCodeDescBn] = useState('');
  const [codeDescEn, setCodeDescEn] = useState('');
  const [codePercent, setCodePercent] = useState(10);
  const [codeMinOrder, setCodeMinOrder] = useState(2000);
  const [codeMaxDiscount, setCodeMaxDiscount] = useState('1500');
  const [codeUsageLimit, setCodeUsageLimit] = useState('250');
  const [codeExpiresAt, setCodeExpiresAt] = useState('2027-12-31');
  const [codeIsActive, setCodeIsActive] = useState(true);

  // AI Worker Studio & Reel
  const [seoTopic, setSeoTopic] = useState('');
  const [seoCategoryName, setSeoCategoryName] = useState('Three Piece Collection');
  const [generatedSeoPack, setGeneratedSeoPack] = useState<GeneratedSeoPack | null>(null);
  const [workerStatusText, setWorkerStatusText] = useState('');
  const [agentCommandOutput, setAgentCommandOutput] = useState('');
  const [pendingAgentApproval, setPendingAgentApproval] = useState<{
    instruction: string;
    commandType: string;
    message: string;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [capiTestOutput, setCapiTestOutput] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [renderingReel, setRenderingReel] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Order Invoice preview
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);

  async function loadDashboard() {
    if (!authUser || !isAdmin) return;
    setLoadingDash(true);
    try {
      const token = await authUser.getIdToken();
      const now = new Date();
      const monthStartIso = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
      const todayEndIso = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();

      const [
        bootstrap,
        ordersRes,
        customersRes,
        ticketsRes,
        analyticsRes,
        roleRes,
        adminsRes,
        emailLogsRes,
        smsLogsRes,
      ] = await Promise.all([
        fetchAdminBootstrapData(),
        fetchAdminOrdersPage({
          page: 1,
          limit: 20,
          status: ordersStatusFilter,
          paymentVerification: ordersPaymentFilter,
          search: ordersSearch,
          authToken: token,
        }),
        fetchAdminCustomersPage({ page: 1, limit: 20, search: customersSearch, authToken: token }),
        fetchAdminTicketsPage({
          page: 1,
          limit: 20,
          status: ticketStatusFilter,
          search: ticketsSearch,
          authToken: token,
        }),
        fetchAdminAnalyticsReport({ fromIso: monthStartIso, toIso: todayEndIso, authToken: token }),
        fetchCurrentAdminRole(authUser.uid).catch(() => null),
        fetchAdminAccounts().catch(() => [] as AdminAccountRecord[]),
        fetchAdminEmailLogs(25).catch(() => [] as EmailLogRecord[]),
        fetchAdminSmsLogs(25).catch(() => [] as SmsLogRecord[]),
      ]);
      setCurrentAdminRole(roleRes);
      setAdminAccounts(adminsRes);
      setEmailLogs(emailLogsRes);
      setSmsLogs(smsLogsRes);
      setCms(bootstrap.cms);
      setCmsVersions(bootstrap.cmsVersions || []);
      setCategories(bootstrap.categories);
      setProducts(bootstrap.products);
      setPromoPages(bootstrap.promoPages);
      setPromoCodes(bootstrap.promoCodes || []);
      setTracking(bootstrap.tracking);
      setAgentConfig(bootstrap.agentConfig);

      setOrders(ordersRes.rows);
      setOrdersPage(ordersRes.page);
      setOrdersTotal(ordersRes.total);

      setCustomers(customersRes.rows);
      setCustomersPage(customersRes.page);
      setCustomersTotal(customersRes.total);

      setSupportTickets(ticketsRes.rows);
      setTicketsPage(ticketsRes.page);
      setTicketsTotal(ticketsRes.total);

      setOrderAnalytics(analyticsRes.orderAnalytics);
      setTrafficSummary(analyticsRes.trafficSummary);

      if (bootstrap.categories[0]) {
        setProdCatId((prev) => prev || bootstrap.categories[0].id);
        setSeoCategoryName((prev) => prev || bootstrap.categories[0].nameEn);
      }
      if (bootstrap.products[0]) {
        setNewPromoProductId((prev) => prev || bootstrap.products[0].id);
      }
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setLoadingDash(false);
    }
  }

  async function loadOrdersPage(
    nextPage: number,
    status = ordersStatusFilter,
    search = ordersSearch,
    paymentVerification = ordersPaymentFilter
  ) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminOrdersPage({
        page: nextPage,
        limit: 20,
        status,
        paymentVerification,
        search,
        authToken: token,
      });
      setOrders(res.rows);
      setOrdersPage(res.page);
      setOrdersTotal(res.total);
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function loadCustomersPage(nextPage: number, search = customersSearch) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminCustomersPage({
        page: nextPage,
        limit: 20,
        search,
        authToken: token,
      });
      setCustomers(res.rows);
      setCustomersPage(res.page);
      setCustomersTotal(res.total);
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function loadTicketsPage(
    nextPage: number,
    status = ticketStatusFilter,
    search = ticketsSearch
  ) {
    if (!authUser || !isAdmin) return;
    try {
      const token = await authUser.getIdToken();
      const res = await fetchAdminTicketsPage({
        page: nextPage,
        limit: 20,
        status,
        search,
        authToken: token,
      });
      setSupportTickets(res.rows);
      setTicketsPage(res.page);
      setTicketsTotal(res.total);
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleAnalyticsDateRangeChange(fromIso: string, toIso: string) {
    if (!authUser || !isAdmin) return;
    setLoadingAnalytics(true);
    try {
      const token = await authUser.getIdToken();
      const analyticsRes = await fetchAdminAnalyticsReport({ fromIso, toIso, authToken: token });
      setOrderAnalytics(analyticsRes.orderAnalytics);
      setTrafficSummary(analyticsRes.trafficSummary);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setLoadingAnalytics(false);
    }
  }

  useEffect(() => {
    if (authUser && isAdmin) {
      void loadDashboard();
    }
  }, [authUser?.uid, isAdmin]);

  function showNotice(msg: string) {
    setNotice(msg);
    setErrorMsg('');
    setTimeout(() => setNotice(''), 4500);
  }

  async function handleGoogleAdminSignIn() {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithSupabaseGoogle('/admin');
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleEmailAdminSignIn(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithSupabaseEmailPassword(adminEmailInput, adminPasswordInput);
    } catch (err: unknown) {
      setAuthError(parseError(err));
    } finally {
      setAuthLoading(false);
    }
  }

  async function uploadImageFile(
    file: File,
    folder: 'products' | 'categories' | 'site' | 'promos',
    onUploaded: (url: string) => void
  ) {
    try {
      const url = await uploadMediaToStorage(file, folder);
      onUploaded(url);
      showNotice(
        lang === 'bn'
          ? 'ছবি Supabase Storage-এ আপলোড হয়েছে।'
          : 'Uploaded to Supabase Storage.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function uploadVideoFile(
    file: File,
    onUploaded: (url: string) => void
  ) {
    setUploadingVideo(true);
    try {
      const url = await uploadVideoToStorage(file, 'products');
      onUploaded(url);
      showNotice(
        lang === 'bn'
          ? 'ভিডিও Supabase Storage-এ আপলোড হয়েছে।'
          : 'Showcase video uploaded to Supabase Storage.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setUploadingVideo(false);
    }
  }

  async function handleSaveCms(e: FormEvent) {
    e.preventDefault();
    if (!cms) return;
    try {
      const nextVersions = await saveAdminCms(
        cms,
        tracking
          ? {
              metaPixelId: tracking.metaPixelId,
              gtmContainerId: tracking.gtmContainerId,
              tiktokPixelId: tracking.tiktokPixelId,
              ga4MeasurementId: tracking.ga4MeasurementId,
            }
          : undefined,
        {
          label: cmsSnapshotLabel.trim() || undefined,
          savedBy: adminName || authUser?.email || 'Admin Studio',
        }
      );
      setCmsVersions(nextVersions);
      setCmsSnapshotLabel('');
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? 'ওয়েবসাইট CMS ও স্ন্যাপশট সংরক্ষিত হয়েছে।'
          : 'Website CMS & revision snapshot saved.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleRestoreCmsVersion(ver: CmsVersionEntry) {
    try {
      const restoredCms: SiteCMSConfig = { ...ver.cms };
      setCms(restoredCms);
      const nextVersions = await saveAdminCms(
        restoredCms,
        tracking
          ? {
              metaPixelId: tracking.metaPixelId,
              gtmContainerId: tracking.gtmContainerId,
              tiktokPixelId: tracking.tiktokPixelId,
              ga4MeasurementId: tracking.ga4MeasurementId,
            }
          : undefined,
        {
          label: `Restored from: ${ver.label}`,
          savedBy: adminName || authUser?.email || 'Admin Studio',
        }
      );
      setCmsVersions(nextVersions);
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? `পূর্ববর্তী সংস্করণ "${ver.label}" রিস্টোর করা হয়েছে।`
          : `Restored CMS revision "${ver.label}".`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- CATEGORIES ----------
  function computeCategoryLevel(parentId?: string | null): number {
    if (!parentId) return 0;
    const parent = categories.find((c) => c.id === parentId);
    return parent ? (parent.level ?? 0) + 1 : 1;
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    if (!newCatBn.trim() || !newCatEn.trim()) return;
    try {
      const parentId = newCatParentId || null;
      const resolvedSlug = (newCatSlug.trim() || newCatEn)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const created = await saveCategoryInSupabase({
        slug: resolvedSlug || `category-${Date.now().toString().slice(-4)}`,
        parentId,
        level: computeCategoryLevel(parentId),
        nameBn: newCatBn,
        nameEn: newCatEn,
        descriptionBn: newCatDescBn,
        descriptionEn: newCatDescEn || newCatDescBn,
        imageUrl: newCatImage,
        sortOrder: Number(newCatSortOrder) || categories.length + 1,
        isActive: newCatIsActive,
        isCore: false,
      });
      setCategories((prev) => [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder));
      setNewCatBn('');
      setNewCatEn('');
      setNewCatSlug('');
      setNewCatDescBn('');
      setNewCatDescEn('');
      setNewCatParentId('');
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'নতুন ক্যাটাগরি যোগ হয়েছে।' : 'Category added.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleSaveEditedCategory(e: FormEvent) {
    e.preventDefault();
    if (!editingCat) return;
    try {
      const normalized: Category = {
        ...editingCat,
        level: computeCategoryLevel(editingCat.parentId),
      };
      const updated = await saveCategoryInSupabase(normalized);
      setCategories((prev) =>
        prev.map((c) => (c.id === editingCat.id ? updated : c)).sort((a, b) => a.sortOrder - b.sortOrder)
      );
      setEditingCat(null);
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'ক্যাটাগরি আপডেট হয়েছে।' : 'Category updated.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeleteCategory(cat: Category) {
    if (cat.isCore) {
      setErrorMsg(
        lang === 'bn'
          ? 'মূল ৩টি ক্যাটাগরি মুছে ফেলা যাবে না (নাম বা বিবরণ এডিট করা যাবে)।'
          : 'Core signature categories are protected by database rules and cannot be deleted.'
      );
      return;
    }
    try {
      await deleteCategoryInSupabase(cat.id);
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      onStorefrontDataChanged();
      showNotice('Category removed.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- PRODUCTS ----------
  const topLevelCategories = useMemo(
    () => categories.filter((c) => !c.parentId || c.level === 0),
    [categories]
  );

  const availableSubcategoriesForProd = useMemo(() => {
    const descIds = new Set(getDescendantCategoryIds(categories, prodCatId));
    return categories.filter((c) => c.id !== prodCatId && descIds.has(c.id));
  }, [categories, prodCatId]);

  function resetProductForm() {
    setEditingProdId(null);
    setProdSlug('');
    setProdTitleBn('');
    setProdTitleEn('');
    setProdSubBn('');
    setProdSubEn('');
    setProdDescBn('');
    setProdDescEn('');
    setProdSeoTitle('');
    setProdSeoDesc('');
    setProdTagsText('');
    setProdSizesText('');
    setProdColorsText('');
    setProdSubcategoryId('');
    setProdPrice(2500);
    setProdComparePrice('');
    setProdSku(`FC-${Math.floor(100 + Math.random() * 900)}`);
    setProdImages(['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg']);
    setProdPromoVideoUrl('');
    setProdVariants([EMPTY_VARIANT()]);
    setProdFeatured(true);
    setProdIsActive(true);
  }

  function startEditProduct(p: Product) {
    setEditingProdId(p.id);
    setProdSlug(p.slug || '');
    setProdTitleBn(p.titleBn);
    setProdTitleEn(p.titleEn);
    setProdSubBn(p.subtitleBn);
    setProdSubEn(p.subtitleEn);
    setProdDescBn(p.descriptionBn);
    setProdDescEn(p.descriptionEn);
    setProdSeoTitle(p.seoTitle || '');
    setProdSeoDesc(p.seoDescription || '');
    setProdTagsText((p.tags || []).join(', '));
    setProdSizesText((p.sizes || []).join(', '));
    setProdColorsText((p.colors || []).join(', '));
    setProdCatId(p.categoryId);
    setProdSubcategoryId(p.subcategoryId || '');
    setProdPrice(p.priceBDT);
    setProdComparePrice(p.compareAtPriceBDT ? String(p.compareAtPriceBDT) : '');
    setProdSku(p.sku);
    setProdImages(
      p.images && p.images.length > 0
        ? [...p.images]
        : ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg']
    );
    setProdPromoVideoUrl(p.promoVideoUrl || '');
    setProdVariants(
      p.variants && p.variants.length > 0
        ? p.variants.map((v) => ({ ...v, priceDeltaBDT: v.priceDeltaBDT || 0 }))
        : [EMPTY_VARIANT()]
    );
    setProdFeatured(p.featured);
    setProdIsActive(p.isActive);
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    if (!prodTitleBn.trim() || !prodTitleEn.trim()) return;
    const validVariants = prodVariants.filter((v) => v.labelEn.trim() || v.labelBn.trim());
    if (validVariants.length === 0) {
      setErrorMsg('Product must have at least one variant.');
      return;
    }

    const trimmedVideoUrl = prodPromoVideoUrl.trim();
    if (trimmedVideoUrl && !isSafeMediaUrl(trimmedVideoUrl)) {
      setErrorMsg('Showcase video URL must be a valid https:// URL or local /assets/ path.');
      return;
    }

    const tags = prodTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const sizes = prodSizesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const colors = prodColorsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const resolvedSlug = (prodSlug.trim() || prodTitleEn)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '');

    try {
      const saved = await saveProductInSupabase({
        id: editingProdId || undefined,
        slug: resolvedSlug || `product-${Date.now().toString().slice(-4)}`,
        categoryId: prodCatId,
        subcategoryId: prodSubcategoryId || undefined,
        titleBn: prodTitleBn,
        titleEn: prodTitleEn,
        subtitleBn: prodSubBn,
        subtitleEn: prodSubEn,
        descriptionBn: prodDescBn,
        descriptionEn: prodDescEn,
        seoTitle: prodSeoTitle,
        seoDescription: prodSeoDesc,
        tags,
        sizes,
        colors,
        sku: prodSku,
        priceBDT: Number(prodPrice),
        compareAtPriceBDT: prodComparePrice ? Number(prodComparePrice) : undefined,
        images: prodImages,
        promoVideoUrl: trimmedVideoUrl || undefined,
        variants: validVariants.map((v) => ({
          ...v,
          stock: Math.max(0, Number(v.stock) || 0),
          priceDeltaBDT: Number(v.priceDeltaBDT) || 0,
        })),
        featured: prodFeatured,
        isActive: prodIsActive,
      });

      if (editingProdId) {
        setProducts((prev) => prev.map((x) => (x.id === editingProdId ? saved : x)));
      } else {
        setProducts((prev) => [saved, ...prev]);
      }
      resetProductForm();
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? 'প্রোডাক্ট ও স্টক সংরক্ষিত হয়েছে।'
          : 'Product & live stock saved.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeleteProduct(id: string) {
    try {
      await deleteProductInSupabase(id);
      setProducts((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Product deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- PROMO PAGES ----------
  async function handleCreatePromo(e: FormEvent) {
    e.preventDefault();
    if (!newPromoTitleBn.trim() || !newPromoTitleEn.trim() || !newPromoProductId) return;
    const prod = products.find((p) => p.id === newPromoProductId);
    const resolvedSlug = (newPromoSlug.trim() || newPromoTitleEn)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '');
    try {
      const created = await savePromoPageInSupabase({
        slug: resolvedSlug || `promo-${Date.now().toString().slice(-4)}`,
        titleBn: newPromoTitleBn,
        titleEn: newPromoTitleEn,
        eyebrowBn: 'বিশেষ প্রমোশনাল অফার',
        eyebrowEn: 'Exclusive Campaign Offer',
        subtitleBn: prod?.subtitleBn || '',
        subtitleEn: prod?.subtitleEn || '',
        productId: newPromoProductId,
        offerPriceBDT: Number(newPromoPrice) || 3500,
        benefitsBn: ['সারা দেশে দ্রুত ডেলিভারি', 'অরিজিনাল মানের গ্যারান্টি'],
        benefitsEn: ['Fast nationwide delivery', 'Authentic atelier quality guarantee'],
        heroImageUrl: prod?.images[0] || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
        promoVideoCaptionBn: 'সীমিত সময়ের বুটিক অফার',
        promoVideoCaptionEn: 'Limited seasonal boutique offer',
        isPublished: true,
      });
      setPromoPages((prev) => [created, ...prev]);
      setNewPromoTitleBn('');
      setNewPromoTitleEn('');
      setNewPromoSlug('');
      onStorefrontDataChanged();
      showNotice('Promo funnel created.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeletePromo(id: string) {
    try {
      await deletePromoPageInSupabase(id);
      setPromoPages((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Promo funnel deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- PROMO CODES CRUD ----------
  function resetPromoCodeForm() {
    setEditingCodeId(null);
    setCodeValue('');
    setCodeDescBn('');
    setCodeDescEn('');
    setCodePercent(10);
    setCodeMinOrder(2000);
    setCodeMaxDiscount('1500');
    setCodeUsageLimit('250');
    setCodeExpiresAt('2027-12-31');
    setCodeIsActive(true);
  }

  function startEditPromoCode(pc: PromoCode) {
    setEditingCodeId(pc.id);
    setCodeValue(pc.code);
    setCodeDescBn(pc.descriptionBn);
    setCodeDescEn(pc.descriptionEn);
    setCodePercent(pc.discountPercent);
    setCodeMinOrder(pc.minOrderBDT);
    setCodeMaxDiscount(pc.maxDiscountBDT ? String(pc.maxDiscountBDT) : '');
    setCodeUsageLimit(pc.usageLimit ? String(pc.usageLimit) : '');
    setCodeExpiresAt(pc.expiresAt ? pc.expiresAt.slice(0, 10) : '2027-12-31');
    setCodeIsActive(pc.isActive);
  }

  async function handleSavePromoCode(e: FormEvent) {
    e.preventDefault();
    if (!codeValue.trim()) return;
    try {
      const existing = editingCodeId ? promoCodes.find((x) => x.id === editingCodeId) : undefined;
      const saved = await savePromoCodeInSupabase({
        id: editingCodeId || undefined,
        code: codeValue.trim().toUpperCase(),
        descriptionBn: codeDescBn || `${codePercent}% ছাড়`,
        descriptionEn: codeDescEn || `${codePercent}% off order`,
        discountPercent: Number(codePercent) || 10,
        minOrderBDT: Number(codeMinOrder) || 0,
        maxDiscountBDT: codeMaxDiscount ? Number(codeMaxDiscount) : undefined,
        startsAt: existing?.startsAt || new Date().toISOString(),
        expiresAt: codeExpiresAt
          ? `${codeExpiresAt}T23:59:59.000Z`
          : '2027-12-31T23:59:59.000Z',
        usageLimit: codeUsageLimit ? Number(codeUsageLimit) : undefined,
        usedCount: existing?.usedCount ?? 0,
        isActive: codeIsActive,
      });
      if (editingCodeId) {
        setPromoCodes((prev) => prev.map((x) => (x.id === editingCodeId ? saved : x)));
      } else {
        setPromoCodes((prev) => [saved, ...prev]);
      }
      resetPromoCodeForm();
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn'
          ? `প্রমো কোড ${saved.code} সংরক্ষিত হয়েছে।`
          : `Promo code ${saved.code} saved.`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleDeletePromoCode(id: string) {
    try {
      await deletePromoCodeInSupabase(id);
      setPromoCodes((prev) => prev.filter((x) => x.id !== id));
      onStorefrontDataChanged();
      showNotice('Promo code deleted.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  // ---------- ORDERS & SUPPORT TICKETS ----------
  async function handleOrderUpdate(
    order: Order,
    patch: { status?: OrderStatus; paymentVerificationStatus?: PaymentVerificationStatus }
  ) {
    try {
      const result = await updateOrderStatusInSupabase({
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: patch.status,
        paymentVerificationStatus: patch.paymentVerificationStatus,
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                ...patch,
                ...(result.stockRestored
                  ? { stockRestoredAt: o.stockRestoredAt || new Date().toISOString() }
                  : {}),
              }
            : o
        )
      );
      if (inspectOrder?.id === order.id) {
        setInspectOrder({ ...inspectOrder, ...patch });
      }
      if (result.stockRestored) {
        void loadDashboard();
        onStorefrontDataChanged();
      }
      showNotice(
        result.stockRestored
          ? 'Order status synced & inventory stock restored.'
          : 'Order status synced to Orders & Tracking.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleTicketStatus(
    ticketId: string,
    status?: SupportTicket['status'],
    agentReplySummary?: string
  ) {
    try {
      await updateSupportTicketStatusInSupabase(ticketId, status, agentReplySummary);
      setSupportTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                ...(status ? { status } : {}),
                ...(typeof agentReplySummary === 'string' ? { agentReplySummary } : {}),
              }
            : t
        )
      );
      showNotice(
        typeof agentReplySummary === 'string' && !status
          ? 'Ticket note saved.'
          : 'Support ticket updated.'
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleOpenCustomerInspector(c: CustomerPublic) {
    setEditingCustomer(c);
    setCustomerEditForm({
      name: c.name || '',
      phone: c.phone || '',
      email: c.email || '',
      defaultCity: c.defaultCity || 'Dhaka',
      defaultAddress: c.defaultAddress || '',
    });
    setCustomerOrdersInspect(null);
    setCustomerOpsBusy(true);
    try {
      const custOrders = await fetchAdminCustomerOrders(c.uid || c.id);
      setCustomerOrdersInspect(custOrders);
    } catch (err) {
      setErrorMsg(parseError(err));
      setCustomerOrdersInspect([]);
    } finally {
      setCustomerOpsBusy(false);
    }
  }

  async function handleSaveCustomerEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingCustomer) return;
    setCustomerOpsBusy(true);
    setErrorMsg('');
    try {
      const updated = await updateAdminCustomerProfile(editingCustomer.uid || editingCustomer.id, {
        name: customerEditForm.name,
        phone: customerEditForm.phone,
        email: customerEditForm.email,
        defaultCity: customerEditForm.defaultCity,
        defaultAddress: customerEditForm.defaultAddress,
      });
      setCustomers((prev) =>
        prev.map((row) => (row.id === updated.id || row.uid === updated.uid ? updated : row))
      );
      setEditingCustomer(updated);
      showNotice(`Customer profile updated for ${updated.name}.`);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setCustomerOpsBusy(false);
    }
  }

  function handleExportOrdersCsv() {
    triggerCsvDownload(
      `fuglu-orders-page-${ordersPage}-${new Date().toISOString().slice(0, 10)}.csv`,
      buildOrdersCsv(orders)
    );
  }

  async function handleExportAllOrdersCsv() {
    if (!authUser || !isAdmin) return;
    setExportingAllOrders(true);
    try {
      const allOrders = await fetchAllAdminOrdersForExport({
        status: ordersStatusFilter,
        search: ordersSearch,
      });
      triggerCsvDownload(
        `fuglu-orders-all-${new Date().toISOString().slice(0, 10)}.csv`,
        buildOrdersCsv(allOrders)
      );
      showNotice(`Exported ${allOrders.length} orders to CSV.`);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setExportingAllOrders(false);
    }
  }

  async function handleExportCustomersCsv() {
    if (!authUser || !isAdmin) return;
    setExportingCustomers(true);
    try {
      const allCustomers = await fetchAllAdminCustomersForExport();
      triggerCsvDownload(
        `fuglu-customers-${new Date().toISOString().slice(0, 10)}.csv`,
        buildCustomersCsv(allCustomers)
      );
      showNotice(`Exported ${allCustomers.length} customer records to CSV.`);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setExportingCustomers(false);
    }
  }

  async function handleRefreshAdmins() {
    setLoadingAdmins(true);
    try {
      const [roleRes, accountsRes] = await Promise.all([
        authUser ? fetchCurrentAdminRole(authUser.uid) : Promise.resolve(null),
        fetchAdminAccounts(),
      ]);
      setCurrentAdminRole(roleRes);
      setAdminAccounts(accountsRes);
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setLoadingAdmins(false);
    }
  }

  async function handleManageAdminAccount(params: {
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
  }) {
    setAdminsBusy(true);
    setErrorMsg('');
    try {
      const updated = await manageAdminAccount(params);
      setAdminAccounts(updated);
      showNotice(
        params.action === 'delete'
          ? `Revoked admin access for ${params.targetEmail}.`
          : `Saved role "${params.role}" for ${params.targetEmail}.`
      );
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAdminsBusy(false);
    }
  }

  // ---------- TRACKING & CLOUDFLARE WORKER AGENTS ----------
  async function handleSaveIntegrations(e: FormEvent) {
    e.preventDefault();
    if (!tracking || !agentConfig || !cms) return;
    try {
      await saveAdminIntegrations({ tracking, agentConfig, cms });
      onStorefrontDataChanged();
      showNotice('Tracking & Agent settings saved to Supabase.');
    } catch (err) {
      setErrorMsg(parseError(err));
    }
  }

  async function handleTestCapiRelay() {
    setCapiTestOutput('Sending server-side Meta CAPI test event...');
    try {
      const eventId = `test-${Date.now()}`;
      const res = await fetch('/api/tracking/meta-capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventName: 'PageView',
          eventId,
          eventSourceUrl: window.location.href,
          valueBDT: 0,
          currency: 'BDT',
          userData: { email: authUser?.email || undefined },
        }),
      });
      const data = await res.json();
      void trackStoreEvent({ eventName: 'PageView', contentName: 'Admin CAPI Diagnostic' });
      setCapiTestOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setCapiTestOutput(parseError(err));
    }
  }

  async function callAgentA(payload: Record<string, unknown>) {
    if (!authUser) throw new Error('Admin Supabase session required.');
    const idToken = await authUser.getIdToken();
    const includeMockContext = isLocalMockModeEnabled() && isMockUserObject(authUser);
    const res = await fetch('/api/agent-a', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        ...payload,
        ...(includeMockContext
          ? {
              // TODO: REMOVE BEFORE PRODUCTION — Supply live catalog context for mock test mode
              mockContext: {
                products,
                categories,
              },
            }
          : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Agent A request failed.');
    return data;
  }

  async function handleTestWorkerAi() {
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({ action: 'test_connection', lang });
      setWorkerStatusText(`[Connected · ${data.model}] ${data.text}`);
      showNotice('Agent A Cloudflare Worker connection verified.');
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function handleRunAgentCommand(instruction: string, confirmHighRisk = false) {
    if (!instruction.trim()) return;
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({
        action: 'cms_command',
        instruction,
        lang,
        confirmHighRisk,
      });

      if (data.requiresApproval && !confirmHighRisk) {
        setPendingAgentApproval({
          instruction,
          commandType: String(data.commandType || 'high_risk'),
          message: String(
            data.message || 'This high-risk command modifies or removes live catalog data.'
          ),
        });
        setAgentCommandOutput(
          `[approval_required · ${data.commandType || 'high_risk'}] ${data.message}`
        );
        return;
      }

      setPendingAgentApproval(null);
      let executed = Boolean(data.executed);
      let updatedStoreLabel = executed ? ' (Supabase Updated)' : '';

      // TODO: REMOVE BEFORE PRODUCTION — Apply mock plan against local mockStore
      if (isLocalMockModeEnabled() && data.mockPlan) {
        const applied = mockApplyAgentACommand(data.mockPlan as AgentACommandPlan);
        executed = applied.executed;
        updatedStoreLabel = applied.executed ? ' (Mock Store Updated)' : '';
      }

      setAgentCommandOutput(
        `[${data.commandType || 'response'}] ${data.message}${updatedStoreLabel}`
      );
      if (executed) {
        await loadDashboard();
        onStorefrontDataChanged();
      }
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function handleGenerateSeoPack(e: FormEvent) {
    e.preventDefault();
    if (!seoTopic.trim()) return;
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({
        action: 'generate_seo',
        topic: seoTopic,
        categoryName: seoCategoryName,
        lang,
      });
      setGeneratedSeoPack(data.seoPack as GeneratedSeoPack);
      showNotice('SEO copy & metadata pack generated via Gemini.');
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setAiBusy(false);
    }
  }

  function handleApplySeoPackToProductForm(pack: GeneratedSeoPack) {
    setProdTitleBn(pack.titleBn);
    setProdTitleEn(pack.titleEn);
    setProdSubBn(pack.subtitleBn);
    setProdSubEn(pack.subtitleEn);
    setProdDescBn(pack.descriptionBn);
    setProdDescEn(pack.descriptionEn);
    setProdSeoTitle(pack.seoTitle);
    setProdSeoDesc(pack.seoDescription);
    setProdTagsText((pack.tags || []).join(', '));
    setActiveTab('catalog');
    showNotice('SEO pack pre-filled into the Product Form.');
  }

  function handleEditProductSeo(product: Product) {
    startEditProduct(product);
    setActiveTab('catalog');
  }

  async function handleAnalyzeProductImage(params: {
    imageUrl?: string;
    imageBase64?: string;
    priceHint?: number;
    categoryHint?: string;
  }): Promise<AnalyzedProductDraft | null> {
    setAiBusy(true);
    setErrorMsg('');
    try {
      const data = await callAgentA({
        action: 'analyze_product_image',
        imageUrl: params.imageUrl,
        imageBase64: params.imageBase64,
        priceHint: params.priceHint,
        categoryHint: params.categoryHint,
        lang,
      });
      const raw = data.analyzedProduct as AnalyzedProductDraft | undefined;
      if (!raw) return null;
      const draft: AnalyzedProductDraft = {
        ...raw,
        imageUrl: params.imageUrl || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
      };
      if (isLocalMockModeEnabled() && isMockUserObject(authUser)) {
        const lowerCat = (params.categoryHint || draft.category || '').toLowerCase();
        const resolvedCatId =
          lowerCat.includes('shoe') || lowerCat.includes('footwear')
            ? 'cat-footwear'
            : lowerCat.includes('cosmetic')
              ? 'cat-cosmetics'
              : 'cat-unstitched';
        await saveProductInSupabase({
          categoryId: resolvedCatId,
          slug: draft.titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
          titleBn: draft.titleBn,
          titleEn: draft.titleEn,
          subtitleBn: draft.shortDescriptionBn,
          subtitleEn: draft.shortDescriptionEn,
          descriptionBn: draft.longDescriptionBn,
          descriptionEn: draft.longDescriptionEn,
          seoTitle: draft.titleEn,
          seoDescription: draft.shortDescriptionEn,
          tags: draft.seoTags || [],
          colors: draft.color ? [draft.color] : undefined,
          sku: `FC-DFT-${Date.now().toString().slice(-4)}`,
          priceBDT: params.priceHint || draft.suggestedPriceBDT || 4200,
          images: [draft.imageUrl || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'],
          variants: [EMPTY_VARIANT()],
          featured: false,
          isActive: false,
        });
      }
      await loadDashboard();
      showNotice(
        lang === 'bn'
          ? 'ছবি বিশ্লেষণ করে ড্রাফট প্রোডাক্ট সংরক্ষণ করা হয়েছে।'
          : 'AI product draft created from image (saved as inactive draft).'
      );
      return draft;
    } catch (err) {
      setErrorMsg(parseError(err));
      throw err;
    } finally {
      setAiBusy(false);
    }
  }

  function handleApplyAnalyzedDraftToProductForm(draft: AnalyzedProductDraft) {
    resetProductForm();
    setProdTitleEn(draft.titleEn);
    setProdTitleBn(draft.titleBn);
    setProdSubEn(draft.shortDescriptionEn);
    setProdSubBn(draft.shortDescriptionBn);
    setProdDescEn(draft.longDescriptionEn);
    setProdDescBn(draft.longDescriptionBn);
    setProdSeoTitle(draft.titleEn);
    setProdSeoDesc(draft.shortDescriptionEn);
    setProdTagsText((draft.seoTags || []).join(', '));
    setProdColorsText(draft.color || '');
    if (draft.suggestedPriceBDT > 0) setProdPrice(draft.suggestedPriceBDT);
    if (draft.imageUrl) setProdImages([draft.imageUrl]);
    setProdIsActive(false);
    setActiveTab('catalog');
    showNotice('AI image draft loaded into Product Form.');
  }

  async function handleRenderPromoReel(product: Product) {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Browser MediaRecorder not supported here.');
      return;
    }
    setRenderingReel(true);
    setVideoUrl('');
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = product.images[0];
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load product image for reel'));
      });

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const stream = canvas.captureStream(24);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const donePromise = new Promise<string>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' });
          resolve(URL.createObjectURL(blob));
        };
      });

      recorder.start();
      const totalFrames = 72;
      for (let f = 0; f < totalFrames; f++) {
        const progress = f / totalFrames;
        ctx.fillStyle = '#11110F';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const zoom = 1 + progress * 0.08;
        const w = canvas.width * zoom;
        const h = canvas.height * zoom;
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

        const grad = ctx.createLinearGradient(0, canvas.height * 0.45, 0, canvas.height);
        grad.addColorStop(0, 'rgba(17,17,15,0)');
        grad.addColorStop(1, 'rgba(17,17,15,0.92)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#C8A45D';
        ctx.font = '600 18px sans-serif';
        ctx.fillText('FUGLU COLLECTION · ELEGANCE IN EVERY THREAD', 36, canvas.height - 96);

        ctx.fillStyle = '#F3EEE3';
        ctx.font = '600 28px serif';
        ctx.fillText(product.titleEn.slice(0, 38), 36, canvas.height - 58);

        ctx.fillStyle = '#C8A45D';
        ctx.font = '600 22px monospace';
        ctx.fillText(`BDT ${product.priceBDT.toLocaleString()}`, 36, canvas.height - 24);

        await new Promise((r) => setTimeout(r, 40));
      }
      recorder.stop();
      const url = await donePromise;
      setVideoUrl(url);
      showNotice(lang === 'bn' ? 'প্রমোশনাল ভিডিও রিল তৈরি হয়েছে!' : 'Promo video reel rendered!');
    } catch (err) {
      setErrorMsg(parseError(err));
    } finally {
      setRenderingReel(false);
    }
  }

  const lowStockVariants = useMemo(() => {
    const alerts: Array<{
      product: Product;
      variant: ProductVariant;
      isOutOfStock: boolean;
    }> = [];
    for (const p of products) {
      for (const v of p.variants || []) {
        if ((v.stock ?? 0) <= 5) {
          alerts.push({
            product: p,
            variant: v,
            isOutOfStock: (v.stock ?? 0) <= 0,
          });
        }
      }
    }
    return alerts.sort((a, b) => a.variant.stock - b.variant.stock);
  }, [products]);

  const lowStockCount = lowStockVariants.length;

  const openTicketsCount = useMemo(
    () => supportTickets.filter((t) => t.status !== 'resolved').length,
    [supportTickets]
  );

  // ---------- ADMIN AUTH GATE (SUPABASE AUTH + RBAC) ----------
  if (!authUser || !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <SectionReveal>
          <div className="atelier-panel border-[#C8A45D]/40 p-7 sm:p-8 space-y-6 atelier-card-shadow">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] text-[#8F6E2C] uppercase tracking-[0.2em] font-sans-ui font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সেপারেটেড অ্যাডমিন CMS' : 'Dedicated Admin RBAC Gate'}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11110F]">
                {lang === 'bn' ? 'অ্যাডমিন CMS স্টুডিও' : 'FUGLU Admin CMS Studio'}
              </h1>
              <p className="text-xs text-[#5A5750] leading-relaxed">
                {lang === 'bn'
                  ? 'শুধুমাত্র Supabase admins টেবিলে নিবন্ধিত অনুমোদিত অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।'
                  : 'Sign in with an authorized administrator account registered in Supabase admins.'}
              </p>
            </div>

            {authError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {authError}
              </div>
            )}

            {authUser && !isAdmin ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5">
                  <div className="flex items-center gap-2 font-semibold text-red-900">
                    <ShieldAlert className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'অ্যাডমিন অনুমতি নেই' : 'Administrator Access Denied'}</span>
                  </div>
                  <p className="leading-relaxed">
                    Signed in as <span className="font-mono-num">{authUser.email}</span>, which
                    does not hold an admin role in Supabase.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onAdminLogout}
                  className="atelier-btn-secondary w-full py-3 text-xs"
                >
                  {lang === 'bn' ? 'সাইন-আউট করে অন্য অ্যাকাউন্ট ব্যবহার করুন' : 'Sign Out & Switch Account'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleGoogleAdminSignIn}
                  className="atelier-btn-primary w-full py-3.5 text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {authLoading
                      ? '...'
                      : lang === 'bn'
                        ? 'অ্যাডমিন Google দিয়ে প্রবেশ করুন'
                        : 'Sign In with Admin Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAuthError('');
                    setShowEmailLogin((prev) => !prev);
                  }}
                  className="atelier-btn-secondary w-full py-2.5 text-xs"
                >
                  {showEmailLogin
                    ? lang === 'bn'
                      ? 'ইমেইল ফর্ম লুকান'
                      : 'Hide Email Sign-In'
                    : lang === 'bn'
                      ? 'অ্যাডমিন ইমেইল ও পাসওয়ার্ড দিয়ে লগইন'
                      : 'Sign In with Admin Email & Password'}
                </button>

                {showEmailLogin && (
                  <form
                    onSubmit={handleEmailAdminSignIn}
                    className="p-4 rounded-xl bg-[#F3EEE3] border border-[#11110F]/12 space-y-3"
                  >
                    <input
                      type="email"
                      required
                      value={adminEmailInput}
                      onChange={(e) => setAdminEmailInput(e.target.value)}
                      placeholder="admin@fuglucollection.com"
                      className="atelier-input text-xs py-2"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={adminPasswordInput}
                      onChange={(e) => setAdminPasswordInput(e.target.value)}
                      placeholder="Password"
                      className="atelier-input text-xs py-2"
                    />
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="atelier-btn-primary w-full py-2.5 text-xs disabled:opacity-50"
                    >
                      {authLoading
                        ? '...'
                        : lang === 'bn'
                          ? 'অ্যাডমিন সাইন-ইন'
                          : 'Sign In as Admin'}
                    </button>
                  </form>
                )}

                {isLocalMockModeEnabled() && (
                  /* TODO: REMOVE BEFORE PRODUCTION — Local Test Mode Admin Sign-In */
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setMockSessionRole('admin');
                    }}
                    className="atelier-btn-primary w-full py-3.5 px-4 text-xs flex items-center justify-center gap-2 bg-[#1B2A4A] text-[#F3EEE3] hover:bg-[#1B2A4A]/90 border border-[#C8A45D]/40"
                  >
                    <Sparkles className="w-4 h-4 text-[#C8A45D]" />
                    <span>
                      {lang === 'bn'
                        ? '🚀 ডেমো অ্যাডমিন মোড (পাসওয়ার্ড প্রয়োজন নেই)'
                        : '🚀 Enter Demo Admin Mode (No Password Needed)'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </SectionReveal>
      </div>
    );
  }

  const totalRevenue = orderAnalytics?.totalRevenue ?? orders.reduce((s, o) => s + o.totalBDT, 0);
  const totalOrdersCount = orderAnalytics?.totalOrders ?? ordersTotal;
  const totalCustomersCount = orderAnalytics?.totalCustomers ?? customersTotal;

  const tabs: {
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    {
      id: 'orders',
      label: lang === 'bn' ? 'অর্ডার, ক্রেতা ও টিকেট' : 'Orders & Inbox',
      icon: LayoutDashboard,
      count: totalOrdersCount,
    },
    {
      id: 'analytics',
      label: lang === 'bn' ? 'অ্যানালিটিক্স ও রিপোর্ট' : 'Analytics & Reports',
      icon: BarChart3,
    },
    {
      id: 'cms',
      label: lang === 'bn' ? 'সাইট ও লোগো CMS' : 'Site, Logo & FAQ',
      icon: Settings,
    },
    {
      id: 'catalog',
      label: lang === 'bn' ? 'ক্যাটাগরি ও প্রোডাক্ট' : 'Categories & Products',
      icon: Package,
      count: products.length,
    },
    {
      id: 'promo',
      label: lang === 'bn' ? 'প্রমো কোড ও ফানেল' : 'Promo Codes & Funnels',
      icon: Sparkles,
      count: promoCodes.length + promoPages.length,
    },
    {
      id: 'payments',
      label: lang === 'bn' ? 'পেমেন্ট গেটওয়ে' : 'Payment Config',
      icon: CreditCard,
    },
    {
      id: 'tracking',
      label: lang === 'bn' ? 'পিক্সেল, GA4 ও CAPI' : 'Tracking, GA4 & CAPI',
      icon: Activity,
    },
    {
      id: 'seo',
      label: lang === 'bn' ? 'SEO অডিট ও সাইটম্যাপ' : 'SEO & Search Console',
      icon: SearchCheck,
    },
    {
      id: 'admins',
      label: lang === 'bn' ? 'অ্যাডমিন ভূমিকা ও RBAC' : 'Admin Roles & RBAC',
      icon: Users,
      count: adminAccounts.length || undefined,
    },
    {
      id: 'ai',
      label: lang === 'bn' ? 'AI ও এজেন্ট স্টুডিও' : 'AI & Agents',
      icon: Bot,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#11110F]/12 no-print">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.2em] text-[#8F6E2C] font-sans-ui font-semibold">
            FUGLU COLLECTION · Supabase CMS & Cloudflare Workers
          </div>
          <h1 className="font-display text-2xl md:text-3xl font-semibold text-[#11110F]">
            {lang === 'bn' ? 'অ্যাডমিন কন্ট্রোল সেন্টার' : 'Atelier Admin Studio'}{' '}
            <span className="text-[#5A5750] font-normal text-lg md:text-xl">({adminName})</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {cms && onPreviewCmsDraft && (
            <button
              type="button"
              onClick={() => onPreviewCmsDraft(cms)}
              className="atelier-btn-secondary px-3.5 py-2 text-xs flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5 text-[#8F6E2C]" />
              <span>{lang === 'bn' ? 'লাইভ ড্রাফট প্রিভিউ' : 'Live Draft Preview'}</span>
            </button>
          )}
          {/* TODO: REMOVE BEFORE PRODUCTION — Quick reset for local mock test data */}
          {isLocalMockModeEnabled() && isMockUserObject(authUser) && (
            <button
              type="button"
              onClick={async () => {
                resetMockStore();
                await loadDashboard();
                onStorefrontDataChanged();
                showNotice(
                  lang === 'bn'
                    ? 'মক ডেটাবেজ প্রাথমিক অবস্থায় রিসেট করা হয়েছে।'
                    : 'Mock database reset to initial seed state.'
                );
              }}
              className="atelier-btn-secondary px-3.5 py-2 text-xs flex items-center gap-1.5 border-dashed border-[#8F6E2C]/60 text-[#8F6E2C]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'মক ডেটা রিসেট' : 'Reset Mock Data'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAdminLogout}
            className="atelier-btn-secondary px-4 py-2 text-xs flex items-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5 text-[#8F6E2C]" />
            <span>{lang === 'bn' ? 'অ্যাডমিন লগআউট' : 'Sign Out Admin'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg bg-[#C8A45D]/15 border border-[#8F6E2C]/40 text-sm text-[#11110F] font-medium">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Mobile Tabs */}
      <div className="lg:hidden flex overflow-x-auto gap-2 pb-2 border-b border-[#11110F]/10 no-scrollbar no-print">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center gap-2 border whitespace-nowrap transition-colors shrink-0 ${
                active
                  ? 'bg-[#11110F] border-[#11110F] text-[#C8A45D] font-semibold'
                  : 'bg-[#FAF7F0] border-[#11110F]/12 text-[#5A5750] hover:text-[#11110F]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`font-mono-num text-[10px] ${
                    active ? 'text-[#F3EEE3]' : 'text-[#8F6E2C]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-7 items-start">
        <aside className="hidden lg:block sticky top-24 space-y-4 no-print">
          <nav aria-label="Admin workspace navigation" className="atelier-panel p-2.5 space-y-1 atelier-card-shadow">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 border transition-colors text-left ${
                    active
                      ? 'bg-[#11110F] border-[#11110F] text-[#F3EEE3] font-semibold'
                      : 'border-transparent text-[#5A5750] hover:text-[#11110F] hover:bg-[#F3EEE3]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#C8A45D]' : 'text-[#5A5750]'}`}
                    />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`font-mono-num text-[11px] shrink-0 ${
                        active ? 'text-[#C8A45D]' : 'text-[#8F6E2C]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="atelier-panel p-4 space-y-2.5 text-xs">
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold">
              Live Storefront Snapshot
            </div>
            <div className="flex justify-between text-[#5A5750]">
              <span>Orders</span>
              <span className="font-mono-num text-[#11110F] font-semibold">{totalOrdersCount}</span>
            </div>
            <div className="flex justify-between text-[#5A5750]">
              <span>Low Stock (&le;5)</span>
              <span className="font-mono-num text-amber-700 font-semibold">{lowStockCount}</span>
            </div>
            <div className="flex justify-between text-[#5A5750]">
              <span>Open Tickets</span>
              <span className="font-mono-num text-[#8F6E2C] font-semibold">{openTicketsCount}</span>
            </div>
            <div className="flex justify-between text-[#5A5750]">
              <span>Promo Codes</span>
              <span className="font-mono-num text-[#11110F] font-semibold">{promoCodes.length}</span>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-8">
          {loadingDash ? (
            <div className="py-16 text-center text-sm text-[#5A5750] atelier-panel">
              Loading FUGLU Admin CMS...
            </div>
          ) : (
            <>
              {/* TAB 1: ORDERS, CUSTOMERS & SUPPORT TICKETS */}
              {activeTab === 'orders' && (
                <div className="space-y-8">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#5A5750]">
                        Total Sales
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#8F6E2C]">
                        {formatBDT(totalRevenue, lang)}
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#5A5750]">
                        Total Orders
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#11110F]">
                        {totalOrdersCount}
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#5A5750]">
                        Active Products / Low Stock
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#11110F]">
                        {products.length}{' '}
                        <span className="text-sm text-amber-700">({lowStockCount} low)</span>
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#5A5750]">
                        Customers / Support Tickets
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#11110F]">
                        {totalCustomersCount} / {ticketsTotal}
                      </div>
                    </div>
                  </div>

                  {lowStockVariants.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('catalog')}
                      className="w-full p-4 rounded-xl bg-amber-50 border border-amber-300/70 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-amber-100/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 text-amber-950">
                        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
                        <div className="text-xs sm:text-sm">
                          <span className="font-semibold">
                            {lang === 'bn'
                              ? `স্টক সতর্কতা: ${lowStockVariants.length}টি ভ্যারিয়েন্টের স্টক কম বা শেষ!`
                              : `Inventory Alert: ${lowStockVariants.length} variant${lowStockVariants.length === 1 ? '' : 's'} at or below 5 units`}
                          </span>
                          <span className="block text-[11px] text-amber-800">
                            {lang === 'bn'
                              ? 'রিস্টক করতে ক্যাটালগ ও ইনভেন্টরি ট্যাবে যান।'
                              : 'Click to jump directly to Inventory Alerts in Categories & Products.'}
                          </span>
                        </div>
                      </div>
                      <span className="atelier-btn-secondary px-3 py-1.5 text-xs shrink-0">
                        {lang === 'bn' ? 'রিস্টক করুন' : 'Review & Restock'}
                      </span>
                    </button>
                  )}

                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-2xl font-semibold text-[#11110F]">
                        Order Fulfillment Queue ({ordersTotal})
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={ordersSearch}
                          onChange={(e) => setOrdersSearch(e.target.value)}
                          placeholder="Order # / Name / Phone..."
                          className="atelier-input text-xs py-1.5 px-3 w-48"
                        />
                        <select
                          aria-label="Filter orders by status"
                          value={ordersStatusFilter}
                          onChange={(e) => {
                            const nextStatus = e.target.value;
                            setOrdersStatusFilter(nextStatus);
                            void loadOrdersPage(1, nextStatus, ordersSearch, ordersPaymentFilter);
                          }}
                          className="atelier-input text-xs py-1.5 px-2.5 w-auto"
                        >
                          <option value="all">All Statuses</option>
                          <option value="pending">Pending</option>
                          <option value="confirmed">Confirmed</option>
                          <option value="shipped">Shipped</option>
                          <option value="delivered">Delivered</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <select
                          aria-label="Filter orders by payment verification"
                          value={ordersPaymentFilter}
                          onChange={(e) => {
                            const nextPv = e.target.value;
                            setOrdersPaymentFilter(nextPv);
                            void loadOrdersPage(1, ordersStatusFilter, ordersSearch, nextPv);
                          }}
                          className="atelier-input text-xs py-1.5 px-2.5 w-auto"
                        >
                          <option value="all">All Payment States</option>
                          <option value="verified">Verified Paid</option>
                          <option value="awaiting_gateway">Awaiting Gateway</option>
                          <option value="manual_unverified">Manual Unverified</option>
                          <option value="pending_cod">Pending COD</option>
                          <option value="failed">Payment Failed</option>
                          <option value="refunded">Refunded</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            void loadOrdersPage(1, ordersStatusFilter, ordersSearch, ordersPaymentFilter)
                          }
                          className="atelier-btn-secondary px-3 py-1.5 text-xs"
                        >
                          Search
                        </button>
                        <button
                          type="button"
                          onClick={handleExportOrdersCsv}
                          className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5 text-[#8F6E2C]" />
                          <span>Export Page CSV</span>
                        </button>
                        <button
                          type="button"
                          disabled={exportingAllOrders}
                          onClick={() => void handleExportAllOrdersCsv()}
                          className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5 text-[#8F6E2C]" />
                          <span>{exportingAllOrders ? 'Exporting...' : 'Export All CSV'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="atelier-panel overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-[#F3EEE3] text-[11px] uppercase tracking-wider text-[#5A5750] border-b border-[#11110F]/10">
                          <tr>
                            <th className="text-left px-4 py-3.5">Order #</th>
                            <th className="text-left px-4 py-3.5">Customer</th>
                            <th className="text-left px-4 py-3.5">Payment & Verification</th>
                            <th className="text-right px-4 py-3.5">Total</th>
                            <th className="text-left px-4 py-3.5">Order Status</th>
                            <th className="text-right px-4 py-3.5">Invoice</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#11110F]/10">
                          {orders.map((ord) => (
                            <tr key={ord.id} className="hover:bg-[#F3EEE3]/60 transition-colors">
                              <td className="px-4 py-3.5 font-mono-num text-[#8F6E2C] font-semibold whitespace-nowrap">
                                <div>{ord.orderNumber}</div>
                                {ord.promoCode && (
                                  <div className="text-[10px] text-emerald-700 font-normal">
                                    Code: {ord.promoCode} (-{formatBDT(ord.discountBDT || 0, lang)})
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-[#11110F] font-medium">{ord.customerName}</div>
                                <div className="text-xs text-[#5A5750] font-mono-num">
                                  {ord.customerPhone} · {ord.city}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-xs space-y-1.5">
                                <div className="uppercase text-[#11110F] font-mono-num">
                                  {ord.paymentMethod}
                                  {ord.paymentReference ? ` · ${ord.paymentReference}` : ''}
                                </div>
                                <select
                                  aria-label={`Payment verification for ${ord.orderNumber}`}
                                  value={ord.paymentVerificationStatus || 'pending_cod'}
                                  onChange={(e) =>
                                    void handleOrderUpdate(ord, {
                                      paymentVerificationStatus: e.target
                                        .value as PaymentVerificationStatus,
                                    })
                                  }
                                  className="atelier-input text-[11px] py-1 px-2.5 w-auto"
                                >
                                  <option value="pending_cod">COD Upon Delivery</option>
                                  <option value="awaiting_gateway">Awaiting Gateway</option>
                                  <option value="manual_unverified">Manual Unverified</option>
                                  <option value="gateway_not_integrated">
                                    Gateway Not Integrated
                                  </option>
                                  <option value="verified">Verified Paid</option>
                                  <option value="failed">Payment Failed</option>
                                  <option value="refunded">Refunded</option>
                                </select>
                              </td>
                              <td className="px-4 py-3.5 text-right font-mono-num font-semibold text-[#11110F] whitespace-nowrap">
                                {formatBDT(ord.totalBDT, lang)}
                              </td>
                              <td className="px-4 py-3.5">
                                <select
                                  aria-label={`Order status for ${ord.orderNumber}`}
                                  value={ord.status}
                                  onChange={(e) =>
                                    void handleOrderUpdate(ord, {
                                      status: e.target.value as OrderStatus,
                                    })
                                  }
                                  className="atelier-input text-xs py-1.5 px-2.5 w-auto"
                                >
                                  {(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'] as const).map(
                                    (candidate) => {
                                      const allowed = isAllowedOrderStatusTransition(ord.status, candidate);
                                      const labels: Record<OrderStatus, string> = {
                                        pending: 'Pending',
                                        confirmed: 'Confirmed',
                                        shipped: 'Shipped',
                                        delivered: 'Delivered',
                                        cancelled: 'Cancelled',
                                      };
                                      return (
                                        <option key={candidate} value={candidate} disabled={!allowed}>
                                          {labels[candidate]}
                                        </option>
                                      );
                                    }
                                  )}
                                </select>
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setInspectOrder(ord)}
                                  className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                                >
                                  <Printer className="w-3.5 h-3.5 text-[#8F6E2C]" />
                                  <span>Invoice</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {ordersTotal > 20 && (
                      <div className="flex items-center justify-between text-xs text-[#5A5750] pt-1">
                        <span className="font-mono-num">
                          Page {ordersPage} of {Math.max(1, Math.ceil(ordersTotal / 20))} ({ordersTotal} orders)
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={ordersPage <= 1}
                            onClick={() => void loadOrdersPage(ordersPage - 1)}
                            className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            disabled={ordersPage * 20 >= ordersTotal}
                            onClick={() => void loadOrdersPage(ordersPage + 1)}
                            className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {inspectOrder && (
                    <div className="atelier-panel border-[#C8A45D]/50 p-6 space-y-5 atelier-card-shadow print-sheet-reset">
                      <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-3">
                        <h3 className="font-display text-xl text-[#11110F]">
                          Invoice · <span className="font-mono-num">{inspectOrder.orderNumber}</span>
                        </h3>
                        <div className="flex gap-2 no-print">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadOrderInvoicePdf({
                                orderNumber: inspectOrder.orderNumber,
                                lang,
                                mockOrder: inspectOrder,
                                isAdmin: true,
                              }).catch((err) => setErrorMsg(parseError(err)))
                            }
                            className="atelier-btn-secondary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5 text-[#8F6E2C]" />
                            <span>{lang === 'bn' ? 'PDF ইনভয়েস' : 'Download PDF'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="atelier-btn-primary px-3.5 py-1.5 text-xs"
                          >
                            {lang === 'bn' ? 'প্রিন্ট' : 'Print'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectOrder(null)}
                            className="atelier-btn-secondary px-3.5 py-1.5 text-xs"
                          >
                            {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                          </button>
                        </div>
                      </div>
                      <OrderStatusTimeline status={inspectOrder.status} lang={lang} surface="ivory" />
                      <div className="text-xs text-[#5A5750]">
                        {inspectOrder.customerName} · {inspectOrder.customerPhone} ·{' '}
                        {inspectOrder.address}, {inspectOrder.city}
                      </div>
                      <div className="divide-y divide-[#11110F]/10 text-xs">
                        {inspectOrder.items.map((it, i) => (
                          <div key={i} className="py-2.5 flex justify-between">
                            <span className="text-[#11110F]">
                              {lang === 'bn' ? it.titleBn || it.titleEn : it.titleEn} ({it.variantLabel}) ×{' '}
                              {it.quantity}
                            </span>
                            <span className="font-mono-num text-[#11110F]">
                              {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="text-right font-mono-num text-sm font-semibold text-[#8F6E2C] pt-2 border-t border-[#11110F]/10 space-y-1">
                        {Boolean(inspectOrder.discountBDT && inspectOrder.discountBDT > 0) && (
                          <div className="text-xs text-emerald-700 font-normal">
                            Promo Discount ({inspectOrder.promoCode}): -
                            {formatBDT(inspectOrder.discountBDT || 0, lang)}
                          </div>
                        )}
                        <div>
                          Total: {formatBDT(inspectOrder.totalBDT, lang)} (Delivery:{' '}
                          {formatBDT(inspectOrder.deliveryFeeBDT, lang)})
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="atelier-panel p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-[#11110F]">
                          Customer Profiles ({customersTotal})
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={customersSearch}
                            onChange={(e) => setCustomersSearch(e.target.value)}
                            placeholder="Search name / phone / email"
                            className="atelier-input text-xs py-1 px-2.5 w-44"
                          />
                          <button
                            type="button"
                            onClick={() => void loadCustomersPage(1, customersSearch)}
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                          >
                            Find
                          </button>
                          <button
                            type="button"
                            disabled={exportingCustomers}
                            onClick={() => void handleExportCustomersCsv()}
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Download className="w-3 h-3 text-[#8F6E2C]" />
                            <span>{exportingCustomers ? 'Exporting...' : 'CSV'}</span>
                          </button>
                          {customersTotal > 20 && (
                            <div className="flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                disabled={customersPage <= 1}
                                onClick={() => void loadCustomersPage(customersPage - 1)}
                                className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                              >
                                Prev
                              </button>
                              <span className="font-mono-num text-[11px] text-[#5A5750]">
                                {customersPage}/{Math.max(1, Math.ceil(customersTotal / 20))}
                              </span>
                              <button
                                type="button"
                                disabled={customersPage * 20 >= customersTotal}
                                onClick={() => void loadCustomersPage(customersPage + 1)}
                                className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {editingCustomer && (
                        <div className="p-4 rounded-xl bg-[#F3EEE3] border border-[#C8A45D]/50 space-y-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#11110F]">
                              Inspect & Edit Customer: {editingCustomer.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCustomer(null);
                                setCustomerOrdersInspect(null);
                              }}
                              className="text-[#5A5750] hover:text-[#11110F] underline"
                            >
                              Close
                            </button>
                          </div>
                          <form onSubmit={handleSaveCustomerEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              required
                              value={customerEditForm.name}
                              onChange={(e) =>
                                setCustomerEditForm((prev) => ({ ...prev, name: e.target.value }))
                              }
                              placeholder="Full name"
                              className="atelier-input text-xs py-1.5"
                            />
                            <input
                              value={customerEditForm.phone}
                              onChange={(e) =>
                                setCustomerEditForm((prev) => ({ ...prev, phone: e.target.value }))
                              }
                              placeholder="Phone"
                              className="atelier-input text-xs py-1.5 font-mono-num"
                            />
                            <input
                              type="email"
                              value={customerEditForm.email}
                              onChange={(e) =>
                                setCustomerEditForm((prev) => ({ ...prev, email: e.target.value }))
                              }
                              placeholder="Email"
                              className="atelier-input text-xs py-1.5"
                            />
                            <input
                              value={customerEditForm.defaultCity}
                              onChange={(e) =>
                                setCustomerEditForm((prev) => ({
                                  ...prev,
                                  defaultCity: e.target.value,
                                }))
                              }
                              placeholder="City"
                              className="atelier-input text-xs py-1.5"
                            />
                            <input
                              value={customerEditForm.defaultAddress}
                              onChange={(e) =>
                                setCustomerEditForm((prev) => ({
                                  ...prev,
                                  defaultAddress: e.target.value,
                                }))
                              }
                              placeholder="Delivery Address"
                              className="atelier-input text-xs py-1.5 sm:col-span-2"
                            />
                            <div className="sm:col-span-2 flex justify-end">
                              <button
                                type="submit"
                                disabled={customerOpsBusy}
                                className="atelier-btn-primary px-3.5 py-1.5 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Save className="w-3 h-3" />
                                <span>{customerOpsBusy ? 'Saving...' : 'Save Customer'}</span>
                              </button>
                            </div>
                          </form>
                          <div className="pt-2 border-t border-[#11110F]/10 space-y-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A5750]">
                              Recent Customer Orders ({customerOrdersInspect?.length ?? 0})
                            </div>
                            {customerOpsBusy && !customerOrdersInspect ? (
                              <p className="text-[#5A5750]">Loading customer orders...</p>
                            ) : !customerOrdersInspect || customerOrdersInspect.length === 0 ? (
                              <p className="text-[#5A5750]">No orders matched to this customer yet.</p>
                            ) : (
                              <div className="space-y-1 max-h-32 overflow-y-auto">
                                {customerOrdersInspect.map((co) => (
                                  <div
                                    key={co.id}
                                    className="flex items-center justify-between gap-2 py-1 border-b border-[#11110F]/5"
                                  >
                                    <span className="font-mono-num text-[#8F6E2C] font-semibold">
                                      {co.orderNumber}
                                    </span>
                                    <span className="text-[#5A5750]">
                                      {co.status} · {co.paymentVerificationStatus || 'pending_cod'}
                                    </span>
                                    <span className="font-mono-num text-[#11110F]">
                                      {formatBDT(co.totalBDT, lang)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {customers.length === 0 ? (
                        <p className="text-xs text-[#5A5750]">
                          No signed-in customer profiles found.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#11110F]/10 text-xs max-h-72 overflow-y-auto pr-1">
                          {customers.map((c) => (
                            <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-[#11110F] font-medium truncate">{c.name}</div>
                                <div className="text-[#5A5750] truncate">{c.email}</div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right font-mono-num text-[#5A5750]">
                                  <div>{c.phone || '—'}</div>
                                  <div>{c.defaultCity || '—'}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleOpenCustomerInspector(c)}
                                  className="atelier-btn-secondary px-2 py-1 text-[11px] inline-flex items-center gap-1"
                                >
                                  <Edit3 className="w-3 h-3 text-[#8F6E2C]" />
                                  <span>Manage</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="atelier-panel p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-[#11110F]">
                          Support Tickets & Inquiries ({ticketsTotal})
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            value={ticketsSearch}
                            onChange={(e) => setTicketsSearch(e.target.value)}
                            placeholder="Search contact / order #..."
                            className="atelier-input text-xs py-1 px-2.5 w-40"
                          />
                          <select
                            aria-label="Filter tickets by status"
                            value={ticketStatusFilter}
                            onChange={(e) => {
                              const nextSt = e.target.value;
                              setTicketStatusFilter(nextSt);
                              void loadTicketsPage(1, nextSt, ticketsSearch);
                            }}
                            className="atelier-input text-[11px] py-1 px-2 w-auto"
                          >
                            <option value="all">All</option>
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="resolved">Resolved</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              void loadTicketsPage(1, ticketStatusFilter, ticketsSearch)
                            }
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                          >
                            Find
                          </button>
                          {ticketsTotal > 20 && (
                            <div className="flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                disabled={ticketsPage <= 1}
                                onClick={() => void loadTicketsPage(ticketsPage - 1)}
                                className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                              >
                                Prev
                              </button>
                              <span className="font-mono-num text-[11px] text-[#5A5750]">
                                {ticketsPage}/{Math.max(1, Math.ceil(ticketsTotal / 20))}
                              </span>
                              <button
                                type="button"
                                disabled={ticketsPage * 20 >= ticketsTotal}
                                onClick={() => void loadTicketsPage(ticketsPage + 1)}
                                className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      {supportTickets.length === 0 ? (
                        <p className="text-xs text-[#5A5750]">
                          Messages from the Contact form and Agent B escalations appear here.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#11110F]/10 text-xs max-h-80 overflow-y-auto pr-1">
                          {supportTickets.map((tkt) => {
                            const draftSummary =
                              ticketReplyDrafts[tkt.id] !== undefined
                                ? ticketReplyDrafts[tkt.id]
                                : tkt.agentReplySummary || '';
                            return (
                              <div key={tkt.id} className="py-3 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[#11110F] font-medium">
                                    {tkt.customerName}{' '}
                                    <span className="text-[#8F6E2C] font-mono-num">
                                      ({tkt.source} · {tkt.customerContact || '—'}
                                      {tkt.orderNumber ? ` · ${tkt.orderNumber}` : ''})
                                    </span>
                                  </span>
                                  <select
                                    aria-label={`Ticket status for ${tkt.id}`}
                                    value={tkt.status}
                                    onChange={(e) =>
                                      void handleTicketStatus(
                                        tkt.id,
                                        e.target.value as SupportTicket['status']
                                      )
                                    }
                                    className="atelier-input text-[11px] py-1 px-2 w-auto"
                                  >
                                    <option value="open">Open</option>
                                    <option value="in_progress">In Progress</option>
                                    <option value="resolved">Resolved</option>
                                  </select>
                                </div>
                                <p className="text-[#5A5750] leading-relaxed">{tkt.question}</p>
                                <div className="flex gap-2 items-center">
                                  <input
                                    value={draftSummary}
                                    onChange={(e) =>
                                      setTicketReplyDrafts((prev) => ({
                                        ...prev,
                                        [tkt.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Resolution note or reply summary..."
                                    className="atelier-input text-[11px] py-1 px-2 flex-1"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleTicketStatus(tkt.id, undefined, draftSummary)
                                    }
                                    className="atelier-btn-secondary px-2.5 py-1 text-[11px] shrink-0"
                                  >
                                    Save Note
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Transactional Email & SMS Delivery Logs */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="atelier-panel p-6 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
                          <Mail className="w-4 h-4 text-[#8F6E2C]" />
                          <span>Transactional Email Logs ({emailLogs.length})</span>
                        </h3>
                        <button
                          type="button"
                          disabled={loadingEmailLogs}
                          onClick={() => {
                            setLoadingEmailLogs(true);
                            void fetchAdminEmailLogs(25)
                              .then((logs) => setEmailLogs(logs))
                              .catch((err) => setErrorMsg(parseError(err)))
                              .finally(() => setLoadingEmailLogs(false));
                          }}
                          className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-50"
                        >
                          {loadingEmailLogs ? 'Refreshing...' : 'Refresh'}
                        </button>
                      </div>
                      {emailLogs.length === 0 ? (
                        <p className="text-xs text-[#5A5750]">
                          No transactional emails recorded yet. Configure RESEND_API_KEY or POSTMARK_SERVER_TOKEN to send order confirmation emails.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#11110F]/10 text-xs max-h-64 overflow-y-auto pr-1">
                          {emailLogs.map((log) => (
                            <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5 min-w-0">
                                <div className="font-medium text-[#11110F] truncate">
                                  {log.template} · {log.recipient}
                                </div>
                                <div className="text-[11px] text-[#5A5750] truncate">
                                  Order: {log.orderNumber || '—'} · Provider: {log.provider}
                                  {log.lastError ? ` · ${log.lastError}` : ''}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded font-mono-num text-[10px] uppercase font-semibold ${
                                  log.status === 'sent'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : log.status === 'failed'
                                      ? 'bg-red-50 text-red-700 border border-red-200'
                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="atelier-panel p-6 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
                          <MessageSquare className="w-4 h-4 text-[#8F6E2C]" />
                          <span>Transactional SMS Logs ({smsLogs.length})</span>
                        </h3>
                        <button
                          type="button"
                          disabled={loadingSmsLogs}
                          onClick={() => {
                            setLoadingSmsLogs(true);
                            void fetchAdminSmsLogs(25)
                              .then((logs) => setSmsLogs(logs))
                              .catch((err) => setErrorMsg(parseError(err)))
                              .finally(() => setLoadingSmsLogs(false));
                          }}
                          className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-50"
                        >
                          {loadingSmsLogs ? 'Refreshing...' : 'Refresh'}
                        </button>
                      </div>
                      {smsLogs.length === 0 ? (
                        <p className="text-xs text-[#5A5750]">
                          No transactional SMS recorded yet. Configure SMS_PROVIDER and gateway secrets in Cloudflare Workers to dispatch Bangladesh SMS alerts.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#11110F]/10 text-xs max-h-64 overflow-y-auto pr-1">
                          {smsLogs.map((log) => (
                            <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5 min-w-0">
                                <div className="font-medium text-[#11110F] truncate font-mono-num">
                                  {log.template} · {log.recipientPhone}
                                </div>
                                <div className="text-[11px] text-[#5A5750] truncate">
                                  Order: {log.orderNumber || '—'} · Provider: {log.provider}
                                  {log.lastError ? ` · ${log.lastError}` : ''}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded font-mono-num text-[10px] uppercase font-semibold ${
                                  log.status === 'sent'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : log.status === 'failed'
                                      ? 'bg-red-50 text-red-700 border border-red-200'
                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: ANALYTICS & REPORTS */}
              {activeTab === 'analytics' && (
                <AdminAnalyticsSection
                  lang={lang}
                  orders={orders}
                  customers={customers}
                  products={products}
                  trafficSummary={trafficSummary}
                  orderAnalytics={orderAnalytics}
                  loadingAnalytics={loadingAnalytics}
                  exportingAllOrders={exportingAllOrders}
                  onDateRangeChange={handleAnalyticsDateRangeChange}
                  onExportAllOrders={handleExportAllOrdersCsv}
                />
              )}

              {/* TAB 3: SITE & LOGO CMS */}
              {activeTab === 'cms' && cms && (
                <div className="space-y-8">
                  <form onSubmit={handleSaveCms} className="space-y-8">
                    <div className="atelier-panel p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#11110F]/10 pb-4">
                        <div>
                          <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold">
                            01 · Brand Identity & Crest
                          </div>
                          <h2 className="font-display text-xl font-semibold text-[#11110F]">
                            {lang === 'bn'
                              ? 'ব্র্যান্ড আইডেন্টিটি, ট্যাগলাইন ও ক্রেস্ট লোগো'
                              : 'Brand Identity, Tagline & Crest Logo'}
                          </h2>
                        </div>
                        <BrandLogoMark
                          logoImageUrl={cms.logoImageUrl}
                          brandName={cms.brandNameEn}
                          logoText={cms.logoText}
                          size="lg"
                          shape="crest"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Brand Name (Always English: FUGLU COLLECTION)
                          </label>
                          <input
                            value={cms.brandNameEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                brandNameEn: e.target.value,
                                brandNameBn: e.target.value,
                              })
                            }
                            className="atelier-input"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Tagline (EN / BN)
                          </label>
                          <input
                            value={cms.taglineEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                taglineEn: e.target.value,
                                taglineBn: e.target.value,
                              })
                            }
                            className="atelier-input"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Crest Monogram Fallback
                          </label>
                          <input
                            value={cms.logoText}
                            onChange={(e) => setCms({ ...cms, logoText: e.target.value })}
                            className="atelier-input"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Logo Image URL (PNG, JPEG, or WebP)
                          </label>
                          <input
                            value={cms.logoImageUrl}
                            onChange={(e) => setCms({ ...cms, logoImageUrl: e.target.value })}
                            placeholder="/src/assets/images/fuglu_crest_logo_1796668435486.jpg"
                            className="atelier-input font-mono-num text-xs"
                          />
                        </div>
                        <div className="flex flex-wrap gap-3">
                          <label className="atelier-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs cursor-pointer">
                            <Upload className="w-4 h-4 text-[#8F6E2C]" />
                            <span>Upload Logo to Storage</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  void uploadImageFile(f, 'site', (url) =>
                                    setCms({ ...cms, logoImageUrl: url })
                                  );
                              }}
                            />
                          </label>
                          {cms.logoImageUrl && (
                            <button
                              type="button"
                              onClick={() => setCms({ ...cms, logoImageUrl: '' })}
                              className="atelier-btn-secondary px-3.5 py-2 text-xs"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Hero, Featured Section Copy & Shipping */}
                    <div className="atelier-panel p-6 space-y-5">
                      <div className="border-b border-[#11110F]/10 pb-3">
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold">
                          02 · Storefront Hero, Sections & Delivery
                        </div>
                        <h2 className="font-display text-xl font-semibold text-[#11110F]">
                          Hero, Headings, Story & Delivery Rules
                        </h2>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Announcement (BN)
                          </label>
                          <input
                            value={cms.announcementBn}
                            onChange={(e) => setCms({ ...cms, announcementBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Announcement (EN)
                          </label>
                          <input
                            value={cms.announcementEn}
                            onChange={(e) => setCms({ ...cms, announcementEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Hero Headline (BN)
                          </label>
                          <input
                            value={cms.heroTitleBn}
                            onChange={(e) => setCms({ ...cms, heroTitleBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Hero Headline (EN)
                          </label>
                          <input
                            value={cms.heroTitleEn}
                            onChange={(e) => setCms({ ...cms, heroTitleEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Hero Subtitle (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.heroSubtitleBn}
                            onChange={(e) => setCms({ ...cms, heroSubtitleBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Hero Subtitle (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.heroSubtitleEn}
                            onChange={(e) => setCms({ ...cms, heroSubtitleEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Primary CTA (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.heroCtaBn}
                              onChange={(e) => setCms({ ...cms, heroCtaBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.heroCtaEn}
                              onChange={(e) => setCms({ ...cms, heroCtaEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Secondary CTA (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.heroSecondaryCtaBn}
                              onChange={(e) =>
                                setCms({ ...cms, heroSecondaryCtaBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.heroSecondaryCtaEn}
                              onChange={(e) =>
                                setCms({ ...cms, heroSecondaryCtaEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div className="md:col-span-2 flex gap-2 items-end">
                          <div className="flex-1">
                            <label className="block text-xs text-[#5A5750] mb-1.5">
                              Hero Image URL
                            </label>
                            <input
                              value={cms.heroImageUrl}
                              onChange={(e) => setCms({ ...cms, heroImageUrl: e.target.value })}
                              className="atelier-input text-xs py-2 font-mono-num"
                            />
                          </div>
                          <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-[#8F6E2C]" />
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  void uploadImageFile(f, 'site', (url) =>
                                    setCms({ ...cms, heroImageUrl: url })
                                  );
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#11110F]/10">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Featured Categories Heading (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredCategoriesTitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesTitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredCategoriesTitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesTitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Featured Categories Subtitle (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredCategoriesSubtitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesSubtitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredCategoriesSubtitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredCategoriesSubtitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Featured Products Heading (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredProductsTitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsTitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredProductsTitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsTitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Featured Products Subtitle (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.featuredProductsSubtitleBn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsSubtitleBn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.featuredProductsSubtitleEn}
                              onChange={(e) =>
                                setCms({ ...cms, featuredProductsSubtitleEn: e.target.value })
                              }
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#11110F]/10">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Brand Story Eyebrow (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.storyEyebrowBn}
                              onChange={(e) => setCms({ ...cms, storyEyebrowBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.storyEyebrowEn}
                              onChange={(e) => setCms({ ...cms, storyEyebrowEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Brand Story Title (BN / EN)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              value={cms.storyTitleBn}
                              onChange={(e) => setCms({ ...cms, storyTitleBn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                            <input
                              value={cms.storyTitleEn}
                              onChange={(e) => setCms({ ...cms, storyTitleEn: e.target.value })}
                              className="atelier-input text-xs py-2"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Brand Story Body (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.storyBodyBn}
                            onChange={(e) => setCms({ ...cms, storyBodyBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Brand Story Body (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.storyBodyEn}
                            onChange={(e) => setCms({ ...cms, storyBodyEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Footer Tagline (BN)
                          </label>
                          <input
                            value={cms.footerTaglineBn}
                            onChange={(e) => setCms({ ...cms, footerTaglineBn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Footer Tagline (EN)
                          </label>
                          <input
                            value={cms.footerTaglineEn}
                            onChange={(e) => setCms({ ...cms, footerTaglineEn: e.target.value })}
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[#11110F]/10">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Dhaka Delivery (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.dhakaDeliveryFee}
                            onChange={(e) =>
                              setCms({ ...cms, dhakaDeliveryFee: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Outside Dhaka (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.outsideDhakaDeliveryFee}
                            onChange={(e) =>
                              setCms({ ...cms, outsideDhakaDeliveryFee: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Free Shipping Threshold (BDT)
                          </label>
                          <input
                            type="number"
                            value={cms.freeShippingThreshold}
                            onChange={(e) =>
                              setCms({ ...cms, freeShippingThreshold: Number(e.target.value) })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Social, Contact, Policy Pages & FAQ */}
                    <div className="atelier-panel p-6 space-y-5">
                      <div className="border-b border-[#11110F]/10 pb-3">
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold">
                          03 · Contact, Policies, Social & FAQ
                        </div>
                        <h2 className="font-display text-xl font-semibold text-[#11110F]">
                          Contact Details, Shipping & Return Policies, Social Links & FAQ
                        </h2>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Facebook Page URL
                          </label>
                          <input
                            value={cms.socialLinks.facebookUrl}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, facebookUrl: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Instagram URL
                          </label>
                          <input
                            value={cms.socialLinks.instagramUrl}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, instagramUrl: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            WhatsApp Number
                          </label>
                          <input
                            value={cms.socialLinks.whatsappNumber}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: { ...cms.socialLinks, whatsappNumber: e.target.value },
                              })
                            }
                            placeholder="e.g. 8801XXXXXXXXX"
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Messenger Username
                          </label>
                          <input
                            value={cms.socialLinks.messengerUsername}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                socialLinks: {
                                  ...cms.socialLinks,
                                  messengerUsername: e.target.value,
                                },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Support Phone
                          </label>
                          <input
                            value={cms.pages.contactPhone}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactPhone: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Support Email
                          </label>
                          <input
                            value={cms.pages.contactEmail}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactEmail: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">Address (BN)</label>
                          <input
                            value={cms.pages.contactAddressBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactAddressBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">Address (EN)</label>
                          <input
                            value={cms.pages.contactAddressEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, contactAddressEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#11110F]/10">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Shipping Policy Copy (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.shippingPolicyBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, shippingPolicyBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Shipping Policy Copy (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.shippingPolicyEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, shippingPolicyEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Returns & Exchange Policy (BN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.returnsPolicyBn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, returnsPolicyBn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Returns & Exchange Policy (EN)
                          </label>
                          <textarea
                            rows={2}
                            value={cms.pages.returnsPolicyEn}
                            onChange={(e) =>
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, returnsPolicyEn: e.target.value },
                              })
                            }
                            className="atelier-input text-xs py-2"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-[#11110F]/10 space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-[#8F6E2C]">
                            FAQ Items ({cms.pages.faqItems.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              const nextFaq: FAQItem = {
                                id: `faq-${Date.now()}`,
                                questionBn: 'নতুন প্রশ্ন',
                                questionEn: 'New Question',
                                answerBn: 'উত্তর লিখুন',
                                answerEn: 'Write answer here',
                              };
                              setCms({
                                ...cms,
                                pages: { ...cms.pages, faqItems: [...cms.pages.faqItems, nextFaq] },
                              });
                            }}
                            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#8F6E2C]" />
                            <span>Add FAQ</span>
                          </button>
                        </div>
                        <div className="space-y-3">
                          {cms.pages.faqItems.map((faq, idx) => (
                            <div
                              key={faq.id}
                              className="p-3.5 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-2.5"
                            >
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <input
                                  value={faq.questionBn}
                                  placeholder="Question (BN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, questionBn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                                <input
                                  value={faq.questionEn}
                                  placeholder="Question (EN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, questionEn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <input
                                  value={faq.answerBn}
                                  placeholder="Answer (BN)"
                                  onChange={(e) => {
                                    const next = [...cms.pages.faqItems];
                                    next[idx] = { ...faq, answerBn: e.target.value };
                                    setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                  }}
                                  className="atelier-input text-xs py-2"
                                />
                                <div className="flex gap-2">
                                  <input
                                    value={faq.answerEn}
                                    placeholder="Answer (EN)"
                                    onChange={(e) => {
                                      const next = [...cms.pages.faqItems];
                                      next[idx] = { ...faq, answerEn: e.target.value };
                                      setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                    }}
                                    className="atelier-input flex-1 text-xs py-2"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCms({
                                        ...cms,
                                        pages: {
                                          ...cms.pages,
                                          faqItems: cms.pages.faqItems.filter((f) => f.id !== faq.id),
                                        },
                                      })
                                    }
                                    aria-label="Remove FAQ"
                                    className="p-2 text-[#5A5750] hover:text-red-600 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="atelier-panel p-5 flex flex-wrap items-center justify-between gap-4">
                      <input
                        value={cmsSnapshotLabel}
                        onChange={(e) => setCmsSnapshotLabel(e.target.value)}
                        placeholder={
                          lang === 'bn'
                            ? 'স্ন্যাপশট নোট (যেমন: ঈদ হিরো ব্যানার আপডেট)...'
                            : 'Optional snapshot label (e.g. Festive Hero Update)...'
                        }
                        className="atelier-input text-xs py-2.5 flex-1 min-w-[220px]"
                      />
                      <div className="flex flex-wrap gap-2.5">
                        {onPreviewCmsDraft && (
                          <button
                            type="button"
                            onClick={() => onPreviewCmsDraft(cms)}
                            className="atelier-btn-secondary px-4 py-2.5 text-xs inline-flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#8F6E2C]" />
                            <span>{lang === 'bn' ? 'লাইভ প্রিভিউ' : 'Live Preview'}</span>
                          </button>
                        )}
                        <button type="submit" className="atelier-btn-primary px-6 py-2.5 text-sm">
                          {lang === 'bn' ? 'প্রকাশ ও সংরক্ষণ করুন' : 'Publish & Save Snapshot'}
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* CMS Revision History & 1-Click Restore */}
                  <div className="atelier-panel p-6 space-y-4">
                    <div className="flex items-center gap-2 border-b border-[#11110F]/10 pb-3">
                      <History className="w-4 h-4 text-[#8F6E2C]" />
                      <h3 className="font-display text-lg font-semibold text-[#11110F]">
                        {lang === 'bn'
                          ? `CMS ভার্সন ইতিহাস (${cmsVersions.length})`
                          : `CMS Revision History (${cmsVersions.length})`}
                      </h3>
                    </div>
                    {cmsVersions.length === 0 ? (
                      <p className="text-xs text-[#5A5750]">
                        {lang === 'bn'
                          ? 'আপনি CMS সংরক্ষণ করলে স্বয়ংক্রিয়ভাবে রিস্টোরযোগ্য ভার্সন তৈরি হবে।'
                          : 'Each published CMS save creates a restorable revision snapshot here.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-[#11110F]/10">
                        {cmsVersions.map((ver) => (
                          <div
                            key={ver.id}
                            className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <div className="font-medium text-[#11110F]">{ver.label}</div>
                              <div className="text-[#5A5750] font-mono-num">
                                {new Date(ver.savedAt).toLocaleString()} · {ver.savedBy}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRestoreCmsVersion(ver)}
                              className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                            >
                              <RotateCcw className="w-3 h-3 text-[#8F6E2C]" />
                              <span>{lang === 'bn' ? 'রিস্টোর করুন' : 'Restore'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: HIERARCHICAL CATEGORIES & MULTI-VARIANT PRODUCTS */}
              {activeTab === 'catalog' && (
                <div className="space-y-10">
                  {lowStockVariants.length > 0 && (
                    <div className="atelier-panel border-amber-300 bg-amber-50/70 p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2.5">
                        <h2 className="font-display text-lg font-semibold text-amber-950 flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-700" />
                          <span>
                            Inventory Alerts — Low &amp; Out-of-Stock Variants ({lowStockVariants.length})
                          </span>
                        </h2>
                        <span className="text-xs text-amber-800">Threshold: &le; 5 units</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-64 overflow-y-auto pr-1">
                        {lowStockVariants.map(({ product: p, variant: v, isOutOfStock }) => (
                          <div
                            key={`${p.id}-${v.id}`}
                            className="p-3 rounded-lg bg-[#FAF7F0] border border-amber-200 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-medium text-[#11110F] truncate">{p.titleEn}</div>
                              <div className="text-[#5A5750] truncate">
                                {v.labelEn || v.labelBn} · <span className="font-mono-num">{v.sku}</span>
                              </div>
                              <span
                                className={`inline-block font-mono-num text-[10px] font-semibold px-2 py-0.5 rounded ${
                                  isOutOfStock
                                    ? 'bg-red-100 text-red-800 border border-red-200'
                                    : 'bg-amber-100 text-amber-900 border border-amber-300'
                                }`}
                              >
                                {isOutOfStock ? 'OUT OF STOCK (0)' : `LOW STOCK (${v.stock})`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => startEditProduct(p)}
                              className="atelier-btn-secondary px-2.5 py-1.5 text-[11px] text-[#8F6E2C] shrink-0"
                            >
                              Restock
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={editingCat ? handleSaveEditedCategory : handleCreateCategory}
                      className="xl:col-span-5 atelier-panel p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-3">
                        <h2 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
                          <FolderPlus className="w-5 h-5 text-[#8F6E2C]" />
                          <span>{editingCat ? 'Edit Category / Subcategory' : 'Add Category / Subcategory'}</span>
                        </h2>
                        {editingCat && (
                          <button
                            type="button"
                            onClick={() => setEditingCat(null)}
                            className="text-xs text-[#5A5750] hover:text-[#11110F] underline"
                          >
                            Cancel
                          </button>
                        )}
                      </div>

                      <select
                        aria-label="Parent Category"
                        value={editingCat ? editingCat.parentId || '' : newCatParentId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (editingCat) {
                            setEditingCat({ ...editingCat, parentId: val || null });
                          } else {
                            setNewCatParentId(val);
                          }
                        }}
                        disabled={Boolean(editingCat?.isCore)}
                        className="atelier-input text-xs py-2"
                      >
                        <option value="">Top-Level Department (Level 0)</option>
                        {categories
                          .filter((c) => !editingCat || c.id !== editingCat.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              Subcategory under: {c.nameEn}
                            </option>
                          ))}
                      </select>

                      <input
                        required
                        placeholder="Category Name (Bengali)"
                        value={editingCat ? editingCat.nameBn : newCatBn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, nameBn: e.target.value })
                            : setNewCatBn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        required
                        placeholder="Category Name (English)"
                        value={editingCat ? editingCat.nameEn : newCatEn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, nameEn: e.target.value })
                            : setNewCatEn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        placeholder="URL Slug (optional, e.g. festive-three-piece)"
                        value={editingCat ? editingCat.slug : newCatSlug}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, slug: e.target.value })
                            : setNewCatSlug(e.target.value)
                        }
                        className="atelier-input font-mono-num text-xs"
                      />
                      <input
                        placeholder="Description (Bengali)"
                        value={editingCat ? editingCat.descriptionBn : newCatDescBn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, descriptionBn: e.target.value })
                            : setNewCatDescBn(e.target.value)
                        }
                        className="atelier-input"
                      />
                      <input
                        placeholder="Description (English)"
                        value={editingCat ? editingCat.descriptionEn : newCatDescEn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, descriptionEn: e.target.value })
                            : setNewCatDescEn(e.target.value)
                        }
                        className="atelier-input"
                      />

                      <div className="grid grid-cols-2 gap-3 items-center text-xs text-[#11110F]">
                        <input
                          type="number"
                          placeholder="Sort Order"
                          value={editingCat ? editingCat.sortOrder : newCatSortOrder}
                          onChange={(e) =>
                            editingCat
                              ? setEditingCat({ ...editingCat, sortOrder: Number(e.target.value) })
                              : setNewCatSortOrder(Number(e.target.value))
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingCat ? editingCat.isActive : newCatIsActive}
                            onChange={(e) =>
                              editingCat
                                ? setEditingCat({ ...editingCat, isActive: e.target.checked })
                                : setNewCatIsActive(e.target.checked)
                            }
                            className="accent-[#C8A45D]"
                          />
                          <span>Active on Storefront</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <input
                          placeholder="Image URL"
                          value={editingCat ? editingCat.imageUrl : newCatImage}
                          onChange={(e) =>
                            editingCat
                              ? setEditingCat({ ...editingCat, imageUrl: e.target.value })
                              : setNewCatImage(e.target.value)
                          }
                          className="atelier-input flex-1 text-xs py-2 font-mono-num"
                        />
                        <label className="atelier-btn-secondary px-3.5 py-2 text-xs cursor-pointer shrink-0">
                          Upload
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f)
                                void uploadImageFile(f, 'categories', (u) =>
                                  editingCat
                                    ? setEditingCat({ ...editingCat, imageUrl: u })
                                    : setNewCatImage(u)
                                );
                            }}
                          />
                        </label>
                      </div>
                      <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
                        {editingCat ? 'Save Category Changes' : 'Add Category / Subcategory'}
                      </button>
                    </form>

                    <div className="xl:col-span-7 atelier-panel p-6 space-y-4">
                      <h2 className="font-display text-xl font-semibold text-[#11110F] border-b border-[#11110F]/10 pb-3">
                        Category Tree ({categories.length})
                      </h2>
                      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                        {categories.map((c) => {
                          const parent = c.parentId
                            ? categories.find((p) => p.id === c.parentId)
                            : undefined;
                          const level = c.level ?? (c.parentId ? 1 : 0);
                          return (
                            <div
                              key={c.id}
                              style={{ marginLeft: `${Math.min(level, 2) * 18}px` }}
                              className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={c.imageUrl}
                                  alt={c.nameEn}
                                  className="w-11 h-11 rounded-md object-cover shrink-0 border border-[#11110F]/10"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-[#11110F] truncate">
                                    {c.nameBn} / {c.nameEn}
                                    {c.isCore && (
                                      <span className="ml-2 text-[10px] font-mono-num text-[#8F6E2C] uppercase">
                                        [Core]
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#5A5750] font-mono-num">
                                    {parent ? `${parent.nameEn} → ` : 'Top-Level · '}
                                    {c.slug}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingCat(c)}
                                  aria-label={`Edit ${c.nameEn}`}
                                  className="p-2 text-[#5A5750] hover:text-[#8F6E2C] transition-colors"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                {!c.isCore && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCategory(c)}
                                    aria-label={`Delete ${c.nameEn}`}
                                    className="p-2 text-[#5A5750] hover:text-red-600 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Multi-Variant, Multi-Image & SEO Product Manager */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={handleSaveProduct}
                      className="xl:col-span-6 atelier-panel p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-3">
                        <h2 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
                          <Plus className="w-5 h-5 text-[#8F6E2C]" />
                          <span>
                            {editingProdId
                              ? 'Edit Product (Variants, Sizes & SEO)'
                              : 'Add New Product'}
                          </span>
                        </h2>
                        {editingProdId && (
                          <button
                            type="button"
                            onClick={resetProductForm}
                            className="text-xs text-[#5A5750] hover:text-[#11110F] underline"
                          >
                            Cancel Edit
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          required
                          placeholder="Product Title (Bengali)"
                          value={prodTitleBn}
                          onChange={(e) => setProdTitleBn(e.target.value)}
                          className="atelier-input text-sm py-2"
                        />
                        <input
                          required
                          placeholder="Product Title (English)"
                          value={prodTitleEn}
                          onChange={(e) => setProdTitleEn(e.target.value)}
                          className="atelier-input text-sm py-2"
                        />
                        <input
                          placeholder="Subtitle (BN)"
                          value={prodSubBn}
                          onChange={(e) => setProdSubBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Subtitle (EN)"
                          value={prodSubEn}
                          onChange={(e) => setProdSubEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <input
                        placeholder="Product URL Slug (optional, e.g. emerald-velvet-three-piece)"
                        value={prodSlug}
                        onChange={(e) => setProdSlug(e.target.value)}
                        className="atelier-input text-xs py-2 font-mono-num"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <textarea
                          rows={2}
                          placeholder="Description (BN)"
                          value={prodDescBn}
                          onChange={(e) => setProdDescBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <textarea
                          rows={2}
                          placeholder="Description (EN)"
                          value={prodDescEn}
                          onChange={(e) => setProdDescEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          placeholder="Sizes (comma separated, e.g. EU 36, EU 37, EU 38)"
                          value={prodSizesText}
                          onChange={(e) => setProdSizesText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Colors (comma separated, e.g. Emerald, Ivory)"
                          value={prodColorsText}
                          onChange={(e) => setProdColorsText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          placeholder="SEO Title"
                          value={prodSeoTitle}
                          onChange={(e) => setProdSeoTitle(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="SEO Meta Description"
                          value={prodSeoDesc}
                          onChange={(e) => setProdSeoDesc(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Tags (comma separated)"
                          value={prodTagsText}
                          onChange={(e) => setProdTagsText(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          aria-label="Product Category"
                          value={prodCatId}
                          onChange={(e) => {
                            setProdCatId(e.target.value);
                            setProdSubcategoryId('');
                          }}
                          className="atelier-input text-xs py-2"
                        >
                          {topLevelCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nameBn} ({c.nameEn})
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Product Subcategory"
                          value={prodSubcategoryId}
                          onChange={(e) => setProdSubcategoryId(e.target.value)}
                          className="atelier-input text-xs py-2"
                        >
                          <option value="">No Subcategory / General</option>
                          {availableSubcategoriesForProd.map((sc) => (
                            <option key={sc.id} value={sc.id}>
                              {sc.nameBn} ({sc.nameEn})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <input
                          type="number"
                          required
                          min={1}
                          placeholder="Price (BDT)"
                          value={prodPrice}
                          onChange={(e) => setProdPrice(Number(e.target.value))}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <input
                          type="number"
                          placeholder="Compare Price"
                          value={prodComparePrice}
                          onChange={(e) => setProdComparePrice(e.target.value)}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <input
                          placeholder="Base SKU"
                          value={prodSku}
                          onChange={(e) => setProdSku(e.target.value)}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>

                      <div className="flex flex-wrap gap-5 items-center text-xs text-[#11110F]">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodFeatured}
                            onChange={(e) => setProdFeatured(e.target.checked)}
                            className="accent-[#C8A45D]"
                          />
                          <span>Featured</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodIsActive}
                            onChange={(e) => setProdIsActive(e.target.checked)}
                            className="accent-[#C8A45D]"
                          />
                          <span>Active</span>
                        </label>
                      </div>

                      {/* Multi-Image Gallery Manager */}
                      <div className="p-4 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-3">
                        <div className="text-xs font-semibold text-[#8F6E2C]">
                          Product Images ({prodImages.length})
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                          {prodImages.map((imgUrl, idx) => (
                            <div
                              key={`${imgUrl}-${idx}`}
                              className="relative w-16 h-20 rounded border border-[#11110F]/15 overflow-hidden group"
                            >
                              <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                              {prodImages.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProdImages((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remove image"
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#11110F]/85 text-red-200 text-[10px] flex items-center justify-center"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            placeholder="Add Image URL..."
                            value={newImageUrlInput}
                            onChange={(e) => setNewImageUrlInput(e.target.value)}
                            className="atelier-input flex-1 min-w-[160px] text-xs py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (newImageUrlInput.trim()) {
                                setProdImages((prev) => [...prev, newImageUrlInput.trim()]);
                                setNewImageUrlInput('');
                              }
                            }}
                            className="atelier-btn-secondary px-3 py-1.5 text-xs"
                          >
                            Add URL
                          </button>
                          <label className="atelier-btn-secondary px-3 py-1.5 text-xs cursor-pointer">
                            Upload
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  void uploadImageFile(f, 'products', (u) =>
                                    setProdImages((prev) => [...prev, u])
                                  );
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      {/* Showcase Video Upload & URL */}
                      <div className="p-4 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#8F6E2C] inline-flex items-center gap-1.5">
                            <Film className="w-3.5 h-3.5" />
                            <span>Product Showcase Video (MP4 / WebM, Max 15 MB)</span>
                          </span>
                          {prodPromoVideoUrl && (
                            <button
                              type="button"
                              onClick={() => setProdPromoVideoUrl('')}
                              className="text-[11px] text-red-700 hover:underline"
                            >
                              Clear Video
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            placeholder="https://... or uploaded MP4/WebM video URL"
                            value={prodPromoVideoUrl}
                            onChange={(e) => setProdPromoVideoUrl(e.target.value)}
                            className="atelier-input flex-1 min-w-[180px] text-xs py-1.5 font-mono-num"
                          />
                          <label className="atelier-btn-secondary px-3 py-1.5 text-xs cursor-pointer inline-flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5 text-[#8F6E2C]" />
                            <span>{uploadingVideo ? 'Uploading...' : 'Upload Video'}</span>
                            <input
                              type="file"
                              accept="video/mp4,video/webm"
                              disabled={uploadingVideo}
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                  void uploadVideoFile(f, (u) => setProdPromoVideoUrl(u));
                                }
                              }}
                            />
                          </label>
                        </div>
                        {prodPromoVideoUrl.trim() && isSafeMediaUrl(prodPromoVideoUrl.trim()) && (
                          <video
                            key={prodPromoVideoUrl.trim()}
                            src={prodPromoVideoUrl.trim()}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full max-h-48 rounded-lg bg-[#11110F] object-cover border border-[#11110F]/15"
                          />
                        )}
                      </div>

                      {/* Multi-Variant Editor */}
                      <div className="p-4 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#8F6E2C]">
                            Product Variants ({prodVariants.length})
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {prodCatId === 'cat-cosmetics' && (
                              <button
                                type="button"
                                onClick={() => setProdVariants(COSMETICS_SHADE_PRESET(prodSku))}
                                className="atelier-btn-secondary px-2.5 py-1 text-[11px] text-[#8F6E2C]"
                              >
                                Cosmetics Preset (Shade 1 &amp; Shade 2)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setProdVariants((prev) => [...prev, EMPTY_VARIANT()])}
                              className="atelier-btn-secondary px-2.5 py-1 text-[11px]"
                            >
                              + Add Variant
                            </button>
                          </div>
                        </div>
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {prodVariants.map((v, idx) => (
                            <div
                              key={v.id}
                              className="grid grid-cols-12 gap-1.5 items-center text-[11px]"
                            >
                              <input
                                value={v.labelBn}
                                placeholder="Label BN"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, labelBn: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-3 atelier-input px-2 py-1.5 text-[11px]"
                              />
                              <input
                                value={v.labelEn}
                                placeholder="Label EN"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, labelEn: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-3 atelier-input px-2 py-1.5 text-[11px]"
                              />
                              <input
                                value={v.sku}
                                placeholder="SKU"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, sku: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-2 atelier-input px-2 py-1.5 text-[11px] font-mono-num"
                              />
                              <input
                                type="number"
                                value={v.stock}
                                placeholder="Stock"
                                title="Stock"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, stock: Math.max(0, Number(e.target.value)) };
                                  setProdVariants(next);
                                }}
                                className="col-span-2 atelier-input px-2 py-1.5 text-[11px] font-mono-num"
                              />
                              <input
                                type="number"
                                value={v.priceDeltaBDT || 0}
                                placeholder="+BDT"
                                title="Price Delta BDT"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, priceDeltaBDT: Number(e.target.value) };
                                  setProdVariants(next);
                                }}
                                className="col-span-1 atelier-input px-1.5 py-1.5 text-[11px] font-mono-num"
                              />
                              {prodVariants.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProdVariants((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remove variant"
                                  className="col-span-1 text-[#5A5750] hover:text-red-600 flex justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <button type="submit" className="atelier-btn-primary w-full py-3 text-xs">
                        {editingProdId ? 'Update Product & Live Stock' : 'Create Product'}
                      </button>
                    </form>

                    <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
                      <h2 className="font-display text-xl font-semibold text-[#11110F] border-b border-[#11110F]/10 pb-3">
                        Catalog Inventory ({products.length})
                      </h2>
                      <div className="space-y-3 max-h-[700px] overflow-y-auto pr-1">
                        {products.map((p) => {
                          const subcat = p.subcategoryId
                            ? categories.find((c) => c.id === p.subcategoryId)
                            : undefined;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 hover:border-[#C8A45D]/60 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={p.images[0]}
                                  alt={p.titleEn}
                                  className="w-12 h-14 rounded object-cover shrink-0 border border-[#11110F]/10"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-[#11110F] truncate">
                                    {p.titleEn}
                                  </div>
                                  <div className="text-xs text-[#5A5750] font-mono-num mt-0.5">
                                    {formatBDT(p.priceBDT, lang)} · {p.variants.length} variants ·
                                    Stock: {getTotalProductStock(p)}
                                    {subcat ? ` · ${subcat.nameEn}` : ''}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditProduct(p)}
                                  aria-label={`Edit ${p.titleEn}`}
                                  className="atelier-btn-secondary px-3 py-1.5 text-xs text-[#8F6E2C]"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteProduct(p.id)}
                                  aria-label={`Delete ${p.titleEn}`}
                                  className="p-2 text-[#5A5750] hover:text-red-600 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: PROMO CODES & FUNNEL PAGES CRUD */}
              {activeTab === 'promo' && (
                <div className="space-y-8">
                  {/* Promo Codes CRUD */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={handleSavePromoCode}
                      className="xl:col-span-5 atelier-panel border-[#C8A45D]/45 p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-3">
                        <h2 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
                          <Tag className="w-4 h-4 text-[#8F6E2C]" />
                          <span>{editingCodeId ? 'Edit Promo Code' : 'Create Promo Code'}</span>
                        </h2>
                        {editingCodeId && (
                          <button
                            type="button"
                            onClick={resetPromoCodeForm}
                            className="text-xs text-[#5A5750] underline"
                          >
                            Cancel
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <input
                          required
                          placeholder="CODE (e.g. ELEGANCE10)"
                          value={codeValue}
                          onChange={(e) => setCodeValue(e.target.value.toUpperCase())}
                          className="atelier-input text-xs py-2 font-mono-num uppercase"
                        />
                        <input
                          type="number"
                          required
                          min={1}
                          max={90}
                          placeholder="Discount %"
                          value={codePercent}
                          onChange={(e) => setCodePercent(Number(e.target.value))}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          placeholder="Description (BN)"
                          value={codeDescBn}
                          onChange={(e) => setCodeDescBn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Description (EN)"
                          value={codeDescEn}
                          onChange={(e) => setCodeDescEn(e.target.value)}
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-[#5A5750] mb-1">
                            Min Order (BDT)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={codeMinOrder}
                            onChange={(e) => setCodeMinOrder(Number(e.target.value))}
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#5A5750] mb-1">
                            Max Cap (BDT)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={codeMaxDiscount}
                            onChange={(e) => setCodeMaxDiscount(e.target.value)}
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#5A5750] mb-1">
                            Usage Limit
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={codeUsageLimit}
                            onChange={(e) => setCodeUsageLimit(e.target.value)}
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 items-center text-xs text-[#11110F]">
                        <div>
                          <label className="block text-[11px] text-[#5A5750] mb-1">
                            Expires On
                          </label>
                          <input
                            type="date"
                            value={codeExpiresAt}
                            onChange={(e) => setCodeExpiresAt(e.target.value)}
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer pt-4">
                          <input
                            type="checkbox"
                            checked={codeIsActive}
                            onChange={(e) => setCodeIsActive(e.target.checked)}
                            className="accent-[#C8A45D]"
                          />
                          <span>Active for Checkout</span>
                        </label>
                      </div>

                      <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
                        {editingCodeId ? 'Update Promo Code' : 'Save Promo Code'}
                      </button>
                    </form>

                    <div className="xl:col-span-7 atelier-panel p-6 space-y-4">
                      <h2 className="font-display text-xl font-semibold text-[#11110F] border-b border-[#11110F]/10 pb-3">
                        Active &amp; Archived Promo Codes ({promoCodes.length})
                      </h2>
                      <div className="space-y-2.5">
                        {promoCodes.map((pc) => (
                          <div
                            key={pc.id}
                            className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-num font-bold text-sm text-[#11110F]">
                                  {pc.code}
                                </span>
                                <span className="font-mono-num px-2 py-0.5 rounded bg-[#11110F] text-[#C8A45D] text-[10px]">
                                  {pc.discountPercent}% OFF
                                </span>
                                {!pc.isActive && (
                                  <span className="text-[10px] text-red-700 font-semibold">
                                    Inactive
                                  </span>
                                )}
                              </div>
                              <div className="text-[#5A5750]">
                                {lang === 'bn' ? pc.descriptionBn : pc.descriptionEn} · Min{' '}
                                {formatBDT(pc.minOrderBDT, lang)} · Used {pc.usedCount}
                                {pc.usageLimit ? `/${pc.usageLimit}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startEditPromoCode(pc)}
                                className="atelier-btn-secondary px-3 py-1.5 text-xs"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePromoCode(pc.id)}
                                aria-label={`Delete ${pc.code}`}
                                className="p-2 text-[#5A5750] hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Promo Funnel Pages */}
                  <form
                    onSubmit={handleCreatePromo}
                    className="atelier-panel border-[#C8A45D]/40 p-6 space-y-4"
                  >
                    <h2 className="font-display text-xl font-semibold text-[#11110F]">
                      Create New Promo Landing Funnel
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
                      <input
                        required
                        placeholder="Campaign Title (BN)"
                        value={newPromoTitleBn}
                        onChange={(e) => setNewPromoTitleBn(e.target.value)}
                        className="atelier-input text-xs py-2"
                      />
                      <input
                        required
                        placeholder="Campaign Title (EN)"
                        value={newPromoTitleEn}
                        onChange={(e) => setNewPromoTitleEn(e.target.value)}
                        className="atelier-input text-xs py-2"
                      />
                      <input
                        placeholder="Funnel Slug (e.g. eid-velvet)"
                        value={newPromoSlug}
                        onChange={(e) => setNewPromoSlug(e.target.value)}
                        className="atelier-input text-xs py-2 font-mono-num"
                      />
                      <select
                        aria-label="Featured Promo Product"
                        value={newPromoProductId}
                        onChange={(e) => setNewPromoProductId(e.target.value)}
                        className="atelier-input text-xs py-2"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.titleEn}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={newPromoPrice}
                          onChange={(e) => setNewPromoPrice(Number(e.target.value))}
                          placeholder="Offer Price"
                          className="atelier-input w-28 text-xs py-2 font-mono-num"
                        />
                        <button type="submit" className="atelier-btn-primary flex-1 px-4 py-2 text-xs">
                          Create Funnel
                        </button>
                      </div>
                    </div>
                  </form>

                  {promoPages.map((pp) => (
                    <div key={pp.id} className="atelier-panel p-6 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Promo Title (BN)
                          </label>
                          <input
                            value={pp.titleBn}
                            onChange={(e) =>
                              setPromoPages((prev) =>
                                prev.map((x) =>
                                  x.id === pp.id ? { ...x, titleBn: e.target.value } : x
                                )
                              )
                            }
                            className="atelier-input text-sm py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Promo Title (EN)
                          </label>
                          <input
                            value={pp.titleEn}
                            onChange={(e) =>
                              setPromoPages((prev) =>
                                prev.map((x) =>
                                  x.id === pp.id ? { ...x, titleEn: e.target.value } : x
                                )
                              )
                            }
                            className="atelier-input text-sm py-2"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Funnel URL Slug (/promo/slug)
                          </label>
                          <input
                            value={pp.slug}
                            onChange={(e) =>
                              setPromoPages((prev) =>
                                prev.map((x) =>
                                  x.id === pp.id ? { ...x, slug: e.target.value } : x
                                )
                              )
                            }
                            className="atelier-input text-xs py-2.5 font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#5A5750] mb-1.5">
                            Offer Price (BDT)
                          </label>
                          <input
                            type="number"
                            value={pp.offerPriceBDT}
                            onChange={(e) =>
                              setPromoPages((prev) =>
                                prev.map((x) =>
                                  x.id === pp.id
                                    ? { ...x, offerPriceBDT: Number(e.target.value) }
                                    : x
                                )
                              )
                            }
                            className="atelier-input text-sm py-2 font-mono-num"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <input
                          placeholder="Subtitle (BN)"
                          value={pp.subtitleBn}
                          onChange={(e) =>
                            setPromoPages((prev) =>
                              prev.map((x) =>
                                x.id === pp.id ? { ...x, subtitleBn: e.target.value } : x
                              )
                            )
                          }
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Subtitle (EN)"
                          value={pp.subtitleEn}
                          onChange={(e) =>
                            setPromoPages((prev) =>
                              prev.map((x) =>
                                x.id === pp.id ? { ...x, subtitleEn: e.target.value } : x
                              )
                            )
                          }
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Video / Offer Caption (BN)"
                          value={pp.promoVideoCaptionBn}
                          onChange={(e) =>
                            setPromoPages((prev) =>
                              prev.map((x) =>
                                x.id === pp.id ? { ...x, promoVideoCaptionBn: e.target.value } : x
                              )
                            )
                          }
                          className="atelier-input text-xs py-2"
                        />
                        <input
                          placeholder="Video / Offer Caption (EN)"
                          value={pp.promoVideoCaptionEn}
                          onChange={(e) =>
                            setPromoPages((prev) =>
                              prev.map((x) =>
                                x.id === pp.id ? { ...x, promoVideoCaptionEn: e.target.value } : x
                              )
                            )
                          }
                          className="atelier-input text-xs py-2"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          placeholder="Hero Image URL"
                          value={pp.heroImageUrl}
                          onChange={(e) =>
                            setPromoPages((prev) =>
                              prev.map((x) =>
                                x.id === pp.id ? { ...x, heroImageUrl: e.target.value } : x
                              )
                            )
                          }
                          className="atelier-input flex-1 min-w-[200px] text-xs py-2 font-mono-num"
                        />
                        <label className="atelier-btn-secondary px-3.5 py-2 text-xs cursor-pointer shrink-0">
                          Upload Hero Image
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void uploadImageFile(f, 'promos', (u) =>
                                  setPromoPages((prev) =>
                                    prev.map((x) =>
                                      x.id === pp.id ? { ...x, heroImageUrl: u } : x
                                    )
                                  )
                                );
                              }
                            }}
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#11110F]/10">
                        <div className="flex flex-wrap items-center gap-4">
                          <label className="flex items-center gap-2 text-xs text-[#11110F] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pp.isPublished}
                              onChange={(e) =>
                                setPromoPages((prev) =>
                                  prev.map((x) =>
                                    x.id === pp.id ? { ...x, isPublished: e.target.checked } : x
                                  )
                                )
                              }
                              className="accent-[#C8A45D]"
                            />
                            <span>Published</span>
                          </label>
                          <a
                            href={`/promo/${encodeURIComponent(pp.slug)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-mono-num text-[#8F6E2C] hover:underline inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>/promo/{pp.slug}</span>
                          </a>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDeletePromo(pp.id)}
                            className="px-3.5 py-2 rounded-lg border border-red-200 text-xs text-red-700 hover:bg-red-50 transition-colors"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await savePromoPageInSupabase(pp);
                                onStorefrontDataChanged();
                                showNotice('Promotional landing page updated.');
                              } catch (err) {
                                setErrorMsg(parseError(err));
                              }
                            }}
                            className="atelier-btn-primary px-4 py-2 text-xs"
                          >
                            Save Funnel Page
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* TAB 6: PAYMENTS CONFIGURATION */}
              {activeTab === 'payments' && cms && (
                <AdminPaymentsSection
                  lang={lang}
                  cms={cms}
                  setCms={setCms}
                  onSaveCms={handleSaveCms}
                  onTransactionsChanged={() => void loadDashboard()}
                />
              )}

              {/* TAB 7: TRACKING & META CAPI */}
              {activeTab === 'tracking' && tracking && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleSaveIntegrations}
                    className="xl:col-span-6 atelier-panel p-6 space-y-4"
                  >
                    <h2 className="font-display text-xl font-semibold text-[#11110F]">
                      GA4, GTM, Stape sGTM, Meta CAPI & TikTok Pixel
                    </h2>
                    <p className="text-xs text-[#5A5750] leading-relaxed">
                      Public Pixel/GA4/GTM IDs sync automatically to storefront scripts and respect
                      customer Privacy preferences (Essential Only & GPC). Server-side tokens remain
                      exclusively in Cloudflare Worker Secrets for SHA-256 PII relay at{' '}
                      <span className="font-mono-num text-[#11110F]">/api/tracking/meta-capi</span>.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          GA4 Measurement ID (G-XXXX)
                        </label>
                        <input
                          value={tracking.ga4MeasurementId}
                          onChange={(e) =>
                            setTracking({ ...tracking, ga4MeasurementId: e.target.value })
                          }
                          placeholder="G-XXXXXXXXXX"
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          GTM Container ID (GTM-XXXX)
                        </label>
                        <input
                          value={tracking.gtmContainerId}
                          onChange={(e) =>
                            setTracking({ ...tracking, gtmContainerId: e.target.value })
                          }
                          placeholder="GTM-XXXXXXX"
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          Stape sGTM Server URL (HTTPS custom tagging subdomain)
                        </label>
                        <input
                          value={tracking.stapeServerUrl}
                          onChange={(e) =>
                            setTracking({ ...tracking, stapeServerUrl: e.target.value })
                          }
                          placeholder="https://sgtm.yourdomain.com"
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          Meta Business ID
                        </label>
                        <input
                          value={tracking.metaBusinessId}
                          onChange={(e) =>
                            setTracking({ ...tracking, metaBusinessId: e.target.value })
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          Meta Pixel ID
                        </label>
                        <input
                          value={tracking.metaPixelId}
                          onChange={(e) =>
                            setTracking({ ...tracking, metaPixelId: e.target.value })
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          TikTok Pixel ID
                        </label>
                        <input
                          value={tracking.tiktokPixelId}
                          onChange={(e) =>
                            setTracking({ ...tracking, tiktokPixelId: e.target.value })
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#5A5750] mb-1.5">
                          Search Console Verification Token
                        </label>
                        <input
                          value={tracking.googleSiteVerification || ''}
                          onChange={(e) =>
                            setTracking({ ...tracking, googleSiteVerification: e.target.value })
                          }
                          placeholder="google-site-verification content"
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                    </div>
                    <div className="space-y-2 pt-1">
                      <label className="flex items-center gap-2 text-xs text-[#11110F] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tracking.metaCapiEnabled}
                          onChange={(e) =>
                            setTracking({ ...tracking, metaCapiEnabled: e.target.checked })
                          }
                          className="accent-[#C8A45D]"
                        />
                        <span>Enable Meta Server-Side Conversion API (CAPI) Deduplication</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[#11110F] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tracking.tiktokAdsEnabled}
                          onChange={(e) =>
                            setTracking({ ...tracking, tiktokAdsEnabled: e.target.checked })
                          }
                          className="accent-[#C8A45D]"
                        />
                        <span>Enable TikTok Pixel Browser Events</span>
                      </label>
                    </div>
                    <button type="submit" className="atelier-btn-primary px-5 py-2.5 text-xs">
                      Save Tracking Settings
                    </button>
                  </form>

                  <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#11110F]/10 pb-3">
                      <h2 className="font-display text-xl font-semibold text-[#11110F]">
                        Meta CAPI Worker Diagnostics
                      </h2>
                      <button
                        type="button"
                        onClick={() => void handleTestCapiRelay()}
                        className="atelier-btn-secondary px-4 py-2 text-xs"
                      >
                        Send Test CAPI Event
                      </button>
                    </div>
                    <p className="text-xs text-[#5A5750] leading-relaxed">
                      Every ViewContent, AddToCart, InitiateCheckout, Search, Lead, and Purchase
                      event fires with a shared <span className="font-mono-num text-[#8F6E2C]">event_id</span>{' '}
                      across GTM dataLayer, GA4, Meta Pixel, TikTok Pixel, and Cloudflare Worker Meta CAPI.
                    </p>
                    {capiTestOutput && (
                      <pre className="p-4 rounded-lg bg-[#11110F] border border-[#C8A45D]/30 text-xs font-mono-num text-[#F3EEE3] whitespace-pre-wrap overflow-x-auto">
                        {capiTestOutput}
                      </pre>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 8: SEO AUDIT & SEARCH CONSOLE */}
              {activeTab === 'seo' && cms && tracking && (
                <AdminSeoSection
                  lang={lang}
                  products={products}
                  categories={categories}
                  cms={cms}
                  tracking={tracking}
                  setTracking={setTracking}
                  onSaveIntegrations={handleSaveIntegrations}
                  onEditProductSeo={handleEditProductSeo}
                />
              )}

              {/* TAB 9: ADMIN ROLES & RBAC */}
              {activeTab === 'admins' && (
                <AdminRolesSection
                  lang={lang}
                  currentUserUid={authUser.uid}
                  currentUserEmail={authUser.email}
                  currentRole={currentAdminRole}
                  adminAccounts={adminAccounts}
                  loadingAdmins={loadingAdmins}
                  busy={adminsBusy}
                  onManageAdmin={handleManageAdminAccount}
                  onRefreshAdmins={handleRefreshAdmins}
                />
              )}

              {/* TAB 10: AGENT A & B STUDIO */}
              {activeTab === 'ai' && agentConfig && (
                <AdminAgentSection
                  lang={lang}
                  agentConfig={agentConfig}
                  setAgentConfig={setAgentConfig}
                  categories={categories}
                  products={products}
                  onSaveAgentConfig={handleSaveIntegrations}
                  onTestWorkerAi={handleTestWorkerAi}
                  onRunAgentCommand={handleRunAgentCommand}
                  pendingApproval={pendingAgentApproval}
                  onCancelPendingApproval={() => setPendingAgentApproval(null)}
                  aiBusy={aiBusy}
                  workerStatusText={workerStatusText}
                  agentCommandOutput={agentCommandOutput}
                  seoTopic={seoTopic}
                  setSeoTopic={setSeoTopic}
                  seoCategoryName={seoCategoryName}
                  setSeoCategoryName={setSeoCategoryName}
                  generatedSeoPack={generatedSeoPack}
                  onGenerateSeoPack={handleGenerateSeoPack}
                  onApplySeoPackToProductForm={handleApplySeoPackToProductForm}
                  onAnalyzeProductImage={handleAnalyzeProductImage}
                  onApplyAnalyzedDraftToProductForm={handleApplyAnalyzedDraftToProductForm}
                  renderingReel={renderingReel}
                  videoUrl={videoUrl}
                  canvasRef={canvasRef}
                  onRenderPromoReel={handleRenderPromoReel}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
