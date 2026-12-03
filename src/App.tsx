import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { ArrowRight, ArrowUpDown, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { AIConciergeWidget } from './components/AIConciergeWidget';
import { AdminPortal } from './components/AdminPortal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { CustomerPortal } from './components/CustomerPortal';
import { PromoLandingView, StaticInfoPages } from './components/InfoPages';
import { MediaImage } from './components/MediaImage';
import {
  ATELIER_EASE,
  BrandLogoMark,
  ParallaxAtelierFrame,
  SectionReveal,
  StaggerGroup,
  StaggerItem,
  TiltShowcaseCard,
} from './components/MotionPrimitives';
import { ProductDetailModal } from './components/ProductDetailModal';
import {
  formatBDT,
  getTotalProductStock,
  type CartItem,
  type Category,
  type CustomerPublic,
  type Language,
  type Order,
  type Product,
  type PromoPage,
  type SiteCMSConfig,
} from './lib/commerce';
import { t } from './lib/i18n';

type ActiveRoute =
  | 'home'
  | 'shop'
  | 'promo'
  | 'about'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'track'
  | 'account'
  | 'admin';

type SortOption = 'featured' | 'price_asc' | 'price_desc';

const CART_STORAGE_KEY = 'fuglu_bag_v1';

const ROUTE_PATHS: Record<ActiveRoute, string> = {
  home: '/',
  shop: '/shop',
  promo: '/promo',
  track: '/track',
  about: '/about',
  faq: '/faq',
  contact: '/contact',
  privacy: '/privacy',
  terms: '/terms',
  account: '/account',
  admin: '/admin',
};

function parsePathname(pathname: string): { route: ActiveRoute; productSlug?: string } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/product/')) {
    return { route: 'shop', productSlug: decodeURIComponent(clean.slice('/product/'.length)) };
  }
  const match = (Object.entries(ROUTE_PATHS) as [ActiveRoute, string][]).find(
    ([, p]) => p === clean
  );
  return { route: match ? match[0] : 'home' };
}

