'use client';

import React, { useEffect, useState } from 'react';
import {
  subscribeRequestProgress,
  RequestProgressState,
} from '@/lib/api';
import { CheckIcon, CloseIcon, AlertIcon } from './icons';
import { Button } from './ui/button-1';
import { CloseIcon as GeistCloseIcon } from './ui/toast';

export function RequestProgressToast() {
  const [state, setState] = useState<RequestProgressState>({
    active: [],
    lastCompleted: null,
  });
  const [visible, setVisible] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number>(0);
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [completedBanner, setCompletedBanner] = useState<{
    label: string;
    status: 'success' | 'error';
  } | null>(null);

  useEffect(() => {
    return subscribeRequestProgress((next) => {
      setState(next);
    });
  }, []);

  const activeCount = state.active.length;
  const primaryReq = state.active[0];
  const hasMutation = state.active.some((r) => r.method !== 'GET');

  // Show immediately for mutations/syncs, or after 250ms for slow GET requests
  useEffect(() => {
    if (activeCount === 0) {
      return;
    }
    const newestStart = Math.max(...state.active.map((r) => r.startedAt));
    if (dismissedAt >= newestStart) {
      return;
    }

    setCompletedBanner(null);
    const delay = hasMutation ? 0 : 250;
    const timer = setTimeout(() => {
      setVisible(true);
    }, delay);

    return () => clearTimeout(timer);
  }, [activeCount, hasMutation, state.active, dismissedAt]);

  // Smooth asymptotic progress + elapsed seconds while requests are in flight
  useEffect(() => {
    if (activeCount === 0) {
      if (visible && state.lastCompleted) {
        setProgress(100);
        setCompletedBanner({
          label: state.lastCompleted.label,
          status: state.lastCompleted.status,
        });
        const hideTimer = setTimeout(() => {
          setVisible(false);
          setProgress(0);
          setElapsedSec(0);
          setCompletedBanner(null);
        }, state.lastCompleted.status === 'error' ? 1800 : 900);
        return () => clearTimeout(hideTimer);
      }
      return;
    }

    const earliestStart = Math.min(...state.active.map((r) => r.startedAt));
    const tick = () => {
      const elapsedMs = Math.max(0, Date.now() - earliestStart);
      setElapsedSec(Math.floor(elapsedMs / 1000));
      // Smoothly approaches 92% without ever stalling completely or jumping backwards
      const target = Math.min(92, Math.round(14 + 78 * (1 - Math.exp(-elapsedMs / 4500))));
      setProgress((prev) => Math.max(prev, target));
    };

    tick();
    const interval = setInterval(tick, 120);
    return () => clearInterval(interval);
  }, [activeCount, state.active, state.lastCompleted, visible]);

  if (!visible) return null;

  const isError = completedBanner?.status === 'error';
  const isDone = activeCount === 0 && Boolean(completedBanner);
  const title = isDone
    ? isError
      ? 'Request failed'
      : 'Completed'
    : primaryReq?.label || 'Working...';

  return (
    <div
      className="fixed bottom-[84px] lg:bottom-5 right-4 z-[100] w-[min(420px,calc(100vw-2rem))] pointer-events-auto"
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <div
        className={
          isError
            ? 'bg-ds-red-800 text-contrast-fg shadow-menu rounded-xl p-4 border border-white/10 flex flex-col gap-2.5'
            : 'bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl p-3.5 flex flex-col gap-2.5'
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {isDone ? (
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                  isError
                    ? 'bg-white/15 text-white'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {isError ? <AlertIcon className="w-3.5 h-3.5" /> : <CheckIcon className="w-3.5 h-3.5" />}
              </span>
            ) : (
              <span className="w-4 h-4 rounded-full border-2 border-slate-200 border-t-[#064E3B] animate-spin shrink-0" />
            )}
            <div className="min-w-0">
              <div className={`text-xs font-bold truncate ${isError ? 'text-white' : 'text-slate-900'}`}>
                {title}
              </div>
              <div className={`text-[11px] flex items-center gap-1.5 ${isError ? 'text-white/90' : 'text-slate-600'}`}>
                {!isDone ? (
                  <>
                    <span>Waiting for backend response</span>
                    {elapsedSec > 0 && (
                      <span className="font-mono text-[10px] text-slate-600">
                        · {elapsedSec}s
                      </span>
                    )}
                    {activeCount > 1 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                        +{activeCount - 1}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="truncate">{completedBanner?.label}</span>
                )}
              </div>
            </div>
          </div>

          {isError ? (
            <Button
              type="tertiary"
              svgOnly
              size="small"
              onClick={() => {
                setDismissedAt(Date.now());
                setVisible(false);
              }}
              className="!bg-transparent hover:!bg-white/15 shrink-0"
              title="Hide progress popup"
              aria-label="Hide progress popup"
            >
              <GeistCloseIcon className="fill-contrast-fg" />
            </Button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDismissedAt(Date.now());
                setVisible(false);
              }}
              className="text-slate-500 hover:text-slate-800 p-1 leading-none flex items-center justify-center"
              title="Hide progress popup"
              aria-label="Hide progress popup"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Progress Bar */}
        <div className={`w-full h-1.5 rounded-full overflow-hidden ${isError ? 'bg-white/25' : 'bg-slate-100'}`}>
          <div
            className={`h-full rounded-full transition-all duration-150 ${
              isError ? 'bg-white' : 'bg-[#064E3B]'
            }`}
            style={{ width: `${Math.max(8, progress)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
