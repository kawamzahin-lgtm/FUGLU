import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Film,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-react';
import {
  buildMessengerUrl,
  buildWhatsAppUrl,
  formatBDT,
  isSafeMediaUrl,
  resolveColorHex,
  type Language,
  type OrderTrackingSummary,
  type Product,
  type PromoPage,
  type SiteCMSConfig,
} from '../lib/commerce';
import {
  createSupportTicket,
  downloadOrderInvoicePdf,
  isMockStoreActive,
  trackOrderByNumber,
} from '../lib/supabaseService';
import { t } from '../lib/i18n';
import { trackStoreEvent } from '../lib/metaTracking';
import { MediaImage } from './MediaImage';
import { ATELIER_EASE, SectionReveal } from './MotionPrimitives';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import { getTurnstileClientConfig, TurnstileWidget } from './TurnstileWidget';

interface PromoLandingViewProps {
  promoPages: PromoPage[];
  products: Product[];
  lang: Language;
  activePromoSlug?: string;
  onOpenPromoSlug?: (slug: string) => void;
  onViewAllPromos?: () => void;
  onOrderPromoProduct: (product: Product, promoPageId?: string) => void;
}

export function PromoLandingView({
  promoPages,
  products,
  lang,
  activePromoSlug,
  onOpenPromoSlug,
  onViewAllPromos,
  onOrderPromoProduct,
}: PromoLandingViewProps) {
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);

  const visiblePromos = activePromoSlug
    ? promoPages.filter((p) => p.slug === activePromoSlug)
    : promoPages;

  if (visiblePromos.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center space-y-4">
        <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
          {lang === 'bn' ? 'প্রমোশনাল কালেকশন' : 'Curated Campaigns'}
        </div>
        <p className="text-sm text-[#5C574E]">
          {lang === 'bn'
            ? 'বর্তমানে কোনো সক্রিয় প্রমোশনাল ক্যাম্পেইন নেই।'
            : 'No active promotional landing pages published right now.'}
        </p>
        {activePromoSlug && onViewAllPromos && (
          <button
            type="button"
            onClick={onViewAllPromos}
            className="atelier-btn-secondary px-5 py-2 text-xs inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'সব ক্যাম্পেইন দেখুন' : 'View All Campaigns'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-14 space-y-12">
      <SectionReveal className="space-y-3 border-b border-[#11110F]/12 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
            {lang === 'bn' ? 'বিশেষ ফানেল অফার' : 'Seasonal Spotlight'}
          </div>
          {activePromoSlug && onViewAllPromos && (
            <button
              type="button"
              onClick={onViewAllPromos}
              className="atelier-btn-secondary px-4 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#8F6E2C]" />
              <span>{lang === 'bn' ? 'সব ক্যাম্পেইন দেখুন' : 'All Campaigns'}</span>
            </button>
          )}
        </div>
        <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#11110F] leading-tight">
          {activePromoSlug && visiblePromos[0]
            ? lang === 'bn'
              ? visiblePromos[0].titleBn
              : visiblePromos[0].titleEn
            : t(lang, 'navPromo')}
        </h1>
      </SectionReveal>

      <div className="space-y-12">
        {visiblePromos.map((promo) => {
          const linkedProduct = products.find((p) => p.id === promo.productId) || products[0];
          const benefits = lang === 'bn' ? promo.benefitsBn : promo.benefitsEn;
          const hasPromoVideo = Boolean(
            linkedProduct?.promoVideoUrl && isSafeMediaUrl(linkedProduct.promoVideoUrl)
          );
          const isShowingVideo = playingVideoId === promo.id && hasPromoVideo;
          const discountPercent =
            linkedProduct && linkedProduct.priceBDT > promo.offerPriceBDT
              ? Math.round(
                  ((linkedProduct.priceBDT - promo.offerPriceBDT) / linkedProduct.priceBDT) * 100
                )
              : 0;

          return (
            <SectionReveal key={promo.id}>
              <section className="grid grid-cols-1 lg:grid-cols-12 items-stretch atelier-panel overflow-hidden atelier-card-shadow">
                <div className="lg:col-span-6 relative bg-[#11110F]">
                  {isShowingVideo && linkedProduct?.promoVideoUrl ? (
                    <video
                      key={linkedProduct.promoVideoUrl}
                      src={linkedProduct.promoVideoUrl}
                      poster={promo.heroImageUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full min-h-[280px] aspect-[4/3] lg:aspect-auto object-cover"
                    />
                  ) : (
                    <MediaImage
                      src={promo.heroImageUrl}
                      alt={lang === 'bn' ? promo.titleBn : promo.titleEn}
                      aspectClass="aspect-[4/3] lg:h-full"
                      surface="ivory"
                      zoomOnHover
                    />
                  )}
                  {hasPromoVideo && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlayingVideoId((prev) => (prev === promo.id ? null : promo.id))
                      }
                      className="absolute bottom-3 left-3 px-3 py-1.5 rounded-full bg-[#11110F]/85 border border-[#C8A45D]/50 text-[#F3EEE3] text-xs inline-flex items-center gap-1.5 hover:border-[#C8A45D] transition-colors"
                    >
                      <Film className="w-3.5 h-3.5 text-[#C8A45D]" />
                      <span>
                        {isShowingVideo
                          ? lang === 'bn'
                            ? 'ছবি দেখুন'
                            : 'View Photo'
                          : lang === 'bn'
                            ? 'শোকেস ভিডিও দেখুন'
                            : 'Watch Showcase Video'}
                      </span>
                    </button>
                  )}
                </div>
                <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-between gap-8">
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.2em] text-[#8F6E2C] font-sans-ui font-semibold">
                        <span>{lang === 'bn' ? promo.eyebrowBn : promo.eyebrowEn}</span>
                        <span className="h-px w-8 bg-[#C8A45D]" aria-hidden="true" />
                      </div>
                      <div className="flex items-center gap-1.5">
                        {!activePromoSlug && onOpenPromoSlug && (
                          <button
                            type="button"
                            onClick={() => onOpenPromoSlug(promo.slug)}
                            className="px-2.5 py-1 rounded border border-[#11110F]/15 text-[11px] text-[#5C574E] hover:text-[#11110F] inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>/promo/{promo.slug}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/promo/${encodeURIComponent(promo.slug)}`;
                            void navigator.clipboard?.writeText(url);
                            setCopiedSlug(promo.slug);
                            setTimeout(() => setCopiedSlug(null), 2000);
                          }}
                          className="px-2.5 py-1 rounded border border-[#11110F]/15 text-[11px] text-[#5C574E] hover:text-[#11110F] inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          <span>
                            {copiedSlug === promo.slug
                              ? lang === 'bn'
                                ? 'কপি হয়েছে'
                                : 'Copied'
                              : lang === 'bn'
                                ? 'লিংক কপি'
                                : 'Share'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#11110F] leading-[1.15]">
                      {lang === 'bn' ? promo.titleBn : promo.titleEn}
                    </h2>

                    <p className="text-sm text-[#5C574E] leading-relaxed">
                      {lang === 'bn' ? promo.subtitleBn : promo.subtitleEn}
                    </p>

                    <div className="flex flex-wrap items-baseline gap-3 pt-1">
                      <span className="font-mono-num text-2xl sm:text-3xl font-semibold text-[#11110F]">
                        {formatBDT(promo.offerPriceBDT, lang)}
                      </span>
                      {linkedProduct && linkedProduct.priceBDT > promo.offerPriceBDT && (
                        <>
                          <span className="font-mono-num text-sm text-[#5C574E] line-through">
                            {formatBDT(linkedProduct.priceBDT, lang)}
                          </span>
                          {discountPercent > 0 && (
                            <span className="font-mono-num text-xs font-semibold text-[#8F6E2C]">
                              -{discountPercent}%
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {benefits.length > 0 && (
                      <ul className="space-y-3 pt-2 border-t border-[#11110F]/10">
                        {benefits.map((b, i) => (
                          <li key={i} className="flex items-start gap-3 text-sm text-[#2A2823]">
                            <Check className="w-4 h-4 text-[#8F6E2C] shrink-0 mt-0.5" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {linkedProduct && (
                    <div className="pt-5 border-t border-[#11110F]/10 flex flex-wrap items-center justify-between gap-4">
                      <div className="text-xs text-[#5C574E] max-w-xs">
                        {lang === 'bn' ? promo.promoVideoCaptionBn : promo.promoVideoCaptionEn}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOrderPromoProduct(
                            {
                              ...linkedProduct,
                              priceBDT: promo.offerPriceBDT,
                            },
                            promo.id
                          )
                        }
                        className="atelier-btn-primary px-7 py-3 text-sm whitespace-nowrap"
                      >
                        {t(lang, 'buyNow')}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </SectionReveal>
          );
        })}
      </div>
    </div>
  );
}

interface StaticInfoPagesProps {
  section:
    | 'about'
    | 'faq'
    | 'contact'
    | 'privacy'
    | 'terms'
    | 'track'
    | 'shipping'
    | 'returns';
  cms: SiteCMSConfig;
  lang: Language;
  customerUid?: string | null;
}

export function StaticInfoPages({ section, cms, lang, customerUid }: StaticInfoPagesProps) {
  const [openFaq, setOpenFaq] = useState<string | null>(cms.pages.faqItems[0]?.id || null);
  const [orderLookup, setOrderLookup] = useState('');
  const [phoneLookup, setPhoneLookup] = useState('');
  const [foundOrder, setFoundOrder] = useState<OrderTrackingSummary | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [paymentRedirectState, setPaymentRedirectState] = useState<string | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);

  const [contactName, setContactName] = useState('');
  const [contactChannel, setContactChannel] = useState('');
  const [contactOrderNumber, setContactOrderNumber] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactTicketId, setContactTicketId] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactTurnstileToken, setContactTurnstileToken] = useState<string | undefined>(undefined);
  const [contactTurnstileReset, setContactTurnstileReset] = useState(0);

  useEffect(() => {
    if (section !== 'track' || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const qOrder = params.get('order');
    const qPayment = params.get('payment');
    if (qOrder) {
      setOrderLookup(qOrder.trim().toUpperCase());
    }
    if (qPayment) {
      setPaymentRedirectState(qPayment.trim().toLowerCase());
    }
  }, [section]);

  async function handleTrackOrder(e: FormEvent) {
    e.preventDefault();
    setLookupError('');
    setFoundOrder(null);
    const trimmedOrder = orderLookup.trim();
    const trimmedPhone = phoneLookup.trim();
    if (!trimmedOrder || !trimmedPhone) {
      setLookupError(
        lang === 'bn'
          ? 'অর্ডার নম্বর এবং অর্ডারের সময় দেওয়া ফোন নম্বর উভয়ই লিখুন।'
          : 'Please enter both your order number and the phone number used at checkout.'
      );
      return;
    }
    setLookupBusy(true);
    try {
      const summary = await trackOrderByNumber(trimmedOrder, trimmedPhone);
      if (!summary) {
        setLookupError(
          lang === 'bn'
            ? 'অর্ডার নম্বর বা ফোন নম্বর মিলেনি (ফরম্যাট: FC-2026-10421 এবং অর্ডার ফোন নম্বর)।'
            : 'Order not found or phone number did not match (format: FC-2026-10421).'
        );
      } else {
        setFoundOrder(summary);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to look up order.');
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    setContactError('');
    setContactTicketId('');

    const cleanChannel = contactChannel.trim();
    const isEmailChannel = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanChannel);
    const isPhoneChannel = cleanChannel.replace(/\D+/g, '').length >= 6;
    if (!isEmailChannel && !isPhoneChannel) {
      setContactError(
        lang === 'bn'
          ? 'অনুগ্রহ করে সঠিক ফোন নম্বর অথবা ইমেইল ঠিকানা লিখুন।'
          : 'Please enter a valid phone number or email address.'
      );
      return;
    }

    const cleanOrder = contactOrderNumber.trim().toUpperCase();
    if (cleanOrder && !/^FC-[0-9]{4}-[0-9]{4,8}$/.test(cleanOrder)) {
      setContactError(
        lang === 'bn'
          ? 'অর্ডার নম্বরের ফরম্যাট সঠিক নয় (যেমন FC-2026-10421)।'
          : 'Order number must match the format FC-2026-10421.'
      );
      return;
    }

    const mockActive = isMockStoreActive();
    const { siteKey, missingSiteKeyInProd } = getTurnstileClientConfig();
    if (!mockActive) {
      if (missingSiteKeyInProd) {
        setContactError(
          lang === 'bn'
            ? 'নিরাপত্তা যাচাইকরণ (Turnstile) কনফিগার করা হয়নি।'
            : 'Security verification (Cloudflare Turnstile) is not configured for production.'
        );
        return;
      }
      if (siteKey && !contactTurnstileToken) {
        setContactError(
          lang === 'bn'
            ? 'অনুগ্রহ করে নিচের নিরাপত্তা যাচাইকরণ সম্পন্ন করুন।'
            : 'Please complete the security verification check before submitting.'
        );
        return;
      }
    }

    setContactSending(true);
    try {
      const ticketId = await createSupportTicket({
        source: 'contact_form',
        customerUid: customerUid || null,
        customerName: contactName,
        customerContact: cleanChannel,
        orderNumber: cleanOrder || undefined,
        question: contactMessage,
        turnstileToken: contactTurnstileToken,
      });
      void trackStoreEvent({
        eventName: 'Lead',
        contentName: 'contact_form_inquiry',
        externalId: customerUid || undefined,
      });
      setContactTicketId(ticketId);
      setContactName('');
      setContactChannel('');
      setContactOrderNumber('');
      setContactMessage('');
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Could not submit inquiry');
    } finally {
      setContactSending(false);
      setContactTurnstileToken(undefined);
      setContactTurnstileReset((n) => n + 1);
    }
  }

  const contactWhatsappUrl = buildWhatsAppUrl(
    cms.socialLinks.whatsappNumber,
    lang === 'bn'
      ? 'আসসালামু আলাইকুম, FUGLU COLLECTION সম্পর্কে একটি তথ্য জানতে চাই।'
      : 'Hello FUGLU COLLECTION concierge, I would like assistance with an inquiry.'
  );
  const contactMessengerUrl = buildMessengerUrl(cms.socialLinks.messengerUsername);

  return (
    <div className="max-w-4xl mx-auto px-6 py-14 space-y-10">
      {section === 'about' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-[#11110F]/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
                {lang === 'bn' ? 'আমাদের পরিচয়' : 'The House of FUGLU'}
              </div>
              <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#11110F]">
                {cms.brandNameEn}
              </h1>
            </div>

            <div className="atelier-panel p-7 sm:p-9 space-y-6">
              <p className="text-base text-[#2A2823] leading-relaxed whitespace-pre-line">
                {lang === 'bn' ? cms.pages.aboutBn : cms.pages.aboutEn}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-[#11110F]/10">
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#5C574E]">
                    {lang === 'bn' ? 'অবস্থান' : 'Atelier'}
                  </div>
                  <div className="text-sm text-[#11110F] leading-relaxed">
                    {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#5C574E]">
                    {lang === 'bn' ? 'হটলাইন' : 'Hotline'}
                  </div>
                  <div className="font-mono-num text-sm text-[#8F6E2C] font-medium">
                    {cms.pages.contactPhone ||
                      (lang === 'bn' ? 'CMS-এ নির্ধারিত হবে' : 'Configured via Admin CMS')}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#5C574E]">
                    {lang === 'bn' ? 'ইমেইল' : 'Email'}
                  </div>
                  <div className="text-sm text-[#11110F]">
                    {cms.pages.contactEmail ||
                      (lang === 'bn' ? 'CMS-এ নির্ধারিত হবে' : 'Configured via Admin CMS')}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </SectionReveal>
      )}

      {section === 'faq' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-[#11110F]/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
                {lang === 'bn' ? 'ক্রেতাদের সাধারণ জিজ্ঞাসা' : 'Client Care'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#11110F]">
                {t(lang, 'faqTitle')}
              </h1>
            </div>

            <div className="atelier-panel px-6 divide-y divide-[#11110F]/10">
              {cms.pages.faqItems.map((item) => {
                const isOpen = openFaq === item.id;
                return (
                  <div key={item.id} className="py-5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : item.id)}
                      className="w-full flex items-center justify-between text-left gap-4 text-base font-medium text-[#11110F] hover:text-[#8F6E2C] transition-colors"
                    >
                      <span>{lang === 'bn' ? item.questionBn : item.questionEn}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#8F6E2C] transition-transform duration-200 shrink-0 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: ATELIER_EASE }}
                          className="overflow-hidden"
                        >
                          <p className="mt-3 text-sm text-[#5C574E] leading-relaxed pr-6">
                            {lang === 'bn' ? item.answerBn : item.answerEn}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </section>
        </SectionReveal>
      )}

      {section === 'contact' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-[#11110F]/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
                {lang === 'bn' ? 'যোগাযোগ ও পরামর্শ' : 'Atelier Desk'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#11110F]">
                {t(lang, 'contactTitle')}
              </h1>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
              <div className="md:col-span-5 space-y-6">
                <p className="text-sm text-[#5C574E] leading-relaxed">
                  {lang === 'bn'
                    ? 'কাস্টমার সাপোর্ট, সাইজ পরামর্শ বা বাল্ক অর্ডারের জন্য সরাসরি আমাদের বার্তা পাঠান।'
                    : 'Reach our concierge desk for sizing guidance, order tracking, or boutique inquiries.'}
                </p>
                <div className="space-y-4 text-sm pt-2">
                  {cms.pages.contactPhone && (
                    <div className="flex items-center gap-3 text-[#11110F]">
                      <div className="w-9 h-9 rounded-lg bg-[#FAF7F0] border border-[#11110F]/12 flex items-center justify-center shrink-0">
                        <Phone className="w-4 h-4 text-[#8F6E2C]" />
                      </div>
                      <span className="font-mono-num">{cms.pages.contactPhone}</span>
                    </div>
                  )}
                  {cms.pages.contactEmail && (
                    <div className="flex items-center gap-3 text-[#11110F]">
                      <div className="w-9 h-9 rounded-lg bg-[#FAF7F0] border border-[#11110F]/12 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4 text-[#8F6E2C]" />
                      </div>
                      <span>{cms.pages.contactEmail}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-3 text-[#11110F]">
                    <div className="w-9 h-9 rounded-lg bg-[#FAF7F0] border border-[#11110F]/12 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4 text-[#8F6E2C]" />
                    </div>
                    <span className="pt-1.5 text-sm leading-relaxed">
                      {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                    </span>
                  </div>
                </div>

                {(contactWhatsappUrl || contactMessengerUrl) && (
                  <div className="pt-2 flex flex-wrap gap-2.5">
                    {contactWhatsappUrl && (
                      <a
                        href={contactWhatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#8F6E2C]" />
                        <span>{t(lang, 'chatWhatsApp')}</span>
                      </a>
                    )}
                    {contactMessengerUrl && (
                      <a
                        href={contactMessengerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#8F6E2C]" />
                        <span>{t(lang, 'chatMessenger')}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleContactSubmit}
                className="md:col-span-7 atelier-panel p-6 sm:p-7 space-y-4 atelier-card-shadow"
              >
                {contactTicketId && (
                  <div className="p-3.5 rounded-lg bg-[#C8A45D]/15 border border-[#C8A45D]/50 text-xs text-[#11110F]">
                    {lang === 'bn'
                      ? `আপনার সাপোর্ট টিকিট (${contactTicketId}) সংরক্ষিত হয়েছে। শীঘ্রই আমাদের টিম যোগাযোগ করবে।`
                      : `Support ticket ${contactTicketId} received. Our concierge team will respond shortly.`}
                  </div>
                )}
                {contactError && (
                  <div className="p-3.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                    {contactError}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-[#5C574E] mb-1.5" htmlFor="cnt-name">
                    {t(lang, 'fullName')}
                  </label>
                  <input
                    id="cnt-name"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#5C574E] mb-1.5" htmlFor="cnt-contact">
                      {lang === 'bn' ? 'ফোন বা ইমেইল' : 'Phone or Email'}
                    </label>
                    <input
                      id="cnt-contact"
                      required
                      value={contactChannel}
                      onChange={(e) => setContactChannel(e.target.value)}
                      placeholder="017XXXXXXXX / email@example.com"
                      className="atelier-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#5C574E] mb-1.5" htmlFor="cnt-order">
                      {lang === 'bn' ? 'অর্ডার # (ঐচ্ছিক)' : 'Order # (Optional)'}
                    </label>
                    <input
                      id="cnt-order"
                      value={contactOrderNumber}
                      onChange={(e) => setContactOrderNumber(e.target.value.toUpperCase())}
                      placeholder="FC-2026-10421"
                      className="atelier-input font-mono-num uppercase"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#5C574E] mb-1.5" htmlFor="cnt-msg">
                    {lang === 'bn' ? 'বার্তা' : 'Message'}
                  </label>
                  <textarea
                    id="cnt-msg"
                    rows={4}
                    required
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <TurnstileWidget
                  lang={lang}
                  surface="ivory"
                  disabled={isMockStoreActive()}
                  resetSignal={contactTurnstileReset}
                  onTokenChange={setContactTurnstileToken}
                />
                <button
                  type="submit"
                  disabled={contactSending}
                  className="atelier-btn-primary px-6 py-3 text-sm disabled:opacity-50"
                >
                  {contactSending ? '...' : t(lang, 'send')}
                </button>
              </form>
            </div>
          </section>
        </SectionReveal>
      )}

      {section === 'track' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-[#11110F]/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold">
                {lang === 'bn' ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#11110F]">
                {lang === 'bn' ? 'অর্ডার ট্র্যাকিং' : 'Track Your Order'}
              </h1>
              <p className="text-sm text-[#5C574E]">
                {lang === 'bn'
                  ? 'নিরাপত্তার জন্য আপনার অর্ডার নম্বর (যেমন FC-2026-10421) এবং চেকআউটে দেওয়া ফোন নম্বর লিখুন।'
                  : 'Enter your order reference number (e.g. FC-2026-10421) and checkout phone number to verify and view live progress.'}
              </p>
            </div>

            {paymentRedirectState && (
              <div
                className={`p-4 rounded-xl border text-xs leading-relaxed ${
                  paymentRedirectState === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                {paymentRedirectState === 'success'
                  ? lang === 'bn'
                    ? 'অনলাইন পেমেন্ট (SSLCommerz / bKash / Nagad) যাচাই সম্পন্ন হয়েছে এবং অর্ডারটি কনফার্ম করা হয়েছে। ইনভয়েস PDF ডাউনলোড ও লাইভ আপডেট দেখতে চেকআউট ফোন নম্বর দিন।'
                    : 'Your online payment (SSLCommerz / bKash / Nagad) has been verified and confirmed. Enter your checkout phone number below to view status and download your PDF invoice.'
                  : paymentRedirectState === 'cancelled'
                    ? lang === 'bn'
                      ? 'অনলাইন পেমেন্ট বাতিল করা হয়েছে। অনুগ্রহ করে অর্ডার স্ট্যাটাস যাচাই করুন অথবা ক্যাশ অন ডেলিভারিতে পুনরায় অর্ডার করুন।'
                      : 'The online payment session was cancelled. Check your order status below or place a new order.'
                    : lang === 'bn'
                      ? 'অনলাইন পেমেন্ট যাচাই সম্পন্ন হয়নি। নিচের অর্ডার নম্বর দিয়ে বর্তমান অবস্থা দেখুন।'
                      : 'The online payment could not be completed or verified. Verify your order status below.'}
              </div>
            )}

            <form onSubmit={handleTrackOrder} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                value={orderLookup}
                onChange={(e) => setOrderLookup(e.target.value)}
                placeholder="e.g. FC-2026-10421"
                aria-label="Order Number"
                required
                className="atelier-input sm:col-span-5 font-mono-num"
              />
              <input
                value={phoneLookup}
                onChange={(e) => setPhoneLookup(e.target.value)}
                placeholder={lang === 'bn' ? 'অর্ডারের ফোন (যেমন 01711000111)' : 'Order Phone (e.g. 01711000111)'}
                aria-label="Checkout Phone Number"
                required
                className="atelier-input sm:col-span-4 font-mono-num"
              />
              <button
                type="submit"
                disabled={lookupBusy}
                className="atelier-btn-primary sm:col-span-3 px-6 py-3 text-sm flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
              >
                <Search className="w-4 h-4" />
                <span>{lookupBusy ? '...' : lang === 'bn' ? 'যাচাই ও খুঁজুন' : 'Verify & Lookup'}</span>
              </button>
            </form>

            {lookupError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-300 text-xs text-red-800">
                {lookupError}
              </div>
            )}

            {foundOrder && (
              <div className="atelier-panel p-6 sm:p-7 space-y-6 text-sm atelier-card-shadow">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#11110F]/10">
                  <div className="flex items-center gap-3">
                    <PackageCheck className="w-5 h-5 text-[#8F6E2C]" />
                    <span className="font-mono-num text-lg font-semibold text-[#11110F]">
                      {foundOrder.orderNumber}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-xs font-mono-num uppercase tracking-wider text-[#11110F] border border-[#11110F]/15 px-3 py-1.5 rounded-md bg-[#F3EEE3]">
                      {foundOrder.status} · {foundOrder.paymentMethod}
                    </div>
                    <button
                      type="button"
                      disabled={pdfDownloading}
                      onClick={() => {
                        setPdfDownloading(true);
                        setLookupError('');
                        void downloadOrderInvoicePdf({
                          orderNumber: foundOrder.orderNumber,
                          phone: phoneLookup.trim(),
                          lang,
                        })
                          .catch((err) =>
                            setLookupError(
                              err instanceof Error ? err.message : 'Unable to download PDF invoice.'
                            )
                          )
                          .finally(() => setPdfDownloading(false));
                      }}
                      className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 text-[#8F6E2C]" />
                      <span>
                        {pdfDownloading
                          ? '...'
                          : lang === 'bn'
                            ? 'PDF ইনভয়েস'
                            : 'PDF Invoice'}
                      </span>
                    </button>
                  </div>
                </div>

                <OrderStatusTimeline status={foundOrder.status} lang={lang} surface="ivory" />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#5C574E] pt-2">
                  <div>
                    {lang === 'bn' ? 'শহর' : 'City'}:{' '}
                    <span className="text-[#11110F] font-medium">{foundOrder.city}</span>
                  </div>
                  <div>
                    {lang === 'bn' ? 'আইটেম সংখ্যা' : 'Items'}:{' '}
                    <span className="font-mono-num text-[#11110F] font-medium">
                      {foundOrder.itemCount}
                    </span>
                  </div>
                  <div>
                    {lang === 'bn' ? 'পেমেন্ট অবস্থা' : 'Payment'}:{' '}
                    <span className="text-[#11110F] font-medium">
                      {foundOrder.paymentVerificationStatus}
                    </span>
                  </div>
                </div>

                {foundOrder.items && foundOrder.items.length > 0 && (
                  <div className="pt-3 border-t border-[#11110F]/10 space-y-2 text-xs">
                    <div className="text-[11px] uppercase tracking-wider text-[#5C574E] font-semibold">
                      {lang === 'bn' ? 'অর্ডারকৃত পণ্যসমূহ' : 'Ordered Items'}
                    </div>
                    <div className="space-y-1.5">
                      {foundOrder.items.map((it, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 text-[#11110F]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {lang === 'bn' ? it.titleBn || it.titleEn : it.titleEn || it.titleBn}
                            </span>
                            <span className="text-[#5C574E]">({it.variantLabel})</span>
                            {it.color && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F3EEE3] border border-[#11110F]/10 text-[#11110F]">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-[#11110F]/20 inline-block"
                                  style={{
                                    backgroundColor: it.colorHex || resolveColorHex(it.color),
                                  }}
                                />
                                <span>{it.color}</span>
                              </span>
                            )}
                          </div>
                          <span className="font-mono-num text-[#5C574E]">× {it.quantity}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#11110F]/10 text-xs text-[#5C574E]">
                  <span>
                    {t(lang, 'subtotal')}:{' '}
                    <span className="font-mono-num text-[#11110F]">
                      {formatBDT(foundOrder.subtotalBDT, lang)}
                    </span>{' '}
                    {foundOrder.discountBDT && foundOrder.discountBDT > 0 ? (
                      <>
                        · {t(lang, 'discount')}:{' '}
                        <span className="font-mono-num text-[#8F6E2C]">
                          -{formatBDT(foundOrder.discountBDT, lang)}
                        </span>{' '}
                      </>
                    ) : null}
                    · {t(lang, 'deliveryFee')}:{' '}
                    <span className="font-mono-num text-[#11110F]">
                      {formatBDT(foundOrder.deliveryFeeBDT, lang)}
                    </span>
                  </span>
                  <span className="font-mono-num text-base font-semibold text-[#11110F]">
                    {t(lang, 'total')}: {formatBDT(foundOrder.totalBDT, lang)}
                  </span>
                </div>

                {(cms.socialLinks.whatsappNumber || cms.socialLinks.messengerUsername) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#11110F]/10 text-xs">
                    <span className="text-[#5C574E]">
                      {lang === 'bn' ? 'এই অর্ডার নিয়ে সহায়তা প্রয়োজন?' : 'Need help with this order?'}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(() => {
                        const wa = buildWhatsAppUrl(
                          cms.socialLinks.whatsappNumber,
                          `Hello FUGLU COLLECTION, I need support for Order ${foundOrder.orderNumber}.`
                        );
                        return wa ? (
                          <a
                            href={wa}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3 text-[#8F6E2C]" />
                            <span>{t(lang, 'chatWhatsApp')}</span>
                          </a>
                        ) : null;
                      })()}
                      {(() => {
                        const ms = buildMessengerUrl(cms.socialLinks.messengerUsername);
                        return ms ? (
                          <a
                            href={ms}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3 text-[#8F6E2C]" />
                            <span>{t(lang, 'chatMessenger')}</span>
                          </a>
                        ) : null;
                      })()}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </SectionReveal>
      )}

      {(section === 'privacy' ||
        section === 'terms' ||
        section === 'shipping' ||
        section === 'returns') && (
        <SectionReveal>
          <section className="space-y-6 max-w-3xl">
            <div className="space-y-3 border-b border-[#11110F]/12 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#8F6E2C] font-sans-ui font-semibold flex items-center gap-2">
                {section === 'shipping' && <Truck className="w-3.5 h-3.5" />}
                {section === 'returns' && <RotateCcw className="w-3.5 h-3.5" />}
                <span>{lang === 'bn' ? 'নীতিমালা' : 'House Policies'}</span>
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#11110F]">
                {section === 'privacy'
                  ? t(lang, 'privacyTitle')
                  : section === 'terms'
                    ? t(lang, 'termsTitle')
                    : section === 'shipping'
                      ? t(lang, 'shippingTitle')
                      : t(lang, 'returnsTitle')}
              </h1>
            </div>
            <div className="atelier-panel p-7 sm:p-8">
              <p className="text-sm text-[#2A2823] leading-relaxed whitespace-pre-line">
                {section === 'privacy'
                  ? lang === 'bn'
                    ? cms.pages.privacyBn
                    : cms.pages.privacyEn
                  : section === 'terms'
                    ? lang === 'bn'
                      ? cms.pages.termsBn
                      : cms.pages.termsEn
                    : section === 'shipping'
                      ? lang === 'bn'
                        ? cms.pages.shippingPolicyBn
                        : cms.pages.shippingPolicyEn
                      : lang === 'bn'
                        ? cms.pages.returnsPolicyBn
                        : cms.pages.returnsPolicyEn}
              </p>
            </div>
          </section>
        </SectionReveal>
      )}
    </div>
  );
}
