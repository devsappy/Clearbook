'use client';

import React from 'react';

interface ClearbookLogoProps {
  className?: string;
}

export function ClearbookLogo({ className = 'w-8 h-8' }: ClearbookLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* Top center double-entry bookmark */}
      <path d="M14.3 2.8H17.7V11.2L16 9.35L14.3 11.2Z" fill="#6701E6" />
      {/* Split rounded-square perimeter frame */}
      <path
        d="M12.6 4.4H9.4C6.55 4.4 4.4 6.55 4.4 9.4V22.6C4.4 25.45 6.55 27.6 9.4 27.6H14.85"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="butt"
      />
      <path
        d="M19.4 4.4H22.6C25.45 4.4 27.6 6.55 27.6 9.4V22.6C27.6 25.45 25.45 27.6 22.6 27.6H17.15"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="butt"
      />
      {/* Symmetrical open double-entry ledger spread */}
      <path
        d="M15.05 13.7C14.85 11.8 13.3 10.6 9.9 9.5C9.35 9.32 8.9 9.65 8.9 10.25V19.95C8.9 20.75 9.35 21.35 10.1 21.7C12.75 22.95 14.35 23.95 15.05 26.2V13.7Z"
        fill="currentColor"
      />
      <path
        d="M16.95 13.7C17.15 11.8 18.7 10.6 22.1 9.5C22.65 9.32 23.1 9.65 23.1 10.25V19.95C23.1 20.75 22.65 21.35 21.9 21.7C19.25 22.95 17.65 23.95 16.95 26.2V13.7Z"
        fill="currentColor"
      />
    </svg>
  );
}
