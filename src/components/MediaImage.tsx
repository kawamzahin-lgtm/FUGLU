import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface MediaImageProps {
  src: string;
  secondarySrc?: string;
  alt: string;
  className?: string;
  aspectClass?: string;
  imgClassName?: string;
  zoomOnHover?: boolean;
  surface?: 'ivory' | 'dark';
  priority?: boolean;
  sizes?: string;
  width?: number;
  height?: number;
}

function getLocalWebpProps(url: string): { srcSet: string } | null {
  if (!url) return null;
  const match = url.match(/^(\/src\/assets\/images\/([^/]+))\.jpg$/);
  if (!match) return null;
  const base = match[1];
  const file = match[2];
  if (file.includes('crest_logo')) {
    return { srcSet: `${base}.webp` };
  }
  return { srcSet: `${base}-640w.webp 640w, ${base}.webp 1200w` };
}

export function MediaImage({
  src,
  secondarySrc,
  alt,
  className = '',
  aspectClass = 'aspect-[4/5]',
  imgClassName = '',
  zoomOnHover = false,
  surface = 'ivory',
  priority = false,
  sizes = '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 90vw',
  width = 800,
  height = 1000,
}: MediaImageProps) {
  const [failed, setFailed] = useState(false);
  const [secondaryFailed, setSecondaryFailed] = useState(false);
  const [hoverActivated, setHoverActivated] = useState(false);

  useEffect(() => {
    setFailed(false);
    setSecondaryFailed(false);
  }, [src, secondarySrc]);

  const fallbackBg =
    surface === 'dark'
      ? 'bg-gradient-to-br from-[#1A1916] via-[#11110F] to-[#24211B] border border-[#F3EEE3]/12 text-[#F3EEE3]/80'
      : 'bg-gradient-to-br from-[#FAF7F0] via-[#EFE7D8] to-[#E6DEC9] border border-[#11110F]/10 text-[#11110F]/80';

  const containerBg = surface === 'dark' ? 'bg-[#11110F]' : 'bg-[#EFE7D8]';

  if (!src || failed) {
    return (
      <div
        className={`${aspectClass} w-full ${fallbackBg} flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <Sparkles className="w-6 h-6 text-[#C8A45D] mb-2" aria-hidden="true" />
        <span className="font-display text-sm tracking-wide">{alt}</span>
      </div>
    );
  }

  const hasValidSecondary = Boolean(secondarySrc && secondarySrc !== src && !secondaryFailed);
  const primaryWebp = getLocalWebpProps(src);
  const secondaryWebp = hasValidSecondary && secondarySrc ? getLocalWebpProps(secondarySrc) : null;

  return (
    <div
      onMouseEnter={hasValidSecondary && !hoverActivated ? () => setHoverActivated(true) : undefined}
      onFocus={hasValidSecondary && !hoverActivated ? () => setHoverActivated(true) : undefined}
      className={`${aspectClass} relative w-full overflow-hidden ${containerBg} ${className}`}
    >
      <picture className="block w-full h-full">
        {primaryWebp && <source type="image/webp" srcSet={primaryWebp.srcSet} sizes={sizes} />}
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding={priority ? 'sync' : 'async'}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            zoomOnHover ? 'group-hover:scale-[1.035]' : ''
          } ${hasValidSecondary && hoverActivated ? 'group-hover:opacity-0' : ''} ${imgClassName}`}
        />
      </picture>
      {hasValidSecondary && hoverActivated && secondarySrc && (
        <picture className="block">
          {secondaryWebp && (
            <source type="image/webp" srcSet={secondaryWebp.srcSet} sizes={sizes} />
          )}
          <img
            src={secondarySrc}
            alt=""
            aria-hidden="true"
            width={width}
            height={height}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setSecondaryFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-0 scale-[1.02] group-hover:opacity-100 group-hover:scale-100 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
          />
        </picture>
      )}
    </div>
  );
}
