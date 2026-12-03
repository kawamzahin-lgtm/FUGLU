import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { formatBDT, type Category, type Language, type Product } from '../lib/commerce';
import { t } from '../lib/i18n';
import { MediaImage } from './MediaImage';
import { ATELIER_EASE } from './MotionPrimitives';

interface ProductDetailModalProps {
  product: Product | null;
  category?: Category;
  lang: Language;
  onClose: () => void;
  onAddToCart: (product: Product, variantId: string, quantity: number, buyNow?: boolean) => void;
}

export function ProductDetailModal({
  product,
  category,
  lang,
  onClose,
  onAddToCart,
}: ProductDetailModalProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (product) {
      const inStockFirst = product.variants.find((v) => v.stock > 0) || product.variants[0];
      setSelectedVariantId(inStockFirst?.id || '');
      setActiveImageIdx(0);
      setQuantity(1);
    }
  }, [product]);

  useEffect(() => {
    if (!product) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  const variant = product
    ? product.variants.find((v) => v.id === selectedVariantId) || product.variants[0]
    : undefined;
  const effectivePrice = product ? product.priceBDT + (variant?.priceDeltaBDT || 0) : 0;
  const stockCount = variant?.stock ?? 0;
  const hasDiscount = Boolean(
    product?.compareAtPriceBDT && product.compareAtPriceBDT > effectivePrice
  );
  const discountPercent =
    hasDiscount && product?.compareAtPriceBDT
      ? Math.round(((product.compareAtPriceBDT - effectivePrice) / product.compareAtPriceBDT) * 100)
      : 0;

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'bn' ? product.titleBn : product.titleEn}
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.28, ease: ATELIER_EASE }}
            className="relative w-full max-w-4xl bg-[#121C1A] border border-[#F4EFE6]/15 sm:rounded-xl overflow-hidden my-auto max-h-screen sm:max-h-[92vh] overflow-y-auto atelier-card-shadow"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="sticky sm:absolute top-3 sm:top-4 right-3 sm:right-4 ml-auto mt-3 mr-3 sm:m-0 z-20 w-10 h-10 rounded-full bg-[#0B1211]/90 border border-[#F4EFE6]/20 text-[#F4EFE6] flex items-center justify-center hover:border-[#CE8B73] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="grid grid-cols-1 md:grid-cols-12">
              {/* Left Editorial Gallery */}
              <div className="md:col-span-6 bg-[#0B1211] p-5 sm:p-6 flex flex-col gap-4 border-b md:border-b-0 md:border-r border-[#F4EFE6]/10">
                <div className="relative overflow-hidden rounded-lg border border-[#F4EFE6]/12">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={product.images[activeImageIdx] || product.images[0]}
                      initial={{ opacity: 0.35 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0.35 }}
                      transition={{ duration: 0.22, ease: ATELIER_EASE }}
                    >
                      <MediaImage
                        src={product.images[activeImageIdx] || product.images[0]}
                        alt={lang === 'bn' ? product.titleBn : product.titleEn}
                        aspectClass="aspect-[4/3] sm:aspect-[4/5]"
                        className="rounded-lg"
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>

                {product.images.length > 1 && (
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {product.images.map((img, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`View image ${idx + 1}`}
                        className={`w-16 h-20 rounded-md overflow-hidden border transition-all shrink-0 ${
                          idx === activeImageIdx
                            ? 'border-[#CE8B73] ring-1 ring-[#CE8B73]/40'
                            : 'border-[#F4EFE6]/15 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={img}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Contiguous Purchase Module */}
              <div className="md:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#A9A297] font-sans-ui">
                    <span>{category ? (lang === 'bn' ? category.nameBn : category.nameEn) : 'Fuglu'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{variant?.sku || product.sku}</span>
                    <span aria-hidden="true">·</span>
                    <span className={stockCount > 0 ? 'text-[#CE8B73]' : 'text-red-400'}>
                      {stockCount > 0
                        ? `${t(lang, 'inStock')} (${stockCount})`
                        : t(lang, 'outOfStock')}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F4EFE6] leading-tight">
                      {lang === 'bn' ? product.titleBn : product.titleEn}
                    </h2>
                    <p className="text-sm text-[#A9A297] mt-1.5">
                      {lang === 'bn' ? product.subtitleBn : product.subtitleEn}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-baseline gap-3 pb-3 border-b border-[#F4EFE6]/10">
                    <span className="font-mono-num text-2xl font-medium text-[#CE8B73]">
                      {formatBDT(effectivePrice, lang)}
                    </span>
                    {hasDiscount && product.compareAtPriceBDT && (
                      <>
                        <span className="font-mono-num text-sm text-[#A9A297] line-through">
                          {formatBDT(product.compareAtPriceBDT, lang)}
                        </span>
                        <span className="font-mono-num text-xs text-[#DF9E87]">
                          -{discountPercent}%
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-sm text-[#F4EFE6]/85 leading-relaxed">
                    {lang === 'bn' ? product.descriptionBn : product.descriptionEn}
                  </p>

                  {/* Variants */}
                  <div className="space-y-2.5 pt-1">
                    <div className="text-xs font-medium text-[#A9A297]">
                      {t(lang, 'selectVariant')}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {product.variants.map((v) => {
                        const selected = v.id === variant?.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={v.stock <= 0}
                            onClick={() => {
                              setSelectedVariantId(v.id);
                              setQuantity(1);
                            }}
                            className={`px-3.5 py-2.5 min-h-[40px] rounded-lg text-xs font-medium border transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                              selected
                                ? 'bg-[#CE8B73]/15 border-[#CE8B73] text-[#F4EFE6]'
                                : 'bg-[#0B1211] border-[#F4EFE6]/15 text-[#A9A297] hover:text-[#F4EFE6]'
                            } disabled:opacity-40 disabled:cursor-not-allowed`}
                          >
                            {selected && <Check className="w-3.5 h-3.5 text-[#CE8B73]" />}
                            <span>{lang === 'bn' ? v.labelBn : v.labelEn}</span>
                            {v.priceDeltaBDT ? (
                              <span className="font-mono-num text-[11px] text-[#CE8B73]">
                                (+{v.priceDeltaBDT})
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quantity */}
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs font-medium text-[#A9A297]">{t(lang, 'quantity')}</span>
                    <div className="inline-flex items-center border border-[#F4EFE6]/15 rounded-lg bg-[#0B1211]">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="w-10 h-10 flex items-center justify-center text-[#F4EFE6] hover:text-[#CE8B73]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-10 text-center font-mono-num text-sm">{quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => setQuantity((q) => Math.min(Math.max(1, stockCount), q + 1))}
                        className="w-10 h-10 flex items-center justify-center text-[#F4EFE6] hover:text-[#CE8B73]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Desktop & Sticky Mobile Purchase Actions */}
                <div className="sticky bottom-0 md:static -mx-6 px-6 py-4 md:m-0 md:p-0 md:pt-4 bg-[#121C1A]/95 md:bg-transparent backdrop-blur-md md:backdrop-blur-none border-t border-[#F4EFE6]/10 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={stockCount <= 0 || !variant}
                    onClick={() => {
                      if (variant) onAddToCart(product, variant.id, quantity, false);
                    }}
                    className="atelier-btn-secondary px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  >
                    <ShoppingBag className="w-4 h-4 text-[#CE8B73]" />
                    <span>{t(lang, 'addToCart')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={stockCount <= 0 || !variant}
                    onClick={() => {
                      if (variant) onAddToCart(product, variant.id, quantity, true);
                    }}
                    className="atelier-btn-primary px-4 py-3 text-xs sm:text-sm disabled:opacity-40 whitespace-nowrap"
                  >
                    {t(lang, 'buyNow')}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
