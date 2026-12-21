import { createSystem, defineConfig, defaultConfig } from '@chakra-ui/react';

const v = (key: string) => `var(--app-${key})`;

/** Semantic tokens for one colour palette backed by the app-skin variables. */
const paletteTokens = (town: {
  fg: string;
  soft: string;
  muted: string;
  emphasized: string;
  solid: string;
  contrast: string;
}) => ({
  contrast: { value: v(town.contrast) },
  fg: { value: v(town.fg) },
  subtle: { value: v(town.soft) },
  muted: { value: v(town.muted) },
  emphasized: { value: v(town.emphasized) },
  solid: { value: v(town.solid) },
  focusRing: { value: v(town.fg) },
  border: { value: v(town.fg) },
});

const config = defineConfig({
  theme: {
    tokens: {
      colors: {
        // Raw palette shades referenced directly by components.
        blue: {
          50: { value: v('accent-soft') },
          400: { value: v('accent-strong') },
          500: { value: v('accent') },
          600: { value: v('accent') },
        },
        green: {
          400: { value: v('success-400') },
          500: { value: v('success-500') },
        },
        orange: {
          400: { value: v('warn-400') },
          500: { value: v('warn-500') },
          600: { value: v('warn-600') },
        },
        red: {
          400: { value: v('danger-400') },
          500: { value: v('danger-500') },
          600: { value: v('danger-600') },
        },
        yellow: {
          400: { value: v('warn-400') },
        },
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          DEFAULT: { value: v('panel') },
          panel: { value: v('panel') },
          surface: { value: v('surface') },
          subtle: { value: v('surface') },
          muted: { value: v('muted') },
          emphasized: { value: v('emphasized') },
          error: { value: v('danger-soft') },
          warning: { value: v('warn-soft') },
          success: { value: v('success-soft') },
          info: { value: v('accent-soft') },
        },
        fg: {
          DEFAULT: { value: v('fg') },
          default: { value: v('fg') },
          muted: { value: v('fg-muted') },
          subtle: { value: v('fg-subtle') },
          error: { value: v('danger-fg') },
          warning: { value: v('warn-fg') },
          success: { value: v('success-fg') },
          info: { value: v('info-fg') },
        },
        border: {
          DEFAULT: { value: v('border') },
          default: { value: v('border') },
          subtle: { value: v('border') },
          muted: { value: v('border') },
          emphasized: { value: v('border-strong') },
          error: { value: v('danger-fg') },
          warning: { value: v('warn-fg') },
          success: { value: v('success-fg') },
          info: { value: v('accent') },
        },
        brand: {
          400: { value: v('accent-strong') },
          500: { value: v('accent') },
          600: { value: v('accent-strong') },
          fg: { value: v('accent') },
          subtle: { value: v('accent-soft') },
          muted: { value: v('accent-muted') },
          solid: { value: v('accent') },
          contrast: { value: v('accent-contrast') },
        },
        blue: paletteTokens({
          fg: 'accent',
          soft: 'accent-soft',
          muted: 'accent-muted',
          emphasized: 'accent-emphasized',
          solid: 'accent',
          contrast: 'accent-contrast',
        }),
        cyan: paletteTokens({
          fg: 'info-fg',
          soft: 'accent-soft',
          muted: 'accent-muted',
          emphasized: 'accent-emphasized',
          solid: 'accent',
          contrast: 'accent-contrast',
        }),
        purple: paletteTokens({
          fg: 'purple-fg',
          soft: 'purple-soft',
          muted: 'purple-muted',
          emphasized: 'purple-muted',
          solid: 'purple-500',
          contrast: 'purple-contrast',
        }),
        orange: paletteTokens({
          fg: 'warn-fg',
          soft: 'warn-soft',
          muted: 'warn-muted',
          emphasized: 'warn-muted',
          solid: 'warn-500',
          contrast: 'warn-contrast',
        }),
        yellow: paletteTokens({
          fg: 'warn-fg',
          soft: 'warn-soft',
          muted: 'warn-muted',
          emphasized: 'warn-muted',
          solid: 'warn-400',
          contrast: 'warn-contrast',
        }),
        red: paletteTokens({
          fg: 'danger-fg',
          soft: 'danger-soft',
          muted: 'danger-muted',
          emphasized: 'danger-muted',
          solid: 'danger-500',
          contrast: 'danger-contrast',
        }),
        pink: paletteTokens({
          fg: 'danger-pink',
          soft: 'danger-soft',
          muted: 'danger-muted',
          emphasized: 'danger-muted',
          solid: 'danger-pink',
          contrast: 'danger-contrast',
        }),
        green: paletteTokens({
          fg: 'success-fg',
          soft: 'success-soft',
          muted: 'success-muted',
          emphasized: 'success-muted',
          solid: 'success-500',
          contrast: 'success-contrast',
        }),
        gray: {
          fg: { value: v('fg-muted') },
          subtle: { value: v('surface') },
          muted: { value: v('muted') },
          emphasized: { value: v('emphasized') },
          solid: { value: v('fg-muted') },
          contrast: { value: v('panel') },
        },
      },
    },
  },
});

export const system = createSystem(defaultConfig, config);
