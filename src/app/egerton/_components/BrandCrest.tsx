'use client';

import React from 'react';

interface BrandCrestProps {
  className?: string;
  variant?: 'default' | 'light';
  title?: string;
}

/**
 * Pure vector SVG brand crest fallback for Egerton Campus Cruisers.
 * Used whenever a tenant logo has not yet been uploaded or fails to load,
 * replacing legacy external/AI-generated image placeholders.
 */
export default function BrandCrest({
  className = 'w-full h-full',
  variant = 'default',
  title = 'Egerton Campus Cruisers',
}: BrandCrestProps) {
  const ringStroke = variant === 'light' ? '#E2EFE7' : '#0F3628';
  const fillBg = variant === 'light' ? '#174D3A' : '#0F3628';
  const accentStroke = '#F47A20';
  const spokeStroke = '#7BAE72';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={title}
    >
      <circle cx="32" cy="32" r="30" fill={fillBg} stroke={ringStroke} strokeWidth="2.5" />
      <circle cx="32" cy="32" r="25" stroke={accentStroke} strokeWidth="1.5" strokeOpacity="0.65" strokeDasharray="3 3" />
      {/* Stylised bicycle wheel + highland ridge */}
      <circle cx="21" cy="39" r="8.5" stroke="#FFFFFF" strokeWidth="2.4" />
      <circle cx="43" cy="39" r="8.5" stroke="#FFFFFF" strokeWidth="2.4" />
      <path
        d="M21 39L29 24H37M29 24L35 39H43M27 24H23M36 20H41"
        stroke={accentStroke}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15 21L24 14L32 19L40 13L49 21"
        stroke={spokeStroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
