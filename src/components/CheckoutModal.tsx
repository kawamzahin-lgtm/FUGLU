import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, Printer, Tag, X } from 'lucide-react';
import {
  calculateCartTotals,
  formatBDT,
  formatCartItemKey,
  isValidBangladeshPhoneInput,
  resolveColorHex,
  type CartItem,
  type CustomerPublic,
  type GatewayHealthStatusMap,
  type Language,
  type Order,
  type PaymentMethod,
  type Product,
  type PromoValidationResult,
  type ShippingZone,
  type SiteCMSConfig,
} from '../lib/commerce';
import type { AppAuthUser } from '../lib/supabaseClient';
import {
  downloadOrderInvoicePdf,
  fetchGatewayHealthStatus,
  isMockStoreActive,
  placeOrderInSupabase,
  validatePromoCodeForCheckout,
} from '../lib/supabaseService';
import { t } from '../lib/i18n';
import { trackStoreEvent } from '../lib/metaTracking';
import { ATELIER_EASE } from './MotionPrimitives';
import { OrderStatusTimeline } from './OrderStatusTimeline';
import { getTurnstileClientConfig, TurnstileWidget } from './TurnstileWidget';

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  products: Product[];
  cms: SiteCMSConfig;
  lang: Language;
  customer: CustomerPublic | null;
  authUser: AppAuthUser | null;
  onClose: () => void;
  onOrderSuccess: (order: Order) => void;
}

function parseErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return 'Order failed. Please try again.';
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // plain string
  }
  return err.message || 'Order failed. Please try again.';
}

