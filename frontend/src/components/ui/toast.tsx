"use client";

import { ReactNode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import clsx from "clsx";
import { Button } from "@/components/ui/button-1";

export const CloseIcon = ({ className }: { className?: string }) => (
  <svg height="16" strokeLinejoin="round" viewBox="0 0 16 16" width="16" className={className} aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12.4697 13.5303L13 14.0607L14.0607 13L13.5303 12.4697L9.06065 7.99999L13.5303 3.53032L14.0607 2.99999L13 1.93933L12.4697 2.46966L7.99999 6.93933L3.53032 2.46966L2.99999 1.93933L1.93933 2.99999L2.46966 3.53032L6.93933 7.99999L2.46966 12.4697L1.93933 13L2.99999 14.0607L3.53032 13.5303L7.99999 9.06065L12.4697 13.5303Z"
    />
  </svg>
);

const UndoIcon = ({ className = "fill-gray-1000" }: { className?: string }) => (
  <svg height="16" strokeLinejoin="round" viewBox="0 0 16 16" width="16" className={className} aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M13.5 8C13.5 4.96643 11.0257 2.5 7.96452 2.5C5.42843 2.5 3.29365 4.19393 2.63724 6.5H5.25H6V8H5.25H0.75C0.335787 8 0 7.66421 0 7.25V2.75V2H1.5V2.75V5.23347C2.57851 2.74164 5.06835 1 7.96452 1C11.8461 1 15 4.13001 15 8C15 11.87 11.8461 15 7.96452 15C5.62368 15 3.54872 13.8617 2.27046 12.1122L1.828 11.5066L3.03915 10.6217L3.48161 11.2273C4.48831 12.6051 6.12055 13.5 7.96452 13.5C11.0257 13.5 13.5 11.0336 13.5 8Z"
    />
  </svg>
);

type Toast = {
  id: number;
  text: string | ReactNode;
  measuredHeight?: number;
  timeout?: ReturnType<typeof setTimeout>;
  remaining?: number;
  start?: number;
  pause?: () => void;
  resume?: () => void;
  preserve?: boolean;
  action?: string;
  onAction?: () => void;
  onUndoAction?: () => void;
  type: "message" | "success" | "warning" | "error";
};

let root: ReturnType<typeof createRoot> | null = null;
let declarativeToasterCount = 0;
let toastId = 0;

const toastStore = {
  toasts: [] as Toast[],
  listeners: new Set<() => void>(),

  add(
    text: string | ReactNode,
    type: "message" | "success" | "warning" | "error",
    preserve?: boolean,
    action?: string,
    onAction?: () => void,
    onUndoAction?: () => void
  ) {
    const id = toastId++;

    const toast: Toast = {
      id,
      text,
      preserve,
      action,
      onAction,
      onUndoAction,
      type,
    };

    if (!toast.preserve) {
      toast.remaining = type === "error" ? 5000 : 3500;
      toast.start = Date.now();

      const close = () => {
        this.toasts = this.toasts.filter((t) => t.id !== id);
        this.notify();
      };

      toast.timeout = setTimeout(close, toast.remaining);

      toast.pause = () => {
        if (!toast.timeout) return;
        clearTimeout(toast.timeout);
        toast.timeout = undefined;
        toast.remaining = Math.max(0, (toast.remaining ?? 3500) - (Date.now() - (toast.start ?? Date.now())));
      };

      toast.resume = () => {
        if (toast.timeout) return;
        toast.start = Date.now();
        toast.timeout = setTimeout(close, toast.remaining);
      };
    }

    this.toasts.push(toast);
    if (this.toasts.length > 6) {
      const removed = this.toasts.shift();
      if (removed?.timeout) clearTimeout(removed.timeout);
    }
    this.notify();
  },

  remove(id: number) {
    const found = toastStore.toasts.find((t) => t.id === id);
    if (found?.timeout) clearTimeout(found.timeout);
    toastStore.toasts = toastStore.toasts.filter((t) => t.id !== id);
    toastStore.notify();
  },

  subscribe(listener: () => void) {
    toastStore.listeners.add(listener);
    return () => {
      toastStore.listeners.delete(listener);
    };
  },

  notify() {
    toastStore.listeners.forEach((fn) => fn());
  },
};

const ToastContainer = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [shownIds, setShownIds] = useState<number[]>([]);
  const [isHovered, setIsHovered] = useState<boolean>(false);

  const measureRef = (toast: Toast) => (node: HTMLDivElement | null) => {
    if (node && toast.measuredHeight == null) {
      toast.measuredHeight = node.getBoundingClientRect().height;
      toastStore.notify();
    }
  };

  useEffect(() => {
    setToasts([...toastStore.toasts]);

    return toastStore.subscribe(() => {
      setToasts([...toastStore.toasts]);
    });
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setShownIds((prev) => {
        const unseen = toasts.filter((t) => !prev.includes(t.id)).map((t) => t.id);
        return unseen.length > 0 ? [...prev, ...unseen] : prev;
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [toasts]);

  const lastVisibleCount = 3;
  const lastVisibleStart = Math.max(0, toasts.length - lastVisibleCount);

  const getFinalTransform = (index: number, length: number) => {
    if (index === length - 1) {
      return "none";
    }
    const offset = length - 1 - index;
    let translateY = toasts[length - 1]?.measuredHeight || 63;
    for (let i = length - 1; i > index; i--) {
      if (isHovered) {
        translateY += (toasts[i - 1]?.measuredHeight || 63) + 10;
      } else {
        translateY += 20;
      }
    }
    const z = -offset;
    const scale = isHovered ? 1 : 1 - 0.05 * offset;
    return `translate3d(0, calc(100% - ${translateY}px), ${z}px) scale(${scale})`;
  };

  const handleMouseEnter = () => {
    setIsHovered(true);
    toastStore.toasts.forEach((t) => t.pause?.());
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    toastStore.toasts.forEach((t) => t.resume?.());
  };

  const visibleToasts = toasts.slice(lastVisibleStart);
  const containerHeight = visibleToasts.reduce((acc, toast) => {
    return acc + (toast.measuredHeight ?? 63);
  }, 0);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-[84px] lg:bottom-4 right-4 z-[9999] pointer-events-none w-[min(420px,calc(100vw-2rem))]"
      style={{ height: containerHeight }}
    >
      <div
        className="relative pointer-events-auto w-full"
        style={{ height: containerHeight }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {toasts.map((toast, index) => {
          const isVisible = index >= lastVisibleStart;
          const isHighContrast = toast.type === "error" || toast.type === "success";

          return (
            <div
              key={toast.id}
              ref={measureRef(toast)}
              role={toast.type === "error" || toast.type === "warning" ? "alert" : "status"}
              aria-live={toast.type === "error" ? "assertive" : "polite"}
              className={clsx(
                "absolute right-0 bottom-0 shadow-menu rounded-xl leading-[21px] p-4 h-fit w-full",
                {
                  message: "bg-geist-background text-gray-1000",
                  success: "bg-ds-blue-700 text-contrast-fg",
                  warning: "bg-ds-amber-800 text-gray-1000 dark:text-ds-gray-100",
                  error: "bg-ds-red-800 text-contrast-fg",
                }[toast.type],
                isVisible ? "opacity-100" : "opacity-0",
                index < lastVisibleStart && "pointer-events-none"
              )}
              style={{
                transition: "all .35s cubic-bezier(.25,.75,.6,.98)",
                transform: shownIds.includes(toast.id)
                  ? getFinalTransform(index, toasts.length)
                  : "translate3d(0, 100%, 150px) scale(1)",
              }}
            >
              <div className="flex flex-col items-center justify-between text-[.875rem] gap-2">
                <div className="w-full h-full flex items-center justify-between gap-4">
                  <span className="font-medium break-words">{toast.text}</span>
                  {!toast.action && (
                    <div className="flex gap-1 shrink-0">
                      {toast.onUndoAction && (
                        <Button
                          type="tertiary"
                          svgOnly
                          size="small"
                          aria-label="Undo"
                          className={isHighContrast ? "!bg-transparent hover:!bg-white/15" : undefined}
                          onClick={() => {
                            toast.onUndoAction?.();
                            toastStore.remove(toast.id);
                          }}
                        >
                          <UndoIcon className={isHighContrast ? "fill-contrast-fg" : "fill-gray-1000"} />
                        </Button>
                      )}
                      <Button
                        type="tertiary"
                        svgOnly
                        size="small"
                        aria-label="Dismiss notification"
                        className={isHighContrast ? "!bg-transparent hover:!bg-white/15" : undefined}
                        onClick={() => toastStore.remove(toast.id)}
                      >
                        <CloseIcon
                          className={
                            {
                              message: "fill-gray-1000",
                              success: "fill-contrast-fg",
                              warning: "fill-gray-1000 dark:fill-ds-gray-100",
                              error: "fill-contrast-fg",
                            }[toast.type]
                          }
                        />
                      </Button>
                    </div>
                  )}
                </div>
                {toast.action && (
                  <div className="w-full flex items-center justify-end gap-2">
                    <Button
                      type="tertiary"
                      size="small"
                      className={isHighContrast ? "!text-white hover:!bg-white/15" : undefined}
                      onClick={() => toastStore.remove(toast.id)}
                    >
                      Dismiss
                    </Button>
                    <Button
                      type="primary"
                      size="small"
                      className={isHighContrast ? "!bg-white !text-[#111111] hover:!bg-white/90" : undefined}
                      onClick={() => {
                        toast.onAction?.();
                        toastStore.remove(toast.id);
                      }}
                    >
                      {toast.action}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export function SiteToaster() {
  useEffect(() => {
    declarativeToasterCount += 1;
    return () => {
      declarativeToasterCount = Math.max(0, declarativeToasterCount - 1);
    };
  }, []);

  return <ToastContainer />;
}

const mountContainer = () => {
  if (typeof document === "undefined") return;
  if (declarativeToasterCount > 0 || root) return;
  const el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  root.render(<ToastContainer />);
};

export interface ToastMessageOptions {
  text: string | ReactNode;
  preserve?: boolean;
  action?: string;
  onAction?: () => void;
  onUndoAction?: () => void;
}

export const siteToast = {
  message(options: ToastMessageOptions) {
    mountContainer();
    toastStore.add(
      options.text,
      "message",
      options.preserve,
      options.action,
      options.onAction,
      options.onUndoAction
    );
  },
  success(text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) {
    mountContainer();
    toastStore.add(text, "success", opts?.preserve, opts?.action, opts?.onAction, opts?.onUndoAction);
  },
  warning(text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) {
    mountContainer();
    toastStore.add(text, "warning", opts?.preserve, opts?.action, opts?.onAction, opts?.onUndoAction);
  },
  error(text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) {
    mountContainer();
    toastStore.add(text, "error", opts?.preserve, opts?.action, opts?.onAction, opts?.onUndoAction);
  },
};

export const useToasts = () => {
  return {
    message: useCallback((options: ToastMessageOptions) => {
      siteToast.message(options);
    }, []),
    success: useCallback((text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) => {
      siteToast.success(text, opts);
    }, []),
    warning: useCallback((text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) => {
      siteToast.warning(text, opts);
    }, []),
    error: useCallback((text: string | ReactNode, opts?: Omit<ToastMessageOptions, "text">) => {
      siteToast.error(text, opts);
    }, []),
  };
};

export interface ErrorCardProps {
  message: ReactNode;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}

export function ErrorCard({
  message,
  title,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  onDismiss,
  compact = false,
  className,
  children,
}: ErrorCardProps) {
  return (
    <div
      role="alert"
      className={clsx(
        "bg-ds-red-800 text-contrast-fg shadow-menu rounded-xl leading-[21px] text-[.875rem] border border-white/10",
        compact ? "p-3" : "p-4",
        className
      )}
    >
      <div className="flex flex-col gap-3">
        <div className="w-full flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            {title && (
              <div className="text-[0.8125rem] font-semibold tracking-tight text-white">
                {title}
              </div>
            )}
            <div className="text-[0.875rem] leading-[21px] font-medium text-white/95 break-words">
              {message}
            </div>
            {children}
          </div>
          {onDismiss && (
            <Button
              type="tertiary"
              svgOnly
              size="small"
              aria-label="Dismiss error"
              className="!bg-transparent hover:!bg-white/15 shrink-0"
              onClick={onDismiss}
            >
              <CloseIcon className="fill-contrast-fg" />
            </Button>
          )}
        </div>
        {(actionLabel || secondaryActionLabel) && (
          <div className="w-full flex flex-wrap items-center justify-end gap-2">
            {secondaryActionLabel && onSecondaryAction && (
              <Button
                type="tertiary"
                size="small"
                className="!bg-transparent !text-white hover:!bg-white/15 border border-white/25"
                onClick={onSecondaryAction}
              >
                {secondaryActionLabel}
              </Button>
            )}
            {actionLabel && onAction && (
              <Button
                type="primary"
                size="small"
                className="!bg-white !text-[#111111] hover:!bg-white/90"
                onClick={onAction}
              >
                {actionLabel}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
