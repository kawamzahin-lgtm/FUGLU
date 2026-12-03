import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  Bot,
  CreditCard,
  Download,
  Edit3,
  FolderPlus,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  Printer,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatBDT,
  getTotalProductStock,
  type AIProviderConfig,
  type AgentAuditLogEntry,
  type AgentPendingApproval,
  type AgentPlatformConfig,
  type Category,
  type ContactInquiry,
  type CustomerPublic,
  type FAQItem,
  type Language,
  type Order,
  type OrderStatus,
  type PaymentVerificationStatus,
  type Product,
  type ProductVariant,
  type PromoPage,
  type SiteCMSConfig,
  type TrackingConfig,
  type TrackingEvent,
} from '../lib/commerce';
import { BrandLogoMark, SectionReveal } from './MotionPrimitives';
import { AdminAgentSection } from './admin/AdminAgentSection';
import { AdminPaymentsSection } from './admin/AdminPaymentsSection';

interface AdminPortalProps {
  lang: Language;
  adminToken: string | null;
  adminName: string | null;
  onAdminAuthenticated: (token: string, name: string) => void;
  onAdminLogout: () => void;
  onStorefrontDataChanged: () => void;
}

type AdminTab = 'orders' | 'cms' | 'catalog' | 'promo' | 'payments' | 'tracking' | 'ai';

const EMPTY_VARIANT = (): ProductVariant => ({
  id: `v-${Math.random().toString(36).slice(2, 7)}`,
  labelBn: 'স্ট্যান্ডার্ড',
  labelEn: 'Standard',
  sku: `FC-${Math.floor(100 + Math.random() * 900)}`,
  stock: 10,
  priceDeltaBDT: 0,
});