export function CheckoutModal({
  open,
  items,
  products,
  cms,
  lang,
  customer,
  authUser,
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

  // Promo code state
  const [promoInput, setPromoInput] = useState('');
  const [promoChecking, setPromoChecking] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [gatewayHealth, setGatewayHealth] = useState<GatewayHealthStatusMap | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | undefined>(undefined);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const idempotencyKeyRef = useRef<string>(
    `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  );
  const cartSignature = items
    .map((i) => `${i.productId}:${i.variantId}:${i.color || ''}:${i.quantity}`)
    .join('|');

  useEffect(() => {
    if (open) {
      idempotencyKeyRef.current = `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      let active = true;
      void fetchGatewayHealthStatus().then((h) => {
        if (active && h) {
          setGatewayHealth(h);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [open, cartSignature, zone, paymentMethod, appliedPromo?.code]);

  useEffect(() => {
    if (!open) {
      setTurnstileToken(undefined);
      setTurnstileResetSignal((n) => n + 1);
    }
  }, [open]);

  useEffect(() => {
    const clearPrintClass = () => {
      document.body.classList.remove('printing-checkout-invoice');
    };
    window.addEventListener('afterprint', clearPrintClass);
    return () => {
      window.removeEventListener('afterprint', clearPrintClass);
      clearPrintClass();
    };
  }, []);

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

  // Re-evaluate applied promo code whenever cart subtotal changes
  const rawSubtotal = items.reduce((s, it) => s + it.unitPriceBDT * it.quantity, 0);
  useEffect(() => {
    if (!appliedPromo?.code) return;
    let cancelled = false;
    void validatePromoCodeForCheckout(appliedPromo.code, rawSubtotal).then((res) => {
      if (cancelled) return;
      if (res.valid) {
        setAppliedPromo(res);
        setPromoFeedback({ ok: true, text: lang === 'bn' ? res.messageBn : res.messageEn });
      } else {
        setAppliedPromo(null);
        setPromoFeedback({ ok: false, text: lang === 'bn' ? res.messageBn : res.messageEn });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rawSubtotal, appliedPromo?.code, lang]);

  const methods = cms.paymentConfig.methods;
  const cardGatewayReady =
    methods?.card?.apiConnectionStatus === 'configured' || Boolean(gatewayHealth?.sslcommerz?.configured);
  const bkashMerchantApi = methods?.bkash?.integrationMode === 'merchant_api';
  const bkashMerchantReady =
    bkashMerchantApi &&
    (methods?.bkash?.apiConnectionStatus === 'configured' || Boolean(gatewayHealth?.bkash?.configured));
  const nagadMerchantApi = methods?.nagad?.integrationMode === 'merchant_api';
  const nagadMerchantReady =
    nagadMerchantApi &&
    (methods?.nagad?.apiConnectionStatus === 'configured' || Boolean(gatewayHealth?.nagad?.configured));
  const rocketMerchantBlocked = methods?.rocket?.integrationMode === 'merchant_api';
  const availableMethods: PaymentMethod[] = (['cod', 'bkash', 'nagad', 'rocket', 'card'] as PaymentMethod[]).filter(
    (m) => methods?.[m]?.enabled || (m === 'card' && cardGatewayReady)
  );

  const totals = calculateCartTotals(
    items,
    zone,
    cms.freeShippingThreshold,
    cms.dhakaDeliveryFee,
    cms.outsideDhakaDeliveryFee,
    appliedPromo?.valid ? appliedPromo.discountBDT : 0
  );

  async function handleApplyPromo() {
    const clean = promoInput.trim().toUpperCase();
    if (!clean) return;
    setPromoChecking(true);
    setPromoFeedback(null);
    try {
      const result = await validatePromoCodeForCheckout(clean, rawSubtotal);
      if (result.valid) {
        setAppliedPromo(result);
        setPromoFeedback({
          ok: true,
          text: lang === 'bn' ? result.messageBn : result.messageEn,
        });
      } else {
        setAppliedPromo(null);
        setPromoFeedback({
          ok: false,
          text: lang === 'bn' ? result.messageBn : result.messageEn,
        });
      }
    } finally {
      setPromoChecking(false);
    }
  }

  function handleRemovePromo() {
    setAppliedPromo(null);
    setPromoInput('');
    setPromoFeedback(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!isValidBangladeshPhoneInput(phone)) {
      setError(
        lang === 'bn'
          ? 'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর লিখুন (যেমন 017XXXXXXXX)।'
          : 'Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).'
      );
      return;
    }
    if (paymentMethod === 'card' && !cardGatewayReady) {
      setError(
        lang === 'bn'
          ? 'কার্ড পেমেন্ট গেটওয়ে এখনো কনফিগার করা হয়নি। অনুগ্রহ করে ক্যাশ অন ডেলিভারি বা মোবাইল ওয়ালেট নির্বাচন করুন।'
          : 'Online card payment gateway is not configured yet. Please select Cash on Delivery or a Mobile Wallet.'
      );
      return;
    }
    if (paymentMethod === 'bkash' && bkashMerchantApi && !bkashMerchantReady) {
      setError(
        lang === 'bn'
          ? 'bKash Merchant API সার্ভার ক্রেডেনশিয়াল এখনো কনফিগার করা হয়নি। অনুগ্রহ করে COD বা অন্য পেমেন্ট মাধ্যম ব্যবহার করুন।'
          : 'bKash Merchant API credentials are not configured on the server yet. Please use Cash on Delivery or another enabled method.'
      );
      return;
    }
    if (paymentMethod === 'nagad' && nagadMerchantApi && !nagadMerchantReady) {
      setError(
        lang === 'bn'
          ? 'Nagad Merchant API সার্ভার ক্রেডেনশিয়াল এখনো কনফিগার করা হয়নি। অনুগ্রহ করে COD বা অন্য পেমেন্ট মাধ্যম ব্যবহার করুন।'
          : 'Nagad Merchant API credentials are not configured on the server yet. Please use Cash on Delivery or another enabled method.'
      );
      return;
    }
    if (paymentMethod === 'rocket' && rocketMerchantBlocked) {
      setError(
        lang === 'bn'
          ? 'DBBL Rocket ডিরেক্ট মার্চেন্ট API-এর জন্য ব্যাংক অনবোর্ডিং প্রয়োজন। ম্যানুয়াল TrxID অথবা অন্য পেমেন্ট মাধ্যম ব্যবহার করুন।'
          : 'Direct DBBL Rocket Merchant API requires bank onboarding and is currently unavailable. Please select another payment method.'
      );
      return;
    }
    const requiresManualRef =
      (paymentMethod === 'bkash' && !bkashMerchantApi) ||
      (paymentMethod === 'nagad' && !nagadMerchantApi) ||
      (paymentMethod === 'rocket' && !rocketMerchantBlocked);
    if (requiresManualRef && paymentRef.trim().length < 4) {
      setError(
        lang === 'bn'
          ? 'মোবাইল পেমেন্টের ট্রানজেকশন আইডি অথবা শেষ ৪ ডিজিট লিখুন।'
          : 'Please enter the Transaction ID or last 4 digits for manual verification.'
      );
      return;
    }

    const mockActive = isMockStoreActive();
    const { siteKey, missingSiteKeyInProd } = getTurnstileClientConfig();
    if (!mockActive) {
      if (missingSiteKeyInProd) {
        setError(
          lang === 'bn'
            ? 'নিরাপত্তা যাচাইকরণ (Turnstile) কনফিগার করা হয়নি।'
            : 'Security verification (Cloudflare Turnstile) is not configured for production.'
        );
        return;
      }
      if (siteKey && !turnstileToken) {
        setError(
          lang === 'bn'
            ? 'অনুগ্রহ করে নিচের নিরাপত্তা যাচাইকরণ সম্পন্ন করুন।'
            : 'Please complete the security verification check before placing your order.'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const order = await placeOrderInSupabase({
        customerUid: authUser?.uid || null,
        customerName: name,
        customerPhone: phone,
        customerEmail: email,
        address,
        city,
        shippingZone: zone,
        paymentMethod,
        paymentReference: paymentRef,
        promoCode: appliedPromo?.valid ? appliedPromo.code : undefined,
        notes,
        idempotencyKey: idempotencyKeyRef.current,
        turnstileToken,
        subtotalBDT: totals.subtotalBDT,
        deliveryFeeBDT: totals.deliveryFeeBDT,
        totalBDT: totals.totalBDT,
        items: items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          ...(i.color ? { color: i.color } : {}),
          quantity: i.quantity,
          ...(i.promoPageId ? { promoPageId: i.promoPageId } : {}),
        })),
        products,
        cms,
      });

      if (order.gatewayUrl) {
        onOrderSuccess(order);
        window.location.assign(order.gatewayUrl);
        return;
      }

      void trackStoreEvent({
        eventName: 'Purchase',
        valueBDT: order.totalBDT,
        orderNumber: order.orderNumber,
        eventIdOverride: `fc-purchase-${order.orderNumber}`,
        contentIds: order.items.map((i) => i.productId),
        contentName: order.items.map((i) => i.titleEn).join(', '),
        userEmail: email,
        userPhone: phone,
        externalId: authUser?.uid,
      });

      setConfirmedOrder(order);
      setAppliedPromo(null);
      setPromoInput('');
      setPromoFeedback(null);
      onOrderSuccess(order);
    } catch (err) {
      setError(parseErrorMessage(err));
    } finally {
      setSubmitting(false);
      setTurnstileToken(undefined);
      setTurnstileResetSignal((n) => n + 1);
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
          className="print-modal-wrapper fixed inset-0 z-50 flex items-center justify-center bg-[#11110F]/82 backdrop-blur-md p-2 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'checkoutTitle')}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.26, ease: ATELIER_EASE }}
            className={`relative w-full max-w-3xl atelier-glass-modal rounded-2xl p-5 sm:p-8 my-auto max-h-[94vh] overflow-y-auto ${
              confirmedOrder ? 'print-sheet-reset' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setConfirmedOrder(null);
                onClose();
              }}
              aria-label="Close checkout"
              className="no-print absolute top-4 right-4 w-10 h-10 rounded-lg border border-[#F3EEE3]/18 text-[#9B9488] hover:text-[#F3EEE3] hover:border-[#C8A45D]/60 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {confirmedOrder ? (
              <div className="space-y-6">
                <div className="flex items-start gap-3.5 pb-5 border-b border-[#F3EEE3]/12 pr-10">
                  <CheckCircle2 className="w-7 h-7 text-[#C8A45D] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.16em] text-[#C8A45D] font-sans-ui">
                      {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F3EEE3] mt-0.5">
                      {t(lang, 'orderConfirmedTitle')}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#9B9488] mt-1">
                      <span className="font-mono-num text-[#F3EEE3] font-medium">
                        {confirmedOrder.orderNumber}
                      </span>
                      {' · '}
                      {new Date(confirmedOrder.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="bg-[#11110F]/80 p-4 sm:p-5 rounded-xl border border-[#F3EEE3]/12">
                  <OrderStatusTimeline status={confirmedOrder.status} lang={lang} surface="dark" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-[#11110F]/80 p-5 rounded-xl border border-[#F3EEE3]/12">
                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wider text-[#9B9488]">
                      {lang === 'bn' ? 'ক্রেতার তথ্য' : 'Customer & Delivery'}
                    </p>
                    <p className="font-medium text-[#F3EEE3]">{confirmedOrder.customerName}</p>
                    <p className="font-mono-num text-xs text-[#9B9488]">
                      {confirmedOrder.customerPhone}
                    </p>
                    <p className="text-xs text-[#9B9488] leading-relaxed">
                      {confirmedOrder.address}, {confirmedOrder.city}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-wider text-[#9B9488]">
                      {lang === 'bn' ? 'পেমেন্ট ও ভেরিফিকেশন' : 'Payment & Verification'}
                    </p>
                    <p className="font-medium uppercase text-[#C8A45D]">
                      {confirmedOrder.paymentMethod}
                    </p>
                    {confirmedOrder.paymentReference && (
                      <p className="font-mono-num text-xs text-[#9B9488]">
                        Ref: {confirmedOrder.paymentReference}
                      </p>
                    )}
                    <p className="text-xs text-[#F3EEE3]">
                      Order: {confirmedOrder.status} · Payment:{' '}
                      {confirmedOrder.paymentVerificationStatus || 'pending_cod'}
                    </p>
                  </div>
                </div>

                <div className="border border-[#F3EEE3]/12 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-[#11110F] text-[11px] uppercase tracking-wider text-[#9B9488]">
                      <tr>
                        <th className="text-left px-4 py-3">Item</th>
                        <th className="text-right px-4 py-3">Qty</th>
                        <th className="text-right px-4 py-3">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3EEE3]/10">
                      {confirmedOrder.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-3">
                            <div className="text-[#F3EEE3]">
                              {lang === 'bn' ? it.titleBn : it.titleEn}
                            </div>
                            <div className="text-xs text-[#9B9488] flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{it.variantLabel}</span>
                              {it.color && (
                                <span className="inline-flex items-center gap-1 text-[#DFBE7B]">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-[#F3EEE3]/35 inline-block"
                                    style={{
                                      backgroundColor: it.colorHex || resolveColorHex(it.color),
                                    }}
                                  />
                                  <span>{lang === 'bn' && it.colorBn ? it.colorBn : it.color}</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-num">{it.quantity}</td>
                          <td className="px-4 py-3 text-right font-mono-num">
                            {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="bg-[#11110F] px-4 py-3.5 border-t border-[#F3EEE3]/12 flex flex-col items-end gap-1 text-sm">
                    <div className="text-[#9B9488] text-xs">
                      {t(lang, 'subtotal')}:{' '}
                      <span className="font-mono-num text-[#F3EEE3]">
                        {formatBDT(confirmedOrder.subtotalBDT, lang)}
                      </span>
                    </div>
                    {confirmedOrder.discountBDT && confirmedOrder.discountBDT > 0 ? (
                      <div className="text-[#C8A45D] text-xs">
                        {t(lang, 'discount')}{' '}
                        {confirmedOrder.promoCode ? `(${confirmedOrder.promoCode})` : ''}:{' '}
                        <span className="font-mono-num">
                          -{formatBDT(confirmedOrder.discountBDT, lang)}
                        </span>
                      </div>
                    ) : null}
                    <div className="text-[#9B9488] text-xs">
                      {t(lang, 'deliveryFee')}:{' '}
                      <span className="font-mono-num text-[#F3EEE3]">
                        {formatBDT(confirmedOrder.deliveryFeeBDT, lang)}
                      </span>
                    </div>
                    <div className="text-base font-semibold text-[#C8A45D] pt-1">
                      {t(lang, 'total')}:{' '}
                      <span className="font-mono-num">{formatBDT(confirmedOrder.totalBDT, lang)}</span>
                    </div>
                  </div>
                </div>

                <div className="no-print flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={() => {
                      setPdfBusy(true);
                      setError('');
                      void downloadOrderInvoicePdf({
                        orderNumber: confirmedOrder.orderNumber,
                        phone: confirmedOrder.customerPhone,
                        lang,
                        mockOrder: confirmedOrder,
                      })
                        .catch((err) => setError(parseErrorMessage(err)))
                        .finally(() => setPdfBusy(false));
                    }}
                    className="atelier-btn-secondary-dark px-4 py-2.5 text-sm flex items-center gap-2 disabled:opacity-50"
                  >
                    <Download className="w-4 h-4 text-[#C8A45D]" />
                    <span>
                      {pdfBusy
                        ? '...'
                        : lang === 'bn'
                          ? 'PDF ইনভয়েস'
                          : 'Download PDF Invoice'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      document.body.classList.add('printing-checkout-invoice');
                      window.print();
                      window.setTimeout(() => {
                        document.body.classList.remove('printing-checkout-invoice');
                      }, 1500);
                    }}
                    className="atelier-btn-secondary-dark px-4 py-2.5 text-sm flex items-center gap-2"
                  >
                    <Printer className="w-4 h-4 text-[#C8A45D]" />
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
                <div className="pr-10 border-b border-[#F3EEE3]/12 pb-4">
                  <div className="text-[11px] uppercase tracking-[0.16em] text-[#C8A45D] font-sans-ui">
                    {lang === 'bn' ? cms.brandNameBn : cms.brandNameEn}
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F3EEE3] mt-0.5">
                    {t(lang, 'checkoutTitle')}
                  </h2>
                  <p className="text-xs text-[#9B9488] mt-1">
                    {lang === 'bn'
                      ? 'ঢাকায় ২৪–৪৮ ঘণ্টায় ও সারাদেশে ২–৪ দিনে ডেলিভারি'
                      : '24–48h Dhaka delivery · 2–4 working days nationwide'}
                  </p>
                </div>

                {error && (
                  <div className="p-3.5 rounded-lg bg-red-950/50 border border-red-400/30 text-sm text-red-200">
                    {error}
                  </div>
                )}

                {items.length > 0 && (
                  <div className="p-4 rounded-xl bg-[#11110F]/80 border border-[#F3EEE3]/12 space-y-2">
                    <div className="text-[11px] uppercase tracking-wider text-[#9B9488] flex items-center justify-between">
                      <span>{lang === 'bn' ? 'অর্ডার সামারি' : 'Order Items'}</span>
                      <span className="font-mono-num text-[#C8A45D]">{totals.itemCount}</span>
                    </div>
                    <div className="divide-y divide-[#F3EEE3]/10 text-xs">
                      {items.map((it) => (
                        <div
                          key={formatCartItemKey(it.productId, it.variantId, it.color)}
                          className="py-1.5 flex items-center justify-between gap-3"
                        >
                          <span className="text-[#F3EEE3]/90 truncate flex items-center gap-1.5">
                            <span className="truncate">
                              {lang === 'bn' ? it.titleBn : it.titleEn} (
                              {lang === 'bn' ? it.variantLabelBn : it.variantLabelEn})
                            </span>
                            {it.color && (
                              <span className="inline-flex items-center gap-1 text-[#DFBE7B] shrink-0">
                                ·
                                <span
                                  className="w-2 h-2 rounded-full border border-[#F3EEE3]/35 inline-block"
                                  style={{
                                    backgroundColor: it.colorHex || resolveColorHex(it.color),
                                  }}
                                />
                                <span>{lang === 'bn' && it.colorBn ? it.colorBn : it.color}</span>
                              </span>
                            )}
                            <span className="shrink-0">× {it.quantity}</span>
                          </span>
                          <span className="font-mono-num text-[#C8A45D] shrink-0">
                            {formatBDT(it.unitPriceBDT * it.quantity, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#C8A45D]">
                    01 · {lang === 'bn' ? 'ডেলিভারি তথ্য' : 'Delivery Details'}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-name">
                        {t(lang, 'fullName')}
                      </label>
                      <input
                        id="chk-name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-phone">
                        {t(lang, 'phone')}
                      </label>
                      <input
                        id="chk-phone"
                        required
                        value={phone}
                        placeholder="017XXXXXXXX"
                        onChange={(e) => setPhone(e.target.value)}
                        className="atelier-input-dark w-full px-3.5 py-2.5 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-email">
                        {t(lang, 'emailOptional')}
                      </label>
                      <input
                        id="chk-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-city">
                        {t(lang, 'city')}
                      </label>
                      <input
                        id="chk-city"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-address">
                        {t(lang, 'address')}
                      </label>
                      <input
                        id="chk-address"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="atelier-input-dark w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-[#C8A45D]">
                    02 · {t(lang, 'shippingZone')}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setZone('dhaka')}
                      className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                        zone === 'dhaka'
                          ? 'border-[#C8A45D] bg-[#C8A45D]/14 text-[#F3EEE3]'
                          : 'border-[#F3EEE3]/15 bg-[#11110F] text-[#9B9488] hover:text-[#F3EEE3]'
                      }`}
                    >
                      <div className="font-medium">{t(lang, 'dhakaInside')}</div>
                      <div className="font-mono-num text-xs text-[#C8A45D] mt-0.5">
                        {formatBDT(cms.dhakaDeliveryFee, lang)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setZone('outside_dhaka')}
                      className={`p-3.5 rounded-lg border text-left text-sm transition-colors ${
                        zone === 'outside_dhaka'
                          ? 'border-[#C8A45D] bg-[#C8A45D]/14 text-[#F3EEE3]'
                          : 'border-[#F3EEE3]/15 bg-[#11110F] text-[#9B9488] hover:text-[#F3EEE3]'
                      }`}
                    >
                      <div className="font-medium">{t(lang, 'dhakaOutside')}</div>
                      <div className="font-mono-num text-xs text-[#C8A45D] mt-0.5">
                        {formatBDT(cms.outsideDhakaDeliveryFee, lang)}
                      </div>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#C8A45D]">
                    03 · {t(lang, 'paymentMethod')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {availableMethods.map((m) => {
                      const s = methods[m];
                      const isUnconfiguredCard = m === 'card' && !cardGatewayReady;
                      const isUnconfiguredBkashApi = m === 'bkash' && bkashMerchantApi && !bkashMerchantReady;
                      const isUnconfiguredNagadApi = m === 'nagad' && nagadMerchantApi && !nagadMerchantReady;
                      const isRocketBlocked = m === 'rocket' && rocketMerchantBlocked;
                      const isMethodBlocked =
                        isUnconfiguredCard || isUnconfiguredBkashApi || isUnconfiguredNagadApi || isRocketBlocked;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`p-3 rounded-lg border text-xs font-medium transition-colors ${
                            paymentMethod === m
                              ? 'border-[#C8A45D] bg-[#C8A45D]/16 text-[#F3EEE3]'
                              : 'border-[#F3EEE3]/15 bg-[#11110F] text-[#9B9488] hover:text-[#F3EEE3]'
                          } ${isMethodBlocked ? 'opacity-75' : ''}`}
                        >
                          <div>{lang === 'bn' ? s.displayNameBn : s.displayNameEn}</div>
                          {isUnconfiguredCard && (
                            <div className="text-[10px] text-[#9B9488] mt-0.5">
                              {lang === 'bn' ? 'শীঘ্রই আসছে' : 'Gateway Pending'}
                            </div>
                          )}
                          {m === 'card' && cardGatewayReady && (
                            <div className="text-[10px] text-[#C8A45D] mt-0.5">
                              SSLCommerz ({gatewayHealth?.sslcommerz?.sandbox ? 'Sandbox' : 'Live'})
                            </div>
                          )}
                          {m === 'bkash' && bkashMerchantApi && (
                            <div className="text-[10px] text-[#C8A45D] mt-0.5">
                              {bkashMerchantReady
                                ? `bKash API (${gatewayHealth?.bkash?.sandbox ? 'Sandbox' : 'Live'})`
                                : lang === 'bn'
                                  ? 'API অপেক্ষমাণ'
                                  : 'API Pending'}
                            </div>
                          )}
                          {m === 'nagad' && nagadMerchantApi && (
                            <div className="text-[10px] text-[#C8A45D] mt-0.5">
                              {nagadMerchantReady
                                ? `Nagad API (${gatewayHealth?.nagad?.sandbox ? 'Sandbox' : 'Live'})`
                                : lang === 'bn'
                                  ? 'API অপেক্ষমাণ'
                                  : 'API Pending'}
                            </div>
                          )}
                          {isRocketBlocked && (
                            <div className="text-[10px] text-amber-300 mt-0.5">
                              {lang === 'bn' ? 'অনবোর্ডিং আবশ্যক' : 'Bank Onboarding Required'}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeSetting && (
                    <div className="p-4 rounded-xl bg-[#11110F] border border-[#C8A45D]/30 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#9B9488]">
                        <span>
                          {lang === 'bn' ? activeSetting.instructionsBn : activeSetting.instructionsEn}
                        </span>
                        <span className="font-mono-num text-[#C8A45D]">
                          {paymentMethod === 'card' && cardGatewayReady
                            ? `SSLCOMMERZ ${gatewayHealth?.sslcommerz?.sandbox ? 'SANDBOX' : 'LIVE'}`
                            : paymentMethod === 'bkash' && bkashMerchantReady
                              ? `BKASH API ${gatewayHealth?.bkash?.sandbox ? 'SANDBOX' : 'LIVE'}`
                              : paymentMethod === 'nagad' && nagadMerchantReady
                                ? `NAGAD API ${gatewayHealth?.nagad?.sandbox ? 'SANDBOX' : 'LIVE'}`
                                : activeSetting.integrationMode === 'manual'
                                  ? lang === 'bn'
                                    ? 'ম্যানুয়াল ভেরিফিকেশন'
                                    : 'Manual Verification'
                                  : lang === 'bn'
                                    ? 'API সংযুক্ত নয়'
                                    : 'API Not Configured'}
                        </span>
                      </div>

                      {paymentMethod === 'card' && !cardGatewayReady && (
                        <p className="text-amber-200 bg-amber-950/50 border border-amber-400/30 rounded-lg p-2.5">
                          {lang === 'bn'
                            ? 'কার্ড পেমেন্ট গেটওয়ে এখনো লাইভ নয়। অর্ডার সম্পন্ন করতে ক্যাশ অন ডেলিভারি বা বিকাশ/নগদ/রকেট নির্বাচন করুন।'
                            : 'Online card gateway is not connected yet. Please choose Cash on Delivery or bKash/Nagad/Rocket to place your order.'}
                        </p>
                      )}
                      {paymentMethod === 'card' && cardGatewayReady && (
                        <p className="text-emerald-200 bg-emerald-950/40 border border-emerald-400/30 rounded-lg p-2.5">
                          {lang === 'bn'
                            ? 'অর্ডার কনফার্ম করলে নিরাপদ SSLCommerz পেমেন্ট গেটওয়েতে নিয়ে যাওয়া হবে।'
                            : 'Confirming your order redirects securely to SSLCommerz to complete card, Visa/Mastercard, or mobile wallet payment.'}
                        </p>
                      )}

                      {paymentMethod === 'bkash' && bkashMerchantApi && (
                        bkashMerchantReady ? (
                          <p className="text-emerald-200 bg-emerald-950/40 border border-emerald-400/30 rounded-lg p-2.5">
                            {lang === 'bn'
                              ? 'অর্ডার কনফার্ম করলে অফিসিয়াল bKash টোকেনাইজড পেমেন্ট গেটওয়েতে নিয়ে যাওয়া হবে — ম্যানুয়াল TrxID লিখতে হবে না।'
                              : 'Confirming your order redirects securely to the official bKash Tokenized Checkout gateway — no manual TrxID needed.'}
                          </p>
                        ) : (
                          <p className="text-amber-200 bg-amber-950/50 border border-amber-400/30 rounded-lg p-2.5">
                            {lang === 'bn'
                              ? 'bKash Merchant API সার্ভারে এখনো কনফিগার করা হয়নি। অ্যাডমিন প্যানেলে ম্যানুয়াল মোড চালু করুন অথবা COD বেছে নিন।'
                              : 'bKash Merchant API credentials are not configured on the server yet. Please switch to Cash on Delivery or another payment method.'}
                          </p>
                        )
                      )}

                      {paymentMethod === 'nagad' && nagadMerchantApi && (
                        nagadMerchantReady ? (
                          <p className="text-emerald-200 bg-emerald-950/40 border border-emerald-400/30 rounded-lg p-2.5">
                            {lang === 'bn'
                              ? 'অর্ডার কনফার্ম করলে অফিসিয়াল Nagad পেমেন্ট গেটওয়েতে নিয়ে যাওয়া হবে — ম্যানুয়াল TrxID লিখতে হবে না।'
                              : 'Confirming your order redirects securely to the official Nagad Checkout gateway — no manual TrxID needed.'}
                          </p>
                        ) : (
                          <p className="text-amber-200 bg-amber-950/50 border border-amber-400/30 rounded-lg p-2.5">
                            {lang === 'bn'
                              ? 'Nagad Merchant API সার্ভারে এখনো কনফিগার করা হয়নি। অনুগ্রহ করে COD বা অন্য পেমেন্ট মাধ্যম ব্যবহার করুন।'
                              : 'Nagad Merchant API credentials are not configured on the server yet. Please use Cash on Delivery or another payment method.'}
                          </p>
                        )
                      )}

                      {paymentMethod === 'rocket' && rocketMerchantBlocked && (
                        <p className="text-amber-200 bg-amber-950/50 border border-amber-400/30 rounded-lg p-2.5">
                          {lang === 'bn'
                            ? 'DBBL Rocket ডিরেক্ট মার্চেন্ট API ব্যবহারের জন্য অফিসিয়াল ব্যাংক অনবোর্ডিং প্রয়োজন। বর্তমানে এই মাধ্যমটি অনুপলব্ধ — অনুগ্রহ করে অন্য পেমেন্ট মাধ্যম বেছে নিন।'
                            : 'Direct DBBL Rocket Merchant API requires official bank onboarding and is disabled. Please select Cash on Delivery, bKash, Nagad, or Card.'}
                        </p>
                      )}

                      {((paymentMethod === 'bkash' && !bkashMerchantApi) ||
                        (paymentMethod === 'nagad' && !nagadMerchantApi) ||
                        (paymentMethod === 'rocket' && !rocketMerchantBlocked)) && (
                        <>
                          <p className="text-[#F3EEE3]">
                            {paymentMethod.toUpperCase()} Account:{' '}
                            <span className="font-mono-num text-[#C8A45D] font-medium">
                              {activeSetting.accountNumber ||
                                (lang === 'bn'
                                  ? 'অ্যাডমিন CMS-এ নম্বর সেট করা হয়নি'
                                  : 'Account number not configured in Admin CMS')}
                            </span>
                          </p>
                          <div>
                            <label className="block text-[#9B9488] mb-1" htmlFor="chk-payref">
                              {t(lang, 'paymentRefLabel')}
                            </label>
                            <input
                              id="chk-payref"
                              required
                              value={paymentRef}
                              onChange={(e) => setPaymentRef(e.target.value)}
                              placeholder="e.g. TRX8A412K"
                              className="atelier-input-dark w-full px-3 py-2 text-xs font-mono-num"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Promo Code Section */}
                <div className="space-y-2.5 p-4 rounded-xl bg-[#11110F]/80 border border-[#F3EEE3]/12">
                  <label
                    htmlFor="chk-promo"
                    className="flex items-center gap-2 text-xs font-medium text-[#C8A45D]"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>{t(lang, 'promoCodeLabel')}</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="chk-promo"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={t(lang, 'promoCodePlaceholder')}
                      disabled={Boolean(appliedPromo?.valid)}
                      className="atelier-input-dark flex-1 px-3 py-2 text-xs font-mono-num uppercase"
                    />
                    {appliedPromo?.valid ? (
                      <button
                        type="button"
                        onClick={handleRemovePromo}
                        className="atelier-btn-secondary-dark px-4 py-2 text-xs whitespace-nowrap"
                      >
                        {t(lang, 'removePromo')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={promoChecking || !promoInput.trim()}
                        onClick={handleApplyPromo}
                        className="atelier-btn-secondary-dark px-4 py-2 text-xs disabled:opacity-40 whitespace-nowrap"
                      >
                        {promoChecking ? '...' : t(lang, 'applyPromo')}
                      </button>
                    )}
                  </div>
                  {promoFeedback && (
                    <p
                      className={`text-xs ${
                        promoFeedback.ok ? 'text-[#C8A45D]' : 'text-red-300'
                      }`}
                    >
                      {promoFeedback.text}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs text-[#9B9488] mb-1.5" htmlFor="chk-notes">
                    {lang === 'bn' ? 'অতিরিক্ত নির্দেশনা (ঐচ্ছিক)' : 'Delivery Notes (Optional)'}
                  </label>
                  <input
                    id="chk-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="atelier-input-dark w-full px-3.5 py-2.5 text-xs"
                  />
                </div>

                <TurnstileWidget
                  lang={lang}
                  surface="dark"
                  disabled={isMockStoreActive()}
                  resetSignal={turnstileResetSignal}
                  onTokenChange={setTurnstileToken}
                />

                <div className="pt-4 border-t border-[#F3EEE3]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-sm space-y-0.5">
                    <div className="text-xs text-[#9B9488]">
                      {t(lang, 'subtotal')}:{' '}
                      <span className="font-mono-num text-[#F3EEE3]">
                        {formatBDT(totals.subtotalBDT, lang)}
                      </span>{' '}
                      {totals.discountBDT > 0 && (
                        <>
                          · {t(lang, 'discount')}:{' '}
                          <span className="font-mono-num text-[#C8A45D]">
                            -{formatBDT(totals.discountBDT, lang)}
                          </span>{' '}
                        </>
                      )}
                      · {t(lang, 'deliveryFee')}:{' '}
                      <span className="font-mono-num text-[#F3EEE3]">
                        {formatBDT(totals.deliveryFeeBDT, lang)}
                      </span>
                    </div>
                    <div className="text-lg font-semibold text-[#C8A45D]">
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