export default function App() {
  const [lang, setLang] = useState<Language>('bn');
  const [route, setRoute] = useState<ActiveRoute>(() => parsePathname(window.location.pathname).route);
  const [pendingProductSlug, setPendingProductSlug] = useState<string | undefined>(
    () => parsePathname(window.location.pathname).productSlug
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showAnnouncement, setShowAnnouncement] = useState(true);

  // Storefront Data
  const [cms, setCms] = useState<SiteCMSConfig | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promoPages, setPromoPages] = useState<PromoPage[]>([]);
  const [agentBEnabled, setAgentBEnabled] = useState(true);
  const [loadingStore, setLoadingStore] = useState(true);
  const [storeError, setStoreError] = useState('');

  // Catalog Filters
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');

  // Modals & Drawers
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Shopping Bag
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  // Separated Customer & Admin Sessions (cookie + React memory)
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [customer, setCustomer] = useState<CustomerPublic | null>(null);
  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminName, setAdminName] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Sync browser back/forward history
  useEffect(() => {
    function handlePopState() {
      const parsed = parsePathname(window.location.pathname);
      setRoute(parsed.route);
      if (parsed.productSlug) {
        const matched = products.find((p) => p.slug === parsed.productSlug);
        setActiveProduct(matched || null);
      } else {
        setActiveProduct(null);
      }
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [products]);

  const fetchStorefront = useCallback(async () => {
    try {
      const res = await fetch('/api/storefront');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load store');
      setCms(data.cms);
      setCategories(data.categories || []);
      setProducts(data.products || []);
      setPromoPages(data.promoPages || []);
      setAgentBEnabled(data.aiPublic?.agentBEnabled !== false);
      setStoreError('');
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : 'Unable to load storefront');
    } finally {
      setLoadingStore(false);
    }
  }, []);

  // Initial Storefront + Isolated Session Restoration
  useEffect(() => {
    fetchStorefront();

    fetch('/api/auth/session')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.customer && d?.token) {
          setCustomerToken(d.token);
          setCustomer(d.customer);
          setCustomerOrders(d.orders || []);
        }
      })
      .catch(() => {});

    fetch('/api/admin/auth/session')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.admin && d?.token) {
          setAdminToken(d.token);
          setAdminName(d.admin.name);
        }
      })
      .catch(() => {});
  }, [fetchStorefront]);

  // Open deep-linked product slug once products finish loading
  useEffect(() => {
    if (pendingProductSlug && products.length > 0) {
      const match = products.find((p) => p.slug === pendingProductSlug);
      if (match) setActiveProduct(match);
      setPendingProductSlug(undefined);
    }
  }, [pendingProductSlug, products]);

  // Dynamic SEO page title sync
  useEffect(() => {
    if (!cms) return;
    const base = lang === 'bn' ? `${cms.brandNameBn} — ${cms.brandNameEn}` : cms.brandNameEn;
    if (activeProduct) {
      document.title = `${lang === 'bn' ? activeProduct.titleBn : activeProduct.titleEn} | ${base}`;
    } else if (route === 'admin') {
      document.title = `CMS Studio | ${base}`;
    } else {
      document.title = base;
    }
  }, [cms, lang, route, activeProduct]);

  function fireTrackingEvent(
    eventName: 'ViewContent' | 'AddToCart' | 'InitiateCheckout',
    valueBDT: number,
    metadata: string
  ) {
    fetch('/api/tracking/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'FugluSPA' },
      body: JSON.stringify({
        eventName,
        platform: 'Meta Pixel + CAPI',
        valueBDT,
        metadata,
      }),
    }).catch(() => {});
  }

  function navigateTo(next: ActiveRoute, pushUrl = true) {
    setRoute(next);
    setMobileMenuOpen(false);
    setActiveProduct(null);
    if (pushUrl) {
      const targetPath = ROUTE_PATHS[next] || '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ route: next }, '', targetPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenProduct(product: Product) {
    setActiveProduct(product);
    const productPath = `/product/${encodeURIComponent(product.slug)}`;
    if (window.location.pathname !== productPath) {
      window.history.pushState({ route: 'shop', productSlug: product.slug }, '', productPath);
    }
    fireTrackingEvent('ViewContent', product.priceBDT, product.titleEn);
  }

  function handleCloseProduct() {
    setActiveProduct(null);
    const backPath = ROUTE_PATHS[route] || '/';
    if (window.location.pathname.startsWith('/product/')) {
      window.history.pushState({ route }, '', backPath);
    }
  }

  function handleAddToCart(
    product: Product,
    variantId: string,
    quantity: number,
    buyNow = false
  ) {
    const variant = product.variants.find((v) => v.id === variantId) || product.variants[0];
    if (!variant) return;
    const unitPriceBDT = product.priceBDT + (variant.priceDeltaBDT || 0);

    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id && i.variantId === variant.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id && i.variantId === variant.id
            ? { ...i, quantity: Math.min(variant.stock, i.quantity + quantity) }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: variant.id,
          titleBn: product.titleBn,
          titleEn: product.titleEn,
          variantLabelBn: variant.labelBn,
          variantLabelEn: variant.labelEn,
          imageUrl: product.images[0],
          unitPriceBDT,
          quantity,
        },
      ];
    });

    fireTrackingEvent('AddToCart', unitPriceBDT * quantity, `${product.titleEn} × ${quantity}`);
    handleCloseProduct();

    if (buyNow) {
      fireTrackingEvent('InitiateCheckout', unitPriceBDT * quantity, product.titleEn);
      setCheckoutOpen(true);
    } else {
      setCartOpen(true);
    }
  }

  function handleUpdateQty(productId: string, variantId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }

  function handleRemoveItem(productId: string, variantId: string) {
    setCart((prev) => prev.filter((i) => !(i.productId === productId && i.variantId === variantId)));
  }

  const filteredProducts = useMemo(() => {
    const matched = products.filter((p) => {
      const matchesCat = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        p.titleBn.toLowerCase().includes(q) ||
        p.titleEn.toLowerCase().includes(q) ||
        p.subtitleBn.toLowerCase().includes(q) ||
        p.subtitleEn.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
    if (sortBy === 'price_asc') {
      return [...matched].sort((a, b) => a.priceBDT - b.priceBDT);
    }
    if (sortBy === 'price_desc') {
      return [...matched].sort((a, b) => b.priceBDT - a.priceBDT);
    }
    return matched;
  }, [products, selectedCategoryId, searchQuery, sortBy]);

  const totalBagCount = cart.reduce((s, i) => s + i.quantity, 0);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  if (loadingStore) {
    return (
      <div className="min-h-screen bg-[#0B1211] text-[#F4EFE6] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="font-display text-3xl tracking-widest text-[#CE8B73]">FUGLU</div>
          <div className="text-xs text-[#A9A297]">Loading Atelier...</div>
        </div>
      </div>
    );
  }

  if (storeError || !cms) {
    return (
      <div className="min-h-screen bg-[#0B1211] text-[#F4EFE6] flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4">
          <h1 className="font-display text-2xl">Fuglu Collection</h1>
          <p className="text-sm text-red-300">{storeError || 'Storefront unavailable'}</p>
          <button
            type="button"
            onClick={fetchStorefront}
            className="px-5 py-2.5 rounded-lg bg-[#CE8B73] text-[#0B1211] font-semibold text-sm"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#0B1211] text-[#F4EFE6]">
        {/* Permanent Upper-Corner Utility Bar: Announcement (left) + Language, Customer Account & Discreet CMS (right) */}
        <div className="no-print h-8 bg-[#121C1A] border-b border-[#F4EFE6]/10 px-4 sm:px-6 flex items-center justify-between gap-3 text-[11px] text-[#A9A297]">
          <div className="flex items-center gap-2 min-w-0">
            {showAnnouncement ? (
              <>
                <span className="truncate">
                  {lang === 'bn' ? cms.announcementBn : cms.announcementEn}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAnnouncement(false)}
                  aria-label="Dismiss announcement"
                  className="text-[#A9A297] hover:text-[#F4EFE6] shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </>
            ) : (
              <span className="font-display tracking-wider text-[#CE8B73]/80 uppercase text-[10px]">
                {cms.brandNameEn}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              aria-label="Switch language"
              className="text-[#CE8B73] hover:text-[#DF9E87] font-medium whitespace-nowrap"
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
            </button>
            <span className="text-[#F4EFE6]/15" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={() => navigateTo('account')}
              className={`inline-flex items-center gap-1 whitespace-nowrap hover:text-[#F4EFE6] transition-colors ${
                route === 'account' ? 'text-[#CE8B73]' : ''
              }`}
            >
              <User className="w-3 h-3" />
              <span>{customer ? customer.name.split(' ')[0] : t(lang, 'navAccount')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              aria-label="Admin CMS"
              className={`px-1.5 py-0.5 rounded border text-[10px] tracking-wider uppercase whitespace-nowrap transition-colors ${
                route === 'admin'
                  ? 'border-[#CE8B73] text-[#CE8B73]'
                  : 'border-[#F4EFE6]/15 text-[#A9A297]/80 hover:text-[#F4EFE6] hover:border-[#F4EFE6]/30'
              }`}
            >
              {t(lang, 'navAdmin')}
            </button>
          </div>
        </div>

        {/* Strict 3-Zone Main Navigation Header */}
        <header className="no-print sticky top-0 z-30 bg-[#0B1211]/95 backdrop-blur-md border-b border-[#F4EFE6]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
            {/* Zone 1: Circular Logo Reserve + Brand Wordmark */}
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('home');
              }}
              className="flex items-center gap-3 font-display text-lg sm:text-2xl font-semibold tracking-wide text-[#F4EFE6] whitespace-nowrap shrink-0"
            >
              <BrandLogoMark
                logoImageUrl={cms.logoImageUrl}
                brandName={cms.brandNameEn}
                logoText={cms.logoText}
                size="md"
              />
              <span>{lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}</span>
            </a>

            {/* Zone 2: 5 clean shopping navigation links */}
            <nav
              aria-label="Primary Navigation"
              className="hidden md:flex items-center gap-7 text-sm text-[#A9A297]"
            >
              {(
                [
                  ['home', t(lang, 'navHome')],
                  ['shop', t(lang, 'navShop')],
                  ['promo', t(lang, 'navPromo')],
                  ['track', t(lang, 'navTrack')],
                  ['about', t(lang, 'navAbout')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigateTo(key)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors hover:text-[#F4EFE6] ${
                    route === key ? 'text-[#F4EFE6] font-medium' : ''
                  }`}
                >
                  {label}
                  {route === key && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-0.5 h-[1.5px] bg-[#CE8B73]"
                    />
                  )}
                </button>
              ))}
            </nav>

            {/* Zone 3: Primary Bag CTA + Mobile Toggle */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={`${t(lang, 'navCart')} (${totalBagCount})`}
                className="atelier-btn-primary px-4 py-2 text-xs flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {t(lang, 'navCart')} ({totalBagCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-expanded={mobileMenuOpen}
                aria-label="Toggle navigation menu"
                className="md:hidden w-11 h-11 rounded-lg border border-[#F4EFE6]/15 flex items-center justify-center text-[#F4EFE6] hover:border-[#CE8B73]/60 transition-colors"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: ATELIER_EASE }}
                className="md:hidden border-t border-[#F4EFE6]/10 bg-[#121C1A] px-6 py-4 flex flex-col divide-y divide-[#F4EFE6]/8 text-sm"
              >
                {(
                  [
                    ['home', t(lang, 'navHome')],
                    ['shop', t(lang, 'navShop')],
                    ['promo', t(lang, 'navPromo')],
                    ['track', t(lang, 'navTrack')],
                    ['about', t(lang, 'navAbout')],
                    ['contact', t(lang, 'contactTitle')],
                    ['account', t(lang, 'navAccount')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigateTo(key)}
                    className={`text-left py-3 min-h-[44px] flex items-center justify-between transition-colors ${
                      route === key ? 'text-[#CE8B73] font-medium' : 'text-[#F4EFE6]'
                    }`}
                  >
                    <span>{label}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#A9A297]/60" />
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Main Content */}
        <main className="flex-1">
          {route === 'home' && (
            <>
              {/* Section 1: Nocturnal Luxury Atelier Editorial Hero */}
              <section className="atelier-hero-glow border-b border-[#F4EFE6]/10 overflow-hidden">
                <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10 sm:py-16 lg:py-22">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
                    <SectionReveal variant="editorial" className="lg:col-span-6 space-y-6">
                      <div className="flex items-center gap-3 text-[11px] text-[#CE8B73] tracking-[0.18em] uppercase font-sans-ui">
                        <span className="h-[1px] w-7 bg-[#CE8B73]/70" aria-hidden="true" />
                        <span>
                          {lang === 'bn'
                            ? 'ফুগলু অ্যাটেলিয়ার · থ্রি-পিস · জুতা · কসমেটিকস'
                            : 'Fuglu Atelier · Unstitched Couture · Footwear · Cosmetics'}
                        </span>
                      </div>

                      <h1 className="font-display text-[2.2rem] sm:text-5xl lg:text-[3.65rem] font-semibold text-[#F4EFE6] leading-[1.12] tracking-[-0.01em]">
                        {lang === 'bn' ? cms.heroTitleBn : cms.heroTitleEn}
                      </h1>

                      <p className="text-sm sm:text-base text-[#A9A297] leading-relaxed max-w-xl">
                        {lang === 'bn' ? cms.heroSubtitleBn : cms.heroSubtitleEn}
                      </p>

                      <div className="flex flex-wrap items-center gap-3.5 pt-1">
                        <button
                          type="button"
                          onClick={() => navigateTo('shop')}
                          className="atelier-btn-primary px-7 py-3.5 text-sm inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <span>{lang === 'bn' ? cms.heroCtaBn : cms.heroCtaEn}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('promo')}
                          className="atelier-btn-secondary px-6 py-3.5 text-sm whitespace-nowrap"
                        >
                          {t(lang, 'navPromo')}
                        </button>
                      </div>

                      {/* Subtle Editorial Category Chapter Links */}
                      <div className="pt-5 border-t border-[#F4EFE6]/10 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 max-w-xl">
                        {categories.slice(0, 3).map((cat, idx) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setSelectedCategoryId(cat.id);
                              navigateTo('shop');
                            }}
                            className="text-left group flex sm:block items-baseline gap-2.5 sm:space-y-0.5"
                          >
                            <div className="font-mono-num text-[11px] text-[#CE8B73]/80 shrink-0">
                              0{idx + 1}
                            </div>
                            <div className="text-xs font-medium text-[#F4EFE6]/90 group-hover:text-[#CE8B73] transition-colors leading-snug">
                              {lang === 'bn' ? cat.nameBn : cat.nameEn}
                            </div>
                          </button>
                        ))}
                      </div>
                    </SectionReveal>

                    <SectionReveal variant="scale" delay={0.08} className="lg:col-span-6">
                      <ParallaxAtelierFrame>
                        <div className="relative rounded-xl overflow-hidden border border-[#F4EFE6]/15 atelier-frame-depth bg-[#121C1A]">
                          <MediaImage
                            src={cms.heroImageUrl}
                            alt={lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                            aspectClass="aspect-[4/3] sm:aspect-[16/11]"
                          />
                          <div
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1211]/70 via-transparent to-transparent"
                            aria-hidden="true"
                          />
                          <div className="pointer-events-none absolute bottom-4 left-5 right-5 flex items-center justify-between text-[11px] text-[#F4EFE6]/85 font-sans-ui">
                            <span>{lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}</span>
                            <span className="text-[#CE8B73]">
                              {lang === 'bn' ? 'ঢাকা বুটিক সংস্করণ' : 'Dhaka Boutique Edit'}
                            </span>
                          </div>
                        </div>
                      </ParallaxAtelierFrame>
                    </SectionReveal>
                  </div>
                </div>
              </section>

              {/* Section 2: 3 Signature Categories + Curated Products */}
              <section className="max-w-7xl mx-auto px-5 sm:px-6 py-14 sm:py-18 space-y-16 sm:space-y-20">
                <SectionReveal className="space-y-8">
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#F4EFE6]/10 pb-5">
                    <div className="space-y-1.5">
                      <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                        {lang === 'bn' ? 'তিনটি স্বতন্ত্র বিভাগ' : 'Three Signature Houses'}
                      </div>
                      <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#F4EFE6]">
                        {t(lang, 'featuredCategories')}
                      </h2>
                      <p className="text-xs sm:text-sm text-[#A9A297]">
                        {lang === 'bn'
                          ? 'আমাদের তিনটি স্বতন্ত্র বুটিক কালেকশন থেকে আপনার পছন্দের পণ্য বেছে নিন'
                          : 'Discover our three curated departments across Unstitched Three-Piece, Footwear, and Cosmetics'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategoryId('all');
                        navigateTo('shop');
                      }}
                      className="text-sm text-[#CE8B73] hover:text-[#DF9E87] inline-flex items-center gap-1.5 self-start md:self-auto whitespace-nowrap transition-colors"
                    >
                      <span>{t(lang, 'shopAll')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <StaggerGroup className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-7">
                    {categories.map((cat, idx) => (
                      <StaggerItem key={cat.id} className="h-full">
                        <TiltShowcaseCard className="h-full">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCategoryId(cat.id);
                              navigateTo('shop');
                            }}
                            className="w-full h-full group text-left bg-[#121C1A] border border-[#F4EFE6]/12 hover:border-[#CE8B73]/55 rounded-xl overflow-hidden flex flex-col justify-between transition-colors atelier-card-shadow"
                          >
                            <div className="relative overflow-hidden">
                              <MediaImage
                                src={cat.imageUrl}
                                alt={lang === 'bn' ? cat.nameBn : cat.nameEn}
                                aspectClass="aspect-[4/3] sm:aspect-[4/5]"
                                zoomOnHover
                              />
                              <div
                                className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#121C1A] via-[#121C1A]/40 to-transparent"
                                aria-hidden="true"
                              />
                            </div>
                            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
                              <div className="space-y-1.5">
                                <div className="font-mono-num text-[11px] text-[#CE8B73]">
                                  0{idx + 1}
                                </div>
                                <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#F4EFE6] group-hover:text-[#CE8B73] transition-colors">
                                  {lang === 'bn' ? cat.nameBn : cat.nameEn}
                                </h3>
                                <p className="text-xs text-[#A9A297] line-clamp-2 leading-relaxed">
                                  {lang === 'bn' ? cat.descriptionBn : cat.descriptionEn}
                                </p>
                              </div>
                              <div className="pt-3 border-t border-[#F4EFE6]/8 flex items-center justify-between text-xs text-[#CE8B73]">
                                <span>{t(lang, 'exploreCollection')}</span>
                                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                              </div>
                            </div>
                          </button>
                        </TiltShowcaseCard>
                      </StaggerItem>
                    ))}
                  </StaggerGroup>
                </SectionReveal>

                {/* Featured Products Grid */}
                <SectionReveal className="space-y-8">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#F4EFE6]/10 pb-5">
                    <div className="space-y-1">
                      <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                        {lang === 'bn' ? 'অ্যাটেলিয়ার বাছাই' : 'Editorial Selection'}
                      </div>
                      <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#F4EFE6]">
                        {t(lang, 'featuredProducts')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategoryId('all');
                        navigateTo('shop');
                      }}
                      className="text-xs sm:text-sm text-[#A9A297] hover:text-[#CE8B73] inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors"
                    >
                      <span>{t(lang, 'shopAll')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <StaggerGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7">
                    {products.slice(0, 6).map((product) => {
                      const cat = categoryMap.get(product.categoryId);
                      const totalStock = getTotalProductStock(product);
                      const hasDiscount = Boolean(
                        product.compareAtPriceBDT && product.compareAtPriceBDT > product.priceBDT
                      );
                      const discountPercent = hasDiscount && product.compareAtPriceBDT
                        ? Math.round(
                            ((product.compareAtPriceBDT - product.priceBDT) / product.compareAtPriceBDT) *
                              100
                          )
                        : 0;
                      return (
                        <StaggerItem key={product.id} className="h-full">
                          <TiltShowcaseCard className="h-full">
                            <article className="group h-full bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl overflow-hidden flex flex-col justify-between hover:border-[#CE8B73]/55 transition-colors atelier-card-shadow">
                              <button
                                type="button"
                                onClick={() => handleOpenProduct(product)}
                                className="text-left block w-full relative overflow-hidden"
                              >
                                <MediaImage
                                  src={product.images[0]}
                                  secondarySrc={product.images[1]}
                                  alt={lang === 'bn' ? product.titleBn : product.titleEn}
                                  aspectClass="aspect-[4/3] sm:aspect-[4/5]"
                                  zoomOnHover
                                />
                              </button>

                              <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
                                <div className="space-y-1.5">
                                  <div className="text-[11px] uppercase tracking-wider text-[#A9A297] flex flex-wrap items-center gap-2 font-sans-ui">
                                    <span>
                                      {cat ? (lang === 'bn' ? cat.nameBn : cat.nameEn) : 'Fuglu'}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className={totalStock > 0 ? 'text-[#CE8B73]' : 'text-red-400'}>
                                      {totalStock > 0 ? t(lang, 'inStock') : t(lang, 'outOfStock')}
                                    </span>
                                    {discountPercent > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono-num text-[#DF9E87]">
                                          -{discountPercent}%
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenProduct(product)}
                                    className="text-left font-display text-xl font-semibold text-[#F4EFE6] group-hover:text-[#CE8B73] transition-colors leading-snug block"
                                  >
                                    {lang === 'bn' ? product.titleBn : product.titleEn}
                                  </button>
                                  <p className="text-xs text-[#A9A297] line-clamp-1">
                                    {lang === 'bn' ? product.subtitleBn : product.subtitleEn}
                                  </p>
                                </div>

                                <div className="flex items-center justify-between gap-3 pt-3.5 border-t border-[#F4EFE6]/10">
                                  <div className="flex items-baseline gap-2">
                                    <span className="font-mono-num text-base font-medium text-[#CE8B73]">
                                      {formatBDT(product.priceBDT, lang)}
                                    </span>
                                    {hasDiscount && product.compareAtPriceBDT && (
                                      <span className="font-mono-num text-xs text-[#A9A297] line-through">
                                        {formatBDT(product.compareAtPriceBDT, lang)}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={totalStock <= 0}
                                    onClick={() => {
                                      if (product.variants.length > 1) {
                                        handleOpenProduct(product);
                                      } else {
                                        const v = product.variants[0];
                                        if (v) handleAddToCart(product, v.id, 1, false);
                                      }
                                    }}
                                    className="px-3.5 py-2 rounded-lg border border-[#CE8B73]/55 hover:bg-[#CE8B73] hover:text-[#0B1211] text-xs font-medium text-[#F4EFE6] transition-colors disabled:opacity-40 whitespace-nowrap"
                                  >
                                    {product.variants.length > 1
                                      ? t(lang, 'selectVariant')
                                      : t(lang, 'addToCart')}
                                  </button>
                                </div>
                              </div>
                            </article>
                          </TiltShowcaseCard>
                        </StaggerItem>
                      );
                    })}
                  </StaggerGroup>
                </SectionReveal>
              </section>

              {/* Section 3: Craftsmanship Story & Accurate Boutique Support Grid */}
              <SectionReveal className="max-w-7xl mx-auto px-5 sm:px-6 pb-16 pt-4">
                <div className="atelier-surface-glow bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl p-7 sm:p-10 lg:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start atelier-card-shadow">
                  <div className="lg:col-span-6 space-y-5">
                    <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                      {lang === 'bn' ? 'আমাদের বুটিক দর্শন' : 'The Atelier Standard'}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#F4EFE6]">
                      {lang === 'bn' ? cms.storyTitleBn : cms.storyTitleEn}
                    </h2>
                    <p className="text-sm text-[#A9A297] leading-relaxed max-w-xl">
                      {lang === 'bn' ? cms.storyBodyBn : cms.storyBodyEn}
                    </p>
                    <div className="pt-2 flex flex-wrap items-center gap-5 text-xs">
                      <button
                        type="button"
                        onClick={() => navigateTo('about')}
                        className="text-[#CE8B73] hover:text-[#DF9E87] inline-flex items-center gap-1.5 font-medium transition-colors"
                      >
                        <span>{t(lang, 'navAbout')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo('faq')}
                        className="text-[#A9A297] hover:text-[#F4EFE6] transition-colors"
                      >
                        {t(lang, 'faqTitle')}
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-6 border-t lg:border-t-0 lg:border-l border-[#F4EFE6]/10 pt-6 lg:pt-0 lg:pl-10 text-sm">
                    <div className="space-y-1.5">
                      <div className="font-mono-num text-[11px] text-[#CE8B73]">01</div>
                      <div className="font-medium text-[#F4EFE6]">
                        {lang === 'bn' ? 'সারা বাংলাদেশে ডেলিভারি' : 'Nationwide Delivery'}
                      </div>
                      <p className="text-xs text-[#A9A297] leading-relaxed">
                        {lang === 'bn'
                          ? `ঢাকায় ${formatBDT(cms.dhakaDeliveryFee, lang)} এবং ঢাকার বাইরে ${formatBDT(cms.outsideDhakaDeliveryFee, lang)} (৳ ${cms.freeShippingThreshold.toLocaleString()}+ অর্ডারে ফ্রি)।`
                          : `Inside Dhaka ${formatBDT(cms.dhakaDeliveryFee, lang)} and outside Dhaka ${formatBDT(cms.outsideDhakaDeliveryFee, lang)} (free over ${formatBDT(cms.freeShippingThreshold, lang)}).`}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-mono-num text-[11px] text-[#CE8B73]">02</div>
                      <div className="font-medium text-[#F4EFE6]">
                        {lang === 'bn' ? 'উপলব্ধ পেমেন্ট মাধ্যম' : 'Available Payment Options'}
                      </div>
                      <p className="text-xs text-[#A9A297] leading-relaxed">
                        {(['cod', 'bkash', 'nagad', 'rocket', 'card'] as const)
                          .filter((k) => cms.paymentConfig.methods?.[k]?.enabled)
                          .map((k) =>
                            lang === 'bn'
                              ? cms.paymentConfig.methods[k].displayNameBn
                              : cms.paymentConfig.methods[k].displayNameEn
                          )
                          .join(' · ')}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-mono-num text-[11px] text-[#CE8B73]">03</div>
                      <div className="font-medium text-[#F4EFE6]">
                        {lang === 'bn' ? 'অর্ডার ট্র্যাকিং ও ইনভয়েস' : 'Order Lookup & Invoice'}
                      </div>
                      <p className="text-xs text-[#A9A297] leading-relaxed">
                        {lang === 'bn'
                          ? 'অর্ডার নম্বর দিয়ে তাৎক্ষণিক স্ট্যাটাস যাচাই ও প্রিন্টেবল ইনভয়েস সুবিধা।'
                          : 'Track orders directly by order number with printable checkout invoices.'}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-mono-num text-[11px] text-[#CE8B73]">04</div>
                      <div className="font-medium text-[#F4EFE6]">
                        {lang === 'bn' ? 'ক্রেতা সহায়তা' : 'Shopper Support'}
                      </div>
                      <p className="text-xs text-[#A9A297] leading-relaxed">
                        {lang === 'bn'
                          ? 'কন্টাক্ট ফর্ম, সরাসরি ফেসবুক পেইজ এবং লাইভ ক্যাটালগ AI অ্যাসিস্ট্যান্ট।'
                          : 'Inquiry desk, official Facebook page, and live catalog assistant.'}
                      </p>
                    </div>
                  </div>
                </div>
              </SectionReveal>
            </>
          )}

          {/* SHOP / FULL CATALOG VIEW WITH SEARCH & PRICE SORTING */}
          {route === 'shop' && (
            <section className="max-w-7xl mx-auto px-5 sm:px-6 py-10 sm:py-12 space-y-8">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 border-b border-[#F4EFE6]/10 pb-6">
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                    {lang === 'bn' ? 'ফুগলু ক্যাটালগ' : 'Curated Boutique Catalog'}
                  </div>
                  <div className="flex items-baseline gap-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F4EFE6]">
                      {t(lang, 'navShop')}
                    </h1>
                    <span className="font-mono-num text-xs text-[#A9A297]">
                      ({filteredProducts.length})
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
                  <div className="relative flex-1 sm:w-72">
                    <Search className="w-4 h-4 text-[#A9A297] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t(lang, 'searchPlaceholder')}
                      aria-label={t(lang, 'searchPlaceholder')}
                      className="atelier-input w-full pl-10 pr-4 py-2.5 text-sm"
                    />
                  </div>
                  <div className="relative">
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#CE8B73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      aria-label="Sort products"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortOption)}
                      className="atelier-input w-full sm:w-auto pl-9 pr-5 py-2.5 text-xs"
                    >
                      <option value="featured">{t(lang, 'sortFeatured')}</option>
                      <option value="price_asc">{t(lang, 'sortPriceAsc')}</option>
                      <option value="price_desc">{t(lang, 'sortPriceDesc')}</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('all')}
                    className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      selectedCategoryId === 'all'
                        ? 'bg-[#CE8B73] text-[#0B1211]'
                        : 'bg-[#121C1A] border border-[#F4EFE6]/12 text-[#A9A297] hover:text-[#F4EFE6]'
                    }`}
                  >
                    {t(lang, 'allCategories')}
                  </button>
                  {categories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(c.id)}
                      className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        selectedCategoryId === c.id
                          ? 'bg-[#CE8B73] text-[#0B1211]'
                          : 'bg-[#121C1A] border border-[#F4EFE6]/12 text-[#A9A297] hover:text-[#F4EFE6]'
                      }`}
                    >
                      {lang === 'bn' ? c.nameBn : c.nameEn}
                    </button>
                  ))}
                </div>

                {(selectedCategoryId !== 'all' || searchQuery.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategoryId('all');
                      setSearchQuery('');
                      setSortBy('featured');
                    }}
                    className="text-xs text-[#CE8B73] hover:underline whitespace-nowrap"
                  >
                    {lang === 'bn' ? 'ফিল্টার রিসেট করুন' : 'Clear filters'}
                  </button>
                )}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="py-16 px-6 text-center bg-[#121C1A] border border-[#F4EFE6]/10 rounded-xl space-y-4">
                  <p className="text-sm text-[#A9A297]">
                    {lang === 'bn'
                      ? 'এই ক্যাটাগরি বা সার্চে কোনো পণ্য পাওয়া যায়নি।'
                      : 'No pieces match your current filter.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategoryId('all');
                      setSearchQuery('');
                    }}
                    className="atelier-btn-secondary px-5 py-2.5 text-xs"
                  >
                    {lang === 'bn' ? 'সব পণ্য দেখুন' : 'Show all pieces'}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7">
                  {filteredProducts.map((product) => {
                    const cat = categoryMap.get(product.categoryId);
                    const totalStock = getTotalProductStock(product);
                    const hasDiscount = Boolean(
                      product.compareAtPriceBDT && product.compareAtPriceBDT > product.priceBDT
                    );
                    return (
                      <TiltShowcaseCard key={product.id} className="h-full">
                        <article className="group h-full bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl overflow-hidden flex flex-col justify-between hover:border-[#CE8B73]/55 transition-colors atelier-card-shadow">
                          <button
                            type="button"
                            onClick={() => handleOpenProduct(product)}
                            className="text-left block w-full relative overflow-hidden"
                          >
                            <MediaImage
                              src={product.images[0]}
                              secondarySrc={product.images[1]}
                              alt={lang === 'bn' ? product.titleBn : product.titleEn}
                              aspectClass="aspect-[4/3] sm:aspect-[4/5]"
                              zoomOnHover
                            />
                          </button>
                          <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
                            <div className="space-y-1.5">
                              <div className="text-[11px] uppercase tracking-wider text-[#A9A297] flex items-center gap-2 font-sans-ui">
                                <span>{cat ? (lang === 'bn' ? cat.nameBn : cat.nameEn) : 'Fuglu'}</span>
                                <span aria-hidden="true">·</span>
                                <span className={totalStock > 0 ? 'text-[#CE8B73]' : 'text-red-400'}>
                                  {totalStock > 0
                                    ? `${t(lang, 'inStock')} (${totalStock})`
                                    : t(lang, 'outOfStock')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenProduct(product)}
                                className="text-left font-display text-xl font-semibold text-[#F4EFE6] group-hover:text-[#CE8B73] transition-colors leading-snug block"
                              >
                                {lang === 'bn' ? product.titleBn : product.titleEn}
                              </button>
                              <p className="text-xs text-[#A9A297] line-clamp-1">
                                {lang === 'bn' ? product.subtitleBn : product.subtitleEn}
                              </p>
                            </div>

                            <div className="flex items-center justify-between gap-3 pt-3.5 border-t border-[#F4EFE6]/10">
                              <div className="flex items-baseline gap-2">
                                <span className="font-mono-num text-base font-medium text-[#CE8B73]">
                                  {formatBDT(product.priceBDT, lang)}
                                </span>
                                {hasDiscount && product.compareAtPriceBDT && (
                                  <span className="font-mono-num text-xs text-[#A9A297] line-through">
                                    {formatBDT(product.compareAtPriceBDT, lang)}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenProduct(product)}
                                className="atelier-btn-primary px-4 py-2 text-xs whitespace-nowrap"
                              >
                                {t(lang, 'selectVariant')}
                              </button>
                            </div>
                          </div>
                        </article>
                      </TiltShowcaseCard>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {route === 'promo' && (
            <PromoLandingView
              promoPages={promoPages}
              products={products}
              lang={lang}
              onOrderPromoProduct={(prod) => {
                const v = prod.variants[0];
                if (v) handleAddToCart(prod, v.id, 1, true);
              }}
            />
          )}

          {(route === 'about' ||
            route === 'faq' ||
            route === 'contact' ||
            route === 'privacy' ||
            route === 'terms' ||
            route === 'track') && (
            <StaticInfoPages section={route} cms={cms} lang={lang} />
          )}

          {route === 'account' && (
            <CustomerPortal
              key={customer?.id || 'guest'}
              lang={lang}
              customer={customer}
              customerToken={customerToken}
              customerOrders={customerOrders}
              onAuthSuccess={(token, cust, ords) => {
                setCustomerToken(token);
                setCustomer(cust);
                setCustomerOrders(ords);
              }}
              onProfileUpdated={(updated) => setCustomer(updated)}
              onLogout={() => {
                fetch('/api/auth/logout', {
                  method: 'POST',
                  headers: { 'X-Requested-With': 'FugluSPA' },
                }).catch(() => {});
                setCustomerToken(null);
                setCustomer(null);
                setCustomerOrders([]);
              }}
            />
          )}

          {route === 'admin' && (
            <AdminPortal
              lang={lang}
              adminToken={adminToken}
              adminName={adminName}
              onAdminAuthenticated={(token, name) => {
                setAdminToken(token);
                setAdminName(name);
              }}
              onAdminLogout={() => {
                setAdminToken(null);
                setAdminName(null);
              }}
              onStorefrontDataChanged={fetchStorefront}
            />
          )}
        </main>

        {/* Clean Editorial Footer */}
        <footer className="no-print border-t border-[#F4EFE6]/10 bg-[#0B1211] mt-16">
          <div className="max-w-7xl mx-auto px-6 py-14 grid grid-cols-1 md:grid-cols-12 gap-10 text-sm">
            <div className="space-y-4 md:col-span-6">
              <div className="flex items-center gap-3">
                <BrandLogoMark
                  logoImageUrl={cms.logoImageUrl}
                  brandName={cms.brandNameEn}
                  logoText={cms.logoText}
                  size="sm"
                />
                <span className="font-display text-2xl font-semibold text-[#F4EFE6]">
                  {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                </span>
              </div>
              <p className="text-xs text-[#A9A297] max-w-md leading-relaxed">
                {lang === 'bn' ? cms.pages.aboutBn : cms.pages.aboutEn}
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-[#CE8B73]">
                {cms.socialLinks.facebookUrl && (
                  <a
                    href={cms.socialLinks.facebookUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#DF9E87] hover:underline transition-colors"
                  >
                    Facebook
                  </a>
                )}
                {cms.socialLinks.instagramUrl && (
                  <a
                    href={cms.socialLinks.instagramUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#DF9E87] hover:underline transition-colors"
                  >
                    Instagram
                  </a>
                )}
                {cms.socialLinks.whatsappNumber && (
                  <a
                    href={`https://wa.me/${cms.socialLinks.whatsappNumber.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#DF9E87] hover:underline transition-colors"
                  >
                    WhatsApp
                  </a>
                )}
              </div>
            </div>

            <div className="space-y-3 text-xs md:col-span-3">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'নেভিগেশন' : 'Boutique Links'}
              </div>
              <div className="flex flex-col gap-2.5 text-[#A9A297] items-start">
                <button
                  type="button"
                  onClick={() => navigateTo('shop')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'navShop')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('promo')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'navPromo')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('track')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'navTrack')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('about')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'navAbout')}
                </button>
              </div>
            </div>

            <div className="space-y-3 text-xs md:col-span-3">
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'সহায়তা ও নীতিমালা' : 'Support & Policies'}
              </div>
              <div className="flex flex-col gap-2.5 text-[#A9A297] items-start">
                <button
                  type="button"
                  onClick={() => navigateTo('faq')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'faqTitle')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('contact')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'contactTitle')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('privacy')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'privacyTitle')}
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('terms')}
                  className="hover:text-[#F4EFE6] transition-colors"
                >
                  {t(lang, 'termsTitle')}
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-[#F4EFE6]/10 px-6 py-5 max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#A9A297]">
            <span>
              © {new Date().getFullYear()} {cms.brandNameEn}
            </span>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              className="text-[#CE8B73] hover:text-[#DF9E87] hover:underline transition-colors"
            >
              {lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
            </button>
          </div>
        </footer>

        {/* Modals & Widgets */}
        <ProductDetailModal
          product={activeProduct}
          category={activeProduct ? categoryMap.get(activeProduct.categoryId) : undefined}
          lang={lang}
          onClose={handleCloseProduct}
          onAddToCart={handleAddToCart}
        />

        <CartDrawer
          open={cartOpen}
          items={cart}
          cms={cms}
          lang={lang}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveItem}
          onProceedCheckout={() => {
            setCartOpen(false);
            const sub = cart.reduce((s, i) => s + i.unitPriceBDT * i.quantity, 0);
            fireTrackingEvent('InitiateCheckout', sub, `${cart.length} items`);
            setCheckoutOpen(true);
          }}
        />

        <CheckoutModal
          open={checkoutOpen}
          items={cart}
          cms={cms}
          lang={lang}
          customer={customer}
          customerToken={customerToken}
          onClose={() => setCheckoutOpen(false)}
          onOrderSuccess={(ord) => {
            setCart([]);
            fetchStorefront();
            if (customer) {
              setCustomerOrders((prev) => [ord, ...prev]);
            }
          }}
        />

        {agentBEnabled && (
          <AIConciergeWidget lang={lang} cms={cms} customerToken={customerToken} />
        )}
      </div>
    </MotionConfig>
  );
}
