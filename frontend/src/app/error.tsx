'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { ErrorCard } from '@/components/ui/toast';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-[min(420px,calc(100vw-2rem))]">
        <ErrorCard
          title="Unable to display this view"
          message={
            error?.message ||
            'An unexpected rendering error occurred. Try reloading the section or returning to the dashboard.'
          }
          actionLabel="Try again"
          onAction={() => reset()}
          secondaryActionLabel="Back to dashboard"
          onSecondaryAction={() => router.push('/dashboard')}
        />
      </div>
    </div>
  );
}
