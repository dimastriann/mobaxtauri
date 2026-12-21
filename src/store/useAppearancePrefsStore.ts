import { create } from 'zustand';

export type InterfaceDensity = 'comfortable' | 'compact';

export interface AppearancePrefs {
  density: InterfaceDensity;
  reduceMotion: boolean;
  showStatusBar: boolean;
  syncTerminalSkin: boolean;
}

export const APPEARANCE_PREF_KEYS = {
  density: 'app-density',
  reduceMotion: 'app-reduce-motion',
  showStatusBar: 'show-status-bar',
  syncTerminalSkin: 'sync-terminal-skin',
} as const;

const readBool = (key: string, fallback: boolean): boolean => {
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    return value === '1' || value === 'true';
  } catch {
    return fallback;
  }
};

const readDensity = (): InterfaceDensity => {
  try {
    return localStorage.getItem(APPEARANCE_PREF_KEYS.density) === 'compact'
      ? 'compact'
      : 'comfortable';
  } catch {
    return 'comfortable';
  }
};

export function loadAppearancePrefs(): AppearancePrefs {
  return {
    density: readDensity(),
    reduceMotion: readBool(APPEARANCE_PREF_KEYS.reduceMotion, false),
    showStatusBar: readBool(APPEARANCE_PREF_KEYS.showStatusBar, true),
    syncTerminalSkin: readBool(APPEARANCE_PREF_KEYS.syncTerminalSkin, true),
  };
}

/** Reflect density and motion preferences on the root element. */
export function applyAppearanceToRoot(prefs: Pick<AppearancePrefs, 'density' | 'reduceMotion'>) {
  const root = document.documentElement;
  root.dataset.density = prefs.density;
  root.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
}

interface AppearancePrefsState extends AppearancePrefs {
  setDensity: (density: InterfaceDensity) => void;
  setReduceMotion: (enabled: boolean) => void;
  setShowStatusBar: (enabled: boolean) => void;
  setSyncTerminalSkin: (enabled: boolean) => void;
}

const persist = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable; preference stays for this session
  }
};

export const useAppearancePrefsStore = create<AppearancePrefsState>((set, get) => ({
  ...loadAppearancePrefs(),
  setDensity: (density) => {
    persist(APPEARANCE_PREF_KEYS.density, density);
    applyAppearanceToRoot({ ...get(), density });
    set({ density });
  },
  setReduceMotion: (reduceMotion) => {
    persist(APPEARANCE_PREF_KEYS.reduceMotion, reduceMotion ? '1' : '0');
    applyAppearanceToRoot({ ...get(), reduceMotion });
    set({ reduceMotion });
  },
  setShowStatusBar: (showStatusBar) => {
    persist(APPEARANCE_PREF_KEYS.showStatusBar, showStatusBar ? '1' : '0');
    set({ showStatusBar });
  },
  setSyncTerminalSkin: (syncTerminalSkin) => {
    persist(APPEARANCE_PREF_KEYS.syncTerminalSkin, syncTerminalSkin ? '1' : '0');
    set({ syncTerminalSkin });
  },
}));

export function initAppearancePrefs(): void {
  applyAppearanceToRoot(useAppearancePrefsStore.getState());
}
