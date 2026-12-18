import { beforeEach, describe, expect, it } from 'vitest';
import {
  LOCAL_SHELL_STORAGE_KEY,
  loadLocalShellOverride,
  saveLocalShellOverride,
} from './localShell';

describe('local shell preference', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to automatic detection when nothing is stored', () => {
    expect(loadLocalShellOverride()).toBeNull();
  });

  it('round-trips the selected program', () => {
    saveLocalShellOverride('cmd.exe');
    expect(localStorage.getItem(LOCAL_SHELL_STORAGE_KEY)).toBe('cmd.exe');
    expect(loadLocalShellOverride()).toBe('cmd.exe');
  });

  it('clears the preference for an empty selection', () => {
    saveLocalShellOverride('pwsh.exe');
    saveLocalShellOverride('   ');
    expect(loadLocalShellOverride()).toBeNull();
  });
});
