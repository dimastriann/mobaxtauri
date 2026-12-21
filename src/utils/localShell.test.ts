import { beforeEach, describe, expect, it } from 'vitest';
import {
  LOCAL_SHELL_PROFILE_STORAGE_KEY,
  loadLocalShellProfile,
  localProfileShortName,
  parseShellArgs,
  saveLocalShellProfile,
} from './localShell';

describe('local shell profiles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to automatic detection', () => {
    expect(loadLocalShellProfile()).toBe('auto');
  });

  it('round-trips a stored profile id', () => {
    saveLocalShellProfile('cmd');
    expect(localStorage.getItem(LOCAL_SHELL_PROFILE_STORAGE_KEY)).toBe('cmd');
    expect(loadLocalShellProfile()).toBe('cmd');
  });

  it('migrates a legacy program preference to a profile id', () => {
    localStorage.setItem('local-shell', 'pwsh.exe');
    expect(loadLocalShellProfile()).toBe('pwsh');
    saveLocalShellProfile('auto');
    expect(localStorage.getItem('local-shell')).toBeNull();
  });

  it('names profiles for tab titles', () => {
    expect(localProfileShortName({ id: 'auto', kind: 'auto', program: '' })).toBe('Auto');
    expect(localProfileShortName({ id: 'git-bash', kind: 'git-bash', program: '' })).toBe(
      'Git Bash',
    );
    expect(localProfileShortName({ id: 'wsl:Ubuntu-24.04', kind: 'wsl', program: '' })).toBe(
      'Ubuntu-24.04',
    );
    expect(
      localProfileShortName({ id: 'custom', kind: 'custom', program: 'C:/Tools/pwsh.exe' }),
    ).toBe('pwsh');
  });

  it('parses quoted arguments', () => {
    expect(parseShellArgs('  -NoLogo   --cd "C:/My Dir"  ')).toEqual([
      '-NoLogo',
      '--cd',
      'C:/My Dir',
    ]);
    expect(parseShellArgs('')).toEqual([]);
  });
});
