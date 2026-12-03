import { useState } from 'react';
import { Sparkles } from 'lucide-react';

interface MediaImageProps {
  src: string;
  alt: string;
  className?: string;
  aspectClass?: string;
}

export function MediaImage({
  src,
  alt,
  className = '',
  aspectClass = 'aspect-[4/3]',
}: MediaImageProps) {
  const [failed, setFailed] = useState(false);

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

  return (
    <div className={`${aspectClass} w-full overflow-hidden bg-[#121C1A] ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-500 ease-out"
      />
    </div>
  );
}
