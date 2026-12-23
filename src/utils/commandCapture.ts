export interface CaptureBufferLine {
  text: string;
  isWrapped?: boolean;
}

/** Minimal view of the terminal buffer used by command capture. */
export interface CaptureBuffer {
  type: 'normal' | 'alternate';
  cursorRow: number;
  cursorCol: number;
  getLine(row: number): CaptureBufferLine | undefined;
}

export interface CaptureStart {
  row: number;
  col: number;
}

export type ShellMarkerProtocol = 133 | 633;

export interface ShellMarkerEvent {
  protocol: ShellMarkerProtocol | 7;
  code?: string;
  exitCode?: number;
  command?: string;
  cwd?: string;
}

export interface CapturedCommand {
  command: string;
  sessionId: string;
  sessionName: string;
  sessionKind: string;
  cwd?: string;
  exitCode?: number;
}

export interface TerminalCaptureTarget {
  sessionId: string;
  sessionName: string;
  sessionKind: string;
}

export function bufferFromLines(
  lines: string[],
  cursorRow: number,
  cursorCol: number,
  options: { type?: 'normal' | 'alternate'; wrapped?: Iterable<number> } = {},
): CaptureBuffer {
  const wrapped = new Set(options.wrapped ?? []);
  return {
    type: options.type ?? 'normal',
    cursorRow,
    cursorCol,
    getLine(row) {
      if (row < 0 || row >= lines.length) return undefined;
      return { text: lines[row], isWrapped: wrapped.has(row) };
    },
  };
}

/** Read the command text between `start` and the current cursor row. */
export function extractCommandText(buffer: CaptureBuffer, start: CaptureStart): string {
  if (buffer.type !== 'normal' || buffer.cursorRow < start.row) return '';
  let command = '';
  for (let row = start.row; row <= buffer.cursorRow; row += 1) {
    const line = buffer.getLine(row);
    if (!line) continue;
    let text = line.text;
    if (row === start.row) {
      text = text.slice(Math.max(start.col, 0));
    } else if (!line.isWrapped) {
      command += '\n';
    }
    command += text;
  }
  return command.trim();
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** Parse OSC 7 (`file://host/path`) into a decoded cwd path. */
export function parseOsc7(data: string): string | null {
  if (!data.startsWith('file://')) return null;
  try {
    const url = new URL(data);
    let path = safeDecode(url.pathname);
    if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1);
    return path || null;
  } catch {
    return null;
  }
}

export function parseShellMarker(
  protocol: ShellMarkerProtocol,
  data: string,
): ShellMarkerEvent | null {
  const parts = data.split(';');
  const code = (parts[0] ?? '').trim().toUpperCase();
  if (!code) return null;
  if (code === 'A' || code === 'B' || code === 'C') {
    return { protocol, code };
  }
  if (code === 'D') {
    const exitCode = Number.parseInt(parts[1] ?? '', 10);
    return {
      protocol,
      code,
      exitCode: Number.isFinite(exitCode) ? exitCode : undefined,
    };
  }
  if (code === 'E') {
    return {
      protocol,
      code,
      command: safeDecode(parts.slice(1).join(';')),
    };
  }
  if (code === 'P') {
    const payload = parts.slice(1).join(';');
    if (payload.toLowerCase().startsWith('cwd=')) {
      return { protocol, code, cwd: safeDecode(payload.slice(4)) };
    }
  }
  return { protocol, code };
}

