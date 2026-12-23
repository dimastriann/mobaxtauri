import { describe, expect, it } from 'vitest';
import {
  bufferFromLines,
  extractCommandText,
  parseOsc7,
  parseShellMarker,
  TerminalCommandCapture,
  type CapturedCommand,
  type CaptureBuffer,
} from './commandCapture';

const target = () => ({ sessionId: 'ssh-prod', sessionName: 'Production', sessionKind: 'ssh' });

describe('commandCapture buffer extraction', () => {
  it('extracts the command after the prompt and joins wrapped rows', () => {
    const buffer = bufferFromLines(
      ['deploy@prod:~$ git log --oneline --decorate', ' --graph --all'],
      1,
      25,
      { wrapped: [1] },
    );
    expect(extractCommandText(buffer, { row: 0, col: 15 })).toBe(
      'git log --oneline --decorate --graph --all',
    );
  });

  it('keeps multi-line commands separated', () => {
    const buffer = bufferFromLines(['$ echo one \\', '> two', '> three'], 2, 7);
    expect(extractCommandText(buffer, { row: 0, col: 2 })).toBe('echo one \\\n> two\n> three');
  });

  it('returns an empty command for alternate-screen buffers', () => {
    const buffer = bufferFromLines(['vim buffer'], 0, 10, { type: 'alternate' });
    expect(extractCommandText(buffer, { row: 0, col: 0 })).toBe('');
  });
});

describe('shell marker parsing', () => {
  it('parses OSC 133/633 markers and encoded commands', () => {
    expect(parseShellMarker(133, 'A')).toEqual({ protocol: 133, code: 'A' });
    expect(parseShellMarker(133, 'D;130')).toEqual({
      protocol: 133,
      code: 'D',
      exitCode: 130,
    });
    expect(parseShellMarker(633, 'E;git%20status%20%26%26%20ls')).toEqual({
      protocol: 633,
      code: 'E',
      command: 'git status && ls',
    });
    expect(parseShellMarker(633, 'P;Cwd=%2Fhome%2Fdeploy')).toEqual({
      protocol: 633,
      code: 'P',
      cwd: '/home/deploy',
    });
  });

  it('parses OSC 7 cwd URLs', () => {
    expect(parseOsc7('file://prod-web-01/home/deploy/app')).toBe('/home/deploy/app');
    expect(parseOsc7('file://host/C:/Users/deploy')).toBe('C:/Users/deploy');
    expect(parseOsc7('not-a-url')).toBeNull();
  });
});

