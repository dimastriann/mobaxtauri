'use client';

import type { IconButtonProps } from '@chakra-ui/react';
import { ClientOnly, IconButton, Skeleton } from '@chakra-ui/react';
import * as React from 'react';
import { LuMoon, LuSun } from 'react-icons/lu';

export type ResolvedColorMode = 'light' | 'dark';
export type ColorModePreference = ResolvedColorMode | 'system';

export interface ColorModeProviderProps {
  children: React.ReactNode;
  defaultTheme?: string;
}

const MODE_STORAGE_KEY = 'appearance-mode';
const THEME_STORAGE_KEY = 'mobaxtauri-theme';

interface ColorModeContextValue {
  theme: ResolvedColorMode;
  mode: ColorModePreference;
  setTheme: (theme: string) => void;
  setMode: (mode: ColorModePreference) => void;
}

const ColorModeContext = React.createContext<ColorModeContextValue>({
  theme: 'dark',
  mode: 'system',
  setTheme: () => {},
  setMode: () => {},
});

const darkQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

const systemTheme = (): ResolvedColorMode => (darkQuery()?.matches ? 'dark' : 'light');

const loadPreference = (defaultTheme: string): ColorModePreference => {
  try {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    const legacy = localStorage.getItem(THEME_STORAGE_KEY);
    if (legacy === 'light' || legacy === 'dark') return legacy;
  } catch {
    // storage unavailable; fall through to the system preference
  }
  return defaultTheme === 'light' || defaultTheme === 'dark' ? defaultTheme : 'system';
};

const resolveTheme = (mode: ColorModePreference): ResolvedColorMode =>
  mode === 'system' ? systemTheme() : mode;

function applyDocumentTheme(theme: ResolvedColorMode) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.remove('light');
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }
  root.style.colorScheme = theme;
  root.setAttribute('data-theme', theme);
}

export function ColorModeProvider({ children, defaultTheme = 'system' }: ColorModeProviderProps) {
  const [mode, setModeState] = React.useState<ColorModePreference>(() =>
    loadPreference(defaultTheme),
  );
  const [theme, setThemeState] = React.useState<ResolvedColorMode>(() => resolveTheme(mode));

  const setMode = React.useCallback((next: ColorModePreference) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
      if (next !== 'system') localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // storage unavailable; preference stays for this session
    }
  }, []);

  const setTheme = React.useCallback(
    (nextTheme: string) => setMode(nextTheme === 'light' ? 'light' : 'dark'),
    [setMode],
  );

  React.useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(mode);
      setThemeState(resolved);
      applyDocumentTheme(resolved);
    };
    apply();
    if (mode !== 'system') return;
    const query = darkQuery();
    if (!query) return;
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [mode]);

  const value = React.useMemo(
    () => ({ theme, mode, setTheme, setMode }),
    [theme, mode, setTheme, setMode],
  );

  return <ColorModeContext.Provider value={value}>{children}</ColorModeContext.Provider>;
}

export function useColorMode() {
  const context = React.useContext(ColorModeContext);
  const toggleColorMode = () => {
    context.setTheme(context.theme === 'light' ? 'dark' : 'light');
  };
  return {
    colorMode: context.theme,
    setColorMode: context.setTheme,
    mode: context.mode,
    setMode: context.setMode,
    toggleColorMode,
  };
}

export function useColorModeValue<T>(light: T, dark: T) {
  const { colorMode } = useColorMode();
  return colorMode === 'light' ? light : dark;
}

export function ColorModeIcon() {
  const { colorMode } = useColorMode();
  return colorMode === 'light' ? <LuSun /> : <LuMoon />;
}

type ColorModeButtonProps = Omit<IconButtonProps, 'aria-label'>;

export const ColorModeButton = React.forwardRef<HTMLButtonElement, ColorModeButtonProps>(
  function ColorModeButton(props, ref) {
    const { toggleColorMode } = useColorMode();
    return (
      <ClientOnly fallback={<Skeleton boxSize="8" />}>
        <IconButton
          variant="ghost"
          aria-label="Toggle color mode"
          size="sm"
          ref={ref}
          {...props}
          onClick={(e) => {
            toggleColorMode();
            props.onClick?.(e);
          }}
        >
          <ColorModeIcon />
        </IconButton>
      </ClientOnly>
    );
  },
);