const isShellSearchPrompt = (command: string): boolean =>
  /^(?:\(.*)?(?:reverse-i-search|bck-i-search)/i.test(command);

const finalizeCommandText = (command: string): string | null => {
  const trimmed = command.trim();
  if (!trimmed || isShellSearchPrompt(trimmed)) return null;
  return trimmed;
};

export interface TerminalCommandCaptureOptions {
  getBuffer: () => CaptureBuffer;
  target: () => TerminalCaptureTarget;
  onCommand: (command: CapturedCommand) => void;
}

/**
 * Per-terminal command capture state machine.
 *
 * With shell integration markers, commands are finalized on OSC 133/633 `D`
 * with exit codes and cwd. Without markers, the fallback records commands
 * from the xterm buffer at Enter using the prompt-end cursor captured on
 * first editing input.
 */
export class TerminalCommandCapture {
  private readonly getBuffer: () => CaptureBuffer;
  private readonly target: () => TerminalCaptureTarget;
  private readonly onCommand: (command: CapturedCommand) => void;
  private fallbackStart: CaptureStart | null = null;
  private integrationActive = false;
  private promptEnd: CaptureStart | null = null;
  private markerCommand: string | undefined;
  private pending: string | null = null;
  private cwd: string | undefined;

  constructor(options: TerminalCommandCaptureOptions) {
    this.getBuffer = options.getBuffer;
    this.target = options.target;
    this.onCommand = options.onCommand;
  }

  get hasShellIntegration(): boolean {
    return this.integrationActive;
  }

  handleInput(data: string): void {
    if (!data) return;
    const snapshot = this.getBuffer();
    if (data.includes('\r') || data.includes('\n')) {
      const isEnter = data === '\r' || data === '\n' || data === '\r\n';
      if (this.integrationActive || !isEnter) {
        if (!isEnter) this.fallbackStart = null;
        return;
      }
      const start = this.fallbackStart;
      this.fallbackStart = null;
      if (!start) return;
      const command = finalizeCommandText(extractCommandText(snapshot, start));
      if (!command) return;
      this.onCommand({
        command,
        ...this.target(),
        ...(this.cwd ? { cwd: this.cwd } : {}),
      });
      return;
    }

    if (this.integrationActive) return;
    if (snapshot.type !== 'normal') {
      this.fallbackStart = null;
      return;
    }
    if (data === '\x03' || data === '\x0c') {
      this.fallbackStart = null;
      return;
    }
    if (!this.fallbackStart) {
      this.fallbackStart = { row: snapshot.cursorRow, col: snapshot.cursorCol };
    }
  }

  handleMarker(event: ShellMarkerEvent): void {
    if (event.protocol === 7) {
      if (event.cwd) this.cwd = event.cwd;
      return;
    }
    this.integrationActive = true;
    switch (event.code) {
      case 'A': {
        this.fallbackStart = null;
        if (this.pending) this.emit(this.pending, undefined);
        this.promptEnd = null;
        this.markerCommand = undefined;
        break;
      }
      case 'B': {
        const snapshot = this.getBuffer();
        if (snapshot.type === 'normal') {
          this.promptEnd = { row: snapshot.cursorRow, col: snapshot.cursorCol };
        }
        break;
      }
      case 'C': {
        const command = event.command ?? this.markerCommand ?? this.commandFromPromptEnd();
        const finalized = command ? finalizeCommandText(command) : null;
        if (finalized) this.pending = finalized;
        this.markerCommand = undefined;
        break;
      }
      case 'D': {
        const command = this.pending ?? this.markerCommand ?? null;
        this.pending = null;
        this.markerCommand = undefined;
        this.promptEnd = null;
        const finalized = command ? finalizeCommandText(command) : null;
        if (finalized) this.emit(finalized, event.exitCode);
        break;
      }
      case 'E': {
        if (event.command !== undefined) this.markerCommand = event.command;
        break;
      }
      case 'P': {
        if (event.cwd) this.cwd = event.cwd;
        break;
      }
      default:
        break;
    }
  }

  reset(): void {
    this.fallbackStart = null;
    this.promptEnd = null;
    this.markerCommand = undefined;
    this.pending = null;
    this.cwd = undefined;
  }

  private commandFromPromptEnd(): string {
    if (!this.promptEnd) return '';
    const snapshot = this.getBuffer();
    if (snapshot.type !== 'normal') return '';
    return extractCommandText(snapshot, this.promptEnd);
  }

  private emit(command: string, exitCode: number | undefined): void {
    this.onCommand({
      command,
      ...this.target(),
      ...(this.cwd ? { cwd: this.cwd } : {}),
      ...(exitCode !== undefined ? { exitCode } : {}),
    });
  }
}
