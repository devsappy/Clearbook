'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';

export interface SquishyPricingCardProps {
  label: string;
  monthlyPrice: string;
  periodSuffix?: string;
  subPriceLabel?: string;
  description: string;
  cta: string;
  background?: string;
  variantIndex?: number;
  popular?: boolean;
  selected?: boolean;
  tierSlot?: React.ReactNode;
  onSelect?: () => void;
  onCtaClick?: () => void;
  className?: string;
}

const BACK_IN_OUT = [0.68, -0.55, 0.265, 1.55] as const;

const BGComponent1 = () => (
  <motion.svg
    viewBox="0 0 320 384"
    preserveAspectRatio="xMidYMid slice"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    variants={{ hover: { scale: 1.5 } }}
    transition={{ duration: 0.9, ease: BACK_IN_OUT }}
    className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    aria-hidden="true"
  >
    <motion.circle
      variants={{ hover: { scaleY: 0.5, y: -25 } }}
      transition={{ duration: 0.9, ease: BACK_IN_OUT, delay: 0.15 }}
      cx="160.5"
      cy="114.5"
      r="101.5"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
    <motion.ellipse
      variants={{ hover: { scaleY: 2.25, y: -25 } }}
      transition={{ duration: 0.9, ease: BACK_IN_OUT, delay: 0.15 }}
      cx="160.5"
      cy="265.5"
      rx="101.5"
      ry="43.5"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
  </motion.svg>
);

const BGComponent2 = () => (
  <motion.svg
    viewBox="0 0 320 384"
    preserveAspectRatio="xMidYMid slice"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    variants={{ hover: { scale: 1.05 } }}
    transition={{ duration: 0.9, ease: BACK_IN_OUT }}
    className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    aria-hidden="true"
  >
    <motion.rect
      x="14"
      width="153"
      height="153"
      rx="15"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
      variants={{ hover: { y: 219, rotate: 90, scaleX: 2 } }}
      style={{ y: 12 }}
      transition={{ delay: 0.15, duration: 0.9, ease: BACK_IN_OUT }}
    />
    <motion.rect
      x="155"
      width="153"
      height="153"
      rx="15"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
      variants={{ hover: { y: 12, rotate: 90, scaleX: 2 } }}
      style={{ y: 219 }}
      transition={{ delay: 0.15, duration: 0.9, ease: BACK_IN_OUT }}
    />
  </motion.svg>
);

const BGComponent3 = () => (
  <motion.svg
    viewBox="0 0 320 384"
    preserveAspectRatio="xMidYMid slice"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    variants={{ hover: { scale: 1.25 } }}
    transition={{ duration: 0.9, ease: BACK_IN_OUT }}
    className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    aria-hidden="true"
  >
    <motion.path
      variants={{ hover: { y: -50 } }}
      transition={{ delay: 0.25, duration: 0.9, ease: BACK_IN_OUT }}
      d="M148.893 157.531C154.751 151.673 164.249 151.673 170.107 157.531L267.393 254.818C273.251 260.676 273.251 270.173 267.393 276.031L218.75 324.674C186.027 357.397 132.973 357.397 100.25 324.674L51.6068 276.031C45.7489 270.173 45.7489 260.676 51.6068 254.818L148.893 157.531Z"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
    <motion.path
      variants={{ hover: { y: -50 } }}
      transition={{ delay: 0.15, duration: 0.9, ease: BACK_IN_OUT }}
      d="M148.893 99.069C154.751 93.2111 164.249 93.2111 170.107 99.069L267.393 196.356C273.251 202.213 273.251 211.711 267.393 217.569L218.75 266.212C186.027 298.935 132.973 298.935 100.25 266.212L51.6068 217.569C45.7489 211.711 45.7489 202.213 51.6068 196.356L148.893 99.069Z"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
    <motion.path
      variants={{ hover: { y: -50 } }}
      transition={{ delay: 0.08, duration: 0.9, ease: BACK_IN_OUT }}
      d="M148.893 40.6066C154.751 34.7487 164.249 34.7487 170.107 40.6066L267.393 137.893C273.251 143.751 273.251 153.249 267.393 159.106L218.75 207.75C186.027 240.473 132.973 240.473 100.25 207.75L51.6068 159.106C45.7489 153.249 45.7489 143.751 51.6068 137.893L148.893 40.6066Z"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
  </motion.svg>
);

