import React, { useId } from 'react';
import { Box } from '@chakra-ui/react';

interface BrandMarkProps {
  size?: number;
}

/** Prompt-tile mark: the shell chevron and cursor block on the active skin. */
export const BrandMark: React.FC<BrandMarkProps> = ({ size = 28 }) => {
  const gradientId = `brand-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="0"
          y1="0"
          x2="32"
          y2="32"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="var(--app-accent, #2DD4BF)" />
          <stop offset="1" stopColor="var(--app-accent-2, #818CF8)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gradientId})`} />
      <path
        d="M9.5 11.5 14.5 16l-5 4.5"
        stroke="var(--app-accent-contrast, #04201D)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="17"
        y="18.6"
        width="6.5"
        height="2.6"
        rx="1.3"
        fill="var(--app-accent-contrast, #04201D)"
      />
    </svg>
  );
};

interface BrandWordmarkProps {
  fontSize?: string;
}

/** MobaXTauri wordmark with the X in the skin's accent colour. */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({ fontSize = '14px' }) => (
  <Box
    as="span"
    fontSize={fontSize}
    fontWeight="700"
    letterSpacing="-0.02em"
    lineHeight={1}
    color="fg"
    whiteSpace="nowrap"
  >
    Moba
    <Box as="span" color="brand.500">
      X
    </Box>
    Tauri
  </Box>
);
