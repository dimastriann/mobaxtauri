export type ShellIntegrationShell = 'bash' | 'zsh' | 'powershell';

export interface ShellIntegrationOption {
  id: ShellIntegrationShell;
  label: string;
  fileHint: string;
}

export const SHELL_INTEGRATION_OPTIONS: ShellIntegrationOption[] = [
  { id: 'bash', label: 'Bash', fileHint: '~/.bashrc' },
  { id: 'zsh', label: 'Zsh', fileHint: '~/.zshrc' },
  { id: 'powershell', label: 'PowerShell', fileHint: '$PROFILE' },
];

const expand = (raw: string): string => raw.split('@@{').join('${');

const BASH_SNIPPET = expand(String.raw`# MobaXTauri shell integration for Bash
if [[ -z "$__MOBAXTAURI_SHELL_INTEGRATION" ]]; then
  __MOBAXTAURI_SHELL_INTEGRATION=1
  __mobaxtauri_osc() { printf '\033]%s\007' "$1"; }
  __mobaxtauri_encode() {
    local value="$1"
    value="@@{value//%/%25}"
    value="@@{value//$'\n'/%0A}"
    value="@@{value//$'\r'/%0D}"
    printf '%s' "$value"
  }
  __mobaxtauri_prompt() {
    local code=$?
    __mobaxtauri_osc "133;D;$code"
    __mobaxtauri_osc "7;file://$HOSTNAME$PWD"
    return "$code"
  }
  __mobaxtauri_preexec() {
    local cmd encoded
    cmd=$(HISTTIMEFORMAT='' fc -ln -1 2>/dev/null | sed 's/^[[:space:]]*//')
    encoded=$(__mobaxtauri_encode "$cmd")
    __mobaxtauri_osc "633;E;$encoded"
    __mobaxtauri_osc "133;C"
  }
  PS1='\[\e]133;A\a\]'"$PS1"'\[\e]133;B\a\]'
  PS0='$(__mobaxtauri_preexec)'"$PS0"
  PROMPT_COMMAND="__mobaxtauri_prompt@@{PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
`);

const ZSH_SNIPPET = expand(String.raw`# MobaXTauri shell integration for Zsh
if [[ -z "$__MOBAXTAURI_SHELL_INTEGRATION" ]]; then
  __MOBAXTAURI_SHELL_INTEGRATION=1
  __mobaxtauri_osc() { printf '\033]%s\007' "$1"; }
  __mobaxtauri_encode() {
    local value="$1"
    value="@@{value//%/%25}"
    value="@@{value//$'\n'/%0A}"
    value="@@{value//$'\r'/%0D}"
    printf '%s' "$value"
  }
  __mobaxtauri_precmd() {
    local code=$?
    __mobaxtauri_osc "133;D;$code"
    __mobaxtauri_osc "7;file://$HOST$PWD"
    return "$code"
  }
  __mobaxtauri_preexec() {
    __mobaxtauri_osc "633;E;$(__mobaxtauri_encode "$1")"
    __mobaxtauri_osc "133;C"
  }
  autoload -Uz add-zsh-hook
  add-zsh-hook precmd __mobaxtauri_precmd
  add-zsh-hook preexec __mobaxtauri_preexec
  PROMPT=$'%{\e]133;A\a%}'"$PROMPT"$'%{\e]133;B\a%}'
fi
`);

const POWERSHELL_SNIPPET = expand(String.raw`# MobaXTauri shell integration for PowerShell
if (-not $global:__MobaXtauriShellIntegration) {
  $global:__MobaXtauriShellIntegration = $true
  $global:__MobaXtauriEsc = [char]27
  $global:__MobaXtauriBel = [char]7
  if (-not $global:__MobaXtauriOriginalPrompt) {
    $global:__MobaXtauriOriginalPrompt = $function:prompt
  }
  function global:prompt {
    $code = if ($?) { 0 } elseif ($LASTEXITCODE -is [int]) { $LASTEXITCODE } else { 1 }
    $cwd = (Get-Location).ProviderPath -replace '\\','/'
    $esc = $global:__MobaXtauriEsc
    $bel = $global:__MobaXtauriBel
    [Console]::Write("$esc]133;D;$code$bel")
    [Console]::Write("$esc]7;file://$env:COMPUTERNAME$cwd$bel")
    $original = & $global:__MobaXtauriOriginalPrompt
    return "$esc]133;A$bel$original$esc]133;B$bel"
  }
  if (Get-Module -ListAvailable PSReadLine) {
    Set-PSReadLineKeyHandler -Key Enter -ScriptBlock {
      $line = $null
      $cursor = $null
      [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
      if ($line) {
        $encoded = [uri]::EscapeDataString($line)
        $esc = $global:__MobaXtauriEsc
        $bel = $global:__MobaXtauriBel
        [Console]::Write("$esc]633;E;$encoded$bel")
        [Console]::Write("$esc]133;C$bel")
      }
      [Microsoft.PowerShell.PSConsoleReadLine]::AcceptLine()
    }
  }
}
`);

export function shellIntegrationSnippet(shell: ShellIntegrationShell): string {
  switch (shell) {
    case 'bash':
      return BASH_SNIPPET;
    case 'zsh':
      return ZSH_SNIPPET;
    case 'powershell':
      return POWERSHELL_SNIPPET;
  }
}