const BGComponent4 = () => (
  <motion.svg
    viewBox="0 0 320 384"
    preserveAspectRatio="xMidYMid slice"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    variants={{ hover: { scale: 1.2 } }}
    transition={{ duration: 0.9, ease: BACK_IN_OUT }}
    className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    aria-hidden="true"
  >
    <motion.circle
      variants={{ hover: { x: 24, y: -20, scale: 1.15 } }}
      transition={{ duration: 0.9, ease: BACK_IN_OUT, delay: 0.12 }}
      cx="85"
      cy="280"
      r="92"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
    />
    <motion.rect
      x="140"
      y="36"
      width="156"
      height="156"
      rx="28"
      fill="rgba(0, 0, 0, 0.2)"
      className="dark:fill-white/10"
      variants={{ hover: { rotate: -35, scale: 0.9, y: 18 } }}
      transition={{ duration: 0.9, ease: BACK_IN_OUT, delay: 0.18 }}
    />
  </motion.svg>
);

const CARD_BACKGROUNDS = [
  'bg-indigo-500 dark:bg-indigo-600',
  'bg-purple-500 dark:bg-purple-600',
  'bg-pink-500 dark:bg-pink-600',
  'bg-emerald-600 dark:bg-emerald-700',
];

const BG_COMPONENTS = [BGComponent1, BGComponent2, BGComponent3, BGComponent4];

export function SquishyPricingCard({
  label,
  monthlyPrice,
  periodSuffix = 'Month',
  subPriceLabel,
  description,
  cta,
  background,
  variantIndex = 0,
  popular = false,
  selected = false,
  tierSlot,
  onSelect,
  onCtaClick,
  className = '',
}: SquishyPricingCardProps) {
  const safeIdx = Math.abs(variantIndex) % BG_COMPONENTS.length;
  const BGComponent = BG_COMPONENTS[safeIdx];
  const bgClass = background || CARD_BACKGROUNDS[safeIdx];

  return (
    <motion.div
      onClick={onSelect}
      whileHover="hover"
      transition={{ duration: 0.9, ease: BACK_IN_OUT }}
      variants={{ hover: { scale: 1.03 } }}
      className={`relative flex min-h-[300px] w-full flex-col justify-between overflow-hidden rounded-xl p-5 text-white shadow-lg transition-shadow hover:shadow-xl ${bgClass} ${
        onSelect ? 'cursor-pointer' : ''
      } ${selected ? 'ring-2 ring-white ring-offset-2 ring-offset-background shadow-2xl' : 'opacity-95 hover:opacity-100'} ${className}`}
    >
      <div className="relative z-10 flex flex-col text-white">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex w-fit items-center gap-1 rounded-full border border-white/20 bg-white/20 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
            {selected && <Check className="h-3 w-3 shrink-0" />}
            <span>{label}</span>
          </span>
          {popular && (
            <span className="rounded-full border border-white/30 bg-black/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
              Popular
            </span>
          )}
        </div>

        <motion.span
          initial={{ scale: 0.9 }}
          variants={{ hover: { scale: 1 } }}
          transition={{ duration: 0.9, ease: BACK_IN_OUT }}
          className="my-1.5 block origin-top-left font-mono text-2xl font-black leading-[1.12] tracking-tight tabular-nums"
        >
          {monthlyPrice}/
          <br />
          <span className="text-base sm:text-lg font-extrabold">{periodSuffix}</span>
        </motion.span>

        {subPriceLabel && (
          <span className="mb-2 font-mono text-[11px] font-semibold text-white/80 tabular-nums">
            {subPriceLabel}
          </span>
        )}

        <p className="text-xs leading-snug text-white/90">{description}</p>
      </div>

      <div className="relative z-20 mt-4 flex flex-col gap-2">
        {tierSlot}
        <button
          type="button"
          aria-pressed={onSelect ? selected : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (onCtaClick) {
              onCtaClick();
            } else {
              onSelect?.();
            }
          }}
          className={`w-full rounded-lg border-2 py-2 text-center font-mono text-xs font-black uppercase backdrop-blur-sm transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
            selected
              ? 'border-white bg-white text-neutral-900 shadow-sm'
              : 'border-white bg-white/90 text-neutral-800 hover:border-white/80 hover:bg-white/10 hover:text-white'
          }`}
        >
          {cta}
        </button>
      </div>

      <BGComponent />
    </motion.div>
  );
}

export const Component = () => {
  return (
    <section className="bg-background px-4 py-12 min-h-screen transition-colors">
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SquishyPricingCard
          label="Individual"
          monthlyPrice="$299"
          description="For individuals who want to understand why their landing pages aren't working"
          cta="Sign up"
          variantIndex={0}
        />
        <SquishyPricingCard
          label="Company"
          monthlyPrice="$999"
          description="For mid-sized companies who are serious about boosting their revenue by 30%"
          cta="Sign up"
          variantIndex={1}
        />
        <SquishyPricingCard
          label="Enterprise"
          monthlyPrice="$4,999"
          description="For large enterprises looking to outsource their conversion rate optimization"
          cta="Book a call"
          variantIndex={2}
        />
      </div>
    </section>
  );
};
