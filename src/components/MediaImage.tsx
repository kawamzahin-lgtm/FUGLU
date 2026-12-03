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
}

export function MediaImage({
  src,
  secondarySrc,
  alt,
  className = '',
  aspectClass = 'aspect-[4/5]',
  imgClassName = '',
  zoomOnHover = false,
}: MediaImageProps) {
  const [failed, setFailed] = useState(false);
  const [secondaryFailed, setSecondaryFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setSecondaryFailed(false);
  }, [src, secondarySrc]);

  if (!src || failed) {
    return (
      <div
        className={`${aspectClass} w-full bg-gradient-to-br from-[#121C1A] via-[#0B1211] to-[#1D2B28] border border-[#F4EFE6]/10 flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <Sparkles className="w-6 h-6 text-[#CE8B73] mb-2" aria-hidden="true" />
        <span className="font-display text-sm text-[#F4EFE6]/80 tracking-wide">{alt}</span>
      </div>
    );
  }

  const hasValidSecondary = Boolean(secondarySrc && secondarySrc !== src && !secondaryFailed);

  return (
    <div className={`${aspectClass} relative w-full overflow-hidden bg-[#0E1614] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          zoomOnHover ? 'group-hover:scale-[1.035]' : ''
        } ${hasValidSecondary ? 'group-hover:opacity-0' : ''} ${imgClassName}`}
      />
      {hasValidSecondary && (
        <img
          src={secondarySrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setSecondaryFailed(true)}
          className="absolute inset-0 w-full h-full object-cover opacity-0 scale-[1.02] group-hover:opacity-100 group-hover:scale-100 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-none"
        />
      )}
    </div>
  );
}
