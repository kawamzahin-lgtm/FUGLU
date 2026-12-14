import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Film, Heart, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import {
  findBestVariantForColor,
  formatBDT,
  getImagesForProductColor,
  getProductColorOptions,
  getVariantsForColor,
  isColorInStock,
  isCosmeticsCategory,
  isSafeMediaUrl,
  type Category,
  type Language,
  type Product,
} from '../lib/commerce';
import { t } from '../lib/i18n';
import { MediaImage } from './MediaImage';
import { ATELIER_EASE } from './MotionPrimitives';

interface ProductDetailModalProps {
  product: Product | null;
  category?: Category;
  categories?: Category[];
  initialColor?: string;
  lang: Language;
  isWishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  onClose: () => void;
  onAddToCart: (
    product: Product,
    variantId: string,
    quantity: number,
    buyNow?: boolean,
    selectedColor?: string
  ) => void;
}

export function ProductDetailModal({
  product,
  category,
  categories,
  initialColor,
  lang,
  isWishlisted = false,
  onToggleWishlist,
  onClose,
  onAddToCart,
}: ProductDetailModalProps) {
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [showVideo, setShowVideo] = useState(false);
  const [quantity, setQuantity] = useState(1);

  const isCosmetics = useMemo(
    () => (product ? isCosmeticsCategory(product.categoryId, categories) : false),
    [product, categories]
  );

  const colorOptions = useMemo(
    () => (product ? getProductColorOptions(product, categories) : []),
    [product, categories]
  );

  useEffect(() => {
    if (!product) return;
    const opts = getProductColorOptions(product, categories);
    let defaultColor = '';
    if (!isCosmeticsCategory(product.categoryId, categories) && opts.length > 0) {
      const requested = initialColor
        ? opts.find((o) => o.name.toLowerCase() === initialColor.trim().toLowerCase())
        : undefined;
      const inStockColor = opts.find((o) => isColorInStock(product, o.name, categories));
      defaultColor = requested?.name || inStockColor?.name || opts[0].name;
    }
    setSelectedColor(defaultColor);
    const bestVariant = defaultColor
      ? findBestVariantForColor(product, defaultColor, undefined, categories)
      : product.variants.find((v) => v.stock > 0) || product.variants[0];
    setSelectedVariantId(bestVariant?.id || '');
    setActiveImageIdx(0);
    setShowVideo(false);
    setQuantity(1);
  }, [product, categories, initialColor]);

  useEffect(() => {
    if (!product) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  const displayImages = useMemo(
    () => (product ? getImagesForProductColor(product, selectedColor, categories) : []),
    [product, selectedColor, categories]
  );

  const visibleVariants = useMemo(
    () => (product ? getVariantsForColor(product, selectedColor, categories) : []),
    [product, selectedColor, categories]
  );

  const variant = useMemo(() => {
    if (!product) return undefined;
    if (visibleVariants.length > 0) {
      return visibleVariants.find((v) => v.id === selectedVariantId) || visibleVariants[0];
    }
    return product.variants.find((v) => v.id === selectedVariantId) || product.variants[0];
  }, [product, visibleVariants, selectedVariantId]);

  const effectivePrice = product ? product.priceBDT + (variant?.priceDeltaBDT || 0) : 0;
  const stockCount = visibleVariants.length === 0 ? 0 : (variant?.stock ?? 0);
  const hasDiscount = Boolean(
    product?.compareAtPriceBDT && product.compareAtPriceBDT > effectivePrice
  );
  const discountPercent =
    hasDiscount && product?.compareAtPriceBDT
      ? Math.round(((product.compareAtPriceBDT - effectivePrice) / product.compareAtPriceBDT) * 100)
      : 0;

  const selectedColorMeta = colorOptions.find(
    (c) => c.name.toLowerCase() === selectedColor.trim().toLowerCase()
  );

  const currentImg = displayImages[activeImageIdx] || displayImages[0] || product?.images[0] || '';
  const hasPromoVideo = Boolean(product?.promoVideoUrl && isSafeMediaUrl(product.promoVideoUrl));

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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#11110F]/80 backdrop-blur-md p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'bn' ? product.titleBn : product.titleEn}
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.28, ease: ATELIER_EASE }}
            className="relative w-full max-w-4xl atelier-glass-modal sm:rounded-2xl overflow-hidden my-auto max-h-screen sm:max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="sticky sm:absolute top-3 sm:top-4 right-3 sm:right-4 ml-auto mt-3 mr-3 sm:m-0 z-20 w-10 h-10 rounded-full bg-[#11110F]/90 border border-[#F3EEE3]/25 text-[#F3EEE3] flex items-center justify-center hover:border-[#C8A45D] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="grid grid-cols-1 md:grid-cols-12">
              {/* Left Editorial Gallery */}
              <div className="md:col-span-6 bg-[#11110F] p-5 sm:p-6 flex flex-col gap-4 border-b md:border-b-0 md:border-r border-[#F3EEE3]/12">
                <div className="relative overflow-hidden rounded-xl border border-[#F3EEE3]/12">
                  {showVideo && hasPromoVideo && product.promoVideoUrl ? (
                    <video
                      key={product.promoVideoUrl}
                      src={product.promoVideoUrl}
                      poster={displayImages[0] || product.images[0]}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full aspect-[4/3] sm:aspect-[4/5] rounded-xl object-cover bg-[#11110F]"
                    />
                  ) : (
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={currentImg}
                        initial={{ opacity: 0.35 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0.35 }}
                        transition={{ duration: 0.22, ease: ATELIER_EASE }}
                      >
                        <MediaImage
                          src={currentImg}
                          alt={lang === 'bn' ? product.titleBn : product.titleEn}
                          aspectClass="aspect-[4/3] sm:aspect-[4/5]"
                          surface="dark"
                          className="rounded-xl"
                        />
                      </motion.div>
                    </AnimatePresence>
                  )}
                </div>

                {(displayImages.length > 1 || hasPromoVideo) && (
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {displayImages.map((img, idx) => (
                      <button
                        key={`${img}-${idx}`}
                        type="button"
                        onClick={() => {
                          setShowVideo(false);
                          setActiveImageIdx(idx);
                        }}
                        aria-label={`View image ${idx + 1}`}
                        className={`w-16 h-20 rounded-lg overflow-hidden border transition-all shrink-0 ${
                          !showVideo && idx === activeImageIdx
                            ? 'border-[#C8A45D] ring-1 ring-[#C8A45D]/40'
                            : 'border-[#F3EEE3]/15 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={img}
                          alt={`${lang === 'bn' ? product.titleBn : product.titleEn} view ${idx + 1}`}
                          width={64}
                          height={80}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                    {hasPromoVideo && (
                      <button
                        type="button"
                        onClick={() => setShowVideo(true)}
                        aria-label={lang === 'bn' ? 'প্রোডাক্ট ভিডিও দেখুন' : 'Play showcase video'}
                        className={`w-16 h-20 rounded-lg border transition-all shrink-0 flex flex-col items-center justify-center gap-1 bg-[#1B1B18] text-[#C8A45D] ${
                          showVideo
                            ? 'border-[#C8A45D] ring-1 ring-[#C8A45D]/40'
                            : 'border-[#F3EEE3]/20 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <Film className="w-4 h-4" />
                        <span className="text-[10px] font-sans-ui uppercase tracking-wider">
                          {lang === 'bn' ? 'ভিডিও' : 'Video'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Right Contiguous Purchase Module */}
              <div className="md:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#9B9488] font-sans-ui">
                    <span>{category ? (lang === 'bn' ? category.nameBn : category.nameEn) : 'FUGLU'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{variant?.sku || product.sku}</span>
                    <span aria-hidden="true">·</span>
                    <span className={stockCount > 0 ? 'text-[#C8A45D]' : 'text-red-400'}>
                      {stockCount > 0
                        ? `${t(lang, 'inStock')} (${stockCount})`
                        : t(lang, 'outOfStock')}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F3EEE3] leading-tight">
                        {lang === 'bn' ? product.titleBn : product.titleEn}
                      </h2>
                      <p className="text-sm text-[#9B9488] mt-1.5">
                        {lang === 'bn' ? product.subtitleBn : product.subtitleEn}
                      </p>
                    </div>
                    {onToggleWishlist && (
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(product.id)}
                        aria-label={isWishlisted ? t(lang, 'removeFromWishlist') : t(lang, 'addToWishlist')}
                        className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isWishlisted
                            ? 'bg-[#C8A45D]/20 border-[#C8A45D] text-[#C8A45D]'
                            : 'bg-[#11110F]/70 border-[#F3EEE3]/20 text-[#9B9488] hover:text-[#F3EEE3] hover:border-[#C8A45D]'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-3 pb-3 border-b border-[#F3EEE3]/12">
                    <span className="font-mono-num text-2xl font-medium text-[#C8A45D]">
                      {formatBDT(effectivePrice, lang)}
                    </span>
                    {hasDiscount && product.compareAtPriceBDT && (
                      <>
                        <span className="font-mono-num text-sm text-[#9B9488] line-through">
                          {formatBDT(product.compareAtPriceBDT, lang)}
                        </span>
                        <span className="font-mono-num text-xs text-[#DFBE7B]">
                          -{discountPercent}%
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-sm text-[#F3EEE3]/85 leading-relaxed">
                    {lang === 'bn' ? product.descriptionBn : product.descriptionEn}
                  </p>

                  {/* Product-specific Color Swatches (Strictly hidden for Cosmetics) */}
                  {!isCosmetics && colorOptions.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#9B9488]">{t(lang, 'selectColor')}</span>
                        <span className="text-[#F3EEE3] font-medium flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-[#F3EEE3]/40 inline-block"
                            style={{ backgroundColor: selectedColorMeta?.hex || '#8F6E2C' }}
                          />
                          <span>
                            {lang === 'bn' && selectedColorMeta?.nameBn
                              ? selectedColorMeta.nameBn
                              : selectedColor}
                          </span>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {colorOptions.map((opt) => {
                          const active = opt.name.toLowerCase() === selectedColor.trim().toLowerCase();
                          const inStock = isColorInStock(product, opt.name, categories);
                          return (
                            <button
                              key={opt.name}
                              type="button"
                              onClick={() => {
                                setSelectedColor(opt.name);
                                setActiveImageIdx(0);
                                setQuantity(1);
                                const nextVar = findBestVariantForColor(
                                  product,
                                  opt.name,
                                  variant,
                                  categories
                                );
                                if (nextVar) {
                                  setSelectedVariantId(nextVar.id);
                                }
                              }}
                              aria-pressed={active}
                              className={`px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium border transition-all flex items-center gap-2 ${
                                active
                                  ? 'bg-[#C8A45D]/18 border-[#C8A45D] text-[#F3EEE3]'
                                  : 'bg-[#11110F] border-[#F3EEE3]/18 text-[#9B9488] hover:text-[#F3EEE3] hover:border-[#F3EEE3]/35'
                              } ${!inStock ? 'opacity-60' : ''}`}
                            >
                              <span
                                className="w-4 h-4 rounded-full border border-[#F3EEE3]/35 shrink-0"
                                style={{ backgroundColor: opt.hex || '#8F6E2C' }}
                              />
                              <span>
                                {lang === 'bn' && opt.nameBn ? opt.nameBn : opt.name}
                              </span>
                              {!inStock && (
                                <span className="text-[10px] text-red-400">
                                  ({lang === 'bn' ? 'স্টক নেই' : 'Out'})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Variants (Sizes / Stitched-Unstitched / Shade 1 & Shade 2) */}
                  <div className="space-y-2.5 pt-1">
                    <div className="text-xs font-medium text-[#9B9488]">
                      {!isCosmetics && visibleVariants.some((v) => Boolean(v.size))
                        ? t(lang, 'sizeOptionLabel')
                        : t(lang, 'selectVariant')}
                    </div>
                    {visibleVariants.length === 0 ? (
                      <p className="text-xs text-red-300">{t(lang, 'unavailableCombo')}</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {visibleVariants.map((v) => {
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
                                  ? 'bg-[#C8A45D]/18 border-[#C8A45D] text-[#F3EEE3]'
                                  : 'bg-[#11110F] border-[#F3EEE3]/18 text-[#9B9488] hover:text-[#F3EEE3]'
                              } disabled:opacity-40 disabled:cursor-not-allowed`}
                            >
                              {selected && <Check className="w-3.5 h-3.5 text-[#C8A45D]" />}
                              <span>{lang === 'bn' ? v.labelBn : v.labelEn}</span>
                              {v.priceDeltaBDT ? (
                                <span className="font-mono-num text-[11px] text-[#C8A45D]">
                                  (+{v.priceDeltaBDT})
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Quantity */}
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs font-medium text-[#9B9488]">{t(lang, 'quantity')}</span>
                    <div className="inline-flex items-center border border-[#F3EEE3]/18 rounded-lg bg-[#11110F]">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="w-10 h-10 flex items-center justify-center text-[#F3EEE3] hover:text-[#C8A45D]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-10 text-center font-mono-num text-sm">{quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => setQuantity((q) => Math.min(Math.max(1, stockCount), q + 1))}
                        className="w-10 h-10 flex items-center justify-center text-[#F3EEE3] hover:text-[#C8A45D]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Desktop & Sticky Mobile Purchase Actions */}
                <div className="sticky bottom-0 md:static -mx-6 px-6 py-4 md:m-0 md:p-0 md:pt-4 bg-[#11110F]/95 md:bg-transparent backdrop-blur-md md:backdrop-blur-none border-t border-[#F3EEE3]/12 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={stockCount <= 0 || !variant}
                    onClick={() => {
                      if (variant) {
                        onAddToCart(
                          product,
                          variant.id,
                          quantity,
                          false,
                          isCosmetics ? undefined : selectedColor || variant.color || undefined
                        );
                      }
                    }}
                    className="atelier-btn-secondary-dark px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  >
                    <ShoppingBag className="w-4 h-4 text-[#C8A45D]" />
                    <span>{t(lang, 'addToCart')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={stockCount <= 0 || !variant}
                    onClick={() => {
                      if (variant) {
                        onAddToCart(
                          product,
                          variant.id,
                          quantity,
                          true,
                          isCosmetics ? undefined : selectedColor || variant.color || undefined
                        );
                      }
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
