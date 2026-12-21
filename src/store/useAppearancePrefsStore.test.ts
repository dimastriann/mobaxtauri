import { beforeEach, describe, expect, it } from 'vitest';
import {
  APPEARANCE_PREF_KEYS,
  applyAppearanceToRoot,
  initAppearancePrefs,
  loadAppearancePrefs,
  useAppearancePrefsStore,
} from './useAppearancePrefsStore';

describe('appearance preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-density');
    document.documentElement.removeAttribute('data-reduce-motion');
    useAppearancePrefsStore.setState({
      density: 'comfortable',
      reduceMotion: false,
      showStatusBar: true,
      syncTerminalSkin: true,
    });
  });

  it('defaults to comfortable density, motion on, status bar and terminal sync on', () => {
    expect(loadAppearancePrefs()).toEqual({
      density: 'comfortable',
      reduceMotion: false,
      showStatusBar: true,
      syncTerminalSkin: true,
    });
  });

  it('reads persisted values', () => {
    localStorage.setItem(APPEARANCE_PREF_KEYS.density, 'compact');
    localStorage.setItem(APPEARANCE_PREF_KEYS.reduceMotion, '1');
    localStorage.setItem(APPEARANCE_PREF_KEYS.showStatusBar, '0');
    localStorage.setItem(APPEARANCE_PREF_KEYS.syncTerminalSkin, '0');
    expect(loadAppearancePrefs()).toEqual({
      density: 'compact',
      reduceMotion: true,
      showStatusBar: false,
      syncTerminalSkin: false,
    });
  });

  it('reflects root attributes and persists setter changes', () => {
    applyAppearanceToRoot({ density: 'compact', reduceMotion: true });
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(document.documentElement.dataset.reduceMotion).toBe('true');

    const store = useAppearancePrefsStore.getState();
    store.setDensity('compact');
    store.setReduceMotion(true);
    store.setShowStatusBar(false);
    store.setSyncTerminalSkin(false);

    expect(localStorage.getItem(APPEARANCE_PREF_KEYS.density)).toBe('compact');
    expect(localStorage.getItem(APPEARANCE_PREF_KEYS.reduceMotion)).toBe('1');
    expect(localStorage.getItem(APPEARANCE_PREF_KEYS.showStatusBar)).toBe('0');
    expect(localStorage.getItem(APPEARANCE_PREF_KEYS.syncTerminalSkin)).toBe('0');
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
  });

  it('initializes the root from stored preferences', () => {
    localStorage.setItem(APPEARANCE_PREF_KEYS.density, 'compact');
    localStorage.setItem(APPEARANCE_PREF_KEYS.reduceMotion, '1');
    useAppearancePrefsStore.setState(loadAppearancePrefs());
    initAppearancePrefs();
    expect(document.documentElement.dataset.density).toBe('compact');
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
  });
});
