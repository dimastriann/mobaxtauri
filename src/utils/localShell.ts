/**
 * Local terminal shell preference, stored as the program to launch (empty
 * means automatic detection by the backend).
 */

export const LOCAL_SHELL_STORAGE_KEY = 'local-shell';

export interface LocalShellOption {
  id: string;
  program: string;
}

export function loadLocalShellOverride(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const value = localStorage.getItem(LOCAL_SHELL_STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function saveLocalShellOverride(program: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (program.trim()) localStorage.setItem(LOCAL_SHELL_STORAGE_KEY, program.trim());
    else localStorage.removeItem(LOCAL_SHELL_STORAGE_KEY);
  } catch {
    // storage unavailable; the preference stays session-only
  }
}
