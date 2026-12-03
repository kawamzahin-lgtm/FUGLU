import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import {
  calculateCartTotals,
  formatBDT,
  type CartItem,
  type Language,
  type SiteCMSConfig,
} from '../lib/commerce';
import { t } from '../lib/i18n';
import { ATELIER_EASE } from './MotionPrimitives';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  cms: SiteCMSConfig;
  lang: Language;
  onClose: () => void;
  onUpdateQty: (productId: string, variantId: string, delta: number) => void;
  onRemoveItem: (productId: string, variantId: string) => void;
  onProceedCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  cms,
  lang,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onProceedCheckout,
}: CartDrawerProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const totals = calculateCartTotals(
    items,
    'dhaka',
    cms.freeShippingThreshold,
    cms.dhakaDeliveryFee,
    cms.outsideDhakaDeliveryFee
  );
  const remainingForFree = Math.max(0, cms.freeShippingThreshold - totals.subtotalBDT);
  const progressPct =
    cms.freeShippingThreshold > 0
      ? Math.min(100, Math.round((totals.subtotalBDT / cms.freeShippingThreshold) * 100))
      : 100;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex justify-end bg-black/78 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'yourBag')}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.3, ease: ATELIER_EASE }}
            className="w-full max-w-md bg-[#121C1A] border-l border-[#F4EFE6]/15 h-full flex flex-col justify-between atelier-card-shadow"
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-[#F4EFE6]/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5 text-[#CE8B73]" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                  {t(lang, 'yourBag')}{' '}
                  <span className="font-mono-num text-sm text-[#A9A297]">({totals.itemCount})</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close bag"
                className="w-10 h-10 rounded-lg border border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6] hover:border-[#CE8B73]/50 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Free Delivery Progress */}
            {items.length > 0 && cms.freeShippingThreshold > 0 && (
              <div className="px-6 py-3.5 bg-[#0B1211] border-b border-[#F4EFE6]/10 space-y-2 text-xs text-[#A9A297]">
                <div className="flex items-center justify-between gap-2">
                  {remainingForFree === 0 ? (
                    <span className="text-[#CE8B73] font-medium">
                      {t(lang, 'freeDeliveryUnlocked')}
                    </span>
                  ) : (
                    <span>
                      {lang === 'bn'
                        ? `আরও ${formatBDT(remainingForFree, lang)} যোগ করলে ফ্রি ডেলিভারি পাবেন`
                        : `Add ${formatBDT(remainingForFree, lang)} more for complimentary delivery`}
                    </span>
                  )}
                  <span className="font-mono-num text-[11px] text-[#CE8B73]">{progressPct}%</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[#F4EFE6]/10 overflow-hidden">
                  <div
                    className="h-full bg-[#CE8B73] transition-all duration-500 ease-out"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Item List */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-4">
                  <div className="w-14 h-14 rounded-full border border-[#F4EFE6]/15 bg-[#0B1211] flex items-center justify-center">
                    <ShoppingBag className="w-6 h-6 text-[#CE8B73]/70" />
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-lg text-[#F4EFE6]">{t(lang, 'yourBag')}</p>
                    <p className="text-xs text-[#A9A297]">{t(lang, 'emptyBag')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="atelier-btn-secondary px-5 py-2.5 text-xs"
                  >
                    {t(lang, 'continueShopping')}
                  </button>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {items.map((item) => (
                    <motion.div
                      key={`${item.productId}-${item.variantId}`}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 20 }}
                      transition={{ duration: 0.2, ease: ATELIER_EASE }}
                      className="flex gap-4 pb-4 border-b border-[#F4EFE6]/10"
                    >
                      <img
                        src={item.imageUrl}
                        alt={lang === 'bn' ? item.titleBn : item.titleEn}
                        referrerPolicy="no-referrer"
                        className="w-20 h-24 rounded-lg object-cover bg-[#0B1211] border border-[#F4EFE6]/10 shrink-0"
                      />
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-medium text-[#F4EFE6] leading-snug">
                              {lang === 'bn' ? item.titleBn : item.titleEn}
                            </h3>
                            <p className="text-xs text-[#A9A297] mt-0.5">
                              {lang === 'bn' ? item.variantLabelBn : item.variantLabelEn}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId, item.variantId)}
                            aria-label={`Remove ${item.titleEn}`}
                            className="text-[#A9A297] hover:text-red-400 p-1.5 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between mt-3">
                          <div className="inline-flex items-center border border-[#F4EFE6]/15 rounded-md bg-[#0B1211]">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${item.titleEn}`}
                              onClick={() => onUpdateQty(item.productId, item.variantId, -1)}
                              className="w-8 h-8 flex items-center justify-center text-[#F4EFE6] hover:text-[#CE8B73]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center font-mono-num text-xs">{item.quantity}</span>
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${item.titleEn}`}
                              onClick={() => onUpdateQty(item.productId, item.variantId, 1)}
                              className="w-8 h-8 flex items-center justify-center text-[#F4EFE6] hover:text-[#CE8B73]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="font-mono-num text-sm font-medium text-[#CE8B73]">
                            {formatBDT(item.unitPriceBDT * item.quantity, lang)}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>

            {/* Footer Totals */}
            {items.length > 0 && (
              <div className="p-6 border-t border-[#F4EFE6]/15 bg-[#0B1211] space-y-4">
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-[#A9A297]">
                    <span>{t(lang, 'subtotal')}</span>
                    <span className="font-mono-num text-[#F4EFE6]">
                      {formatBDT(totals.subtotalBDT, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#A9A297] text-xs">
                    <span>
                      {t(lang, 'deliveryFee')} ({t(lang, 'dhakaInside')})
                    </span>
                    <span className="font-mono-num">
                      {totals.deliveryFeeBDT === 0
                        ? lang === 'bn'
                          ? 'ফ্রি'
                          : 'Free'
                        : formatBDT(totals.deliveryFeeBDT, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-2 border-t border-[#F4EFE6]/10">
                    <span className="text-sm font-medium text-[#F4EFE6]">{t(lang, 'total')}</span>
                    <span className="font-mono-num text-base font-semibold text-[#CE8B73]">
                      {formatBDT(totals.totalBDT, lang)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onProceedCheckout}
                  className="atelier-btn-primary w-full py-3.5 text-sm"
                >
                  {t(lang, 'checkoutBtn')}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
