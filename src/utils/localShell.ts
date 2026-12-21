/**
 * Local terminal shell profiles and the default-profile preference.
 * Profiles arrive from the backend (`local_shell_options`); the stored value
 * is a profile id such as `auto`, `pwsh`, `cmd`, or `wsl:Ubuntu-24.04`.
 */

export interface LocalShellOption {
  id: string;
  /** `auto` | `pwsh` | `powershell` | `cmd` | `git-bash` | `wsl` | `unix` */
  kind: string;
  program: string;
  args: string[];
}

export const LOCAL_SHELL_PROFILE_STORAGE_KEY = 'local-shell-profile';
const LEGACY_PROGRAM_KEY = 'local-shell';
const LEGACY_PROGRAM_TO_PROFILE: Record<string, string> = {
  'pwsh.exe': 'pwsh',
  'powershell.exe': 'powershell',
  'cmd.exe': 'cmd',
};

export function loadLocalShellProfile(): string {
  if (typeof localStorage === 'undefined') return 'auto';
  try {
    const stored = localStorage.getItem(LOCAL_SHELL_PROFILE_STORAGE_KEY);
    if (stored && stored.trim()) return stored;
    const legacy = localStorage.getItem(LEGACY_PROGRAM_KEY);
    if (legacy && legacy.trim()) return LEGACY_PROGRAM_TO_PROFILE[legacy] ?? 'auto';
  } catch {
    // storage unavailable; fall back to automatic detection
  }
  return 'auto';
}

export function saveLocalShellProfile(profileId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const normalized = profileId.trim() || 'auto';
    localStorage.setItem(LOCAL_SHELL_PROFILE_STORAGE_KEY, normalized);
    localStorage.removeItem(LEGACY_PROGRAM_KEY);
  } catch {
    // storage unavailable; preference stays session-only
  }
}

/** Short display name used in local tab titles. */
export function localProfileShortName(
  profile: Pick<LocalShellOption, 'id' | 'kind' | 'program'>,
): string {
  switch (profile.kind) {
    case 'auto':
      return 'Auto';
    case 'git-bash':
      return 'Git Bash';
    case 'wsl':
      return profile.id.replace(/^wsl:/, '');
    case 'unix':
      return profile.id;
    case 'custom': {
      const base = profile.program.split(/[\\/]/).pop() ?? profile.program;
      return base.replace(/\.exe$/i, '');
    }
    default:
      return profile.kind || profile.id;
  }
}

/** Split a compact argument string on whitespace (quotes keep groups). */
export function parseShellArgs(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (/\s/.test(char)) {
      if (current) {
        args.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }
  if (current) args.push(current);
  return args;
}
