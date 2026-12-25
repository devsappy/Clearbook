'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="antialiased bg-[#F6F8F7] text-slate-900 min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E5EAE7] rounded-2xl p-6 shadow-sm space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-rose-700">Application Error</p>
            <h2 className="text-lg font-bold text-slate-900">Clearbook encountered an unexpected error</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {error?.message || 'A root application failure occurred.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 bg-[#025033] hover:bg-[#05572F] text-white text-xs font-semibold rounded-xl shadow-sm transition"
          >
            Reload application
          </button>
        </div>
      </body>
    </html>
  );
}
