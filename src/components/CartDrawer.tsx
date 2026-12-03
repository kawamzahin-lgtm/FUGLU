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
  const totals = calculateCartTotals(
    items,
    'dhaka',
    cms.freeShippingThreshold,
    cms.dhakaDeliveryFee,
    cms.outsideDhakaDeliveryFee
  );
  const remainingForFree = Math.max(0, cms.freeShippingThreshold - totals.subtotalBDT);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'yourBag')}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md bg-[#121C1A] border-l border-[#F4EFE6]/15 h-full flex flex-col justify-between"
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-[#F4EFE6]/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5 text-[#CE8B73]" aria-hidden="true" />
                <h2 className="font-display text-xl font-semibold text-[#F4EFE6]">
                  {t(lang, 'yourBag')} ({totals.itemCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close bag"
                className="w-9 h-9 rounded-lg border border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Free Delivery Progress */}
            {items.length > 0 && (
              <div className="px-6 py-3 bg-[#0B1211] border-b border-[#F4EFE6]/10 text-xs text-[#A9A297]">
                {remainingForFree === 0 ? (
                  <span className="text-[#CE8B73] font-medium">{t(lang, 'freeDeliveryUnlocked')}</span>
                ) : (
                  <span>
                    {lang === 'bn'
                      ? `আরও ${formatBDT(remainingForFree, lang)} যোগ করলে ফ্রি ডেলিভারি পাবেন`
                      : `Add ${formatBDT(remainingForFree, lang)} more for complimentary delivery`}
                  </span>
                )}
              </div>
            )}

            {/* Item List */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-4">
                  <ShoppingBag className="w-10 h-10 text-[#A9A297]/50" />
                  <p className="text-sm text-[#A9A297]">{t(lang, 'emptyBag')}</p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 rounded-lg border border-[#CE8B73] text-sm text-[#F4EFE6] hover:bg-[#CE8B73]/15"
                  >
                    {t(lang, 'continueShopping')}
                  </button>
                </div>
              ) : (
                items.map((item) => (
                  <div
                    key={`${item.productId}-${item.variantId}`}
                    className="flex gap-4 pb-4 border-b border-[#F4EFE6]/10"
                  >
                    <img
                      src={item.imageUrl}
                      alt={lang === 'bn' ? item.titleBn : item.titleEn}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-lg object-cover bg-[#0B1211] shrink-0"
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
                          className="text-[#A9A297] hover:text-red-400 p-1"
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
                            className="w-7 h-7 flex items-center justify-center text-[#F4EFE6]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center font-mono-num text-xs">{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${item.titleEn}`}
                            onClick={() => onUpdateQty(item.productId, item.variantId, 1)}
                            className="w-7 h-7 flex items-center justify-center text-[#F4EFE6]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <span className="font-mono-num text-sm text-[#CE8B73]">
                          {formatBDT(item.unitPriceBDT * item.quantity, lang)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Totals */}
            {items.length > 0 && (
              <div className="p-6 border-t border-[#F4EFE6]/15 bg-[#0B1211] space-y-4">
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-[#A9A297]">
                    <span>{t(lang, 'subtotal')}</span>
                    <span className="font-mono-num text-[#F4EFE6]">
                      {formatBDT(totals.subtotalBDT, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#A9A297] text-xs">
                    <span>{t(lang, 'deliveryFee')}</span>
                    <span>
                      {totals.deliveryFeeBDT === 0
                        ? lang === 'bn'
                          ? 'ফ্রি'
                          : 'Free'
                        : formatBDT(totals.deliveryFeeBDT, lang)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onProceedCheckout}
                  className="w-full py-3.5 rounded-lg bg-[#CE8B73] hover:bg-[#DF9E87] text-[#0B1211] font-semibold text-sm transition-colors"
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
