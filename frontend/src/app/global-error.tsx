'use client';

import React from 'react';
import './globals.css';
import { ErrorCard } from '@/components/ui/toast';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        className="antialiased bg-background text-foreground min-h-screen flex items-center justify-center p-6"
        style={
          {
            '--ds-red-800': 'oklch(58.19% 0.2482 25.15)',
            '--ds-contrast-fg': '#ffffff',
            '--ds-shadow-menu':
              '0 0 0 1px rgba(0, 0, 0, 0.08), 0px 1px 1px rgba(0, 0, 0, 0.02), 0px 4px 8px -4px rgba(0, 0, 0, 0.04), 0px 16px 24px -8px rgba(0, 0, 0, 0.06)',
          } as React.CSSProperties
        }
      >
        <div className="w-[min(420px,calc(100vw-2rem))]">
          <ErrorCard
            title="Clearbook encountered an unexpected error"
            message={error?.message || 'A root application failure occurred.'}
            actionLabel="Reload application"
            onAction={() => reset()}
          />
        </div>
      </body>
    </html>
  );
}
