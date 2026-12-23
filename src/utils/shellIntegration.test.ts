import { describe, expect, it } from 'vitest';
import {
  SHELL_INTEGRATION_OPTIONS,
  shellIntegrationSnippet,
  type ShellIntegrationShell,
} from './shellIntegration';

describe('shellIntegration snippets', () => {
  it('lists Bash, Zsh, and PowerShell with file hints', () => {
    expect(SHELL_INTEGRATION_OPTIONS.map((option) => option.id)).toEqual([
      'bash',
      'zsh',
      'powershell',
    ]);
    expect(SHELL_INTEGRATION_OPTIONS.find((option) => option.id === 'bash')?.fileHint).toBe(
      '~/.bashrc',
    );
    expect(SHELL_INTEGRATION_OPTIONS.find((option) => option.id === 'zsh')?.fileHint).toBe(
      '~/.zshrc',
    );
    expect(SHELL_INTEGRATION_OPTIONS.find((option) => option.id === 'powershell')?.fileHint).toBe(
      '$PROFILE',
    );
  });

  it('emits OSC 133 markers, 633 command lines, and OSC 7 cwd for every shell', () => {
    for (const shell of ['bash', 'zsh', 'powershell'] as ShellIntegrationShell[]) {
      const snippet = shellIntegrationSnippet(shell);
      expect(snippet).toContain('133;A');
      expect(snippet).toContain('133;B');
      expect(snippet).toContain('133;C');
      expect(snippet).toContain('133;D');
      expect(snippet).toContain('633;E');
      expect(snippet).toContain('7;file://');
      expect(snippet).not.toContain('@@{');
      expect(snippet.length).toBeGreaterThan(200);
    }
  });

  it('keeps shell-specific wrapping and percent escaping hooks', () => {
    const bash = shellIntegrationSnippet('bash');
    expect(bash).toContain('PROMPT_COMMAND=');
    expect(bash).toContain('PS0=');
    expect(bash).toContain('${value//%/%25}');

    const zsh = shellIntegrationSnippet('zsh');
    expect(zsh).toContain('add-zsh-hook precmd');
    expect(zsh).toContain('add-zsh-hook preexec');
    expect(zsh).toContain('%{');

    const powershell = shellIntegrationSnippet('powershell');
    expect(powershell).toContain('__MobaXtauriOriginalPrompt');
    expect(powershell).toContain('Set-PSReadLineKeyHandler -Key Enter');
    expect(powershell).toContain('[uri]::EscapeDataString');
  });
});