export function AdminPortal({
  lang,
  adminToken,
  adminName,
  onAdminAuthenticated,
  onAdminLogout,
  onStorefrontDataChanged,
}: AdminPortalProps) {
  // Auth state
  const [authStatus, setAuthStatus] = useState<{
    hasAdminClaimed: boolean;
    usesEnvPasscode: boolean;
  } | null>(null);
  const [authName, setAuthName] = useState('Fuglu Admin');
  const [authEmail, setAuthEmail] = useState('admin@fuglucollection.com');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [loadingDash, setLoadingDash] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [cms, setCms] = useState<SiteCMSConfig | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promoPages, setPromoPages] = useState<PromoPage[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<CustomerPublic[]>([]);
  const [contactInquiries, setContactInquiries] = useState<ContactInquiry[]>([]);
  const [tracking, setTracking] = useState<TrackingConfig | null>(null);
  const [trackingEvents, setTrackingEvents] = useState<TrackingEvent[]>([]);
  const [aiConfig, setAiConfig] = useState<AIProviderConfig | null>(null);
  const [agentConfig, setAgentConfig] = useState<AgentPlatformConfig | null>(null);
  const [agentAuditLogs, setAgentAuditLogs] = useState<AgentAuditLogEntry[]>([]);
  const [agentApprovals, setAgentApprovals] = useState<AgentPendingApproval[]>([]);
  const [envSecretConfigured, setEnvSecretConfigured] = useState(false);
  const [maskedSecretPreview, setMaskedSecretPreview] = useState('');

  // Category create & inline edit
  const [newCatBn, setNewCatBn] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatDescBn, setNewCatDescBn] = useState('');
  const [newCatDescEn, setNewCatDescEn] = useState('');
  const [newCatImage, setNewCatImage] = useState(
    '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg'
  );
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  // Multi-variant & multi-image Product editor
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodTitleBn, setProdTitleBn] = useState('');
  const [prodTitleEn, setProdTitleEn] = useState('');
  const [prodSubBn, setProdSubBn] = useState('');
  const [prodSubEn, setProdSubEn] = useState('');
  const [prodDescBn, setProdDescBn] = useState('');
  const [prodDescEn, setProdDescEn] = useState('');
  const [prodCatId, setProdCatId] = useState('cat-unstitched');
  const [prodPrice, setProdPrice] = useState(2500);
  const [prodComparePrice, setProdComparePrice] = useState<string>('');
  const [prodSku, setProdSku] = useState('FC-NEW-01');
  const [prodImages, setProdImages] = useState<string[]>([
    '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg',
  ]);
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [prodVariants, setProdVariants] = useState<ProductVariant[]>([EMPTY_VARIANT()]);
  const [prodFeatured, setProdFeatured] = useState(true);
  const [prodIsActive, setProdIsActive] = useState(true);

  // Promo Funnel create form
  const [newPromoTitleBn, setNewPromoTitleBn] = useState('');
  const [newPromoTitleEn, setNewPromoTitleEn] = useState('');
  const [newPromoProductId, setNewPromoProductId] = useState('');
  const [newPromoPrice, setNewPromoPrice] = useState(3900);

  // AI & Agent Studio
  const [aiTopic, setAiTopic] = useState('');
  const [aiMode, setAiMode] = useState<'copy' | 'image_prompt' | 'promo_video_script'>('copy');
  const [aiOutput, setAiOutput] = useState('');
  const [agentCommandOutput, setAgentCommandOutput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [renderingReel, setRenderingReel] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Order Invoice preview
  const [inspectOrder, setInspectOrder] = useState<Order | null>(null);

  function authHeaders(json = true): Record<string, string> {
    const h: Record<string, string> = { 'X-Requested-With': 'FugluSPA' };
    if (json) h['Content-Type'] = 'application/json';
    if (adminToken) h['Authorization'] = `Bearer ${adminToken}`;
    return h;
  }

  useEffect(() => {
    if (!adminToken) {
      fetch('/api/admin/auth/status')
        .then((r) => r.json())
        .then((d) => setAuthStatus(d))
        .catch(() => setAuthStatus({ hasAdminClaimed: false, usesEnvPasscode: false }));
    } else {
      loadDashboard();
    }
  }, [adminToken]);

  async function loadDashboard() {
    if (!adminToken) return;
    setLoadingDash(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: authHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load admin data');
      setCms(data.cms);
      setCategories(data.categories || []);
      setProducts(data.products || []);
      setPromoPages(data.promoPages || []);
      setOrders(data.orders || []);
      setCustomers(data.customers || []);
      setContactInquiries(data.contactInquiries || []);
      setTracking(data.tracking);
      setTrackingEvents(data.trackingEvents || []);
      setAiConfig(data.aiConfig);
      setAgentConfig(data.agentConfig);
      setAgentAuditLogs(data.agentAuditLogs || []);
      setAgentApprovals(data.agentApprovals || []);
      setEnvSecretConfigured(Boolean(data.envSecretConfigured));
      setMaskedSecretPreview(data.maskedSecretPreview || '');
      if (data.categories?.[0]) setProdCatId(data.categories[0].id);
      if (data.products?.[0] && !newPromoProductId) setNewPromoProductId(data.products[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Dashboard load error');
    } finally {
      setLoadingDash(false);
    }
  }

  function showNotice(msg: string) {
    setNotice(msg);
    setErrorMsg('');
    setTimeout(() => setNotice(''), 4500);
  }

  async function handleAdminAuth(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const isSetup = authStatus && !authStatus.usesEnvPasscode && !authStatus.hasAdminClaimed;
      const endpoint = isSetup ? '/api/admin/auth/setup' : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'FugluSPA' },
        body: JSON.stringify({
          name: authName,
          email: authEmail,
          password: authPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Admin login failed');
      onAdminAuthenticated(data.token, data.admin.name);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogoutClick() {
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
      headers: authHeaders(false),
    }).catch(() => {});
    onAdminLogout();
  }

  async function uploadImageFile(file: File, onUploaded: (url: string) => void) {
    if (!adminToken) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/admin/upload', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            dataUrl: reader.result,
            filename: file.name.replace(/\.[^.]+$/, ''),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        onUploaded(data.url);
        showNotice(lang === 'bn' ? 'ফাইল আপলোড সম্পন্ন হয়েছে।' : 'File uploaded successfully.');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveCms(e: FormEvent) {
    e.preventDefault();
    if (!cms || !adminToken) return;
    try {
      const res = await fetch('/api/admin/cms', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(cms),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save CMS');
      setCms(data.cms);
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'ওয়েবসাইট CMS সংরক্ষিত হয়েছে।' : 'Website CMS saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    }
  }

  // ---------- CATEGORIES ----------
  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !newCatBn.trim() || !newCatEn.trim()) return;
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          nameBn: newCatBn,
          nameEn: newCatEn,
          descriptionBn: newCatDescBn,
          descriptionEn: newCatDescEn || newCatDescBn,
          imageUrl: newCatImage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add category');
      setCategories((prev) => [...prev, data.category]);
      setNewCatBn('');
      setNewCatEn('');
      setNewCatDescBn('');
      setNewCatDescEn('');
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'নতুন ক্যাটাগরি যোগ হয়েছে।' : 'Category added.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creating category');
    }
  }

  async function handleSaveEditedCategory(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !editingCat) return;
    try {
      const res = await fetch(`/api/admin/categories/${editingCat.id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(editingCat),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update category');
      setCategories((prev) =>
        prev
          .map((c) => (c.id === editingCat.id ? data.category : c))
          .sort((a, b) => a.sortOrder - b.sortOrder)
      );
      setEditingCat(null);
      onStorefrontDataChanged();
      showNotice(lang === 'bn' ? 'ক্যাটাগরি আপডেট হয়েছে।' : 'Category updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error updating category');
    }
  }

  async function handleDeleteCategory(id: string) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/categories/${id}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (res.ok) {
      setCategories((prev) => prev.filter((c) => c.id !== id));
      onStorefrontDataChanged();
      showNotice('Category removed.');
    }
  }

  // ---------- PRODUCTS (FULL MULTI-VARIANT & MULTI-IMAGE) ----------
  function resetProductForm() {
    setEditingProdId(null);
    setProdTitleBn('');
    setProdTitleEn('');
    setProdSubBn('');
    setProdSubEn('');
    setProdDescBn('');
    setProdDescEn('');
    setProdPrice(2500);
    setProdComparePrice('');
    setProdSku(`FC-${Math.floor(100 + Math.random() * 900)}`);
    setProdImages(['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg']);
    setProdVariants([EMPTY_VARIANT()]);
    setProdFeatured(true);
    setProdIsActive(true);
  }

  function startEditProduct(p: Product) {
    setEditingProdId(p.id);
    setProdTitleBn(p.titleBn);
    setProdTitleEn(p.titleEn);
    setProdSubBn(p.subtitleBn);
    setProdSubEn(p.subtitleEn);
    setProdDescBn(p.descriptionBn);
    setProdDescEn(p.descriptionEn);
    setProdCatId(p.categoryId);
    setProdPrice(p.priceBDT);
    setProdComparePrice(p.compareAtPriceBDT ? String(p.compareAtPriceBDT) : '');
    setProdSku(p.sku);
    setProdImages(
      p.images && p.images.length > 0
        ? [...p.images]
        : ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg']
    );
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
    if (!adminToken || !prodTitleBn.trim() || !prodTitleEn.trim()) return;
    const validVariants = prodVariants.filter((v) => v.labelEn.trim() || v.labelBn.trim());
    if (validVariants.length === 0) {
      setErrorMsg('Product must have at least one variant.');
      return;
    }

    const payload = {
      categoryId: prodCatId,
      titleBn: prodTitleBn,
      titleEn: prodTitleEn,
      subtitleBn: prodSubBn,
      subtitleEn: prodSubEn,
      descriptionBn: prodDescBn,
      descriptionEn: prodDescEn,
      sku: prodSku,
      priceBDT: Number(prodPrice),
      compareAtPriceBDT: prodComparePrice ? Number(prodComparePrice) : undefined,
      images: prodImages,
      variants: validVariants.map((v) => ({
        ...v,
        stock: Math.max(0, Number(v.stock) || 0),
        priceDeltaBDT: Number(v.priceDeltaBDT) || 0,
      })),
      featured: prodFeatured,
      isActive: prodIsActive,
    };

    try {
      const url = editingProdId ? `/api/admin/products/${editingProdId}` : '/api/admin/products';
      const method = editingProdId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Product save failed');
      if (editingProdId) {
        setProducts((prev) => prev.map((x) => (x.id === editingProdId ? data.product : x)));
      } else {
        setProducts((prev) => [data.product, ...prev]);
      }
      resetProductForm();
      onStorefrontDataChanged();
      showNotice(
        lang === 'bn' ? 'প্রোডাক্ট সংরক্ষিত হয়েছে।' : 'Product saved with all variants & images.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error saving product');
    }
  }

  async function handleDeleteProduct(id: string) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/products/${id}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (res.ok) {
      setProducts((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Product deleted.');
    }
  }

  // ---------- PROMO PAGES ----------
  async function handleCreatePromo(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !newPromoTitleBn.trim() || !newPromoTitleEn.trim() || !newPromoProductId)
      return;
    const res = await fetch('/api/admin/promo-pages', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        titleBn: newPromoTitleBn,
        titleEn: newPromoTitleEn,
        productId: newPromoProductId,
        offerPriceBDT: Number(newPromoPrice) || 3500,
        benefitsBn: ['সারা দেশে দ্রুত ডেলিভারি', 'অরিজিনাল মানের গ্যারান্টি'],
        benefitsEn: ['Fast nationwide delivery', 'Authentic atelier quality guarantee'],
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setPromoPages((prev) => [data.promoPage, ...prev]);
      setNewPromoTitleBn('');
      setNewPromoTitleEn('');
      onStorefrontDataChanged();
      showNotice('Promo funnel created.');
    } else {
      setErrorMsg(data.error || 'Failed to create promo page');
    }
  }

  async function handleDeletePromo(id: string) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/promo-pages/${id}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (res.ok) {
      setPromoPages((prev) => prev.filter((p) => p.id !== id));
      onStorefrontDataChanged();
      showNotice('Promo funnel deleted.');
    }
  }

  // ---------- ORDERS & INQUIRIES ----------
  async function handleOrderUpdate(
    orderId: string,
    patch: { status?: OrderStatus; paymentVerificationStatus?: PaymentVerificationStatus }
  ) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (res.ok) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      showNotice('Order updated.');
    } else {
      setErrorMsg(data.error || 'Failed to update order');
    }
  }

  async function handleInquiryStatus(id: string, status: ContactInquiry['status']) {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/inquiries/${id}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok) {
      setContactInquiries((prev) => prev.map((i) => (i.id === id ? data.inquiry : i)));
      showNotice('Inquiry status updated.');
    }
  }

  function handleExportOrdersCsv() {
    const headers = [
      'OrderNumber',
      'CustomerName',
      'Phone',
      'City',
      'PaymentMethod',
      'PaymentVerification',
      'Status',
      'TotalBDT',
      'CreatedAt',
    ];
    const rows = orders.map((o) => [
      o.orderNumber,
      `"${o.customerName.replace(/"/g, '""')}"`,
      `"${o.customerPhone}"`,
      `"${o.city.replace(/"/g, '""')}"`,
      o.paymentMethod,
      o.paymentVerificationStatus || 'pending_cod',
      o.status,
      String(o.totalBDT),
      o.createdAt,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fuglu-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---------- TRACKING & AI ----------
  async function handleSaveTracking(e: FormEvent) {
    e.preventDefault();
    if (!tracking || !adminToken) return;
    const res = await fetch('/api/admin/tracking', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(tracking),
    });
    const data = await res.json();
    if (res.ok) {
      setTracking(data.tracking);
      onStorefrontDataChanged();
      showNotice('Tracking configuration saved.');
    } else {
      setErrorMsg(data.error || 'Failed to save tracking');
    }
  }

  async function handleSaveAiConfig(e: FormEvent) {
    e.preventDefault();
    if (!aiConfig || !adminToken) return;
    const res = await fetch('/api/admin/ai-config', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(aiConfig),
    });
    const data = await res.json();
    if (res.ok) {
      setAiConfig(data.aiConfig);
      setEnvSecretConfigured(Boolean(data.envSecretConfigured));
      setMaskedSecretPreview(data.maskedSecretPreview || '');
      onStorefrontDataChanged();
      showNotice('AI provider configuration saved.');
    } else {
      setErrorMsg(data.error || 'Failed to save AI configuration');
    }
  }

  async function handleTestAiConnection() {
    if (!adminToken) return;
    setAiBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/ai/test', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ lang }),
      });
      const data = await res.json();
      if (data.aiConfig) setAiConfig(data.aiConfig);
      if (!res.ok) throw new Error(data.error || 'Test failed');
      setAiOutput(`[Connected: ${data.provider} / ${data.model}]\n${data.text}`);
      showNotice('AI provider connection verified.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI connection test failed');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleSaveAgentConfig(e: FormEvent) {
    e.preventDefault();
    if (!agentConfig || !adminToken) return;
    const res = await fetch('/api/admin/agent-config', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(agentConfig),
    });
    const data = await res.json();
    if (res.ok) {
      setAgentConfig(data.agentConfig);
      onStorefrontDataChanged();
      showNotice('Agent governance & permissions saved.');
    } else {
      setErrorMsg(data.error || 'Failed to save agent configuration');
    }
  }

  async function handleRunAgentTool(toolName: string, args?: Record<string, unknown>) {
    if (!adminToken) return;
    setAiBusy(true);
    try {
      const res = await fetch('/api/admin/agent-a/tool', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ toolName, args: args || {} }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent tool error');
      if (data.agentAuditLogs) setAgentAuditLogs(data.agentAuditLogs);
      if (data.agentApprovals) setAgentApprovals(data.agentApprovals);
      if (data.products) setProducts(data.products);
      if (data.orders) setOrders(data.orders);
      if (data.cms) setCms(data.cms);
      setAgentCommandOutput(
        `[${data.status.toUpperCase()}] ${data.message}${data.data ? '\n' + JSON.stringify(data.data, null, 2) : ''}`
      );
      onStorefrontDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Agent execution error');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleRunAgentCommand(instruction: string) {
    if (!adminToken || !instruction.trim()) return;
    setAiBusy(true);
    try {
      const res = await fetch('/api/admin/agent-a/command', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ instruction, lang }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent command failed');
      if (data.agentAuditLogs) setAgentAuditLogs(data.agentAuditLogs);
      if (data.agentApprovals) setAgentApprovals(data.agentApprovals);
      if (data.products) setProducts(data.products);
      if (data.orders) setOrders(data.orders);
      if (data.cms) setCms(data.cms);
      setAgentCommandOutput(
        `[${data.status.toUpperCase()}] ${data.message}${data.data ? '\n' + JSON.stringify(data.data, null, 2) : ''}`
      );
      onStorefrontDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Agent command failed');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleApprovalDecision(approvalId: string, decision: 'approved' | 'rejected') {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/agent-a/approvals/${approvalId}/decision`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.agentAuditLogs) setAgentAuditLogs(data.agentAuditLogs);
      if (data.agentApprovals) setAgentApprovals(data.agentApprovals);
      if (data.products) setProducts(data.products);
      if (data.orders) setOrders(data.orders);
      if (data.cms) setCms(data.cms);
      onStorefrontDataChanged();
      showNotice(data.message || `Approval ${decision}.`);
    } else {
      setErrorMsg(data.error || 'Failed to resolve approval');
    }
  }

  async function handleGenerateAiCopy(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !aiTopic.trim()) return;
    setAiBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/ai/generate-copy', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          mode: aiMode,
          topic: aiTopic,
          categoryName: categories[0]?.nameEn || 'Luxury Boutique',
          lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI generation failed');
      setAiOutput(data.text);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI generation failed');
    } finally {
      setAiBusy(false);
    }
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
        ctx.fillStyle = '#0B1211';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const zoom = 1 + progress * 0.08;
        const w = canvas.width * zoom;
        const h = canvas.height * zoom;
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

        const grad = ctx.createLinearGradient(0, canvas.height * 0.45, 0, canvas.height);
        grad.addColorStop(0, 'rgba(11,18,17,0)');
        grad.addColorStop(1, 'rgba(11,18,17,0.92)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#CE8B73';
        ctx.font = '600 18px sans-serif';
        ctx.fillText('FUGLU COLLECTION · ATELIER REEL', 36, canvas.height - 96);

        ctx.fillStyle = '#F4EFE6';
        ctx.font = '600 28px serif';
        ctx.fillText(product.titleEn.slice(0, 38), 36, canvas.height - 58);

        ctx.fillStyle = '#CE8B73';
        ctx.font = '600 22px monospace';
        ctx.fillText(`BDT ${product.priceBDT.toLocaleString()}`, 36, canvas.height - 24);

        await new Promise((r) => setTimeout(r, 40));
      }
      recorder.stop();
      const url = await donePromise;
      setVideoUrl(url);
      showNotice(lang === 'bn' ? 'প্রমোশনাল ভিডিও রিল তৈরি হয়েছে!' : 'Promo video reel rendered!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reel render failed');
    } finally {
      setRenderingReel(false);
    }
  }

  const lowStockCount = useMemo(
    () => products.filter((p) => getTotalProductStock(p) <= 5).length,
    [products]
  );

  const pendingApprovalsCount = useMemo(
    () => agentApprovals.filter((a) => a.status === 'pending').length,
    [agentApprovals]
  );

  // ---------- UNAUTHENTICATED ADMIN GATE ----------
  if (!adminToken) {
    const isFirstRunSetup = Boolean(
      authStatus && !authStatus.usesEnvPasscode && !authStatus.hasAdminClaimed
    );

    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <SectionReveal>
          <div className="atelier-panel atelier-surface-glow border-[#CE8B73]/30 p-7 sm:p-8 space-y-6 atelier-card-shadow">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] text-[#CE8B73] uppercase tracking-[0.2em] font-sans-ui">
                <ShieldCheck className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সেপারেটেড অ্যাডমিন CMS' : 'Dedicated Admin CMS Gate'}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4EFE6]">
                {isFirstRunSetup
                  ? lang === 'bn'
                    ? 'প্রথমবার অ্যাডমিন অ্যাকাউন্ট সেটআপ করুন'
                    : 'Claim First-Run Admin Account'
                  : lang === 'bn'
                    ? 'অ্যাডমিন CMS লগইন'
                    : 'Admin CMS Sign In'}
              </h1>
              <p className="text-xs text-[#A9A297] leading-relaxed">
                {isFirstRunSetup
                  ? lang === 'bn'
                    ? 'ওয়েবসাইটের লোগো, ক্যাটাগরি, প্রোডাক্ট, পেমেন্ট ও AI নিয়ন্ত্রণের জন্য আপনার অ্যাডমিন অ্যাকাউন্ট সেট করুন।'
                    : 'Create your private Admin CMS credentials to manage brand assets, categories, products, payments, and AI providers.'
                  : lang === 'bn'
                    ? 'কাস্টমার লগইন থেকে সম্পূর্ণ আলাদা অ্যাডমিন সেশনে প্রবেশ করুন।'
                    : 'Sign in with your administrator credentials to unlock full-site CMS controls.'}
              </p>
            </div>

            {authError && (
              <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-400/30 text-xs text-red-200">
                {authError}
              </div>
            )}

            <form onSubmit={handleAdminAuth} className="space-y-4">
              {isFirstRunSetup && (
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="adm-name">
                    Admin Name
                  </label>
                  <input
                    id="adm-name"
                    required
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    className="atelier-input"
                  />
                </div>
              )}

              {(!authStatus?.usesEnvPasscode || authStatus?.hasAdminClaimed) && (
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="adm-email">
                    Admin Email
                  </label>
                  <input
                    id="adm-email"
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    className="atelier-input"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="adm-pass">
                  {authStatus?.usesEnvPasscode && !authStatus?.hasAdminClaimed
                    ? 'Admin Passcode'
                    : 'Password (min 6 chars)'}
                </label>
                <input
                  id="adm-pass"
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="atelier-input"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="atelier-btn-primary w-full py-3 text-sm disabled:opacity-50"
              >
                {authLoading
                  ? '...'
                  : isFirstRunSetup
                    ? lang === 'bn'
                      ? 'অ্যাডমিন অ্যাকাউন্ট তৈরি করুন'
                      : 'Claim Admin & Enter CMS'
                    : lang === 'bn'
                      ? 'অ্যাডমিন প্যানেলে প্রবেশ করুন'
                      : 'Enter Admin CMS'}
              </button>
            </form>
          </div>
        </SectionReveal>
      </div>
    );
  }

  const totalRevenue = orders.reduce((s, o) => s + o.totalBDT, 0);

  const tabs: {
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    {
      id: 'orders',
      label: lang === 'bn' ? 'অর্ডার, ক্রেতা ও ইনবক্স' : 'Orders & Inbox',
      icon: LayoutDashboard,
      count: orders.length,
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
      label: lang === 'bn' ? 'প্রমো ফানেল' : 'Promo Funnels',
      icon: Sparkles,
      count: promoPages.length,
    },
    {
      id: 'payments',
      label: lang === 'bn' ? 'পেমেন্ট গেটওয়ে' : 'Payment Config',
      icon: CreditCard,
    },
    {
      id: 'tracking',
      label: lang === 'bn' ? 'পিক্সেল ও ট্র্যাকিং' : 'Meta / GTM / TikTok',
      icon: Activity,
    },
    {
      id: 'ai',
      label: lang === 'bn' ? 'AI ও এজেন্ট স্টুডিও' : 'AI & Agents',
      icon: Bot,
      count: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Admin Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#F4EFE6]/12">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.2em] text-[#CE8B73] font-sans-ui">
            Fuglu Collection · Independent Full-Site CMS & Operations
          </div>
          <h1 className="font-display text-2xl md:text-3xl font-semibold text-[#F4EFE6]">
            {lang === 'bn' ? 'অ্যাডমিন কন্ট্রোল সেন্টার' : 'Atelier Admin Studio'}{' '}
            <span className="text-[#A9A297] font-normal text-lg md:text-xl">({adminName})</span>
          </h1>
        </div>
        <button
          type="button"
          onClick={handleLogoutClick}
          className="atelier-btn-secondary px-4 py-2 text-xs flex items-center gap-2"
        >
          <LogOut className="w-3.5 h-3.5 text-[#CE8B73]" />
          <span>{lang === 'bn' ? 'অ্যাডমিন লগআউট' : 'Sign Out Admin'}</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg bg-[#CE8B73]/15 border border-[#CE8B73]/40 text-sm text-[#F4EFE6]">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-950/60 border border-red-400/35 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Mobile & Tablet Horizontal Scrollable Tabs */}
      <div className="lg:hidden flex overflow-x-auto gap-2 pb-2 border-b border-[#F4EFE6]/10">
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
                  ? 'bg-[#CE8B73] border-[#CE8B73] text-[#0B1211] font-semibold'
                  : 'bg-[#121C1A] border-[#F4EFE6]/10 text-[#A9A297] hover:text-[#F4EFE6]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`font-mono-num text-[10px] ${
                    active ? 'text-[#0B1211]/80' : 'text-[#CE8B73]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Desktop SaaS Layout: Sticky Sidebar + Main Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-7 items-start">
        <aside className="hidden lg:block sticky top-24 space-y-4">
          <nav
            aria-label="Admin workspace navigation"
            className="atelier-panel p-2.5 space-y-1"
          >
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
                      ? 'bg-[#CE8B73]/15 border-[#CE8B73]/45 text-[#F4EFE6] font-semibold'
                      : 'border-transparent text-[#A9A297] hover:text-[#F4EFE6] hover:bg-[#172422]/60'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#CE8B73]' : 'text-[#A9A297]'
                      }`}
                    />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {typeof tab.count === 'number' && (
                    <span className="font-mono-num text-[11px] text-[#CE8B73] shrink-0">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Store Snapshot */}
          <div className="atelier-panel p-4 space-y-2.5 text-xs">
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
              Live Snapshot
            </div>
            <div className="flex justify-between text-[#A9A297]">
              <span>Orders</span>
              <span className="font-mono-num text-[#F4EFE6]">{orders.length}</span>
            </div>
            <div className="flex justify-between text-[#A9A297]">
              <span>Low Stock (&le;5)</span>
              <span className="font-mono-num text-amber-300">{lowStockCount}</span>
            </div>
            <div className="flex justify-between text-[#A9A297]">
              <span>Inquiries</span>
              <span className="font-mono-num text-[#F4EFE6]">{contactInquiries.length}</span>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-8">
          {loadingDash ? (
            <div className="py-16 text-center text-sm text-[#A9A297] atelier-panel">
              Loading Admin CMS...
            </div>
          ) : (
            <>
              {/* TAB 1: ORDERS, REPORTS, CUSTOMERS & INQUIRIES */}
              {activeTab === 'orders' && (
                <div className="space-y-8">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                        Total Sales
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#CE8B73]">
                        {formatBDT(totalRevenue, lang)}
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                        Total Orders
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#F4EFE6]">
                        {orders.length}
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                        Active Products / Low Stock
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#F4EFE6]">
                        {products.length}{' '}
                        <span className="text-sm text-amber-300">({lowStockCount} low)</span>
                      </div>
                    </div>
                    <div className="atelier-panel p-5 space-y-1.5">
                      <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                        Customers / Inquiries
                      </div>
                      <div className="font-mono-num text-2xl font-semibold text-[#F4EFE6]">
                        {customers.length} / {contactInquiries.length}
                      </div>
                    </div>
                  </div>

                  {/* Orders Header + CSV Export */}
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-2xl font-semibold text-[#F4EFE6]">
                        Order Fulfillment Queue
                      </h2>
                      <button
                        type="button"
                        onClick={handleExportOrdersCsv}
                        className="atelier-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-2"
                      >
                        <Download className="w-3.5 h-3.5 text-[#CE8B73]" />
                        <span>Export Orders CSV</span>
                      </button>
                    </div>

                    <div className="atelier-panel overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-[#0B1211] text-[11px] uppercase tracking-wider text-[#A9A297] border-b border-[#F4EFE6]/10">
                          <tr>
                            <th className="text-left px-4 py-3.5">Order #</th>
                            <th className="text-left px-4 py-3.5">Customer</th>
                            <th className="text-left px-4 py-3.5">Payment & Verification</th>
                            <th className="text-right px-4 py-3.5">Total</th>
                            <th className="text-left px-4 py-3.5">Order Status</th>
                            <th className="text-right px-4 py-3.5">Invoice</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F4EFE6]/10">
                          {orders.map((ord) => (
                            <tr key={ord.id} className="hover:bg-[#0B1211]/45 transition-colors">
                              <td className="px-4 py-3.5 font-mono-num text-[#CE8B73] whitespace-nowrap">
                                {ord.orderNumber}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="text-[#F4EFE6] font-medium">{ord.customerName}</div>
                                <div className="text-xs text-[#A9A297] font-mono-num">
                                  {ord.customerPhone} · {ord.city}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-xs space-y-1.5">
                                <div className="uppercase text-[#F4EFE6] font-mono-num">
                                  {ord.paymentMethod}
                                  {ord.paymentReference ? ` · ${ord.paymentReference}` : ''}
                                </div>
                                <select
                                  aria-label={`Payment verification for ${ord.orderNumber}`}
                                  value={ord.paymentVerificationStatus || 'pending_cod'}
                                  onChange={(e) =>
                                    handleOrderUpdate(ord.id, {
                                      paymentVerificationStatus: e.target
                                        .value as PaymentVerificationStatus,
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-[#0B1211] border border-[#F4EFE6]/15 text-[11px] text-[#A9A297] focus:outline-none focus:border-[#CE8B73]"
                                >
                                  <option value="pending_cod">COD Upon Delivery</option>
                                  <option value="manual_unverified">Manual Unverified</option>
                                  <option value="gateway_not_integrated">
                                    Gateway Not Integrated
                                  </option>
                                  <option value="verified">Verified Paid</option>
                                </select>
                              </td>
                              <td className="px-4 py-3.5 text-right font-mono-num font-medium text-[#F4EFE6] whitespace-nowrap">
                                {formatBDT(ord.totalBDT, lang)}
                              </td>
                              <td className="px-4 py-3.5">
                                <select
                                  aria-label={`Order status for ${ord.orderNumber}`}
                                  value={ord.status}
                                  onChange={(e) =>
                                    handleOrderUpdate(ord.id, {
                                      status: e.target.value as OrderStatus,
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-md bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="confirmed">Confirmed</option>
                                  <option value="shipped">Shipped</option>
                                  <option value="delivered">Delivered</option>
                                  <option value="cancelled">Cancelled</option>
                                </select>
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setInspectOrder(ord)}
                                  className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                                >
                                  <Printer className="w-3.5 h-3.5 text-[#CE8B73]" />
                                  <span>Invoice</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {inspectOrder && (
                    <div className="bg-[#0B1211] border border-[#CE8B73]/35 rounded-xl p-6 space-y-4 atelier-card-shadow">
                      <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-3">
                        <h3 className="font-display text-xl text-[#F4EFE6]">
                          Invoice · <span className="font-mono-num">{inspectOrder.orderNumber}</span>
                        </h3>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="atelier-btn-primary px-3.5 py-1.5 text-xs"
                          >
                            Print
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectOrder(null)}
                            className="atelier-btn-secondary px-3.5 py-1.5 text-xs"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                      <div className="text-xs text-[#A9A297]">
                        {inspectOrder.customerName} · {inspectOrder.customerPhone} ·{' '}
                        {inspectOrder.address}, {inspectOrder.city}
                      </div>
                      <div className="divide-y divide-[#F4EFE6]/10 text-xs">
                        {inspectOrder.items.map((it, i) => (
                          <div key={i} className="py-2.5 flex justify-between">
                            <span className="text-[#F4EFE6]">
                              {it.titleEn} ({it.variantLabel}) × {it.quantity}
                            </span>
                            <span className="font-mono-num text-[#F4EFE6]">
                              {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="text-right font-mono-num text-sm font-semibold text-[#CE8B73] pt-2 border-t border-[#F4EFE6]/10">
                        Total: {formatBDT(inspectOrder.totalBDT, lang)} (Delivery:{' '}
                        {formatBDT(inspectOrder.deliveryFeeBDT, lang)})
                      </div>
                    </div>
                  )}

                  {/* Customer Directory + Contact Inquiries */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="atelier-panel p-6 space-y-4">
                      <h3 className="font-display text-xl font-semibold text-[#F4EFE6]">
                        Registered Customers ({customers.length})
                      </h3>
                      {customers.length === 0 ? (
                        <p className="text-xs text-[#A9A297]">
                          No customer accounts registered yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#F4EFE6]/10 text-xs max-h-72 overflow-y-auto pr-1">
                          {customers.map((c) => (
                            <div key={c.id} className="py-3 flex justify-between gap-3">
                              <div>
                                <div className="text-[#F4EFE6] font-medium">{c.name}</div>
                                <div className="text-[#A9A297]">{c.email}</div>
                              </div>
                              <div className="text-right font-mono-num text-[#A9A297]">
                                <div>{c.phone || '—'}</div>
                                <div>{c.defaultCity || '—'}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="atelier-panel p-6 space-y-4">
                      <h3 className="font-display text-xl font-semibold text-[#F4EFE6]">
                        Customer Contact Inbox ({contactInquiries.length})
                      </h3>
                      {contactInquiries.length === 0 ? (
                        <p className="text-xs text-[#A9A297]">
                          Messages submitted on the Contact page appear here.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#F4EFE6]/10 text-xs max-h-72 overflow-y-auto pr-1">
                          {contactInquiries.map((inq) => (
                            <div key={inq.id} className="py-3 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[#F4EFE6] font-medium">
                                  {inq.name}{' '}
                                  <span className="text-[#CE8B73]">
                                    ({inq.contact || 'No contact'})
                                  </span>
                                </span>
                                <select
                                  aria-label={`Inquiry status for ${inq.name}`}
                                  value={inq.status}
                                  onChange={(e) =>
                                    handleInquiryStatus(
                                      inq.id,
                                      e.target.value as ContactInquiry['status']
                                    )
                                  }
                                  className="px-2 py-1 rounded bg-[#0B1211] border border-[#F4EFE6]/15 text-[11px] text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
                                >
                                  <option value="new">New</option>
                                  <option value="reviewed">Reviewed</option>
                                  <option value="resolved">Resolved</option>
                                </select>
                              </div>
                              <p className="text-[#A9A297] leading-relaxed">{inq.message}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: FULL-SITE BRAND, LOGO, STORY, CONTACT, PAGES & FAQ CMS */}
              {activeTab === 'cms' && cms && (
                <form onSubmit={handleSaveCms} className="space-y-8">
                  <div className="atelier-panel p-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4EFE6]/10 pb-4">
                      <div>
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                          01 · Brand Identity
                        </div>
                        <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                          {lang === 'bn'
                            ? 'ব্র্যান্ড আইডেন্টিটি ও সার্কুলার লোগো'
                            : 'Brand Identity & Circular Logo Area'}
                        </h2>
                      </div>
                      <BrandLogoMark
                        logoImageUrl={cms.logoImageUrl}
                        brandName={cms.brandNameEn}
                        logoText={cms.logoText}
                        size="lg"
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Brand Name (BN)
                        </label>
                        <input
                          value={cms.brandNameBn}
                          onChange={(e) => setCms({ ...cms, brandNameBn: e.target.value })}
                          className="atelier-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Brand Name (EN)
                        </label>
                        <input
                          value={cms.brandNameEn}
                          onChange={(e) => setCms({ ...cms, brandNameEn: e.target.value })}
                          className="atelier-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Circular Monogram Fallback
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Logo Image / SVG URL (Circular Header Slot)
                        </label>
                        <input
                          value={cms.logoImageUrl}
                          onChange={(e) => setCms({ ...cms, logoImageUrl: e.target.value })}
                          placeholder="/uploads/brand-logo.svg"
                          className="atelier-input font-mono-num text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#CE8B73]/50 text-xs text-[#F4EFE6] cursor-pointer hover:bg-[#CE8B73]/10 transition-colors">
                          <Upload className="w-4 h-4 text-[#CE8B73]" />
                          <span>Upload Logo (PNG / SVG / WebP)</span>
                          <input
                            type="file"
                            accept="image/*,.svg"
                            className="hidden"
                            onChange={(e: ChangeEvent<HTMLInputElement>) => {
                              const f = e.target.files?.[0];
                              if (f)
                                uploadImageFile(f, (url) => setCms({ ...cms, logoImageUrl: url }));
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

                  {/* Hero, Story & Delivery */}
                  <div className="atelier-panel p-6 space-y-5">
                    <div className="border-b border-[#F4EFE6]/10 pb-3">
                      <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                        02 · Storefront Hero & Shipping
                      </div>
                      <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                        Hero, Story & Delivery Rules
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Announcement (BN)
                        </label>
                        <input
                          value={cms.announcementBn}
                          onChange={(e) => setCms({ ...cms, announcementBn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Announcement (EN)
                        </label>
                        <input
                          value={cms.announcementEn}
                          onChange={(e) => setCms({ ...cms, announcementEn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Hero Headline (BN)
                        </label>
                        <input
                          value={cms.heroTitleBn}
                          onChange={(e) => setCms({ ...cms, heroTitleBn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Hero Headline (EN)
                        </label>
                        <input
                          value={cms.heroTitleEn}
                          onChange={(e) => setCms({ ...cms, heroTitleEn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Hero CTA (BN / EN)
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
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <label className="block text-xs text-[#A9A297] mb-1.5">
                            Hero Image URL
                          </label>
                          <input
                            value={cms.heroImageUrl}
                            onChange={(e) => setCms({ ...cms, heroImageUrl: e.target.value })}
                            className="atelier-input text-xs py-2 font-mono-num"
                          />
                        </div>
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#CE8B73]/50 text-xs text-[#F4EFE6] cursor-pointer hover:bg-[#CE8B73]/10">
                          <Upload className="w-3.5 h-3.5 text-[#CE8B73]" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e: ChangeEvent<HTMLInputElement>) => {
                              const f = e.target.files?.[0];
                              if (f)
                                uploadImageFile(f, (url) => setCms({ ...cms, heroImageUrl: url }));
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#F4EFE6]/10">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Brand Story (BN)
                        </label>
                        <textarea
                          rows={2}
                          value={cms.storyBodyBn}
                          onChange={(e) => setCms({ ...cms, storyBodyBn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Brand Story (EN)
                        </label>
                        <textarea
                          rows={2}
                          value={cms.storyBodyEn}
                          onChange={(e) => setCms({ ...cms, storyBodyEn: e.target.value })}
                          className="atelier-input text-xs py-2"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[#F4EFE6]/10">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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

                  {/* Social, Contact, Static Pages & FAQ CRUD */}
                  <div className="atelier-panel p-6 space-y-5">
                    <div className="border-b border-[#F4EFE6]/10 pb-3">
                      <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                        03 · Contact, Social & FAQ
                      </div>
                      <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                        Contact Details, Social Links & Static Pages
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">Address (BN)</label>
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">Address (EN)</label>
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

                    {/* FAQ Manager */}
                    <div className="pt-4 border-t border-[#F4EFE6]/10 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#CE8B73]">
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
                          className="px-3 py-1.5 rounded-lg border border-[#CE8B73]/50 text-xs text-[#CE8B73] hover:bg-[#CE8B73]/10 inline-flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add FAQ</span>
                        </button>
                      </div>
                      <div className="space-y-3">
                        {cms.pages.faqItems.map((faq, idx) => (
                          <div
                            key={faq.id}
                            className="p-3.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 space-y-2.5"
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
                                className="px-2.5 py-2 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
                              />
                              <input
                                value={faq.questionEn}
                                placeholder="Question (EN)"
                                onChange={(e) => {
                                  const next = [...cms.pages.faqItems];
                                  next[idx] = { ...faq, questionEn: e.target.value };
                                  setCms({ ...cms, pages: { ...cms.pages, faqItems: next } });
                                }}
                                className="px-2.5 py-2 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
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
                                className="px-2.5 py-2 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-xs text-[#A9A297] focus:outline-none focus:border-[#CE8B73]"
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
                                  className="flex-1 px-2.5 py-2 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-xs text-[#A9A297] focus:outline-none focus:border-[#CE8B73]"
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
                                  className="p-2 text-[#A9A297] hover:text-red-400 transition-colors"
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

                  <div className="flex justify-end">
                    <button type="submit" className="atelier-btn-primary px-7 py-3 text-sm">
                      {lang === 'bn' ? 'সব CMS পরিবর্তন সংরক্ষণ করুন' : 'Save Full-Site CMS Changes'}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: CATEGORIES & MULTI-VARIANT PRODUCTS */}
              {activeTab === 'catalog' && (
                <div className="space-y-10">
                  {/* Category Management */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={editingCat ? handleSaveEditedCategory : handleCreateCategory}
                      className="xl:col-span-5 atelier-panel p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-3">
                        <h2 className="font-display text-xl font-semibold text-[#F4EFE6] flex items-center gap-2">
                          <FolderPlus className="w-5 h-5 text-[#CE8B73]" />
                          <span>{editingCat ? 'Edit Category' : 'Add Category'}</span>
                        </h2>
                        {editingCat && (
                          <button
                            type="button"
                            onClick={() => setEditingCat(null)}
                            className="text-xs text-[#A9A297] hover:text-[#F4EFE6] underline"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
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
                        placeholder="Description (Bengali)"
                        value={editingCat ? editingCat.descriptionBn : newCatDescBn}
                        onChange={(e) =>
                          editingCat
                            ? setEditingCat({ ...editingCat, descriptionBn: e.target.value })
                            : setNewCatDescBn(e.target.value)
                        }
                        className="atelier-input"
                      />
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
                        <label className="px-3.5 py-2 rounded-lg border border-[#CE8B73]/50 text-xs text-[#F4EFE6] cursor-pointer shrink-0 hover:bg-[#CE8B73]/10 transition-colors">
                          Upload
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f)
                                uploadImageFile(f, (u) =>
                                  editingCat
                                    ? setEditingCat({ ...editingCat, imageUrl: u })
                                    : setNewCatImage(u)
                                );
                            }}
                          />
                        </label>
                      </div>
                      <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
                        {editingCat ? 'Save Category Changes' : 'Add Category'}
                      </button>
                    </form>

                    <div className="xl:col-span-7 atelier-panel p-6 space-y-4">
                      <h2 className="font-display text-xl font-semibold text-[#F4EFE6] border-b border-[#F4EFE6]/10 pb-3">
                        Categories ({categories.length})
                      </h2>
                      <div className="space-y-2.5">
                        {categories.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={c.imageUrl}
                                alt={c.nameEn}
                                className="w-12 h-12 rounded-md object-cover shrink-0 border border-[#F4EFE6]/10"
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-[#F4EFE6] truncate">
                                  {c.nameBn} / {c.nameEn}
                                </div>
                                <div className="text-xs text-[#A9A297] font-mono-num">
                                  {c.slug}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setEditingCat(c)}
                                aria-label={`Edit ${c.nameEn}`}
                                className="p-2 text-[#A9A297] hover:text-[#CE8B73] transition-colors"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(c.id)}
                                aria-label={`Delete ${c.nameEn}`}
                                className="p-2 text-[#A9A297] hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Multi-Variant & Multi-Image Product Manager */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    <form
                      onSubmit={handleSaveProduct}
                      className="xl:col-span-6 atelier-panel p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-[#F4EFE6]/10 pb-3">
                        <h2 className="font-display text-xl font-semibold text-[#F4EFE6] flex items-center gap-2">
                          <Plus className="w-5 h-5 text-[#CE8B73]" />
                          <span>
                            {editingProdId
                              ? 'Edit Product (Full Variants & Gallery)'
                              : 'Add New Product'}
                          </span>
                        </h2>
                        {editingProdId && (
                          <button
                            type="button"
                            onClick={resetProductForm}
                            className="text-xs text-[#A9A297] hover:text-[#F4EFE6] underline"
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

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <select
                          aria-label="Product Category"
                          value={prodCatId}
                          onChange={(e) => setProdCatId(e.target.value)}
                          className="col-span-2 atelier-input text-xs py-2"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nameBn} ({c.nameEn})
                            </option>
                          ))}
                        </select>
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
                      </div>

                      <div className="grid grid-cols-3 gap-3 items-center text-xs text-[#F4EFE6]">
                        <input
                          placeholder="Base SKU"
                          value={prodSku}
                          onChange={(e) => setProdSku(e.target.value)}
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodFeatured}
                            onChange={(e) => setProdFeatured(e.target.checked)}
                            className="accent-[#CE8B73]"
                          />
                          <span>Featured</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={prodIsActive}
                            onChange={(e) => setProdIsActive(e.target.checked)}
                            className="accent-[#CE8B73]"
                          />
                          <span>Active</span>
                        </label>
                      </div>

                      {/* Multi-Image Gallery Manager */}
                      <div className="p-4 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 space-y-3">
                        <div className="text-xs font-semibold text-[#CE8B73]">
                          Product Images ({prodImages.length})
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                          {prodImages.map((imgUrl, idx) => (
                            <div
                              key={`${imgUrl}-${idx}`}
                              className="relative w-16 h-20 rounded border border-[#F4EFE6]/20 overflow-hidden group"
                            >
                              <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                              {prodImages.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProdImages((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remove image"
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#0B1211]/85 text-red-300 text-[10px] flex items-center justify-center"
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
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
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
                          <label className="px-3 py-1.5 rounded border border-[#CE8B73]/50 text-xs text-[#CE8B73] cursor-pointer hover:bg-[#CE8B73]/10 transition-colors">
                            Upload
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f)
                                  uploadImageFile(f, (u) => setProdImages((prev) => [...prev, u]));
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      {/* Multi-Variant Editor (Sizes / Shades / Stock / Price Delta) */}
                      <div className="p-4 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#CE8B73]">
                            Product Variants ({prodVariants.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setProdVariants((prev) => [...prev, EMPTY_VARIANT()])}
                            className="px-2.5 py-1 rounded border border-[#CE8B73]/50 text-[11px] text-[#CE8B73] hover:bg-[#CE8B73]/10 transition-colors"
                          >
                            + Add Variant
                          </button>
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
                                className="col-span-3 px-2 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-[#F4EFE6]"
                              />
                              <input
                                value={v.labelEn}
                                placeholder="Label EN"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, labelEn: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-3 px-2 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/10 text-[#F4EFE6]"
                              />
                              <input
                                value={v.sku}
                                placeholder="SKU"
                                onChange={(e) => {
                                  const next = [...prodVariants];
                                  next[idx] = { ...v, sku: e.target.value };
                                  setProdVariants(next);
                                }}
                                className="col-span-2 px-2 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/10 font-mono-num text-[#F4EFE6]"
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
                                className="col-span-2 px-2 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/10 font-mono-num text-[#F4EFE6]"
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
                                className="col-span-1 px-1.5 py-1.5 rounded bg-[#121C1A] border border-[#F4EFE6]/10 font-mono-num text-[#F4EFE6]"
                              />
                              {prodVariants.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProdVariants((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remove variant"
                                  className="col-span-1 text-[#A9A297] hover:text-red-400 flex justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <button type="submit" className="atelier-btn-primary w-full py-3 text-xs">
                        {editingProdId ? 'Update Product' : 'Create Product'}
                      </button>
                    </form>

                    {/* Product List */}
                    <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
                      <h2 className="font-display text-xl font-semibold text-[#F4EFE6] border-b border-[#F4EFE6]/10 pb-3">
                        Catalog Inventory ({products.length})
                      </h2>
                      <div className="space-y-3 max-h-[700px] overflow-y-auto pr-1">
                        {products.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 hover:border-[#F4EFE6]/25 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={p.images[0]}
                                alt={p.titleEn}
                                className="w-12 h-14 rounded object-cover shrink-0 border border-[#F4EFE6]/10"
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-[#F4EFE6] truncate">
                                  {p.titleEn}
                                </div>
                                <div className="text-xs text-[#A9A297] font-mono-num mt-0.5">
                                  {formatBDT(p.priceBDT, lang)} · {p.variants.length} variants ·
                                  Stock: {getTotalProductStock(p)}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditProduct(p)}
                                aria-label={`Edit ${p.titleEn}`}
                                className="atelier-btn-secondary px-3 py-1.5 text-xs text-[#CE8B73]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p.id)}
                                aria-label={`Delete ${p.titleEn}`}
                                className="p-2 text-[#A9A297] hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: PROMO FUNNEL PAGES CRUD */}
              {activeTab === 'promo' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleCreatePromo}
                    className="atelier-panel border-[#CE8B73]/30 p-6 space-y-4"
                  >
                    <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                      Create New Promo Funnel
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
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
                          className="w-28 px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs font-mono-num text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
                        />
                        <button type="submit" className="atelier-btn-primary flex-1 px-4 py-2 text-xs">
                          Create Funnel
                        </button>
                      </div>
                    </div>
                  </form>

                  {promoPages.map((pp) => (
                    <div key={pp.id} className="atelier-panel p-6 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs text-[#A9A297] mb-1.5">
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
                          <label className="block text-xs text-[#A9A297] mb-1.5">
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
                          <label className="block text-xs text-[#A9A297] mb-1.5">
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
                      <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#F4EFE6]/10">
                        <label className="flex items-center gap-2 text-xs text-[#F4EFE6] cursor-pointer">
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
                            className="accent-[#CE8B73]"
                          />
                          <span>Published</span>
                        </label>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleDeletePromo(pp.id)}
                            className="px-3.5 py-2 rounded-lg border border-red-400/30 text-xs text-red-300 hover:bg-red-950/40 transition-colors"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!adminToken) return;
                              const res = await fetch(`/api/admin/promo-pages/${pp.id}`, {
                                method: 'PUT',
                                headers: authHeaders(),
                                body: JSON.stringify(pp),
                              });
                              if (res.ok) {
                                onStorefrontDataChanged();
                                showNotice('Promotional landing page updated.');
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

              {/* TAB 5: PAYMENTS CONFIGURATION */}
              {activeTab === 'payments' && cms && (
                <AdminPaymentsSection
                  lang={lang}
                  cms={cms}
                  setCms={setCms}
                  onSaveCms={handleSaveCms}
                />
              )}

              {/* TAB 6: TRACKING & ANALYTICS */}
              {activeTab === 'tracking' && tracking && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleSaveTracking}
                    className="xl:col-span-6 atelier-panel p-6 space-y-4"
                  >
                    <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                      Meta Business, GTM, Stape & TikTok Setup
                    </h2>
                    <p className="text-xs text-[#A9A297] leading-relaxed">
                      Stores your real Pixel/Container IDs and internal audit logs. Live external
                      CAPI and ad-network HTTP dispatch should be connected to your Stape/Meta
                      endpoint when deploying with production tokens.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          GTM Container ID
                        </label>
                        <input
                          value={tracking.gtmContainerId}
                          onChange={(e) =>
                            setTracking({ ...tracking, gtmContainerId: e.target.value })
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#A9A297] mb-1.5">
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
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-[#A9A297] mb-1.5">
                          Stape Server-Side Container URL
                        </label>
                        <input
                          value={tracking.stapeServerUrl}
                          onChange={(e) =>
                            setTracking({ ...tracking, stapeServerUrl: e.target.value })
                          }
                          className="atelier-input text-xs py-2 font-mono-num"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[#F4EFE6] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tracking.metaCapiEnabled}
                        onChange={(e) =>
                          setTracking({ ...tracking, metaCapiEnabled: e.target.checked })
                        }
                        className="accent-[#CE8B73]"
                      />
                      <span>Enable Meta Server-Side Conversion API (CAPI) Config</span>
                    </label>
                    <button type="submit" className="atelier-btn-primary px-5 py-2.5 text-xs">
                      Save Tracking Configuration
                    </button>
                  </form>

                  <div className="xl:col-span-6 atelier-panel p-6 space-y-4">
                    <h2 className="font-display text-xl font-semibold text-[#F4EFE6] border-b border-[#F4EFE6]/10 pb-3">
                      E-Commerce Event Audit Log
                    </h2>
                    <div className="max-h-96 overflow-y-auto divide-y divide-[#F4EFE6]/10 text-xs pr-1">
                      {trackingEvents.map((ev) => (
                        <div key={ev.id} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-[#F4EFE6] font-medium">
                              {ev.eventName}{' '}
                              <span className="text-[#CE8B73]">· {ev.platform}</span>
                            </div>
                            <div className="text-[#A9A297] mt-0.5">
                              {ev.metadata || ev.orderNumber}
                            </div>
                          </div>
                          <div className="text-right font-mono-num text-[#A9A297] shrink-0">
                            {ev.valueBDT ? formatBDT(ev.valueBDT, lang) : '—'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 7: SELF-HOSTED AI, AGENT A/B GOVERNANCE & STUDIO */}
              {activeTab === 'ai' && aiConfig && agentConfig && (
                <AdminAgentSection
                  lang={lang}
                  aiConfig={aiConfig}
                  setAiConfig={setAiConfig}
                  agentConfig={agentConfig}
                  setAgentConfig={setAgentConfig}
                  agentAuditLogs={agentAuditLogs}
                  agentApprovals={agentApprovals}
                  envSecretConfigured={envSecretConfigured}
                  maskedSecretPreview={maskedSecretPreview}
                  categories={categories}
                  products={products}
                  onSaveAiConfig={handleSaveAiConfig}
                  onTestAiConnection={handleTestAiConnection}
                  onSaveAgentConfig={handleSaveAgentConfig}
                  onRunAgentTool={handleRunAgentTool}
                  onRunAgentCommand={handleRunAgentCommand}
                  onApprovalDecision={handleApprovalDecision}
                  aiBusy={aiBusy}
                  agentCommandOutput={agentCommandOutput}
                  aiTopic={aiTopic}
                  setAiTopic={setAiTopic}
                  aiMode={aiMode}
                  setAiMode={setAiMode}
                  aiOutput={aiOutput}
                  onGenerateAiCopy={handleGenerateAiCopy}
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
