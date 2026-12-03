import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Printer, X } from 'lucide-react';
import {
  calculateCartTotals,
  formatBDT,
  type CartItem,
  type CustomerPublic,
  type Language,
  type Order,
  type PaymentMethod,
  type ShippingZone,
  type SiteCMSConfig,
} from '../lib/commerce';
import { t } from '../lib/i18n';
import { ATELIER_EASE } from './MotionPrimitives';

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  cms: SiteCMSConfig;
  lang: Language;
  customer: CustomerPublic | null;
  customerToken: string | null;
  onClose: () => void;
  onOrderSuccess: (order: Order) => void;
}

export function CheckoutModal({
  open,
  items,
  cms,
  lang,
  customer,
  customerToken,
  onClose,
  onOrderSuccess,
}: CheckoutModalProps) {
  const [name, setName] = useState(customer?.name || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [email, setEmail] = useState(customer?.email || '');
  const [city, setCity] = useState(customer?.defaultCity || 'Dhaka');
  const [address, setAddress] = useState(customer?.defaultAddress || '');
  const [zone, setZone] = useState<ShippingZone>('dhaka');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (customer) {
      setName((prev) => prev || customer.name || '');
      setPhone((prev) => prev || customer.phone || '');
      setEmail((prev) => prev || customer.email || '');
      setCity((prev) => (prev === 'Dhaka' && customer.defaultCity ? customer.defaultCity : prev));
      setAddress((prev) => prev || customer.defaultAddress || '');
    }
  }, [customer, open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setConfirmedOrder(null);
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const methods = cms.paymentConfig.methods;
  const availableMethods: PaymentMethod[] = (['cod', 'bkash', 'nagad', 'rocket', 'card'] as PaymentMethod[]).filter(
    (m) => methods?.[m]?.enabled
  );

  const totals = calculateCartTotals(
    items,
    zone,
    cms.freeShippingThreshold,
    cms.dhakaDeliveryFee,
    cms.outsideDhakaDeliveryFee
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (
      (paymentMethod === 'bkash' || paymentMethod === 'nagad' || paymentMethod === 'rocket') &&
      paymentRef.trim().length < 4
    ) {
      setError(
        lang === 'bn'
          ? 'মোবাইল পেমেন্টের ট্রানজেকশন আইডি অথবা শেষ ৪ ডিজিট লিখুন।'
          : 'Please enter the Transaction ID or last 4 digits for manual verification.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FugluSPA',
      };
      if (customerToken) headers.Authorization = `Bearer ${customerToken}`;

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          customerEmail: email,
          city,
          address,
          shippingZone: zone,
          paymentMethod,
          paymentReference: paymentRef,
          notes,
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not place order.');
      }
      setConfirmedOrder(data.order);
      onOrderSuccess(data.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const activeSetting = methods?.[paymentMethod];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmedOrder(null);
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'checkoutTitle')}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.26, ease: ATELIER_EASE }}
            className="relative w-full max-w-3xl bg-[#121C1A] border border-[#F4EFE6]/15 rounded-xl p-5 sm:p-8 my-auto max-h-[94vh] overflow-y-auto atelier-card-shadow"
          >
            <button
              type="button"
              onClick={() => {
                setConfirmedOrder(null);
                onClose();
              }}
              aria-label="Close checkout"
              className="no-print absolute top-4 right-4 w-10 h-10 rounded-lg border border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6] hover:border-[#CE8B73]/50 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {confirmedOrder ? (
              <div className="space-y-6">
                <div className="flex items-start gap-3.5 pb-5 border-b border-[#F4EFE6]/12 pr-10">
                  <CheckCircle2 className="w-7 h-7 text-[#CE8B73] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.16em] text-[#CE8B73] font-sans-ui">
                      {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4EFE6] mt-0.5">
                      {t(lang, 'orderConfirmedTitle')}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#A9A297] mt-1">
                      <span className="font-mono-num text-[#F4EFE6] font-medium">
                        {confirmedOrder.orderNumber}
                      </span>
                      {' · '}
                      {new Date(confirmedOrder.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-[#0B1211] p-5 rounded-xl border border-[#F4EFE6]/10">
                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                      {lang === 'bn' ? 'ক্রেতার তথ্য' : 'Customer & Delivery'}
                    </p>
                    <p className="font-medium text-[#F4EFE6]">{confirmedOrder.customerName}</p>
                    <p className="font-mono-num text-xs text-[#A9A297]">
                      {confirmedOrder.customerPhone}
                    </p>
                    <p className="text-xs text-[#A9A297] leading-relaxed">
                      {confirmedOrder.address}, {confirmedOrder.city}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wider text-[#A9A297]">
                      {lang === 'bn' ? 'পেমেন্ট ও ভেরিফিকেশন' : 'Payment & Verification'}
                    </p>
                    <p className="font-medium uppercase text-[#CE8B73]">
                      {confirmedOrder.paymentMethod}
                    </p>
                    {confirmedOrder.paymentReference && (
                      <p className="font-mono-num text-xs text-[#A9A297]">
                        Ref: {confirmedOrder.paymentReference}
                      </p>
                    )}
                    <p className="text-xs text-[#F4EFE6]">
                      Order: {confirmedOrder.status} · Payment:{' '}
                      {confirmedOrder.paymentVerificationStatus || 'pending_cod'}
                    </p>
                  </div>
                </div>

                <div className="border border-[#F4EFE6]/12 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-[#0B1211] text-[11px] uppercase tracking-wider text-[#A9A297]">
                      <tr>
                        <th className="text-left px-4 py-3">Item</th>
                        <th className="text-right px-4 py-3">Qty</th>
                        <th className="text-right px-4 py-3">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EFE6]/10">
                      {confirmedOrder.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-3">
                            <div className="text-[#F4EFE6]">
                              {lang === 'bn' ? it.titleBn : it.titleEn}
                            </div>
                            <div className="text-xs text-[#A9A297]">{it.variantLabel}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-num">{it.quantity}</td>
                          <td className="px-4 py-3 text-right font-mono-num">
                            {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="bg-[#0B1211] px-4 py-3.5 border-t border-[#F4EFE6]/10 flex flex-col items-end gap-1 text-sm">
                    <div className="text-[#A9A297] text-xs">
                      {t(lang, 'subtotal')}:{' '}
                      <span className="font-mono-num text-[#F4EFE6]">
                        {formatBDT(confirmedOrder.subtotalBDT, lang)}
                      </span>
                    </div>
                    <div className="text-[#A9A297] text-xs">
                      {t(lang, 'deliveryFee')}:{' '}
                      <span className="font-mono-num text-[#F4EFE6]">
                        {formatBDT(confirmedOrder.deliveryFeeBDT, lang)}
                      </span>
                    </div>
                    <div className="text-base font-semibold text-[#CE8B73] pt-1">
                      {t(lang, 'total')}:{' '}
                      <span className="font-mono-num">{formatBDT(confirmedOrder.totalBDT, lang)}</span>
                    </div>
                  </div>
                </div>

                <div className="no-print flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="atelier-btn-secondary px-4 py-2.5 text-sm flex items-center gap-2"
                  >
                    <Printer className="w-4 h-4 text-[#CE8B73]" />
                    <span>{t(lang, 'printInvoice')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedOrder(null);
                      onClose();
                    }}
                    className="atelier-btn-primary px-5 py-2.5 text-sm"
                  >
                    {t(lang, 'continueShopping')}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="pr-10 border-b border-[#F4EFE6]/10 pb-4">
                  <div className="text-[11px] uppercase tracking-[0.16em] text-[#CE8B73] font-sans-ui">
                    {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4EFE6] mt-0.5">
                    {t(lang, 'checkoutTitle')}
                  </h2>
                  <p className="text-xs text-[#A9A297] mt-1">
                    {lang === 'bn'
                      ? 'ঢাকায় ২৪–৪৮ ঘণ্টায় ও সারাদেশে ২–৪ দিনে ডেলিভারি'
                      : '24–48h Dhaka delivery · 2–4 working days nationwide'}
                  </p>
                </div>

                {error && (
                  <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-400/30 text-sm text-red-200">
                    {error}
                  </div>
                )}

                {/* Compact Itemized Order Preview */}
                {items.length > 0 && (
                  <div className="p-4 rounded-xl bg-[#0B1211] border border-[#F4EFE6]/10 space-y-2">
                    <div className="text-[11px] uppercase tracking-wider text-[#A9A297] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'অর্ডার সামারি' : 'Order Items'}</span>
                      <span className="font-mono-num text-[#CE8B73]">{totals.itemCount}</span>
                    </div>
                    <div className="divide-y divide-[#F4EFE6]/8 text-xs">
                      {items.map((it) => (
                        <div
                          key={`${it.productId}-${it.variantId}`}
                          className="py-1.5 flex items-center justify-between gap-3"
                        >
                          <span className="text-[#F4EFE6]/90 truncate">
                            {lang === 'bn' ? it.titleBn : it.titleEn} ({lang === 'bn' ? it.variantLabelBn : it.variantLabelEn}) × {it.quantity}
                          </span>
                          <span className="font-mono-num text-[#CE8B73] shrink-0">
                            {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 01. Delivery Information */}
                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#CE8B73]">
                    01 · {lang === 'bn' ? 'ডেলিভারি তথ্য' : 'Delivery Details'}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-name">
                        {t(lang, 'fullName')}
                      </label>
                      <input
                        id="chk-name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="atelier-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-phone">
                        {t(lang, 'phone')}
                      </label>
                      <input
                        id="chk-phone"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="atelier-input w-full px-3.5 py-2.5 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-email">
                        {t(lang, 'emailOptional')}
                      </label>
                      <input
                        id="chk-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="atelier-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-city">
                        {t(lang, 'city')}
                      </label>
                      <input
                        id="chk-city"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="atelier-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-address">
                        {t(lang, 'address')}
                      </label>
                      <input
                        id="chk-address"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="atelier-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* 02. Shipping Zone */}
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-[#CE8B73]">
                    02 · {t(lang, 'shippingZone')}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setZone('dhaka')}
                      className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                        zone === 'dhaka'
                          ? 'border-[#CE8B73] bg-[#CE8B73]/12 text-[#F4EFE6]'
                          : 'border-[#F4EFE6]/15 bg-[#0B1211] text-[#A9A297] hover:text-[#F4EFE6]'
                      }`}
                    >
                      <div className="font-medium">{t(lang, 'dhakaInside')}</div>
                      <div className="font-mono-num text-xs text-[#CE8B73] mt-0.5">
                        {formatBDT(cms.dhakaDeliveryFee, lang)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setZone('outside_dhaka')}
                      className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                        zone === 'outside_dhaka'
                          ? 'border-[#CE8B73] bg-[#CE8B73]/12 text-[#F4EFE6]'
                          : 'border-[#F4EFE6]/15 bg-[#0B1211] text-[#A9A297] hover:text-[#F4EFE6]'
                      }`}
                    >
                      <div className="font-medium">{t(lang, 'dhakaOutside')}</div>
                      <div className="font-mono-num text-xs text-[#CE8B73] mt-0.5">
                        {formatBDT(cms.outsideDhakaDeliveryFee, lang)}
                      </div>
                    </button>
                  </div>
                </div>

                {/* 03. Payment Method */}
                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#CE8B73]">
                    03 · {t(lang, 'paymentMethod')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {availableMethods.map((m) => {
                      const s = methods[m];
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`p-3 rounded-lg border text-xs font-medium transition-colors ${
                            paymentMethod === m
                              ? 'border-[#CE8B73] bg-[#CE8B73]/15 text-[#F4EFE6]'
                              : 'border-[#F4EFE6]/15 bg-[#0B1211] text-[#A9A297] hover:text-[#F4EFE6]'
                          }`}
                        >
                          {lang === 'bn' ? s.displayNameBn : s.displayNameEn}
                        </button>
                      );
                    })}
                  </div>

                  {activeSetting && (
                    <div className="p-4 rounded-xl bg-[#0B1211] border border-[#CE8B73]/30 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#A9A297]">
                        <span>
                          {lang === 'bn' ? activeSetting.instructionsBn : activeSetting.instructionsEn}
                        </span>
                        <span className="font-mono-num text-[#CE8B73]">
                          {activeSetting.apiConnectionStatus === 'manual_only'
                            ? lang === 'bn'
                              ? 'ম্যানুয়াল ভেরিফিকেশন'
                              : 'Manual Verification'
                            : activeSetting.apiConnectionStatus === 'not_configured'
                              ? lang === 'bn'
                                ? 'API সংযুক্ত নয়'
                                : 'API Not Configured'
                              : activeSetting.environmentMode.toUpperCase()}
                        </span>
                      </div>

                      {(paymentMethod === 'bkash' ||
                        paymentMethod === 'nagad' ||
                        paymentMethod === 'rocket') && (
                        <>
                          <p className="text-[#F4EFE6]">
                            {paymentMethod.toUpperCase()} Account:{' '}
                            <span className="font-mono-num text-[#CE8B73] font-medium">
                              {activeSetting.accountNumber ||
                                (lang === 'bn'
                                  ? 'অ্যাডমিন CMS-এ নম্বর সেট করা হয়নি'
                                  : 'Account number not configured in Admin CMS')}
                            </span>
                          </p>
                          <div>
                            <label className="block text-[#A9A297] mb-1" htmlFor="chk-payref">
                              {t(lang, 'paymentRefLabel')}
                            </label>
                            <input
                              id="chk-payref"
                              required
                              value={paymentRef}
                              onChange={(e) => setPaymentRef(e.target.value)}
                              placeholder="e.g. TRX8A412K"
                              className="atelier-input w-full px-3 py-2 text-xs font-mono-num"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs text-[#A9A297] mb-1.5" htmlFor="chk-notes">
                    {lang === 'bn' ? 'অতিরিক্ত নির্দেশনা (ঐচ্ছিক)' : 'Delivery Notes (Optional)'}
                  </label>
                  <input
                    id="chk-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="atelier-input w-full px-3.5 py-2.5 text-xs"
                  />
                </div>

                {/* Summary & Submit */}
                <div className="pt-4 border-t border-[#F4EFE6]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-sm space-y-0.5">
                    <div className="text-xs text-[#A9A297]">
                      {t(lang, 'subtotal')}:{' '}
                      <span className="font-mono-num text-[#F4EFE6]">
                        {formatBDT(totals.subtotalBDT, lang)}
                      </span>{' '}
                      · {t(lang, 'deliveryFee')}:{' '}
                      <span className="font-mono-num text-[#F4EFE6]">
                        {formatBDT(totals.deliveryFeeBDT, lang)}
                      </span>
                    </div>
                    <div className="text-lg font-semibold text-[#CE8B73]">
                      {t(lang, 'total')}:{' '}
                      <span className="font-mono-num">{formatBDT(totals.totalBDT, lang)}</span>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || items.length === 0}
                    className="atelier-btn-primary px-7 py-3.5 text-sm disabled:opacity-50 whitespace-nowrap"
                  >
                    {submitting
                      ? lang === 'bn'
                        ? 'প্রসেসিং হচ্ছে...'
                        : 'Processing...'
                      : t(lang, 'confirmOrder')}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
