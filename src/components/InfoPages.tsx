import { useState, type FormEvent } from 'react';
import { Check, ChevronDown, Mail, MapPin, Phone, Search } from 'lucide-react';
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
      <div className="max-w-4xl mx-auto px-6 py-20 text-center text-sm text-[#A9A297]">
        {lang === 'bn'
          ? 'বর্তমানে কোনো সক্রিয় প্রমোশনাল ক্যাম্পেইন নেই।'
          : 'No active promotional landing pages published right now.'}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-12 space-y-12">
      {promoPages.map((promo) => {
        const linkedProduct = products.find((p) => p.id === promo.productId) || products[0];
        const benefits = lang === 'bn' ? promo.benefitsBn : promo.benefitsEn;
        return (
          <section
            key={promo.id}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl overflow-hidden atelier-card-shadow"
          >
            <div className="lg:col-span-6">
              <MediaImage
                src={promo.heroImageUrl}
                alt={lang === 'bn' ? promo.titleBn : promo.titleEn}
                aspectClass="aspect-[4/3] lg:h-full"
              />
            </div>
            <div className="lg:col-span-6 p-8 md:p-10 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="text-xs text-[#CE8B73] tracking-wide font-sans-ui">
                  {lang === 'bn' ? promo.eyebrowBn : promo.eyebrowEn}
                </div>
                <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6] leading-tight">
                  {lang === 'bn' ? promo.titleBn : promo.titleEn}
                </h1>
                <p className="text-sm text-[#A9A297] leading-relaxed">
                  {lang === 'bn' ? promo.subtitleBn : promo.subtitleEn}
                </p>

                <div className="flex items-baseline gap-3 pt-1">
                  <span className="font-mono-num text-2xl font-semibold text-[#CE8B73]">
                    {formatBDT(promo.offerPriceBDT, lang)}
                  </span>
                  {linkedProduct && linkedProduct.priceBDT > promo.offerPriceBDT && (
                    <span className="font-mono-num text-sm text-[#A9A297] line-through">
                      {formatBDT(linkedProduct.priceBDT, lang)}
                    </span>
                  )}
                </div>

                {benefits.length > 0 && (
                  <ul className="space-y-2.5 pt-2">
                    {benefits.map((b, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-sm text-[#F4EFE6]/90">
                        <Check className="w-4 h-4 text-[#CE8B73] shrink-0 mt-0.5" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {linkedProduct && (
                <div className="pt-4 border-t border-[#F4EFE6]/10 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-[#A9A297]">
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
                    className="px-6 py-3 rounded-lg bg-[#CE8B73] hover:bg-[#DF9E87] text-[#0B1211] font-semibold text-sm transition-colors whitespace-nowrap"
                  >
                    {t(lang, 'buyNow')}
                  </button>
                </div>
              )}
            </div>
          </section>
        );
      })}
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
    <div className="max-w-4xl mx-auto px-6 py-12 space-y-10">
      {section === 'about' && (
        <section className="space-y-6">
          <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#F4EFE6]">
            {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
          </h1>
          <p className="text-base text-[#F4EFE6]/85 leading-relaxed whitespace-pre-line">
            {lang === 'bn' ? cms.pages.aboutBn : cms.pages.aboutEn}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-[#F4EFE6]/10">
            <div>
              <div className="text-xs text-[#A9A297]">{lang === 'bn' ? 'অবস্থান' : 'Atelier'}</div>
              <div className="text-sm text-[#F4EFE6] mt-1">
                {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A9A297]">{lang === 'bn' ? 'হটলাইন' : 'Hotline'}</div>
              <div className="font-mono-num text-sm text-[#CE8B73] mt-1">
                {cms.pages.contactPhone || (lang === 'bn' ? 'CMS-এ নির্ধারিত হবে' : 'Configured via Admin CMS')}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A9A297]">{lang === 'bn' ? 'ইমেইল' : 'Email'}</div>
              <div className="text-sm text-[#F4EFE6] mt-1">
                {cms.pages.contactEmail || (lang === 'bn' ? 'CMS-এ নির্ধারিত হবে' : 'Configured via Admin CMS')}
              </div>
            </div>
          </div>
        </section>
      )}

      {section === 'faq' && (
        <section className="space-y-6">
          <h1 className="font-display text-3xl font-semibold text-[#F4EFE6]">
            {t(lang, 'faqTitle')}
          </h1>
          <div className="divide-y divide-[#F4EFE6]/10 border-y border-[#F4EFE6]/10">
            {cms.pages.faqItems.map((item) => {
              const isOpen = openFaq === item.id;
              return (
                <div key={item.id} className="py-4">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : item.id)}
                    className="w-full flex items-center justify-between text-left gap-4 text-base font-medium text-[#F4EFE6]"
                  >
                    <span>{lang === 'bn' ? item.questionBn : item.questionEn}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#CE8B73] transition-transform shrink-0 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-3 text-sm text-[#A9A297] leading-relaxed">
                      {lang === 'bn' ? item.answerBn : item.answerEn}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {section === 'contact' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4">
            <h1 className="font-display text-3xl font-semibold text-[#F4EFE6]">
              {t(lang, 'contactTitle')}
            </h1>
            <p className="text-sm text-[#A9A297]">
              {lang === 'bn'
                ? 'কাস্টমার সাপোর্ট, সাইজ পরামর্শ বা বাল্ক অর্ডারের জন্য বার্তা পাঠান।'
                : 'Reach our concierge desk for sizing guidance, order tracking, or inquiries.'}
            </p>
            <div className="space-y-3 text-sm pt-2">
              {cms.pages.contactPhone && (
                <div className="flex items-center gap-3 text-[#F4EFE6]">
                  <Phone className="w-4 h-4 text-[#CE8B73]" />
                  <span className="font-mono-num">{cms.pages.contactPhone}</span>
                </div>
              )}
              {cms.pages.contactEmail && (
                <div className="flex items-center gap-3 text-[#F4EFE6]">
                  <Mail className="w-4 h-4 text-[#CE8B73]" />
                  <span>{cms.pages.contactEmail}</span>
                </div>
              )}
              <div className="flex items-start gap-3 text-[#F4EFE6]">
                <MapPin className="w-4 h-4 text-[#CE8B73] shrink-0 mt-0.5" />
                <span>
                  {lang === 'bn' ? cms.pages.contactAddressBn : cms.pages.contactAddressEn}
                </span>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleContactSubmit}
            className="bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl p-6 space-y-4"
          >
            {contactSent && (
              <div className="p-3 rounded-lg bg-[#CE8B73]/15 border border-[#CE8B73]/40 text-xs text-[#F4EFE6]">
                {lang === 'bn'
                  ? 'আপনার বার্তাটি সার্ভারের ইনবক্সে সংরক্ষিত হয়েছে। শীঘ্রই আমরা যোগাযোগ করব।'
                  : 'Thank you. Your inquiry has been saved for our team to review.'}
              </div>
            )}
            {contactError && (
              <div className="p-3 rounded-lg bg-red-950/50 border border-red-400/30 text-xs text-red-200">
                {contactError}
              </div>
            )}
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cnt-name">
                {t(lang, 'fullName')}
              </label>
              <input
                id="cnt-name"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cnt-contact">
                {lang === 'bn' ? 'ফোন বা ইমেইল' : 'Phone or Email'}
              </label>
              <input
                id="cnt-contact"
                value={contactChannel}
                onChange={(e) => setContactChannel(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cnt-msg">
                {lang === 'bn' ? 'বার্তা' : 'Message'}
              </label>
              <textarea
                id="cnt-msg"
                rows={4}
                required
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
              />
            </div>
            <button
              type="submit"
              disabled={contactSending}
              className="px-5 py-2.5 rounded-lg bg-[#CE8B73] text-[#0B1211] font-semibold text-sm disabled:opacity-50"
            >
              {contactSending ? '...' : t(lang, 'send')}
            </button>
          </form>
        </section>
      )}

      {section === 'track' && (
        <section className="space-y-6">
          <h1 className="font-display text-3xl font-semibold text-[#F4EFE6]">
            {lang === 'bn' ? 'অর্ডার ট্র্যাকিং' : 'Track Your Order'}
          </h1>
          <form onSubmit={handleTrackOrder} className="flex gap-3">
            <input
              value={orderLookup}
              onChange={(e) => setOrderLookup(e.target.value)}
              placeholder="e.g. FC-2026-1042"
              aria-label="Order Number"
              className="flex-1 px-4 py-2.5 rounded-lg bg-[#121C1A] border border-[#F4EFE6]/15 text-sm font-mono-num text-[#F4EFE6]"
            />
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-[#CE8B73] text-[#0B1211] font-semibold text-sm flex items-center gap-2"
            >
              <Search className="w-4 h-4" />
              <span>{lang === 'bn' ? 'খুঁজুন' : 'Lookup'}</span>
            </button>
          </form>
          {lookupError && <p className="text-sm text-red-400">{lookupError}</p>}
          {foundOrder && (
            <div className="bg-[#121C1A] border border-[#F4EFE6]/15 rounded-xl p-6 space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-num text-base font-semibold text-[#CE8B73]">
                  {foundOrder.orderNumber}
                </span>
                <span className="uppercase text-xs text-[#F4EFE6]">
                  {foundOrder.status} · {foundOrder.paymentMethod?.toUpperCase()}
                </span>
              </div>
              <div className="text-xs text-[#A9A297]">
                {foundOrder.city} · Payment status: {foundOrder.paymentVerificationStatus || 'pending'}
              </div>
              {Array.isArray(foundOrder.items) && (
                <div className="divide-y divide-[#F4EFE6]/10 border-t border-[#F4EFE6]/10 pt-2 text-xs">
                  {foundOrder.items.map((it, idx) => (
                    <div key={idx} className="py-2 flex justify-between">
                      <span>
                        {lang === 'bn' ? it.titleBn : it.titleEn} ({it.variantLabel}) × {it.quantity}
                      </span>
                      <span className="font-mono-num">
                        {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {typeof foundOrder.totalBDT === 'number' && (
                <div className="font-mono-num text-[#CE8B73] text-right pt-2 border-t border-[#F4EFE6]/10">
                  {t(lang, 'total')}: {formatBDT(foundOrder.totalBDT, lang)}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {section === 'privacy' && (
        <section className="space-y-4">
          <h1 className="font-display text-3xl font-semibold text-[#F4EFE6]">
            {t(lang, 'privacyTitle')}
          </h1>
          <p className="text-sm text-[#F4EFE6]/85 leading-relaxed whitespace-pre-line">
            {lang === 'bn' ? cms.pages.privacyBn : cms.pages.privacyEn}
          </p>
        </section>
      )}

      {section === 'terms' && (
        <section className="space-y-4">
          <h1 className="font-display text-3xl font-semibold text-[#F4EFE6]">
            {t(lang, 'termsTitle')}
          </h1>
          <p className="text-sm text-[#F4EFE6]/85 leading-relaxed whitespace-pre-line">
            {lang === 'bn' ? cms.pages.termsBn : cms.pages.termsEn}
          </p>
        </section>
      )}
    </div>
  );
}