describe('TerminalCommandCapture', () => {
  const buffer = (lines: string[]) =>
    bufferFromLines(lines, lines.length - 1, (lines[lines.length - 1] ?? '').length);
  const create = (initial: CaptureBuffer, commands: CapturedCommand[]) => {
    let current = initial;
    const capture = new TerminalCommandCapture({
      getBuffer: () => current,
      target,
      onCommand: (command) => commands.push(command),
    });
    return {
      capture,
      setBuffer(next: CaptureBuffer) {
        current = next;
      },
    };
  };

  it('captures typed commands at Enter from the prompt cursor', () => {
    const commands: CapturedCommand[] = [];
    const { capture, setBuffer } = create(buffer(['$ ']), commands);
    capture.handleInput('l');
    setBuffer(buffer(['$ ls -la']));
    capture.handleInput('\r');
    expect(commands).toEqual([
      { command: 'ls -la', sessionId: 'ssh-prod', sessionName: 'Production', sessionKind: 'ssh' },
    ]);
  });

  it('ignores empty Enter, null termination, alternate screen, and reverse search', () => {
    const commands: CapturedCommand[] = [];
    const { capture, setBuffer } = create(buffer(['$ ']), commands);
    capture.handleInput('\r');
    expect(commands).toEqual([]);

    capture.handleInput('a');
    capture.handleInput('\x03');
    setBuffer(buffer(['$ rm -rf']));
    capture.handleInput('\r');
    expect(commands).toEqual([]);

    setBuffer(bufferFromLines(['vim'], 0, 3, { type: 'alternate' }));
    capture.handleInput('i');
    capture.handleInput('\r');
    expect(commands).toEqual([]);

    capture.handleInput('\x12');
    setBuffer(buffer(["$ (reverse-i-search)`g': ls"]));
    capture.handleInput('\r');
    expect(commands).toEqual([]);

    setBuffer(buffer(['$ ']));
    capture.handleInput('x');
    capture.handleInput('\x03');
    expect(commands).toEqual([]);
  });

  it('finalizes OSC 133 commands with cwd and exit code', () => {
    const commands: CapturedCommand[] = [];
    let current = buffer(['$ ']);
    const capture = new TerminalCommandCapture({
      getBuffer: () => current,
      target,
      onCommand: (command) => commands.push(command),
    });
    capture.handleMarker({ protocol: 133, code: 'A' });
    capture.handleMarker({ protocol: 133, code: 'B' });
    current = buffer(['$ git push']);
    capture.handleMarker({ protocol: 133, code: 'C' });
    expect(commands).toEqual([]);
    capture.handleMarker({ protocol: 7, cwd: '/srv/repo' });
    capture.handleMarker({ protocol: 133, code: 'D', exitCode: 0 });
    expect(commands).toEqual([
      {
        command: 'git push',
        sessionId: 'ssh-prod',
        sessionName: 'Production',
        sessionKind: 'ssh',
        cwd: '/srv/repo',
        exitCode: 0,
      },
    ]);
  });

  it('uses OSC 633 E as the exact multi-line command', () => {
    const commands: CapturedCommand[] = [];
    const { capture, setBuffer } = create(buffer(['$ ']), commands);
    capture.handleMarker({ protocol: 633, code: 'A' });
    capture.handleMarker({ protocol: 633, code: 'B' });
    setBuffer(buffer(['$ echo "one', '> two"']));
    capture.handleMarker({
      protocol: 633,
      code: 'E',
      command: 'echo "one\ntwo"',
    });
    capture.handleMarker({ protocol: 633, code: 'C' });
    capture.handleMarker({ protocol: 633, code: 'D', exitCode: 2 });
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({
      command: 'echo "one\ntwo"',
      exitCode: 2,
    });
  });

  it('suppresses fallback capture once integration markers are active', () => {
    const commands: CapturedCommand[] = [];
    const { capture, setBuffer } = create(buffer(['$ ']), commands);
    expect(capture.hasShellIntegration).toBe(false);
    capture.handleMarker({ protocol: 133, code: 'A' });
    expect(capture.hasShellIntegration).toBe(true);
    capture.handleMarker({ protocol: 133, code: 'B' });
    capture.handleInput('x');
    setBuffer(buffer(['$ echo hi']));
    capture.handleInput('\r');
    expect(commands).toEqual([]);
    capture.handleMarker({ protocol: 133, code: 'E', command: 'echo hi' });
    capture.handleMarker({ protocol: 133, code: 'C' });
    capture.handleMarker({ protocol: 133, code: 'D', exitCode: 0 });
    expect(commands).toHaveLength(1);
    expect(commands[0].command).toBe('echo hi');
  });

  it('emits pending command without exit status when the next prompt arrives', () => {
    const commands: CapturedCommand[] = [];
    const { capture, setBuffer } = create(buffer(['$ ']), commands);
    capture.handleMarker({ protocol: 133, code: 'A' });
    capture.handleMarker({ protocol: 133, code: 'B' });
    setBuffer(buffer(['$ sleep 1']));
    capture.handleMarker({ protocol: 133, code: 'C' });
    capture.handleMarker({ protocol: 133, code: 'A' });
    expect(commands).toEqual([
      { command: 'sleep 1', sessionId: 'ssh-prod', sessionName: 'Production', sessionKind: 'ssh' },
    ]);
  });
});
