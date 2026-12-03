import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';

export const ATELIER_EASE = [0.16, 1, 0.3, 1] as const;

export function BrandLogoMark({
  logoImageUrl,
  brandName,
  logoText,
  size = 'md',
}: {
  logoImageUrl?: string;
  brandName: string;
  logoText?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoImageUrl]);

  const dims =
    size === 'sm' ? 'w-7 h-7 text-[10px]' : size === 'lg' ? 'w-12 h-12 text-sm' : 'w-9 h-9 text-xs';
  const initials = (logoText || brandName || 'FC').trim().slice(0, 2).toUpperCase();

  return (
    <span
      className={`${dims} rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center border border-[#CE8B73]/45 bg-[#121C1A] shadow-[inset_0_0_0_1px_rgba(244,239,230,0.08)]`}
      aria-hidden={logoImageUrl && !imgFailed ? undefined : true}
    >
      {logoImageUrl && !imgFailed ? (
        <img
          src={logoImageUrl}
          alt={brandName}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="font-display font-semibold tracking-wider text-[#CE8B73]">{initials}</span>
      )}
    </span>
  );
}

export function SectionReveal({
  children,
  variant = 'rise',
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  variant?: 'rise' | 'editorial' | 'scale';
  delay?: number;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  const initial =
    variant === 'editorial'
      ? { opacity: 0.92, y: 14 }
      : variant === 'scale'
        ? { opacity: 0.92, scale: 0.985 }
        : { opacity: 0.92, y: 10 };

  const animateTarget =
    variant === 'scale' ? { opacity: 1, scale: 1 } : { opacity: 1, y: 0 };

  return (
    <motion.div
      initial={initial}
      whileInView={animateTarget}
      viewport={{ once: true, amount: 'some' }}
      transition={{
        duration: 0.55,
        delay,
        ease: ATELIER_EASE,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerGroup({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 'some' }}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.055,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0.92, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.45, ease: ATELIER_EASE },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function ParallaxAtelierFrame({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-10, 14]);
  const frameY = useTransform(scrollYProgress, [0, 1], [8, -10]);

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <motion.div
        style={{ y: frameY }}
        className="hidden sm:block absolute -inset-3 rounded-2xl border border-[#CE8B73]/30 translate-x-2.5 translate-y-2.5 pointer-events-none"
        aria-hidden="true"
      />
      <motion.div style={{ y }} className="relative">
        {children}
      </motion.div>
    </div>
  );
}

export function TiltShowcaseCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, hovered: false });

  function handleMove(e: MouseEvent<HTMLDivElement>) {
    if (prefersReduced || !ref.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-y * 3.8).toFixed(2)),
      ry: Number((x * 3.8).toFixed(2)),
      hovered: true,
    });
  }

  function handleLeave() {
    setTilt({ rx: 0, ry: 0, hovered: false });
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        transform: prefersReduced
          ? undefined
          : `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(${tilt.hovered ? -3 : 0}px)`,
        transition: tilt.hovered
          ? 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)'
          : 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={`will-change-transform ${className}`}
    >
      {children}
    </div>
  );
}
