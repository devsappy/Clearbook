'use client';

import React from 'react';
import { WhatsAppIcon, BoltIcon } from './icons';

interface WhatsAppActivityCardProps {
  onOpenSimulator: () => void;
}

export function WhatsAppActivityCard({ onOpenSimulator }: WhatsAppActivityCardProps) {
  return (
    <section
      aria-label="WhatsApp Activity"
      className="rounded-[20px] bg-card border border-border/60 p-5 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col justify-between gap-4 sm:gap-5 h-full"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3.5">
        <div>
          <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">WhatsApp Activity</h3>
          <p className="text-[12.5px] sm:text-[13px] text-[var(--fy-faint)] mt-0.5">
            Direct double-entry capture from WhatsApp messages.
          </p>
        </div>
        <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--fy-text)] shrink-0">
          Live feed
        </span>
      </div>

      {/* Centered middle visual summary */}
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center gap-3">
        <div className="w-12 h-12 rounded-full bg-[var(--fy-soft)] text-[var(--fy-text)] flex items-center justify-center border border-[color-mix(in_srgb,var(--fy-600)_30%,transparent)]">
          <WhatsAppIcon className="w-6 h-6" />
        </div>
        <div className="flex flex-col gap-1.5 max-w-[320px]">
          <span className="text-[14.5px] font-semibold text-foreground">Direct Accountant Expense Bot</span>
          <p className="text-[12.5px] sm:text-[13px] text-muted-foreground leading-relaxed">
            Accountants can send natural-language expense notes with automatic 2-step ledger verification.
          </p>
        </div>
      </div>

      {/* Action Button */}
      <div className="pt-3.5 border-t border-border/60">
        <button
          type="button"
          onClick={onOpenSimulator}
          className="fy-focus fy-ghost w-full h-11 rounded-full flex items-center justify-center gap-2 text-[13.5px] font-semibold transition-colors"
        >
          <BoltIcon className="w-4 h-4 text-[var(--fy-mark)] fill-current" />
          <span>Test WhatsApp Bot Simulator</span>
        </button>
      </div>
    </section>
  );
}
