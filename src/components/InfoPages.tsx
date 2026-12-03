import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Mail, MapPin, PackageCheck, Phone, Search } from 'lucide-react';
import {
  formatBDT,
  type Language,
  type Order,
  type Product,
  type PromoPage,
  type SiteCMSConfig,
} from '../lib/commerce';
import { t } from '../lib/i18n';
import { MediaImage } from './MediaImage';
import { ATELIER_EASE, SectionReveal } from './MotionPrimitives';

interface PromoLandingViewProps {
  promoPages: PromoPage[];
  products: Product[];
  lang: Language;
  onOrderPromoProduct: (product: Product) => void;
}

export function PromoLandingView({
  promoPages,
  products,
  lang,
  onOrderPromoProduct,
}: PromoLandingViewProps) {
  if (promoPages.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-24 text-center space-y-3">
        <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
          {lang === 'bn' ? 'প্রমোশনাল কালেকশন' : 'Curated Campaigns'}
        </div>
        <p className="text-sm text-[#A9A297]">
          {lang === 'bn'
            ? 'বর্তমানে কোনো সক্রিয় প্রমোশনাল ক্যাম্পেইন নেই।'
            : 'No active promotional landing pages published right now.'}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-14 space-y-12">
      <SectionReveal className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
        <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
          {lang === 'bn' ? 'বিশেষ ফানেল অফার' : 'Seasonal Spotlight'}
        </div>
        <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#F4EFE6] leading-tight">
          {t(lang, 'navPromo')}
        </h1>
      </SectionReveal>

      <div className="space-y-12">
        {promoPages.map((promo) => {
          const linkedProduct = products.find((p) => p.id === promo.productId) || products[0];
          const benefits = lang === 'bn' ? promo.benefitsBn : promo.benefitsEn;
          const discountPercent =
            linkedProduct && linkedProduct.priceBDT > promo.offerPriceBDT
              ? Math.round(
                  ((linkedProduct.priceBDT - promo.offerPriceBDT) / linkedProduct.priceBDT) * 100
                )
              : 0;

          return (
            <SectionReveal key={promo.id}>
              <section className="grid grid-cols-1 lg:grid-cols-12 items-stretch atelier-panel overflow-hidden atelier-card-shadow">
                <div className="lg:col-span-6 relative">
                  <MediaImage
                    src={promo.heroImageUrl}
                    alt={lang === 'bn' ? promo.titleBn : promo.titleEn}
                    aspectClass="aspect-[4/3] lg:h-full"
                    zoomOnHover
                  />
                </div>
                <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-between gap-8">
                  <div className="space-y-5">
                    <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.2em] text-[#CE8B73] font-sans-ui">
                      <span>{lang === 'bn' ? promo.eyebrowBn : promo.eyebrowEn}</span>
                      <span className="h-px w-8 bg-[#CE8B73]/45" aria-hidden="true" />
                    </div>

                    <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6] leading-[1.15]">
                      {lang === 'bn' ? promo.titleBn : promo.titleEn}
                    </h2>

                    <p className="text-sm text-[#A9A297] leading-relaxed">
                      {lang === 'bn' ? promo.subtitleBn : promo.subtitleEn}
                    </p>

                    <div className="flex flex-wrap items-baseline gap-3 pt-1">
                      <span className="font-mono-num text-2xl sm:text-3xl font-semibold text-[#CE8B73]">
                        {formatBDT(promo.offerPriceBDT, lang)}
                      </span>
                      {linkedProduct && linkedProduct.priceBDT > promo.offerPriceBDT && (
                        <>
                          <span className="font-mono-num text-sm text-[#A9A297] line-through">
                            {formatBDT(linkedProduct.priceBDT, lang)}
                          </span>
                          {discountPercent > 0 && (
                            <span className="font-mono-num text-xs text-[#CE8B73]">
                              -{discountPercent}%
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {benefits.length > 0 && (
                      <ul className="space-y-3 pt-2 border-t border-[#F4EFE6]/10">
                        {benefits.map((b, i) => (
                          <li key={i} className="flex items-start gap-3 text-sm text-[#F4EFE6]/90">
                            <Check className="w-4 h-4 text-[#CE8B73] shrink-0 mt-0.5" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {linkedProduct && (
                    <div className="pt-5 border-t border-[#F4EFE6]/10 flex flex-wrap items-center justify-between gap-4">
                      <div className="text-xs text-[#A9A297] max-w-xs">
                        {lang === 'bn' ? promo.promoVideoCaptionBn : promo.promoVideoCaptionEn}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOrderPromoProduct({
                            ...linkedProduct,
                            priceBDT: promo.offerPriceBDT,
                          })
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
  section: 'about' | 'faq' | 'contact' | 'privacy' | 'terms' | 'track';
  cms: SiteCMSConfig;
  lang: Language;
}

export function StaticInfoPages({ section, cms, lang }: StaticInfoPagesProps) {
  const [openFaq, setOpenFaq] = useState<string | null>(cms.pages.faqItems[0]?.id || null);
  const [orderLookup, setOrderLookup] = useState('');
  const [foundOrder, setFoundOrder] = useState<Partial<Order> | null>(null);
  const [lookupError, setLookupError] = useState('');

  // Contact form state backed by POST /api/contact
  const [contactName, setContactName] = useState('');
  const [contactChannel, setContactChannel] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState('');

  async function handleTrackOrder(e: FormEvent) {
    e.preventDefault();
    setLookupError('');
    setFoundOrder(null);
    if (!orderLookup.trim()) return;
    try {
      const res = await fetch(`/api/orders/track/${encodeURIComponent(orderLookup.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order not found');
      setFoundOrder(data.order);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Order not found');
    }
  }

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    setContactError('');
    setContactSent(false);
    setContactSending(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'FugluSPA',
        },
        body: JSON.stringify({
          name: contactName,
          contact: contactChannel,
          message: contactMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message');
      setContactSent(true);
      setContactName('');
      setContactChannel('');
      setContactMessage('');
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Could not submit inquiry');
    } finally {
      setContactSending(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-14 space-y-10">
      {section === 'about' && (
        <SectionReveal>
          <section className="space-y-8">
            <div className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'আমাদের পরিচয়' : 'The House of Fuglu'}
              </div>
              <h1 className="font-display text-3xl md:text-5xl font-semibold text-[#F4EFE6]">
                {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
              </h1>
            </div>

            <div className="atelier-panel p-7 sm:p-9 space-y-6">
              <p className="text-base text-[#F4EFE6]/85 leading-relaxed whitespace-pre-line">
                {lang === 'bn' ? cms.pages.aboutBn : cms.pages.aboutEn}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-[#F4EFE6]/10">
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                    {lang === 'bn' ? 'অবস্থান' : 'Atelier'}
                  </div>
                  <div className="text-sm text-[#F4EFE6] leading-relaxed">
                    {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                    {lang === 'bn' ? 'হটলাইন' : 'Hotline'}
                  </div>
                  <div className="font-mono-num text-sm text-[#CE8B73]">
                    {cms.pages.contactPhone ||
                      (lang === 'bn' ? 'CMS-এ নির্ধারিত হবে' : 'Configured via Admin CMS')}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                    {lang === 'bn' ? 'ইমেইল' : 'Email'}
                  </div>
                  <div className="text-sm text-[#F4EFE6]">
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
            <div className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'ক্রেতাদের সাধারণ জিজ্ঞাসা' : 'Client Care'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6]">
                {t(lang, 'faqTitle')}
              </h1>
            </div>

            <div className="divide-y divide-[#F4EFE6]/10 border-y border-[#F4EFE6]/10">
              {cms.pages.faqItems.map((item) => {
                const isOpen = openFaq === item.id;
                return (
                  <div key={item.id} className="py-5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : item.id)}
                      className="w-full flex items-center justify-between text-left gap-4 text-base font-medium text-[#F4EFE6] hover:text-[#CE8B73] transition-colors"
                    >
                      <span>{lang === 'bn' ? item.questionBn : item.questionEn}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#CE8B73] transition-transform duration-200 shrink-0 ${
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
                          <p className="mt-3 text-sm text-[#A9A297] leading-relaxed pr-6">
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
            <div className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'যোগাযোগ ও পরামর্শ' : 'Atelier Desk'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6]">
                {t(lang, 'contactTitle')}
              </h1>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
              <div className="md:col-span-5 space-y-6">
                <p className="text-sm text-[#A9A297] leading-relaxed">
                  {lang === 'bn'
                    ? 'কাস্টমার সাপোর্ট, সাইজ পরামর্শ বা বাল্ক অর্ডারের জন্য সরাসরি আমাদের বার্তা পাঠান।'
                    : 'Reach our concierge desk for sizing guidance, order tracking, or boutique inquiries.'}
                </p>
                <div className="space-y-4 text-sm pt-2">
                  {cms.pages.contactPhone && (
                    <div className="flex items-center gap-3 text-[#F4EFE6]">
                      <div className="w-9 h-9 rounded-lg bg-[#121C1A] border border-[#F4EFE6]/12 flex items-center justify-center shrink-0">
                        <Phone className="w-4 h-4 text-[#CE8B73]" />
                      </div>
                      <span className="font-mono-num">{cms.pages.contactPhone}</span>
                    </div>
                  )}
                  {cms.pages.contactEmail && (
                    <div className="flex items-center gap-3 text-[#F4EFE6]">
                      <div className="w-9 h-9 rounded-lg bg-[#121C1A] border border-[#F4EFE6]/12 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4 text-[#CE8B73]" />
                      </div>
                      <span>{cms.pages.contactEmail}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-3 text-[#F4EFE6]">
                    <div className="w-9 h-9 rounded-lg bg-[#121C1A] border border-[#F4EFE6]/12 flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4 text-[#CE8B73]" />
                    </div>
                    <span className="pt-1.5 text-sm leading-relaxed">
                      {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                    </span>
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleContactSubmit}
                className="md:col-span-7 atelier-panel p-6 sm:p-7 space-y-4 atelier-card-shadow"
              >
                {contactSent && (
                  <div className="p-3.5 rounded-lg bg-[#CE8B73]/15 border border-[#CE8B73]/40 text-xs text-[#F4EFE6]">
                    {lang === 'bn'
                      ? 'আপনার বার্তাটি সার্ভারের ইনবক্সে সংরক্ষিত হয়েছে। শীঘ্রই আমরা যোগাযোগ করব।'
                      : 'Thank you. Your inquiry has been saved for our team to review.'}
                  </div>
                )}
                {contactError && (
                  <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-400/30 text-xs text-red-200">
                    {contactError}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="cnt-name">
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
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="cnt-contact">
                    {lang === 'bn' ? 'ফোন বা ইমেইল' : 'Phone or Email'}
                  </label>
                  <input
                    id="cnt-contact"
                    value={contactChannel}
                    onChange={(e) => setContactChannel(e.target.value)}
                    className="atelier-input"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="cnt-msg">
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
            <div className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'অর্ডার স্ট্যাটাস' : 'Order Status'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6]">
                {lang === 'bn' ? 'অর্ডার ট্র্যাকিং' : 'Track Your Order'}
              </h1>
              <p className="text-sm text-[#A9A297]">
                {lang === 'bn'
                  ? 'আপনার অর্ডার নম্বর (যেমন FC-2026-1042) লিখে সর্বশেষ অবস্থা দেখুন।'
                  : 'Enter your order reference number (e.g. FC-2026-1042) to inspect fulfillment status.'}
              </p>
            </div>

            <form onSubmit={handleTrackOrder} className="flex flex-col sm:flex-row gap-3">
              <input
                value={orderLookup}
                onChange={(e) => setOrderLookup(e.target.value)}
                placeholder="e.g. FC-2026-1042"
                aria-label="Order Number"
                className="atelier-input flex-1 font-mono-num"
              />
              <button
                type="submit"
                className="atelier-btn-primary px-6 py-3 text-sm flex items-center justify-center gap-2 shrink-0"
              >
                <Search className="w-4 h-4" />
                <span>{lang === 'bn' ? 'খুঁজুন' : 'Lookup'}</span>
              </button>
            </form>

            {lookupError && (
              <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-400/30 text-xs text-red-200">
                {lookupError}
              </div>
            )}

            {foundOrder && (
              <div className="atelier-panel p-6 sm:p-7 space-y-5 text-sm atelier-card-shadow">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F4EFE6]/10">
                  <div className="flex items-center gap-3">
                    <PackageCheck className="w-5 h-5 text-[#CE8B73]" />
                    <span className="font-mono-num text-lg font-semibold text-[#CE8B73]">
                      {foundOrder.orderNumber}
                    </span>
                  </div>
                  <div className="text-xs font-mono-num uppercase tracking-wider text-[#F4EFE6] border border-[#F4EFE6]/15 px-3 py-1.5 rounded-md bg-[#0B1211]">
                    {foundOrder.status} · {foundOrder.paymentMethod}
                  </div>
                </div>

                <div className="text-xs text-[#A9A297]">
                  {foundOrder.city} · Payment status:{' '}
                  <span className="text-[#F4EFE6]">
                    {foundOrder.paymentVerificationStatus || 'pending'}
                  </span>
                </div>

                {Array.isArray(foundOrder.items) && (
                  <div className="divide-y divide-[#F4EFE6]/10 border-t border-[#F4EFE6]/10 pt-2 text-xs">
                    {foundOrder.items.map((it, idx) => (
                      <div key={idx} className="py-2.5 flex justify-between gap-4">
                        <span className="text-[#F4EFE6]">
                          {lang === 'bn' ? it.titleBn : it.titleEn}{' '}
                          <span className="text-[#A9A297]">
                            ({it.variantLabel}) × {it.quantity}
                          </span>
                        </span>
                        <span className="font-mono-num text-[#F4EFE6] shrink-0">
                          {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {typeof foundOrder.totalBDT === 'number' && (
                  <div className="font-mono-num text-base font-semibold text-[#CE8B73] text-right pt-3 border-t border-[#F4EFE6]/10">
                    {t(lang, 'total')}: {formatBDT(foundOrder.totalBDT, lang)}
                  </div>
                )}
              </div>
            )}
          </section>
        </SectionReveal>
      )}

      {(section === 'privacy' || section === 'terms') && (
        <SectionReveal>
          <section className="space-y-6 max-w-3xl">
            <div className="space-y-3 border-b border-[#F4EFE6]/10 pb-6">
              <div className="text-[11px] uppercase tracking-[0.22em] text-[#CE8B73] font-sans-ui">
                {lang === 'bn' ? 'নীতিমালা' : 'House Policies'}
              </div>
              <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6]">
                {section === 'privacy' ? t(lang, 'privacyTitle') : t(lang, 'termsTitle')}
              </h1>
            </div>
            <div className="atelier-panel p-7 sm:p-8">
              <p className="text-sm text-[#F4EFE6]/85 leading-relaxed whitespace-pre-line">
                {section === 'privacy'
                  ? lang === 'bn'
                    ? cms.pages.privacyBn
                    : cms.pages.privacyEn
                  : lang === 'bn'
                    ? cms.pages.termsBn
                    : cms.pages.termsEn}
              </p>
            </div>
          </section>
        </SectionReveal>
      )}
    </div>
  );
}
