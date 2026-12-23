import { describe, expect, it, vi } from 'vitest';
import { insertIntoTerminal, registerTerminalInsert } from './terminalInsert';

describe('terminalInsert', () => {
  it('registers, calls, and unregisters a guarded handler', () => {
    const handler = vi.fn().mockReturnValue(true);
    const unregister = registerTerminalInsert('ssh-1', handler);

    expect(insertIntoTerminal('ssh-1', 'ls', false)).toBe(true);
    expect(handler).toHaveBeenCalledWith('ls', false);

    unregister();
    expect(insertIntoTerminal('ssh-1', 'ls', true)).toBe(false);
    expect(insertIntoTerminal(null, 'ls', false)).toBe(false);
  });

  it('does not remove a newer handler for the same session on old cleanup', () => {
    const oldHandler = vi.fn().mockReturnValue(false);
    const newHandler = vi.fn().mockReturnValue(true);
    const unregisterOld = registerTerminalInsert('ssh-1', oldHandler);
    const unregisterNew = registerTerminalInsert('ssh-1', newHandler);
    unregisterOld();
    expect(insertIntoTerminal('ssh-1', 'pwd', false)).toBe(true);
    expect(oldHandler).not.toHaveBeenCalled();
    unregisterNew();
  });
});
