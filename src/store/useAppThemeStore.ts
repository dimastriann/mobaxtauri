import { create } from 'zustand';
import {
  APP_THEME_STORAGE_KEY,
  applyAppTheme,
  loadStoredAppTheme,
  type AppThemeId,
} from '../utils/appThemes';

interface AppThemeState {
  themeId: AppThemeId;
  setThemeId: (themeId: AppThemeId) => void;
}

export const useAppThemeStore = create<AppThemeState>((set) => ({
  themeId: loadStoredAppTheme(),
  setThemeId: (themeId) => {
    applyAppTheme(themeId);
    try {
      localStorage.setItem(APP_THEME_STORAGE_KEY, themeId);
    } catch {
      // storage unavailable; the skin stays for this session
    }
    set({ themeId });
  },
}));

/** Apply the saved skin before the first render so no flash of defaults. */
export function initAppTheme(): void {
  applyAppTheme(useAppThemeStore.getState().themeId);
}
