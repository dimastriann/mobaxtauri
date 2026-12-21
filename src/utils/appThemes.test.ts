import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  APP_THEMES,
  APP_THEME_STORAGE_KEY,
  DEFAULT_APP_THEME,
  appSkinTerminalTheme,
  applyAppTheme,
  getAppTheme,
  loadStoredAppTheme,
} from './appThemes';

describe('app themes', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-app-theme');
    document.documentElement.removeAttribute('style');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('style');
  });

  it('defaults to Aurora when nothing is stored or the id is unknown', () => {
    expect(DEFAULT_APP_THEME).toBe('aurora');
    expect(loadStoredAppTheme()).toBe('aurora');
    localStorage.setItem(APP_THEME_STORAGE_KEY, 'not-a-theme');
    expect(loadStoredAppTheme()).toBe('aurora');
  });

  it('loads a stored skin', () => {
    localStorage.setItem(APP_THEME_STORAGE_KEY, 'nord-frost');
    expect(loadStoredAppTheme()).toBe('nord-frost');
  });

  it('ships dark and light palettes with the same keys for every skin', () => {
    for (const theme of APP_THEMES) {
      expect(Object.keys(theme.light).sort()).toEqual(Object.keys(theme.dark).sort());
      expect(theme.dark.accent).toBeTruthy();
      expect(theme.light.accent).toBeTruthy();
      expect(theme.swatches).toHaveLength(4);
    }
  });

  it('writes both palette sets and the skin attribute to the root', () => {
    const theme = applyAppTheme('graphite-amber');
    const root = document.documentElement;
    expect(root.getAttribute('data-app-theme')).toBe('graphite-amber');
    expect(root.style.getPropertyValue('--app-d-panel')).toBe(theme.dark.panel);
    expect(root.style.getPropertyValue('--app-l-panel')).toBe(theme.light.panel);
    expect(root.style.getPropertyValue('--app-d-accent')).toBe('#F59E0B');
  });

  it('falls back to Aurora for unknown skin ids', () => {
    expect(getAppTheme('missing').id).toBe('aurora');
  });

  it('derives a terminal palette from the skin and mode', () => {
    const dark = appSkinTerminalTheme('aurora', 'dark');
    const light = appSkinTerminalTheme('aurora', 'light');
    expect(dark.background).toBe('#0B111D');
    expect(dark.cursor).toBe('#2DD4BF');
    expect(light.background).toBe('#FFFFFF');
    expect(light.foreground).toBe('#0F172A');
  });
});
