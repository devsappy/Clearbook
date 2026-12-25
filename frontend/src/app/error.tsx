'use client';

import React from 'react';
import Link from 'next/link';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-[#E5EAE7] rounded-2xl p-6 shadow-sm space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-700">Something went wrong</p>
          <h2 className="text-lg font-bold text-slate-900">Unable to display this view</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            {error?.message || 'An unexpected rendering error occurred. Try reloading the section or returning to the dashboard.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 bg-[#025033] hover:bg-[#05572F] text-white text-xs font-semibold rounded-xl shadow-sm transition"
          >
            Try again
          </button>
          <Link
            href="/dashboard"
            className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
